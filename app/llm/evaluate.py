"""The LLM eval harness (SPEC 16 "Eval"): sample SLP goal texts, confusion entries and household
words with expected ids, run through the real tasks, scored as precision and recall per model.

Layout (under `evals/`):

- `cases/goals.yaml`: SLP goal texts (invented, already redacted) with the expected targets as
  keys (`sound:s`, `sound_position:k:initial`, `pattern:fronting`, with `+cluster` or
  `+singleton` when the goal limits it, e.g. `sound:s+cluster`), optional expected levels per
  key, and how many items should come back unmapped.
- `cases/confusion.yaml`: sets of confusion entries (meant word, how it sounded) with the
  expected process ids per entry. The meant word's IPA comes from the word bank, or from the
  case's `meant_ipa`.
- `cases/transcription.yaml`: household words a dictionary would lack, with the expected
  syllables of phoneme ids (SPEC 5.4). A reply is right only when every syllable matches.
- `cases/intelligibility.yaml`: probe ratings (missed words with what listeners heard, the
  child's most practised words, the confusion log's patterns) with the expected target keys,
  keyed like the goal cases (SPEC 8 source 4, 13).
- `recordings/<name>/<task>/<case id>.json`: recorded replies (`{"model", "replies": [...]}`),
  in call order, retries included. Replay mode plays them back with no network; `--record` on a
  live run writes them.

Scoring is micro-averaged: goals and intelligibility over (case, target key), confusion over
(case, entry, process id), transcription over cases (a wrong transcription is one false positive
and one miss).
A case that errors counts every expected item as missed.
"""

import json
from collections.abc import Callable, Iterable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import yaml
from pydantic import BaseModel, Field

from app.config import Settings
from app.llm.client import LLMClient, LLMError, ReplayCompletion, reply_text
from app.llm.tasks import (
    CommonWord,
    ConfusionInput,
    IntelligibilityInput,
    MissedWord,
    label_confusions,
    propose_from_intelligibility,
    propose_goals,
    transcribe_word,
)
from app.reference import Reference
from app.reference.models import Level

TASKS = ("goals", "confusion", "transcription", "intelligibility")


class GoalCase(BaseModel):
    id: str
    age_months: int
    text: str
    targets: list[str]  # expected target keys
    unmapped: int = 0  # how many items should come back unmapped
    levels: dict[str, Level] = {}  # expected level per target key (default: not scored)


class ConfusionEntryCase(BaseModel):
    meant: str
    heard: str
    meant_ipa: list[list[str]] | None = None  # when the word isn't in the bank
    processes: list[str]


class ConfusionCase(BaseModel):
    id: str
    age_months: int
    entries: list[ConfusionEntryCase] = Field(min_length=1)


class TranscriptionCase(BaseModel):
    id: str
    word: str
    ipa: list[list[str]] = Field(min_length=1)


class MissedWordCase(BaseModel):
    word: str
    ipa: list[list[str]] | None = None  # when the word isn't in the bank
    missed: int
    rated: int
    heard: list[str] = []


class CommonWordCase(BaseModel):
    word: str  # a bank word
    attempts: int


class IntelligibilityCase(BaseModel):
    id: str
    age_months: int
    words_understood: int
    words_total: int
    missed: list[MissedWordCase]
    common_words: list[CommonWordCase] = []
    confusion: list[str] = []  # process ids, most mix-ups first
    targets: list[str]  # expected target keys, as in goals.yaml


def target_key(t: Any) -> str:
    if t.kind == "pattern":
        key = f"pattern:{t.process_id}"
    elif t.kind == "sound":
        key = f"sound:{t.phoneme_id}"
    else:
        key = f"sound_position:{t.phoneme_id}:{t.position}"
    if t.in_cluster is not None:
        key += "+cluster" if t.in_cluster else "+singleton"
    return key


@dataclass
class Score:
    tp: int = 0
    fp: int = 0
    fn: int = 0
    errors: int = 0
    cases: int = 0
    unmapped_expected: int = 0
    unmapped_found: int = 0  # capped at the expected count per case
    unmapped_extra: int = 0  # unmapped items beyond the expected count (mappable goals dumped?)
    levels_checked: int = 0  # matched targets with an expected level
    levels_right: int = 0
    notes: list[str] = field(default_factory=list)

    @property
    def precision(self) -> float | None:
        return self.tp / (self.tp + self.fp) if self.tp + self.fp else None

    @property
    def recall(self) -> float | None:
        return self.tp / (self.tp + self.fn) if self.tp + self.fn else None

    def add(self, case_id: str, expected: Iterable[str], got: Iterable[str]) -> None:
        exp, out = set(expected), set(got)
        self.tp += len(exp & out)
        self.fp += len(out - exp)
        self.fn += len(exp - out)
        if exp != out:
            missed = ", ".join(sorted(exp - out)) or "-"
            extra = ", ".join(sorted(out - exp)) or "-"
            self.notes.append(f"{case_id}: missed {missed}; extra {extra}")


def load_cases(cases_dir: Path) -> tuple[list[GoalCase], list[ConfusionCase]]:
    goals = yaml.safe_load((cases_dir / "goals.yaml").read_text())
    confusion = yaml.safe_load((cases_dir / "confusion.yaml").read_text())
    return (
        [GoalCase.model_validate(c) for c in goals],
        [ConfusionCase.model_validate(c) for c in confusion],
    )


def load_transcription_cases(cases_dir: Path) -> list[TranscriptionCase]:
    data = yaml.safe_load((cases_dir / "transcription.yaml").read_text())
    return [TranscriptionCase.model_validate(c) for c in data]


def load_intelligibility_cases(cases_dir: Path) -> list[IntelligibilityCase]:
    data = yaml.safe_load((cases_dir / "intelligibility.yaml").read_text())
    return [IntelligibilityCase.model_validate(c) for c in data]


def _bank_ipa(ref: Reference, word: str) -> list[list[str]] | None:
    found = next((w for w in ref.words.values() if w.word == word), None)
    return [list(s) for s in found.ipa] if found else None


def intelligibility_input(ref: Reference, case: IntelligibilityCase) -> IntelligibilityInput:
    """The task input a case stands for, IPA from the word bank unless the case gives it."""
    return IntelligibilityInput(
        age_months=case.age_months,
        words_understood=case.words_understood,
        words_total=case.words_total,
        missed=[
            MissedWord(
                word=m.word,
                ipa=m.ipa or _bank_ipa(ref, m.word),
                missed=m.missed,
                rated=m.rated,
                heard=m.heard,
            )
            for m in case.missed
        ],
        common_words=[
            CommonWord(word=c.word, ipa=_bank_ipa(ref, c.word) or [], attempts=c.attempts)
            for c in case.common_words
        ],
        confusion_process_ids=case.confusion,
    )


def check_cases(
    ref: Reference,
    goals: list[GoalCase],
    confusion: list[ConfusionCase],
    transcription: Iterable[TranscriptionCase] = (),
    intelligibility: Iterable[IntelligibilityCase] = (),
) -> None:
    """Expected ids must exist in the reference data, so a typo can't skew the scores."""
    from app.engine.transcription import check_transcription

    problems = []
    words = {w.word for w in ref.words.values()}
    for c in intelligibility:
        problems += _key_problems(ref, f"intelligibility {c.id}", c.targets)
        for m in c.missed:
            if m.ipa is None and m.word not in words:
                problems.append(f"intelligibility {c.id}: {m.word!r} not in the bank, give ipa")
        problems += [
            f"intelligibility {c.id}: common word {w.word!r} not in the bank"
            for w in c.common_words
            if w.word not in words
        ]
        problems += [
            f"intelligibility {c.id}: unknown process {p!r}"
            for p in c.confusion
            if p not in ref.processes
        ]
    for t in transcription:
        said = check_transcription(ref, t.ipa)
        if said is not None:
            problems.append(f"transcription {t.id}: {said.text}")
    for g in goals:
        for key in [*g.targets, *(k for k in g.levels if k not in g.targets)]:
            if key not in g.targets:
                problems.append(f"goals {g.id}: level given for {key!r}, not an expected target")
                continue
            problems += _key_problems(ref, f"goals {g.id}", [key])
    for c in confusion:
        for e in c.entries:
            if e.meant_ipa is None and e.meant not in words:
                problems.append(f"confusion {c.id}: {e.meant!r} not in the bank, give meant_ipa")
            problems += [
                f"confusion {c.id}: unknown process {p!r}"
                for p in e.processes
                if p not in ref.processes
            ]
    if problems:
        raise ValueError("bad eval cases:\n" + "\n".join(problems))


def _key_problems(ref: Reference, where: str, keys: Iterable[str]) -> list[str]:
    problems = []
    for key in keys:
        base, _, cluster = key.partition("+")
        if cluster not in ("", "cluster", "singleton"):
            problems.append(f"{where}: {key!r} suffix must be +cluster or +singleton")
        kind, ident, *rest = base.split(":")
        known = ref.processes if kind == "pattern" else ref.phonemes
        if kind not in ("pattern", "sound", "sound_position") or ident not in known:
            problems.append(f"{where}: unknown target {key!r}")
        if (kind == "sound_position") != bool(rest):
            problems.append(f"{where}: {key!r} position mismatch")
    return problems


def _meant_ipa(ref: Reference, e: ConfusionEntryCase) -> list[list[str]]:
    if e.meant_ipa is not None:
        return e.meant_ipa
    word = next(w for w in ref.words.values() if w.word == e.meant)
    return [list(s) for s in word.ipa]


ClientFor = Callable[[str, str], tuple[LLMClient, Callable[[], list[str]]]]


def replay_clients(recordings: Path) -> ClientFor:
    """A client per (task, case) that replays `recordings/<task>/<case>.json`."""

    def make(task: str, case_id: str) -> tuple[LLMClient, Callable[[], list[str]]]:
        path = recordings / task / f"{case_id}.json"
        replies = json.loads(path.read_text())["replies"] if path.is_file() else []
        settings = Settings(_env_file=None, llm_model=f"replay/{recordings.name}")  # type: ignore[call-arg]
        return LLMClient(settings, ReplayCompletion(replies)), list

    return make


def live_clients(model: str, record_dir: Path | None, base: Settings) -> ClientFor:
    """A client on `model` (both tasks; per-task overrides ignored). With `record_dir`, each
    case's replies are written to `record_dir/<task>/<case>.json`."""
    settings = base.model_copy(
        update={
            "llm_model": model,
            "llm_model_goals": None,
            "llm_model_analysis": None,
            "llm_model_transcription": None,
            "llm_model_intelligibility": None,
        }
    )

    def make(task: str, case_id: str) -> tuple[LLMClient, Callable[[], list[str]]]:
        from app.llm.client import litellm_completion

        completion = litellm_completion()
        replies: list[str] = []

        def recording(**kwargs: Any) -> Any:
            response = completion(**kwargs)
            replies.append(reply_text(response))
            return response

        def save() -> list[str]:
            if record_dir is not None:
                path = record_dir / task / f"{case_id}.json"
                path.parent.mkdir(parents=True, exist_ok=True)
                payload = {"model": model, "replies": replies}
                path.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n")
            return replies

        return LLMClient(settings, recording), save

    return make


def run_eval(
    ref: Reference,
    goals: list[GoalCase],
    confusion: list[ConfusionCase],
    client_for: ClientFor,
    transcription: Iterable[TranscriptionCase] = (),
    intelligibility: Iterable[IntelligibilityCase] = (),
) -> dict[str, Score]:
    scores = {task: Score() for task in TASKS}
    for g in goals:
        s = scores["goals"]
        s.cases += 1
        s.unmapped_expected += g.unmapped
        client, done = client_for("goals", g.id)
        try:
            proposal = propose_goals(client, ref, g.text, g.age_months)
        except (LLMError, AssertionError) as e:
            s.errors += 1
            s.add(g.id, g.targets, [])
            s.notes.append(f"{g.id}: error {type(e).__name__}: {e}")
            continue
        finally:
            done()
        got = {target_key(t): t for t in proposal.targets}
        s.add(g.id, g.targets, got)
        s.unmapped_found += min(len(proposal.unmapped), g.unmapped)
        s.unmapped_extra += max(0, len(proposal.unmapped) - g.unmapped)
        for key, level in g.levels.items():
            if key in got:
                s.levels_checked += 1
                if got[key].level == level:
                    s.levels_right += 1
                else:
                    s.notes.append(f"{g.id}: {key} level {got[key].level}, expected {level}")
    for c in confusion:
        s = scores["confusion"]
        s.cases += 1
        expected = {f"{i}:{p}" for i, e in enumerate(c.entries) for p in e.processes}
        entries = [
            ConfusionInput(meant=e.meant, meant_ipa=_meant_ipa(ref, e), heard=e.heard)
            for e in c.entries
        ]
        client, done = client_for("confusion", c.id)
        try:
            labels = label_confusions(client, ref, entries, c.age_months)
        except (LLMError, AssertionError) as e:
            s.errors += 1
            s.add(c.id, expected, [])
            s.notes.append(f"{c.id}: error {type(e).__name__}: {e}")
            continue
        finally:
            done()
        got = {f"{lab.entry}:{p}" for lab in labels.entries for p in lab.process_ids}
        s.add(c.id, expected, got)
    for t in transcription:
        s = scores["transcription"]
        s.cases += 1
        want = _syllables(t.ipa)
        client, done = client_for("transcription", t.id)
        try:
            reply = transcribe_word(client, ref, t.word)
        except (LLMError, AssertionError) as e:
            s.errors += 1
            s.add(t.id, [want], [])
            s.notes.append(f"{t.id}: error {type(e).__name__}: {e}")
            continue
        finally:
            done()
        s.add(t.id, [want], [_syllables(reply.syllables)])
    for c in intelligibility:
        s = scores["intelligibility"]
        s.cases += 1
        client, done = client_for("intelligibility", c.id)
        try:
            proposal = propose_from_intelligibility(client, ref, intelligibility_input(ref, c))
        except (LLMError, AssertionError) as e:
            s.errors += 1
            s.add(c.id, c.targets, [])
            s.notes.append(f"{c.id}: error {type(e).__name__}: {e}")
            continue
        finally:
            done()
        s.add(c.id, c.targets, {target_key(t) for t in proposal.targets})
    return scores


def _syllables(ipa: Iterable[Iterable[str]]) -> str:
    return " . ".join(" ".join(s) for s in ipa)


def _pct(value: float | None) -> str:
    return "n/a" if value is None else f"{value:.2f}"


def report(results: dict[str, dict[str, Score]]) -> str:
    """Markdown: one row per model and task, then the misses."""
    lines = [
        "| model | task | cases | precision | recall | tp | fp | fn | errors | levels right "
        "| unmapped found/expected | unmapped extra |",
        "|---|---|---|---|---|---|---|---|---|---|---|---|",
    ]
    for model, scores in results.items():
        for task, s in scores.items():
            goals = task == "goals"
            levels = f"{s.levels_right}/{s.levels_checked}" if goals else "-"
            unmapped = f"{s.unmapped_found}/{s.unmapped_expected}" if goals else "-"
            extra = str(s.unmapped_extra) if goals else "-"
            lines.append(
                f"| {model} | {task} | {s.cases} | {_pct(s.precision)} | {_pct(s.recall)} "
                f"| {s.tp} | {s.fp} | {s.fn} | {s.errors} | {levels} | {unmapped} | {extra} |"
            )
    for model, scores in results.items():
        notes = [f"- {task} {n}" for task, s in scores.items() for n in s.notes]
        if notes:
            lines += ["", f"Misses for {model}:", *notes]
    return "\n".join(lines)
