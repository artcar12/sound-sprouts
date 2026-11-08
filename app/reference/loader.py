"""Load and cross-check the reference YAML in content/ (SPEC.md section 5).

`load_reference(content_dir)` validates every file, then runs the cross-file checks, and raises
one `ReferenceDataError` listing every problem as `<file>: <entry>: <message>`. The app factory
calls it, so the app refuses to start on bad content.

Loaded files: phonemes.yaml, processes.yaml, approaches.yaml, carriers.yaml, age_defaults.yaml,
pairs.yaml, words/*.yaml (each file stem is its words' first category) and the optional
analysis.yaml (a mapping of confusion analysis settings). Anything else under
content/, such as content/pending/, is not loaded.
"""

from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from pathlib import Path
from types import MappingProxyType
from typing import Any

import yaml
from pydantic import BaseModel, ValidationError

from app.reference.models import (
    MANNERS,
    PLACES,
    AgeDefaultBand,
    AnalysisConfig,
    Approach,
    Carrier,
    PairSet,
    Phoneme,
    Process,
    Word,
)

FILES = {
    "phonemes": "phonemes.yaml",
    "processes": "processes.yaml",
    "approaches": "approaches.yaml",
    "carriers": "carriers.yaml",
    "age_defaults": "age_defaults.yaml",
    "pairs": "pairs.yaml",
}
WORDS_DIR = "words"
ANALYSIS_FILE = "analysis.yaml"  # optional: defaults when missing


class ReferenceDataError(Exception):
    """Invalid reference data. The message lists every problem found, one per line."""

    def __init__(self, problems: list[str]) -> None:
        self.problems = problems
        lines = "\n".join(f"  - {p}" for p in problems)
        super().__init__(f"Invalid reference data ({len(problems)} problem(s)):\n{lines}")


@dataclass(frozen=True)
class Reference:
    """All reference data, loaded once at startup. Immutable."""

    phonemes: Mapping[str, Phoneme]
    processes: Mapping[str, Process]
    approaches: Mapping[str, Approach]
    carriers: Mapping[str, Carrier]
    age_defaults: tuple[AgeDefaultBand, ...]
    words: Mapping[str, Word]
    pairs: Mapping[str, PairSet]
    analysis: AnalysisConfig = field(default_factory=AnalysisConfig)

    def is_class(self, name: str) -> bool:
        return name in PLACES or name in MANNERS

    def class_members(self, name: str) -> frozenset[str]:
        """Phoneme ids with this place or manner ("velar" -> k, g, ng)."""
        return frozenset(p.id for p in self.phonemes.values() if name in (p.place, p.manner))


@dataclass
class _Entry:
    file: str
    label: str
    model: Any


class _Loader:
    def __init__(self, content_dir: Path) -> None:
        self.root = content_dir
        self.problems: list[str] = []

    def rel(self, path: Path) -> str:
        return path.relative_to(self.root.parent).as_posix()

    def problem(self, file: str, label: str | None, message: str) -> None:
        self.problems.append(f"{file}: {label}: {message}" if label else f"{file}: {message}")

    def read_list(self, path: Path) -> list[Any] | None:
        file = self.rel(path)
        if not path.is_file():
            self.problem(file, None, "file is missing")
            return None
        try:
            data = yaml.safe_load(path.read_text(encoding="utf-8"))
        except yaml.YAMLError as exc:
            self.problem(file, None, f"invalid YAML: {exc}")
            return None
        if data is None:
            return []
        if not isinstance(data, list):
            self.problem(file, None, "top level must be a list of entries")
            return None
        return data

    def validate(
        self, path: Path, model: type[BaseModel], label_key: str | None = "id"
    ) -> list[_Entry]:
        file = self.rel(path)
        raw = self.read_list(path)
        if raw is None:
            return []
        entries: list[_Entry] = []
        for index, item in enumerate(raw):
            label = _label(item, index, label_key)
            try:
                entries.append(_Entry(file, label, model.model_validate(item)))
            except ValidationError as exc:
                for err in exc.errors():
                    loc = ".".join(str(part) for part in err["loc"])
                    where = f"{loc}: " if loc else ""
                    self.problem(file, label, f"{where}{err['msg']}")
        return entries

    def index(self, entries: Iterable[_Entry]) -> dict[str, Any]:
        out: dict[str, Any] = {}
        for entry in entries:
            if entry.model.id in out:
                self.problem(entry.file, entry.label, f"duplicate id {entry.model.id!r}")
                continue
            out[entry.model.id] = entry.model
        return out


def _label(item: Any, index: int, label_key: str | None) -> str:
    if label_key and isinstance(item, dict) and isinstance(item.get(label_key), str):
        return f"{label_key} {item[label_key]!r}"
    return f"entry {index + 1}"


def load_reference(content_dir: Path) -> Reference:
    content_dir = Path(content_dir).resolve()
    ld = _Loader(content_dir)

    phoneme_entries = ld.validate(content_dir / FILES["phonemes"], Phoneme)
    process_entries = ld.validate(content_dir / FILES["processes"], Process)
    approach_entries = ld.validate(content_dir / FILES["approaches"], Approach)
    carrier_entries = ld.validate(content_dir / FILES["carriers"], Carrier)
    band_entries = ld.validate(content_dir / FILES["age_defaults"], AgeDefaultBand, None)
    pair_entries = ld.validate(content_dir / FILES["pairs"], PairSet)

    word_entries: list[_Entry] = []
    word_files = sorted((content_dir / WORDS_DIR).glob("*.yaml"))
    if not word_files:
        ld.problem(ld.rel(content_dir / WORDS_DIR), None, "no word files (*.yaml)")
    for path in word_files:
        for entry in ld.validate(path, Word):
            word: Word = entry.model
            categories = (path.stem, *(c for c in word.categories if c != path.stem))
            entry.model = word.model_copy(update={"categories": categories})
            word_entries.append(entry)

    phonemes = ld.index(phoneme_entries)
    processes = ld.index(process_entries)
    approaches = ld.index(approach_entries)
    carriers = ld.index(carrier_entries)
    words = ld.index(word_entries)
    pairs = ld.index(pair_entries)

    ref = Reference(
        phonemes=MappingProxyType(phonemes),
        processes=MappingProxyType(processes),
        approaches=MappingProxyType(approaches),
        carriers=MappingProxyType(carriers),
        age_defaults=tuple(e.model for e in band_entries),
        words=MappingProxyType(words),
        pairs=MappingProxyType(pairs),
        analysis=_load_analysis(ld, content_dir / ANALYSIS_FILE),
    )

    _check_classes_dont_shadow_phonemes(ld, phoneme_entries)
    _check_words(ld, ref, word_entries)
    _check_carriers(ld, ref, carrier_entries)
    _check_processes(ld, ref, process_entries)
    _check_approaches(ld, approach_entries)
    _check_pairs(ld, ref, pair_entries)
    _check_age_bands(ld, band_entries, content_dir / FILES["age_defaults"])

    if ld.problems:
        raise ReferenceDataError(ld.problems)
    return ref


def _load_analysis(ld: _Loader, path: Path) -> AnalysisConfig:
    if not path.is_file():
        return AnalysisConfig()
    file = ld.rel(path)
    try:
        data = yaml.safe_load(path.read_text(encoding="utf-8"))
    except yaml.YAMLError as exc:
        ld.problem(file, None, f"invalid YAML: {exc}")
        return AnalysisConfig()
    try:
        return AnalysisConfig.model_validate(data or {})
    except ValidationError as exc:
        for err in exc.errors():
            loc = ".".join(str(part) for part in err["loc"])
            ld.problem(file, None, f"{loc + ': ' if loc else ''}{err['msg']}")
        return AnalysisConfig()


def _check_classes_dont_shadow_phonemes(ld: _Loader, entries: list[_Entry]) -> None:
    for e in entries:
        if e.model.id in PLACES or e.model.id in MANNERS:
            ld.problem(e.file, e.label, "phoneme id clashes with a place or manner class name")


def _unknown_phonemes(ref: Reference, ids: Iterable[str]) -> list[str]:
    return sorted({p for p in ids if p not in ref.phonemes})


def _check_words(ld: _Loader, ref: Reference, entries: list[_Entry]) -> None:
    vowels = {p.id for p in ref.phonemes.values() if p.kind == "vowel"}
    for e in entries:
        word: Word = e.model
        # content/ is seed content; household words live in the database.
        if word.source != "seed":
            ld.problem(e.file, e.label, f"source must be 'seed' in content/ (got {word.source!r})")
        if missing := _unknown_phonemes(ref, word.phonemes):
            ld.problem(e.file, e.label, f"unknown phoneme id(s) in ipa: {', '.join(missing)}")
            continue
        # Pair derivation and position detection rely on one vowel nucleus per syllable.
        for i, syllable in enumerate(word.ipa, start=1):
            nuclei = sum(p in vowels for p in syllable)
            if nuclei != 1:
                ld.problem(
                    e.file,
                    e.label,
                    f"syllable {i} {list(syllable)} has {nuclei} vowels (needs exactly one)",
                )


def _check_carriers(ld: _Loader, ref: Reference, entries: list[_Entry]) -> None:
    for e in entries:
        if missing := _unknown_phonemes(ref, e.model.phonemes):
            ld.problem(e.file, e.label, f"unknown phoneme id(s) in ipa: {', '.join(missing)}")


def _check_processes(ld: _Loader, ref: Reference, entries: list[_Entry]) -> None:
    for e in entries:
        for i, sub in enumerate(e.model.substitutions, start=1):
            where = f"substitution {i}"
            if sub.from_ not in ref.phonemes and not ref.is_class(sub.from_):
                ld.problem(
                    e.file,
                    e.label,
                    f"{where}: from {sub.from_!r} is not a phoneme id or a place/manner class",
                )
            elif ref.is_class(sub.from_) and not ref.class_members(sub.from_):
                ld.problem(e.file, e.label, f"{where}: class {sub.from_!r} has no phonemes")
            if sub.to is not None and sub.to not in ref.phonemes:
                ld.problem(e.file, e.label, f"{where}: to {sub.to!r} is not a phoneme id")


def _check_approaches(ld: _Loader, entries: list[_Entry]) -> None:
    # The scheduler registry is the authority on scheduler ids and their Config (SPEC 5.3, 11).
    # Imported here: the engine imports this package, so a module-level import would be circular.
    from app.engine.schedulers import get_scheduler, scheduler_ids

    # Whether each activity id has a round builder is the engine's startup check
    # (app.engine.activities.check_activity_ids, run by the app factory).
    for e in entries:
        approach: Approach = e.model
        for activity in approach.session_template:
            if activity not in approach.activities:
                ld.problem(
                    e.file,
                    e.label,
                    f"session_template uses {activity!r}, which is not in this approach's "
                    "activities",
                )
        sched = approach.scheduler
        scheduler = get_scheduler(sched.id)
        if scheduler is None:
            names = ", ".join(scheduler_ids())
            ld.problem(e.file, e.label, f"unknown scheduler id {sched.id!r} (known: {names})")
            continue
        try:
            scheduler.Config.model_validate(sched.config)
        except ValidationError as exc:
            for err in exc.errors():
                loc = ".".join(str(part) for part in err["loc"]) or "config"
                ld.problem(e.file, e.label, f"scheduler {sched.id!r} config: {loc}: {err['msg']}")


def _check_pairs(ld: _Loader, ref: Reference, entries: list[_Entry]) -> None:
    for e in entries:
        pair: PairSet = e.model
        for side in ("word_a", "word_b"):
            word_id = getattr(pair, side)
            # pairs.yaml is global seed content: it may only name seed words, never a
            # household word ("hw:<id>"), which belongs to one household's database rows.
            if word_id not in ref.words:
                ld.problem(e.file, e.label, f"{side} {word_id!r} is not a seed word id")
        contrast_ids = [pair.contrast.from_] + ([pair.contrast.to] if pair.contrast.to else [])
        if missing := _unknown_phonemes(ref, contrast_ids):
            ld.problem(e.file, e.label, f"unknown phoneme id(s) in contrast: {', '.join(missing)}")
        if pair.process_id is not None and pair.process_id not in ref.processes:
            ld.problem(e.file, e.label, f"process_id {pair.process_id!r} is not a process id")


def _check_age_bands(ld: _Loader, entries: list[_Entry], path: Path) -> None:
    file = ld.rel(path)
    if not entries:
        # Skip when the file already failed to read or validate; otherwise it is empty.
        if not any(p.startswith(f"{file}:") for p in ld.problems):
            ld.problem(file, None, "needs at least one age band")
        return
    if entries[-1].model.max_age_months is not None:
        ld.problem(file, entries[-1].label, "last band must have max_age_months: null")
    previous: int | None = None
    for e in entries[:-1]:
        bound = e.model.max_age_months
        if bound is None:
            ld.problem(file, e.label, "only the last band may have max_age_months: null")
        elif previous is not None and bound <= previous:
            ld.problem(
                file, e.label, f"max_age_months {bound} must be greater than the band before"
            )
        previous = bound if bound is not None else previous
