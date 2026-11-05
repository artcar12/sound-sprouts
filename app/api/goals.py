"""Goals (SPEC 8): drafts, review, edit, approve.

Stage 1 goal source here is pick-from-lists (no LLM). TASK-5 adds the paste-SLP-goals route
next to `create_from_lists`: it validates the LLM proposal into `GoalPick`s, runs them through
`draft_goal_from_lists` (or `draft_target`) and saves the result with `save_draft(...,
source="slp_text", input_text=redacted, unmapped=...)`. Review, edit and approve are shared.

Age-norm flags are never stored (SPEC 8): `GOAL.proposal` holds the reviewed targets and word
lists only, and every read recomputes flags, pair details and the unpicturable list from the
child's current age and the household's current pictures.
"""

from collections.abc import Sequence
from datetime import date, datetime

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field, ValidationError
from sqlmodel import Session, select

from app.api.deps import ChildDep, GoalDep, ReferenceDep
from app.api.schemas import ReviewRef, approach_ref, phoneme_ref, process_ref
from app.children import child_age, supported_levels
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
from app.engine.inputs import TargetWord
from app.engine.wordbank import WordBank
from app.household_data import build_bank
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


class StoredProposal(BaseModel):
    targets: list[ProposalTarget]
    unmapped: list[str] = []  # items the LLM couldn't map (TASK-5)


class GoalTargetOut(ProposalTarget):
    process: ReviewRef | None
    phoneme: ReviewRef | None
    pair_sets: list[PairSet]  # details of the pair sets named in `words`
    pairs_needing_picture: list[PairSet]
    flags: list[AgeNormFlag]  # recomputed from the child's current age on every read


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
    unmapped: list[str]
    target_ids: list[int]  # targets created on approval


class FromListsIn(BaseModel):
    picks: list[GoalPick] = Field(min_length=1)
    replaces_goal_id: int | None = None  # "regenerate": the old draft is archived


class ProposalEdit(BaseModel):
    targets: list[ProposalTarget] = Field(min_length=1)


def _check_level(ref: Reference, child: Child, level: Level) -> None:
    approach = ref.approaches.get(child.approach_id)
    if approach is not None and level not in supported_levels(approach):
        raise HTTPException(
            422,
            f"level {level!r} has no activity in approach {approach.id!r} "
            f"(supported: {', '.join(sorted(supported_levels(approach)))})",
        )


def _check_kind(ref: Reference, child: Child, kind: TargetKind) -> None:
    """SPEC 7/9: a target must be of a kind the child's approach practises."""
    approach = ref.approaches.get(child.approach_id)
    if approach is not None and kind not in approach.target_kinds:
        takers = sorted(a.id for a in ref.approaches.values() if kind in a.target_kinds)
        raise HTTPException(
            422,
            f"approach {approach.id!r} doesn't practise {kind!r} targets "
            f"(approaches that do: {', '.join(takers) or 'none'})",
        )


def check_proposal_target(ref: Reference, bank: WordBank, child: Child, t: ProposalTarget) -> None:
    try:
        pick = t.pick()
    except ValidationError as e:
        raise HTTPException(422, f"invalid target: {e.errors()[0]['msg']}") from None
    try:
        check_pick(ref, pick)
    except GoalError as e:
        raise HTTPException(422, str(e)) from None
    _check_kind(ref, child, t.kind)
    _check_level(ref, child, t.level)
    if not any(w.role == "target" for w in t.words):
        raise HTTPException(422, "each target needs at least one word to practise")
    for w in t.words:
        word = bank.get(w.word_id)
        if word is None:
            raise HTTPException(422, f"unknown word {w.word_id!r}")
        if not bank.is_picturable(word):
            raise HTTPException(422, f"word {w.word_id!r} has no picture yet")
        if w.role == "contrast" or w.pair_set_id is not None:
            pair = bank.pair(w.pair_set_id or "")
            if pair is None or w.word_id not in (pair.word_a, pair.word_b):
                raise HTTPException(422, f"unknown pair set {w.pair_set_id!r} for {w.word_id!r}")


def _proposal(goal: Goal) -> StoredProposal:
    return StoredProposal.model_validate(goal.proposal)


def goal_out(
    db: Session, ref: Reference, bank: WordBank, goal: Goal, child: Child, today: date
) -> GoalOut:
    assert goal.id is not None
    age = child_age(child, today)
    proposal = _proposal(goal)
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
            )
        )
    target_ids = db.exec(
        select(Target.id).where(Target.goal_id == goal.id).order_by(Target.id)  # type: ignore[arg-type]
    ).all()
    approach = ref.approaches.get(child.approach_id)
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
        else ReviewRef(id=child.approach_id, name=child.approach_id, review_status="unreviewed"),
        targets=targets,
        unpicturable_words=sorted(w.id for w in bank.unpicturable),
        unmapped=proposal.unmapped,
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
    unmapped: Sequence[str] = (),
    replaces: Goal | None = None,
) -> Goal:
    """Store a draft goal (the TASK-5 seam). `targets` must already be flag-free."""
    assert child.id is not None
    if replaces is not None:
        replaces.status = "archived"
        db.add(replaces)
    goal = Goal(
        child_id=child.id,
        source=source,
        input_text=input_text,
        proposal=StoredProposal(targets=list(targets), unmapped=list(unmapped)).model_dump(
            mode="json"
        ),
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
    replaces = None
    if body.replaces_goal_id is not None:
        replaces = db.get(Goal, body.replaces_goal_id)
        if replaces is None or replaces.child_id != child.id:
            raise HTTPException(404, "Not Found")
        if replaces.status != "draft":
            raise HTTPException(409, "only a draft can be replaced")
    for pick in body.picks:
        _check_kind(ref, child, pick.kind)
        _check_level(ref, child, pick.level)
    bank = build_bank(db, ref, child.household_id)
    try:
        draft = draft_goal_from_lists(
            bank, body.picks, child_age(child, now.date()), child.interests
        )
    except GoalError as e:
        raise HTTPException(422, str(e)) from None
    goal = save_draft(db, child, "lists", stored_targets(draft), now, replaces=replaces)
    return goal_out(db, ref, bank, goal, child, now.date())


@router.get("/goals/{goal_id}", operation_id="getGoal")
def get_goal(ctx: GoalDep, db: DbDep, ref: ReferenceDep, clock: ClockDep) -> GoalOut:
    bank = build_bank(db, ref, ctx.child.household_id)
    return goal_out(db, ref, bank, ctx.goal, ctx.child, clock.now().date())


def _require_draft(goal: Goal) -> None:
    if goal.status != "draft":
        raise HTTPException(409, f"goal is {goal.status}, not a draft")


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
    """Create a target (with its word list) per draft target; the goal becomes approved."""
    goal, child = ctx.goal, ctx.child
    _require_draft(goal)
    bank = build_bank(db, ref, child.household_id)
    proposal = _proposal(goal)
    if not proposal.targets:
        raise HTTPException(422, "the draft has no targets")
    for t in proposal.targets:
        check_proposal_target(ref, bank, child, t)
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
