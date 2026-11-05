"""Print the clinical reference data as Markdown tables for the SLP to mark up (SPEC.md 20).

Covers phoneme norms, phonological processes and approach defaults, each with its source and
review status. Sources are listed once at the end and referenced by number.
Usage: `make export-reference` (optionally `CONTENT_DIR=...`).
"""

import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import yaml

from app.config import REPO_ROOT
from app.reference import Reference, load_reference
from app.reference.models import Review, Substitution


def months(value: int | None) -> str:
    if value is None:
        return "none"
    return f"{value // 12};{value % 12} ({value} mo)"


def cell(text: object) -> str:
    return str(text).replace("|", "\\|").replace("\n", " ")


def review_cell(review: Review) -> str:
    parts = [review.status]
    if review.reviewer:
        parts.append(f"by {review.reviewer}")
    if review.date:
        parts.append(str(review.date))
    return ", ".join(parts)


class Sources:
    def __init__(self) -> None:
        self.items: list[str] = []

    def ref(self, source: str) -> str:
        if source not in self.items:
            self.items.append(source)
        return f"[{self.items.index(source) + 1}]"


def table(headers: list[str], rows: list[list[object]]) -> list[str]:
    out = ["| " + " | ".join(headers) + " |", "|" + "---|" * len(headers)]
    out += ["| " + " | ".join(cell(c) for c in row) + " |" for row in rows]
    return out


def render(ref: Reference, pending: list[dict] | None = None) -> str:
    pending = pending or []
    sources = Sources()
    lines = [
        "# Sound Sprouts reference data for SLP review",
        "",
        "Every row is `unreviewed` until checked. Mark changes in the Notes column; the app "
        "records the review status, reviewer role and date per entry.",
        "",
        "## Consonant norms",
        "",
    ]
    consonants = sorted(
        (p for p in ref.phonemes.values() if p.kind == "consonant"),
        key=lambda p: (p.mastery_age_months or 999, p.id),
    )
    lines += table(
        ["Sound", "IPA", "Place", "Manner", "Voiced", "Shriberg", "Mastery age", "Source", "Review",
         "Notes"],
        [
            [p.id, f"/{p.ipa}/", p.place, p.manner, "yes" if p.voiced else "no", p.shriberg,
             months(p.mastery_age_months), sources.ref(p.source), review_cell(p.review),
             p.review.note or ""]
            for p in consonants
        ],
    )  # fmt: skip
    vowels = [p for p in ref.phonemes.values() if p.kind == "vowel"]
    if vowels:
        listed = ", ".join(f"{p.id} /{p.ipa}/" for p in vowels)
        lines += ["", f"Vowels ({len(vowels)}): {listed}. No norms by design "
                  f"{sources.ref(vowels[0].source)}."]  # fmt: skip
    lines += ["", "## Phonological processes", ""]
    lines += table(
        ["Process", "Typically gone by", "Example", "Substitutions", "Source", "Review", "Notes"],
        [
            [
                pr.name,
                months(pr.elimination_age_months),
                "; ".join(f"{e.target} -> {e.produced}" for e in pr.examples),
                "; ".join(_substitution(s) for s in pr.substitutions) or "(syllable level)",
                sources.ref(pr.source),
                review_cell(pr.review),
                pr.review.note or "",
            ]
            for pr in sorted(ref.processes.values(), key=lambda pr: pr.elimination_age_months)
        ],
    )
    if pending:
        lines += [
            "",
            "Not in the app yet, because no elimination age could be cited (please give an age "
            "and source, or say the pattern is atypical at any age): "
            + "; ".join(f"{e['name']} (e.g. {_examples(e)})" for e in pending)
            + ".",
        ]
    lines += ["", "## Treatment approaches and defaults", ""]
    lines += table(
        ["Approach", "Activities", "Session", "Target kinds", "Scheduler", "Defaults", "Source",
         "Review", "Notes"],
        [
            [a.name, ", ".join(a.activities), " -> ".join(a.session_template),
             ", ".join(a.target_kinds), a.scheduler.id,
             ", ".join(f"{k}={v}" for k, v in a.scheduler.config.items()),
             sources.ref(a.source), review_cell(a.review), a.review.note or ""]
            for a in ref.approaches.values()
        ],
    )  # fmt: skip
    lines += ["", "## Sources", ""]
    lines += [f"{i}. {s}" for i, s in enumerate(sources.items, start=1)]
    return "\n".join(lines) + "\n"


def _substitution(s: Substitution) -> str:
    text = f"{s.from_} -> {s.to or 'deleted'}"
    qualifiers = list(s.positions or [])
    if s.in_cluster is not None:
        qualifiers.append("in clusters" if s.in_cluster else "singletons")
    return f"{text} ({', '.join(qualifiers)})" if qualifiers else text


def _examples(entry: dict) -> str:
    return ", ".join(f"{e['target']} -> {e['produced']}" for e in entry.get("examples", []))


def main() -> None:
    content_dir = Path(os.environ.get("CONTENT_DIR") or REPO_ROOT / "content")
    pending_file = content_dir / "pending" / "processes_unsourced.yaml"
    pending = (
        yaml.safe_load(pending_file.read_text(encoding="utf-8")) if pending_file.is_file() else []
    )
    sys.stdout.write(render(load_reference(content_dir), pending or []))


if __name__ == "__main__":
    main()
