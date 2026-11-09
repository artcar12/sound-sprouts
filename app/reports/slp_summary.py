"""The SLP summary PDF (SPEC 14, TASK-18): what a parent hands the child's speech-language
pathologist, for a date range, in one click.

`slp_summary` assembles everything the page prints from the same `child_progress` call the
progress screen uses (always weekly), plus the confusion log highlights recounted for the
range and the `mention_to_slp` notes stored in it. `render_html` fills the Jinja2 template in
`templates/` with inline SVG charts from `app.reports.charts`; `render_pdf` turns that HTML
into a PDF with WeasyPrint.

Decisions (SPEC 14):
- **Clinical labels** whatever the household's term set: the reader is an SLP. Process names,
  phoneme symbols between slashes and level names come from the reference data and the
  clinical wording here; the server has no term-set text and needs none.
- **No name, no date of birth**: the child is shown by age (years and months). A footer line
  says so; the parent writes the name on by hand.
- **Free text goes through the household redactor**: the mention notes' text, the words they
  name and the confusion words printed are passed through the child's redactor, and a word it
  changes is left out. Probe item words and rater transcriptions are never printed (the
  progress series does not carry them); a rater relation the redactor changes prints as
  "listener".

Household access is the caller's check (load the child through `ChildDep`).
"""

from collections.abc import Callable, Sequence
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path

from jinja2 import Environment, FileSystemLoader, select_autoescape
from markupsafe import Markup
from sqlmodel import Session, col, select

from app.api.confusion import EntryLabelOut, counted, latest_analysis, stored_result
from app.engine.confusion import inconsistent_words
from app.engine.inputs import age_in_months
from app.models import Child, ConfusionEntry, Suggestion
from app.reference import Reference
from app.reports.charts import (
    FOLD_AFTER,
    OTHER_COLOR,
    UNTAGGED_COLOR,
    BarSegment,
    LineSeries,
    fold_top,
    line_chart,
    series_color,
    stacked_bars,
)
from app.reports.progress import (
    ChildProgress,
    ProgressRange,
    TargetSeries,
    child_progress,
    time_zone,
)

NOT_A_CLINICAL_ASSESSMENT = (
    "Scores in this summary were given by a parent during home practice. Parent scoring at "
    "home is not a clinical assessment."
)
NAME_LEFT_OFF = (
    "The child's name and date of birth are left off this summary on purpose. "
    "Write the name here if you need it: ____________________"
)
TOP_ERROR_TYPES = FOLD_AFTER  # SPEC 14: the five most frequent, the rest folded into one
TOP_PATTERNS = 5

LEVELS = ("isolation", "syllable", "word", "phrase", "sentence")
LEVEL_NAMES = {
    "isolation": "Isolation",
    "syllable": "Syllable",
    "word": "Word",
    "phrase": "Phrase",
    "sentence": "Sentence",
}
STATUS_NAMES = {"active": "Active", "mastered": "Mastered", "archived": "Archived"}
REASON_NAMES = {
    "manual": "changed by the parent",
    "approach_change": "treatment approach changed",
    "scheduler": "app suggestion, approved by the parent",
}
WHERE = {"initial": "initial position", "medial": "medial position", "final": "final position"}
PROBE_KINDS = {"naming": "Picture naming", "free_speech": "Free talk"}
SUGGESTION_STATUS = {
    "open": "not yet read",
    "approved": "noted by the parent",
    "dismissed": "dismissed by the parent",
    "stale": "replaced by a newer note",
}

TEMPLATES = Path(__file__).parent / "templates"


# --- labels -------------------------------------------------------------------------------------


def phoneme_symbol(ref: Reference, phoneme_id: str | None) -> str:
    if phoneme_id is None:
        return "?"
    p = ref.phonemes.get(phoneme_id)
    return f"/{p.ipa if p else phoneme_id}/"


def process_name(ref: Reference, process_id: str) -> str:
    p = ref.processes.get(process_id)
    return p.name if p else process_id


def error_type_name(ref: Reference, error_id: str) -> str:
    if error_id == "distortion":
        return "Distortion"
    if error_id == "other":
        return "Other error"
    return process_name(ref, error_id)


def target_name(ref: Reference, t: TargetSeries) -> str:
    """Clinical: the process name, or the sound with its position and cluster limit."""
    if t.kind == "pattern":
        return process_name(ref, t.process_id or "?")
    where = WHERE[t.position] if t.kind == "sound_position" and t.position else "all positions"
    cluster = {True: ", in clusters", False: ", singletons only", None: ""}[t.in_cluster]
    return f"{phoneme_symbol(ref, t.phoneme_id)} {where}{cluster}"


def substitution_text(ref: Reference, from_id: str, to_id: str | None) -> str:
    if to_id is None:
        return f"{phoneme_symbol(ref, from_id)} omitted"
    return f"{phoneme_symbol(ref, from_id)} → {phoneme_symbol(ref, to_id)}"


def age_text(months: int) -> str:
    years, rest = divmod(months, 12)
    y = f"{years} year" + ("" if years == 1 else "s")
    m = f"{rest} month" + ("" if rest == 1 else "s")
    return f"{y} {m} ({months} months)"


def day_text(d: date, *, year: bool = False) -> str:
    return f"{d:%b} {d.day}" + (f", {d.year}" if year else "")


def _one_decimal_text(d: Decimal) -> str:
    """Half up to one decimal, a trailing .0 dropped (62.5%, 75%), as on the screen (SPEC 14)."""
    text = f"{d.quantize(Decimal('0.1'), rounding=ROUND_HALF_UP):.1f}"
    return (text[:-2] if text.endswith(".0") else text) + "%"


def percent_text(v: float | None) -> str:
    """A 0 to 100 percent with one decimal, half up from the float's shortest decimal form."""
    return "" if v is None else _one_decimal_text(Decimal(repr(v)))


def accuracy_text(accuracy: float) -> str:
    """A 0 to 1 accuracy as a percent, rounded like accuracyPercent in ProgressPage.tsx (SPEC 14).

    The shortest decimal form of the fraction is scaled by 100 exactly, so a tie such as 0.0625 is
    6.3% (not 6.2% from round half to even) and 0.5025 is 50.3% even though its float times 100 is
    50.249999...
    """
    return _one_decimal_text(Decimal(repr(accuracy)) * 100)


# --- what the template prints -------------------------------------------------------------------


@dataclass(frozen=True)
class Week:
    start: date  # the period's first day inside the range
    end: date  # its last day inside the range
    partial: bool  # the range starts or ends inside this week

    @property
    def short(self) -> str:
        return day_text(self.start)

    @property
    def label(self) -> str:
        if self.start == self.end:
            text = day_text(self.start)
        elif self.start.month == self.end.month:
            text = f"{day_text(self.start)} to {self.end.day}"
        else:
            text = f"{day_text(self.start)} to {day_text(self.end)}"
        return text + (" (part week)" if self.partial else "")


@dataclass(frozen=True)
class LevelChangeRow:
    week: str
    text: str


@dataclass(frozen=True)
class AccuracyRow:
    week: str
    level: str
    attempts: int
    correct: int
    close: int
    not_yet: int
    accuracy: str


@dataclass(frozen=True)
class TargetSummary:
    name: str
    level: str
    status: str
    changes: list[LevelChangeRow]
    rows: list[AccuracyRow]
    chart: Markup | None  # None: no scored practice in the range


@dataclass(frozen=True)
class ErrorRow:
    week: str
    missed: int
    untagged: int
    counts: list[int]  # per `ErrorSummary.columns`


@dataclass(frozen=True)
class ErrorSummary:
    columns: list[str]  # the top types, then "Other types" when any were folded
    rows: list[ErrorRow]
    totals: list[tuple[str, int]]  # every type in the range, most frequent first
    chart: Markup | None


@dataclass(frozen=True)
class ProbeRow:
    date: str
    kind: str
    understood: int
    total: int
    percent: str
    raters: str


@dataclass(frozen=True)
class IntelligibilitySummary:
    rows: list[ProbeRow]
    raters: list[tuple[str, int]]  # relation as first typed, ratings
    chart: Markup | None


@dataclass(frozen=True)
class PatternRow:
    name: str
    entries: int
    instances: int
    examples: str


@dataclass(frozen=True)
class SubstitutionRow:
    text: str
    entries: int
    instances: int


@dataclass(frozen=True)
class InconsistentRow:
    meant: str
    heard: list[str]


@dataclass(frozen=True)
class ConfusionSummary:
    entries: int  # logged in the range
    analysed: int  # of those, labelled by the newest analysis
    analysed_on: date | None  # when the newest analysis ran, None before any
    patterns: list[PatternRow]
    substitutions: list[SubstitutionRow]
    inconsistent: list[InconsistentRow]
    min_heard_forms: int


@dataclass(frozen=True)
class MentionNote:
    date: str
    text: str
    words: list[str]
    status: str


@dataclass(frozen=True)
class SlpSummary:
    start: date
    end: date
    generated: date
    age: str
    weeks: list[Week]
    close_weight: float
    targets: list[TargetSummary]
    errors: ErrorSummary
    sessions: int
    scored_attempts: int
    intelligibility: IntelligibilitySummary
    confusion: ConfusionSummary
    mentions: list[MentionNote]
    disclaimer: str = NOT_A_CLINICAL_ASSESSMENT
    name_note: str = NAME_LEFT_OFF

    @property
    def range_text(self) -> str:
        return f"{day_text(self.start, year=True)} to {day_text(self.end, year=True)}"

    @property
    def partial_weeks(self) -> bool:
        return any(w.partial for w in self.weeks)


# --- assembly ------------------------------------------------------------------------------------


def weeks_of(progress: ChildProgress) -> list[Week]:
    out = []
    for p in progress.periods:
        start, end = max(p, progress.start), min(p + timedelta(days=6), progress.end)
        out.append(Week(start=start, end=end, partial=(start, end) != (p, p + timedelta(days=6))))
    return out


def _targets(ref: Reference, progress: ChildProgress, weeks: Sequence[Week]) -> list[TargetSummary]:
    index = {p: i for i, p in enumerate(progress.periods)}
    out = []
    for t in progress.targets:
        name = target_name(ref, t)
        changes = []
        for c in t.level_changes:
            text = f"{LEVEL_NAMES[c.from_level]} → {LEVEL_NAMES[c.to_level]}"
            if c.from_level == c.to_level:
                text = LEVEL_NAMES[c.to_level]
            if c.to_status and c.to_status != c.from_status:
                text += f", now {STATUS_NAMES[c.to_status].lower()}"
            changes.append(
                LevelChangeRow(
                    week=day_text(c.at.astimezone(time_zone(progress.tz)).date()),
                    text=f"{text} ({REASON_NAMES[c.reason]})",
                )
            )
        rows = [
            AccuracyRow(
                week=weeks[index[p.period]].label,
                level=LEVEL_NAMES[p.level],
                attempts=p.attempts,
                correct=p.correct,
                close=p.close,
                not_yet=p.not_yet,
                accuracy=accuracy_text(p.accuracy),
            )
            for p in t.points
        ]
        chart = None
        if t.points:
            levels = [lv for lv in LEVELS if any(p.level == lv for p in t.points)]
            series = []
            for i, lv in enumerate(levels):
                values: list[float | None] = [None] * len(weeks)
                for p in t.points:
                    if p.level == lv:
                        values[index[p.period]] = p.accuracy * 100
                series.append(
                    LineSeries(LEVEL_NAMES[lv], values, series_color(i), dashed=i % 2 == 1)
                )
            chart = Markup(
                line_chart(
                    f"Accuracy per week, {name}",
                    [w.short for w in weeks],
                    series,
                    markers=sorted({index[c.period] for c in t.level_changes if c.period in index}),
                )
            )
        out.append(
            TargetSummary(
                name=name,
                level=LEVEL_NAMES[t.level],
                status=STATUS_NAMES[t.status],
                changes=changes,
                rows=rows,
                chart=chart,
            )
        )
    return out


def _errors(ref: Reference, progress: ChildProgress, weeks: Sequence[Week]) -> ErrorSummary:
    types = progress.errors.error_types
    periods = progress.errors.periods
    kept, rest = fold_top(types, [p.counts for p in periods], TOP_ERROR_TYPES)
    columns = [error_type_name(ref, t) for t in kept]
    folded = any(rest)
    if folded:
        columns.append("Other types")
    rows = [
        ErrorRow(
            week=weeks[i].label,
            missed=p.missed,
            untagged=p.untagged,
            counts=[p.counts.get(t, 0) for t in kept] + ([rest[i]] if folded else []),
        )
        for i, p in enumerate(periods)
    ]
    totals = [(error_type_name(ref, t), sum(p.counts.get(t, 0) for p in periods)) for t in types]
    chart = None
    if any(p.missed for p in periods):
        segments = [
            BarSegment(
                error_type_name(ref, t), series_color(i), [p.counts.get(t, 0) for p in periods]
            )
            for i, t in enumerate(kept)
        ]
        if folded:
            segments.append(BarSegment("Other types", OTHER_COLOR, rest))
        segments.append(BarSegment("Not tagged", UNTAGGED_COLOR, [p.untagged for p in periods]))
        chart = Markup(
            stacked_bars("Error types on missed attempts", [w.short for w in weeks], segments)
        )
    return ErrorSummary(columns=columns, rows=rows, totals=totals, chart=chart)


def _relation(text: str, private: Callable[[str], bool]) -> str:
    text = text.strip()
    return "listener" if not text or private(text) else text


def _intelligibility(
    progress: ChildProgress, private: Callable[[str], bool]
) -> IntelligibilitySummary:
    zone = time_zone(progress.tz)
    seen: dict[str, str] = {}  # casefold -> as first typed
    counts: dict[str, int] = {}
    rows = []
    for pt in progress.intelligibility:
        names: list[str] = []
        for r in pt.ratings:
            shown = _relation(r.rater_relation, private)
            key = shown.casefold()
            seen.setdefault(key, shown)
            counts[key] = counts.get(key, 0) + 1
            if seen[key] not in names:
                names.append(seen[key])
        rows.append(
            ProbeRow(
                date=day_text(pt.recorded_at.astimezone(zone).date()),
                kind=PROBE_KINDS.get(pt.kind, pt.kind),
                understood=pt.words_understood,
                total=pt.words_total,
                percent=percent_text(pt.percent_understood),
                raters=", ".join(names),
            )
        )
    chart = None
    if rows:
        chart = Markup(
            line_chart(
                "Words understood per rated check",
                [r.date for r in rows],
                [
                    LineSeries(
                        "Percent understood",
                        [pt.percent_understood for pt in progress.intelligibility],
                        series_color(0),
                    )
                ],
            )
        )
    return IntelligibilitySummary(
        rows=rows, raters=[(seen[k], n) for k, n in counts.items()], chart=chart
    )


def _confusion(
    db: Session, ref: Reference, child: Child, rng: ProgressRange, private: Callable[[str], bool]
) -> ConfusionSummary:
    lo, hi = rng.utc_bounds
    entries = list(
        db.exec(
            select(ConfusionEntry).where(
                ConfusionEntry.child_id == child.id,
                col(ConfusionEntry.created_at) >= lo,
                col(ConfusionEntry.created_at) < hi,
            )
        )
    )
    in_range = {e.id for e in entries}
    row = latest_analysis(db, child.id or 0)
    labels: list[EntryLabelOut] = []
    if row is not None:
        labels = [lab for lab in stored_result(ref, row).labels if lab.entry_id in in_range]
    processes, substitutions = counted(ref, labels)
    patterns = [
        PatternRow(
            name=process_name(ref, p.process_id),
            entries=p.entries,
            instances=p.instances,
            examples=", ".join(
                substitution_text(ref, s.from_phoneme, s.to_phoneme) for s in p.substitutions[:3]
            ),
        )
        for p in processes
        if p.process_id in ref.processes
    ][:TOP_PATTERNS]
    subs = [
        SubstitutionRow(
            text=substitution_text(ref, s.from_phoneme, s.to_phoneme),
            entries=s.entries,
            instances=s.instances,
        )
        for s in substitutions[:TOP_PATTERNS]
    ]
    min_forms = ref.analysis.inconsistency_min_heard_forms
    # Like the analysis (12), an entry whose meant or heard the redactor changes is dropped
    # whole before heard forms are counted, so every printed row shows all the forms it counted.
    shown = [(e.meant, e.heard) for e in entries if not private(e.meant) and not private(e.heard)]
    inconsistent = [
        InconsistentRow(w.meant, list(w.heard_forms))
        for w in inconsistent_words(shown, min_forms)
        if not private(w.meant) and not any(private(h) for h in w.heard_forms)
    ]
    return ConfusionSummary(
        entries=len(entries),
        analysed=len(labels),
        analysed_on=row.created_at.astimezone(rng.tz).date() if row else None,
        patterns=patterns,
        substitutions=subs,
        inconsistent=inconsistent,
        min_heard_forms=min_forms,
    )


def _mentions(
    db: Session,
    child: Child,
    rng: ProgressRange,
    redact: Callable[[str], str],
    private: Callable[[str], bool],
) -> list[MentionNote]:
    lo, hi = rng.utc_bounds
    rows = db.exec(
        select(Suggestion)
        .where(
            Suggestion.child_id == child.id,
            Suggestion.kind == "mention_to_slp",
            col(Suggestion.created_at) >= lo,
            col(Suggestion.created_at) < hi,
        )
        .order_by(col(Suggestion.created_at), col(Suggestion.id))
    )
    return [
        MentionNote(
            date=day_text(r.created_at.astimezone(rng.tz).date()),
            text=redact(str(r.detail.get("text") or "")),
            words=[w for w in r.detail.get("words") or [] if not private(str(w))],
            status=SUGGESTION_STATUS[r.status],
        )
        for r in rows
    ]


def slp_summary(
    db: Session,
    ref: Reference,
    child: Child,
    rng: ProgressRange,
    *,
    today: date,
    redact: Callable[[str], str],
) -> SlpSummary:
    """Everything the SLP summary prints for `rng` (weekly). `redact` is the child's redactor
    (`child_redactor(...).redact(text).text`); a word it changes is private."""

    def private(text: str) -> bool:
        return redact(text) != text

    progress = child_progress(db, ref, child, rng)
    weeks = weeks_of(progress)
    return SlpSummary(
        start=rng.start,
        end=rng.end,
        generated=today,
        age=age_text(age_in_months(child.dob, today)),
        weeks=weeks,
        close_weight=progress.close_weight,
        targets=_targets(ref, progress, weeks),
        errors=_errors(ref, progress, weeks),
        sessions=sum(v.sessions for v in progress.volume),
        scored_attempts=sum(v.scored_attempts for v in progress.volume),
        intelligibility=_intelligibility(progress, private),
        confusion=_confusion(db, ref, child, rng, private),
        mentions=_mentions(db, child, rng, redact, private),
    )


# --- rendering -----------------------------------------------------------------------------------

_env = Environment(
    loader=FileSystemLoader(TEMPLATES),
    autoescape=select_autoescape(["html"]),
    trim_blocks=True,
    lstrip_blocks=True,
)


def render_html(summary: SlpSummary) -> str:
    return _env.get_template("slp_summary.html").render(s=summary, day_text=day_text)


class PdfUnavailable(RuntimeError):
    """WeasyPrint or the system libraries it loads (Pango) could not be loaded."""


def render_pdf(html: str) -> bytes:
    """HTML to PDF with WeasyPrint. Imported here so the app starts without Pango (only this
    route needs it); on the VM `deploy/install.sh` installs the system libraries. A missing
    WeasyPrint is an ImportError and a missing Pango an OSError when it loads; both raise
    `PdfUnavailable`, which the route answers as 503 `pdf_unavailable`."""
    try:
        from weasyprint import HTML
    except (ImportError, OSError) as e:
        raise PdfUnavailable(f"{type(e).__name__}: {e}") from e

    return HTML(string=html).write_pdf()


def generated_at(now: datetime, rng: ProgressRange) -> date:
    return now.astimezone(rng.tz).date()
