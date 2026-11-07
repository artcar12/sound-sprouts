"""Goals (SPEC 8): drafts, review, edit, approve.

Two goal sources in Stage 1: pick from lists (no LLM) and paste SLP goals. Pasting is two
steps so the parent sees what leaves the app (SPEC 16): `POST .../goals/redact` returns the
redacted text for the parent to check and edit (nothing is sent anywhere), then
`POST .../goals/from-slp-text` takes the parent-approved text, runs the redactor over it again
(a safety net for names typed back in), asks the LLM to map it onto reference ids, and builds
the draft with the same engine path as pick-from-lists. Review, edit and approve are shared.

Age-norm flags are never stored (SPEC 8): `GOAL.proposal` holds the reviewed targets and word
lists only, and every read recomputes flags, pair details and the unpicturable list from the
child's current age and the household's current pictures.
"""

from collections.abc import Sequence
from datetime import date, datetime
from typing import Any

from fastapi import APIRouter
from pydantic import BaseModel, Field, ValidationError, field_validator
from sqlmodel import Session, select

from app.api.deps import ChildDep, GoalDep, LLMDep, ReferenceDep
from app.api.households import redaction_terms
from app.api.schemas import (
    RecordingNeed,
    ReviewRef,
    approach_ref,
    phoneme_ref,
    process_ref,
    recording_needs,
)
from app.children import (
    LEVEL_ORDER,
    child_age,
    nearest_supported_level,
    supported_levels,
    unrunnable_level_reason,
)
from app.db import ClockDep, DbDep
from app.engine.goals import (
    AgeNormFlag,
    DraftGoal,
    GoalError,
    GoalPick,
    check_pick,
    draft_goal_from_lists,
    draft_target,
)
from app.engine.inputs import RecordedModel, TargetSpec, TargetWord
from app.engine.wordbank import WordBank
from app.household_data import build_bank, recorded_models
from app.llm import LLMInvalidReply, LLMNotConfigured, LLMUnavailable
from app.llm.redact import RedactionTerm as Term
from app.llm.redact import Redactor, Replacement
from app.llm.schemas import GoalProposalShape, ProposedTargetBase, UnmappedItem
from app.llm.tasks import propose_goals
from app.messages import Problem, Said, say, target_param
from app.models import Child, Goal, Target
from app.models import TargetWord as TargetWordRow
from app.models.types import GoalSource, GoalStatus
from app.reference import Reference
from app.reference.models import Level, PairSet, Position, TargetKind

router = APIRouter(tags=["goals"])


class ProposalTarget(BaseModel):
    """A draft target as stored in GOAL.proposal and as the parent edits it. No flags."""

    kind: TargetKind
    process_id: str | None = None
    phoneme_id: str | None = None
    position: Position | None = None
    in_cluster: bool | None = None
    level: Level = "word"
    words: list[TargetWord] = []

    def pick(self) -> GoalPick:
        return GoalPick(
            kind=self.kind,
            process_id=self.process_id,
            phoneme_id=self.phoneme_id,
            position=self.position,
            in_cluster=self.in_cluster,
            level=self.level,
        )

    def spec(self) -> TargetSpec:
        """The target as the engine sees it, to check which levels it can run."""
        return TargetSpec(
            id="draft",
            kind=self.kind,
            process_id=self.process_id,
            phoneme_id=self.phoneme_id,
            position=self.position,
            in_cluster=self.in_cluster,
            level=self.level,
        )


class Unmapped(UnmappedItem):
    """Input that didn't become a target, as stored and shown: `reason` is English (for logs
    and old clients), `code` and `params` render it from the dictionary (SPEC 3.1). The LLM's
    own reason is code `llm_reason`; items stored before codes existed have none."""

    code: str | None = None
    params: dict[str, Any] = Field(default_factory=dict)


def unmapped_from_llm(item: UnmappedItem) -> Unmapped:
    if not item.reason:
        return Unmapped(text=item.text)
    said = say("llm_reason", item.reason, reason=item.reason)
    return Unmapped(text=item.text, reason=said.text, code=said.code, params=said.params)


class StoredProposal(BaseModel):
    targets: list[ProposalTarget]
    unmapped: list[Unmapped] = []  # input the LLM couldn't map, shown to the parent
    suggested_approach_id: str | None = None  # the LLM's suggestion; never applied by itself
    # What the app changed in the LLM's proposal: merged duplicates, moved levels.
    notes: list[Said] = []

    @field_validator("unmapped", mode="before")
    @classmethod
    def _plain_strings(cls, value: object) -> object:
        if isinstance(value, list):
            return [{"text": v} if isinstance(v, str) else v for v in value]
        return value

    @field_validator("notes", mode="before")
    @classmethod
    def _plain_notes(cls, value: object) -> object:
        # Notes stored before TASK-34.4 are English strings with no code: shown as sent.
        if isinstance(value, list):
            return [{"text": v} if isinstance(v, str) else v for v in value]
        return value


class GoalTargetOut(ProposalTarget):
    process: ReviewRef | None
    phoneme: ReviewRef | None
    pair_sets: list[PairSet]  # details of the pair sets named in `words`
    pairs_needing_picture: list[PairSet]
    flags: list[AgeNormFlag]  # recomputed from the child's current age on every read
    # Levels that need a recorded sound model first (TASK-30). A draft may sit at one so the
    # parent can record before approving; approval refuses it until the model exists.
    recording_needs: list[RecordingNeed]


class GoalOut(BaseModel):
    id: int
    child_id: int
    source: GoalSource
    status: GoalStatus
    input_text: str | None
    created_at: datetime
    approved_at: datetime | None
    approach: ReviewRef
    targets: list[GoalTargetOut]
    unpicturable_words: list[str]
    unmapped: list[Unmapped]
    notes: list[Said]  # changes the app made to the LLM's proposal (merged, level moved)
    # The approach the LLM suggested (SLP-text goals); switching is the parent's call.
    suggested_approach: ReviewRef | None
    target_ids: list[int]  # targets created on approval


class FromListsIn(BaseModel):
    picks: list[GoalPick] = Field(min_length=1)
    replaces_goal_id: int | None = None  # "regenerate": the old draft is archived


SlpText = Field(min_length=1, max_length=20_000)


class SlpTextIn(BaseModel):
    text: str = SlpText  # pasted SLP goal text, as the parent pasted it


class RedactionPreview(BaseModel):
    text: str  # what would be sent; the parent checks and edits it
    replacements: list[Replacement]  # counts per placeholder, never the removed words
    age_months: int  # what the LLM gets instead of the date of birth
    llm_configured: bool  # false: from-slp-text will refuse; pick from lists instead


class FromSlpTextIn(BaseModel):
    text: str = SlpText  # the redacted text as the parent approved it
    replaces_goal_id: int | None = None  # "regenerate": the old draft is archived


class ProposalEdit(BaseModel):
    targets: list[ProposalTarget] = Field(min_length=1)


def _check_level(ref: Reference, child: Child, level: Level) -> None:
    approach = ref.approaches.get(child.approach_id)
    if approach is not None and level not in supported_levels(approach):
        supported = supported_levels(approach)
        raise Problem(
            422,
            "level_not_in_approach",
            f"level {level!r} has no activity in approach {approach.id!r} "
            f"(supported: {', '.join(sorted(supported))})",
            approach=approach.id,
            level=level,
            levels=[lv for lv in LEVEL_ORDER if lv in supported],
        )


def _check_kind(ref: Reference, child: Child, kind: TargetKind) -> None:
    """SPEC 7/9: a target must be of a kind the child's approach practises."""
    approach = ref.approaches.get(child.approach_id)
    if approach is not None and kind not in approach.target_kinds:
        takers = sorted(a.id for a in ref.approaches.values() if kind in a.target_kinds)
        raise Problem(
            422,
            "kind_not_in_approach",
            f"approach {approach.id!r} doesn't practise {kind!r} targets "
            f"(approaches that do: {', '.join(takers) or 'none'})",
            approach=approach.id,
            kind=kind,
            approaches=takers,
        )


def check_proposal_target(ref: Reference, bank: WordBank, child: Child, t: ProposalTarget) -> None:
    try:
        pick = t.pick()
    except ValidationError as e:
        msg = e.errors()[0]["msg"]
        raise Problem(422, "invalid_target", f"invalid target: {msg}", message=msg) from None
    try:
        check_pick(ref, pick)
    except GoalError as e:
        raise Problem.of(422, e.said) from None
    _check_kind(ref, child, t.kind)
    _check_level(ref, child, t.level)
    if not any(w.role == "target" for w in t.words):
        raise Problem(422, "target_needs_word", "each target needs at least one word to practise")
    for w in t.words:
        word = bank.get(w.word_id)
        if word is None:
            raise Problem(422, "unknown_word", f"unknown word {w.word_id!r}", word=w.word_id)
        if not bank.is_picturable(word):
            raise Problem(
                422, "word_no_picture", f"word {w.word_id!r} has no picture yet", word=w.word_id
            )
        if w.role == "contrast" or w.pair_set_id is not None:
            pair = bank.pair(w.pair_set_id or "")
            if pair is None or w.word_id not in (pair.word_a, pair.word_b):
                raise Problem(
                    422,
                    "unknown_pair_set",
                    f"unknown pair set {w.pair_set_id!r} for {w.word_id!r}",
                    pair_set=w.pair_set_id,
                    word=w.word_id,
                )


def check_runnable(
    ref: Reference, child: Child, t: ProposalTarget, models: Sequence[RecordedModel]
) -> None:
    """Approval only: the target's level must run now, so isolation and syllable need a
    recorded sound model (SPEC 9.2). Drafts may hold such a level and are warned instead."""
    approach = ref.approaches.get(child.approach_id)
    if approach is None:
        return
    if reason := unrunnable_level_reason(ref, approach, t.spec(), t.level, models):
        raise Problem.of(422, reason)


def _proposal(goal: Goal) -> StoredProposal:
    return StoredProposal.model_validate(goal.proposal)


def goal_out(
    db: Session, ref: Reference, bank: WordBank, goal: Goal, child: Child, today: date
) -> GoalOut:
    assert goal.id is not None
    age = child_age(child, today)
    proposal = _proposal(goal)
    approach = ref.approaches.get(child.approach_id)
    models = recorded_models(db, child.household_id)
    targets = []
    for t in proposal.targets:
        try:
            live = draft_target(bank, t.pick(), age, child.interests)
            flags, needing = list(live.flags), list(live.pairs_needing_picture)
        except (GoalError, ValidationError):  # a reference id gone from the YAML (AC10 logs it)
            flags, needing = [], []
        pair_ids = dict.fromkeys(w.pair_set_id for w in t.words if w.pair_set_id)
        targets.append(
            GoalTargetOut(
                **t.model_dump(),
                process=process_ref(ref, t.process_id),
                phoneme=phoneme_ref(ref, t.phoneme_id),
                pair_sets=[p for pid in pair_ids if pid and (p := bank.pair(pid))],
                pairs_needing_picture=needing,
                flags=flags,
                recording_needs=recording_needs(ref, approach, t.spec(), models),
            )
        )
    target_ids = db.exec(
        select(Target.id).where(Target.goal_id == goal.id).order_by(Target.id)  # type: ignore[arg-type]
    ).all()
    suggested = (
        ref.approaches.get(proposal.suggested_approach_id)
        if proposal.suggested_approach_id
        else None
    )
    return GoalOut(
        id=goal.id,
        child_id=goal.child_id,
        source=goal.source,
        status=goal.status,
        input_text=goal.input_text,
        created_at=goal.created_at,
        approved_at=goal.approved_at,
        approach=approach_ref(approach)
        if approach
        else ReviewRef(
            id=child.approach_id,
            name=child.approach_id,
            plain_name=child.approach_id,
            review_status="unreviewed",
        ),
        targets=targets,
        unpicturable_words=sorted(w.id for w in bank.unpicturable),
        unmapped=proposal.unmapped,
        notes=proposal.notes,
        suggested_approach=approach_ref(suggested) if suggested else None,
        target_ids=[i for i in target_ids if i is not None],
    )


def stored_targets(draft: DraftGoal) -> list[ProposalTarget]:
    """Strip everything derived (flags, pair details) from an engine draft before storing."""
    return [
        ProposalTarget(
            kind=t.kind,
            process_id=t.process_id,
            phoneme_id=t.phoneme_id,
            position=t.position,
            in_cluster=t.in_cluster,
            level=t.level,
            words=list(t.words),
        )
        for t in draft.targets
    ]


def save_draft(
    db: Session,
    child: Child,
    source: GoalSource,
    targets: Sequence[ProposalTarget],
    now: datetime,
    *,
    input_text: str | None = None,
    unmapped: Sequence[Unmapped] = (),
    suggested_approach_id: str | None = None,
    notes: Sequence[Said] = (),
    replaces: Goal | None = None,
) -> Goal:
    """Store a draft goal (the TASK-5 seam). `targets` must already be flag-free."""
    assert child.id is not None
    if replaces is not None:
        # The LLM call can take a while: the draft may have been approved or archived since.
        db.refresh(replaces)
        if replaces.status != "draft":
            raise Problem(
                409,
                "goal_replaced_status",
                f"the goal being replaced is now {replaces.status}",
                status=replaces.status,
            )
        replaces.status = "archived"
        db.add(replaces)
    goal = Goal(
        child_id=child.id,
        source=source,
        input_text=input_text,
        proposal=StoredProposal(
            targets=list(targets),
            unmapped=list(unmapped),
            suggested_approach_id=suggested_approach_id,
            notes=list(notes),
        ).model_dump(mode="json"),
        status="draft",
        created_at=now,
    )
    db.add(goal)
    db.commit()
    db.refresh(goal)
    return goal


@router.get("/children/{child_id}/goals", operation_id="listGoals")
def list_goals(child: ChildDep, db: DbDep, ref: ReferenceDep, clock: ClockDep) -> list[GoalOut]:
    bank = build_bank(db, ref, child.household_id)
    rows = db.exec(select(Goal).where(Goal.child_id == child.id).order_by(Goal.id))  # type: ignore[arg-type]
    today = clock.now().date()
    return [goal_out(db, ref, bank, g, child, today) for g in rows]


@router.post(
    "/children/{child_id}/goals/from-lists", operation_id="createGoalFromLists", status_code=201
)
def create_from_lists(
    child: ChildDep, body: FromListsIn, db: DbDep, ref: ReferenceDep, clock: ClockDep
) -> GoalOut:
    """Source 1, pick from lists: the engine builds word lists and pair sets, no LLM."""
    now = clock.now()
    replaces = _replaced_draft(db, child, body.replaces_goal_id)
    for pick in body.picks:
        _check_kind(ref, child, pick.kind)
        _check_level(ref, child, pick.level)
    bank = build_bank(db, ref, child.household_id)
    try:
        draft = draft_goal_from_lists(
            bank, body.picks, child_age(child, now.date()), child.interests
        )
    except GoalError as e:
        raise Problem.of(422, e.said) from None
    goal = save_draft(db, child, "lists", stored_targets(draft), now, replaces=replaces)
    return goal_out(db, ref, bank, goal, child, now.date())


def _replaced_draft(db: Session, child: Child, goal_id: int | None) -> Goal | None:
    """The draft a "regenerate" replaces: this child's, and still a draft."""
    if goal_id is None:
        return None
    goal = db.get(Goal, goal_id)
    if goal is None or goal.child_id != child.id:
        raise Problem(404, "not_found", "Not Found")
    if goal.status != "draft":
        raise Problem(409, "only_draft_replaced", "only a draft can be replaced")
    return goal


def child_redactor(db: Session, child: Child) -> Redactor:
    terms = [Term(kind=t.kind, text=t.text) for t in redaction_terms(db, child.household_id)]
    return Redactor(child_name=child.name, nicknames=child.nicknames, dob=child.dob, terms=terms)


@router.post("/children/{child_id}/goals/redact", operation_id="previewGoalRedaction")
def preview_redaction(
    child: ChildDep, body: SlpTextIn, db: DbDep, clock: ClockDep, llm: LLMDep
) -> RedactionPreview:
    """Step 1 of pasting SLP goals: the redacted text for the parent to check and edit.
    Nothing is sent to the LLM and nothing is stored or logged."""
    result = child_redactor(db, child).redact(body.text)
    return RedactionPreview(
        text=result.text,
        replacements=result.replacements,
        age_months=child_age(child, clock.now().date()),
        llm_configured=llm.configured,
    )


def _target_param(pick: GoalPick) -> dict[str, Any]:
    return target_param(pick.kind, pick.process_id, pick.phoneme_id, pick.position, pick.in_cluster)


def _describe(ref: Reference, t: ProposedTargetBase) -> str:
    pick = t.pick()
    if pick.process_id:
        return ref.processes[pick.process_id].name
    phoneme = ref.phonemes[pick.phoneme_id or ""]
    where = f" ({pick.position})" if pick.position else ""
    return f"/{phoneme.ipa}/{where}"


def _ordered_words(
    bank: WordBank, words: Sequence[TargetWord], suggested: list[str]
) -> list[TargetWord]:
    """The engine's word list with the LLM's suggestions that are in it first (SPEC 8: only
    bank words are used, so a suggestion outside the list is ignored)."""
    rank = {w.casefold(): i for i, w in enumerate(suggested)}

    def key(w: TargetWord) -> tuple[int, int]:
        word = bank.get(w.word_id)
        r = rank.get(word.word.casefold(), len(rank)) if word else len(rank)
        return (0 if w.role == "target" else 1, r)

    return sorted(words, key=key)  # stable: the engine's order among equals


def draft_from_proposal(
    ref: Reference, bank: WordBank, child: Child, proposal: GoalProposalShape, age_months: int
) -> tuple[list[ProposalTarget], list[UnmappedItem], list[str]]:
    """Turn a validated LLM proposal into flag-free draft targets via the engine.

    Targets of a kind the child's approach doesn't practise become unmapped items that say
    why (SPEC 7); a level the approach can't run moves to the nearest one it can; duplicates
    are merged into the first. Each level move and merge is returned as a note so the parent
    sees what changed (SPEC 8: nothing is dropped silently). Word lists, pair sets and flags
    come from the engine, never from the LLM.
    """
    approach = ref.approaches.get(child.approach_id)
    supported = supported_levels(approach) if approach else frozenset(LEVEL_ORDER)
    runs_list = [lv for lv in LEVEL_ORDER if lv in supported]
    runs = ", ".join(runs_list)
    unmapped = [unmapped_from_llm(u) for u in proposal.unmapped]
    targets: list[ProposalTarget] = []
    notes: list[Said] = []
    seen: dict[tuple[object, ...], ProposalTarget] = {}
    for t in proposal.targets:
        pick = t.pick()
        if approach is not None and pick.kind not in approach.target_kinds:
            takers = sorted(a.id for a in ref.approaches.values() if pick.kind in a.target_kinds)
            said = say(
                "unmapped_kind",
                f"maps to {_describe(ref, t)}, a {pick.kind} target, which approach "
                f"{approach.id!r} doesn't practise (approaches that do: "
                f"{', '.join(takers) or 'none'})",
                target=_target_param(pick),
                kind=pick.kind,
                approach=approach.id,
                approaches=takers,
            )
            unmapped.append(
                Unmapped(
                    text=t.source_text or _describe(ref, t),
                    reason=said.text,
                    code=said.code,
                    params=said.params,
                )
            )
            continue
        level = nearest_supported_level(pick.level, supported) or pick.level
        what = _describe(ref, t)
        quoted = f" ({t.source_text!r})" if t.source_text else ""
        key = (pick.kind, pick.process_id, pick.phoneme_id, pick.position, pick.in_cluster)
        if key in seen:
            notes.append(
                say(
                    "note_merged",
                    f"{what}{quoted} at {pick.level} level was merged with the {what} target "
                    f"already in this draft (level {seen[key].level})",
                    target=_target_param(pick),
                    source=t.source_text,
                    level=pick.level,
                    kept_level=seen[key].level,
                )
            )
            continue
        if level != pick.level:
            notes.append(
                say(
                    "note_level_moved",
                    f"{what}{quoted}: level {pick.level} moved to {level}; approach "
                    f"{child.approach_id!r} runs {runs}",
                    target=_target_param(pick),
                    source=t.source_text,
                    level=pick.level,
                    to_level=level,
                    approach=child.approach_id,
                    levels=runs_list,
                )
            )
        pick = GoalPick(**(pick.model_dump() | {"level": level}))
        draft = draft_target(bank, pick, age_months, child.interests)
        target = ProposalTarget(
            kind=draft.kind,
            process_id=draft.process_id,
            phoneme_id=draft.phoneme_id,
            position=draft.position,
            in_cluster=draft.in_cluster,
            level=draft.level,
            words=_ordered_words(bank, draft.words, t.suggested_words),
        )
        seen[key] = target
        targets.append(target)
    return targets, unmapped, notes


@router.post(
    "/children/{child_id}/goals/from-slp-text",
    operation_id="createGoalFromSlpText",
    status_code=201,
    responses={
        502: {"description": "The LLM's replies didn't validate, retries included"},
        503: {"description": "The LLM is not configured or unavailable"},
    },
)
def create_from_slp_text(
    child: ChildDep,
    body: FromSlpTextIn,
    db: DbDep,
    ref: ReferenceDep,
    clock: ClockDep,
    llm: LLMDep,
) -> GoalOut:
    """Step 2 of pasting SLP goals (source 2): the LLM maps the parent-approved, redacted text
    onto reference ids and the engine builds the draft. With `replaces_goal_id` this is
    "regenerate": the old draft is archived once the new one is saved."""
    now = clock.now()
    replaces = _replaced_draft(db, child, body.replaces_goal_id)
    # Again, in case the parent's edits brought a name or date back. Idempotent on placeholders.
    text = child_redactor(db, child).redact(body.text).text
    age = child_age(child, now.date())
    try:
        proposal = propose_goals(llm, ref, text, age)  # redacted text and age in months only
    except LLMNotConfigured:
        raise Problem(
            503,
            "llm_not_configured",
            "The LLM is not configured on this server. Pick goals from the lists instead.",
        ) from None
    except LLMUnavailable as e:
        raise Problem(
            503,
            "llm_unavailable",
            f"{str(e).capitalize()}. Try again later, or pick goals from the lists.",
            cause=e.cause,
        ) from None
    except LLMInvalidReply as e:
        raise Problem(
            502, "llm_invalid_reply", f"{str(e).capitalize()}. Try again.", retries=e.retries
        ) from None
    bank = build_bank(db, ref, child.household_id)
    targets, unmapped, notes = draft_from_proposal(ref, bank, child, proposal, age)
    goal = save_draft(
        db,
        child,
        "slp_text",
        targets,
        now,
        input_text=text,
        unmapped=unmapped,
        suggested_approach_id=proposal.suggested_approach_id,
        notes=notes,
        replaces=replaces,
    )
    return goal_out(db, ref, bank, goal, child, now.date())


@router.get("/goals/{goal_id}", operation_id="getGoal")
def get_goal(ctx: GoalDep, db: DbDep, ref: ReferenceDep, clock: ClockDep) -> GoalOut:
    bank = build_bank(db, ref, ctx.child.household_id)
    return goal_out(db, ref, bank, ctx.goal, ctx.child, clock.now().date())


def _require_draft(goal: Goal) -> None:
    if goal.status != "draft":
        raise Problem(
            409, "goal_not_draft", f"goal is {goal.status}, not a draft", status=goal.status
        )


@router.put("/goals/{goal_id}/targets", operation_id="editGoalTargets")
def edit_goal(
    ctx: GoalDep, body: ProposalEdit, db: DbDep, ref: ReferenceDep, clock: ClockDep
) -> GoalOut:
    """Replace the draft's targets with the parent's edits (levels, words, removed targets)."""
    _require_draft(ctx.goal)
    bank = build_bank(db, ref, ctx.child.household_id)
    for t in body.targets:
        check_proposal_target(ref, bank, ctx.child, t)
    proposal = _proposal(ctx.goal)
    proposal.targets = body.targets
    ctx.goal.proposal = proposal.model_dump(mode="json")
    db.add(ctx.goal)
    db.commit()
    db.refresh(ctx.goal)
    return goal_out(db, ref, bank, ctx.goal, ctx.child, clock.now().date())


@router.post("/goals/{goal_id}/approve", operation_id="approveGoal")
def approve_goal(ctx: GoalDep, db: DbDep, ref: ReferenceDep, clock: ClockDep) -> GoalOut:
    """Create a target (with its word list) per draft target; the goal becomes approved.
    Refused (422, in words for the parent) while a target sits at a level that can't run yet,
    such as isolation with no recorded model of the sound."""
    goal, child = ctx.goal, ctx.child
    _require_draft(goal)
    bank = build_bank(db, ref, child.household_id)
    proposal = _proposal(goal)
    if not proposal.targets:
        raise Problem(422, "draft_no_targets", "the draft has no targets")
    models = recorded_models(db, child.household_id)
    for t in proposal.targets:
        check_proposal_target(ref, bank, child, t)
        check_runnable(ref, child, t, models)
    assert child.id is not None and goal.id is not None
    for t in proposal.targets:
        row = Target(
            child_id=child.id,
            goal_id=goal.id,
            kind=t.kind,
            process_id=t.process_id,
            phoneme_id=t.phoneme_id,
            position=t.position,
            in_cluster=t.in_cluster,
            level=t.level,
            status="active",
            scheduler_state={},
        )
        db.add(row)
        db.flush()
        assert row.id is not None
        for w in t.words:
            db.add(
                TargetWordRow(
                    target_id=row.id, word_id=w.word_id, role=w.role, pair_set_id=w.pair_set_id
                )
            )
    goal.status = "approved"
    goal.approved_at = clock.now()
    db.add(goal)
    db.commit()
    db.refresh(goal)
    return goal_out(db, ref, bank, goal, child, clock.now().date())


@router.post("/goals/{goal_id}/archive", operation_id="archiveGoal")
def archive_goal(ctx: GoalDep, db: DbDep, ref: ReferenceDep, clock: ClockDep) -> GoalOut:
    """Archive a goal. Targets already created from it are left as they are."""
    ctx.goal.status = "archived"
    db.add(ctx.goal)
    db.commit()
    db.refresh(ctx.goal)
    bank = build_bank(db, ref, ctx.child.household_id)
    return goal_out(db, ref, bank, ctx.goal, ctx.child, clock.now().date())
