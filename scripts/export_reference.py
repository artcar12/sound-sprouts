"""Print the clinical reference data as Markdown tables for the SLP to mark up (SPEC.md 20).

Each name shows in both forms: the clinical name and the plain name parents see by default
(SPEC 5). Covers phoneme norms, phonological processes and approach defaults, each with its
source and review status. Sources are listed once at the end and referenced by number.
Usage: `make export-reference` (optionally `CONTENT_DIR=...`).
"""

import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.config import REPO_ROOT
from app.reference import Reference, load_reference
from app.reference.models import Process, Review, Substitution


def months(value: int | None, blank: str = "none") -> str:
    if value is None:
        return blank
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


def render(ref: Reference) -> str:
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
        ["Sound", "IPA", "Plain name", "Place", "Manner", "Voiced", "Shriberg", "Mastery age",
         "Source", "Review", "Notes"],
        [
            [p.id, p.display_name, p.display_plain_name, p.place, p.manner,
             "yes" if p.voiced else "no", p.shriberg,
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
        [
            "Process",
            "Plain name",
            "What you hear",
            "Typically gone by",
            "Example",
            "Substitutions",
            "Source",
            "Review",
            "Notes",
        ],
        [
            [
                pr.name,
                pr.plain_name,
                pr.plain_heard,
                months(pr.elimination_age_months, blank=""),
                "; ".join(f"{e.target} -> {e.produced}" for e in pr.examples),
                "; ".join(_substitution(s) for s in pr.substitutions) or "(none listed; see notes)",
                sources.ref(pr.source),
                review_cell(pr.review),
                pr.review.note or "",
            ]
            for pr in sorted(ref.processes.values(), key=_age_order)
        ],
    )
    lines += ["", "## Treatment approaches and defaults", ""]
    lines += table(
        ["Approach", "Plain name", "Activities", "Session", "Target kinds", "Scheduler",
         "Defaults", "Source", "Review", "Notes"],
        [
            [a.name, a.plain_name, ", ".join(a.activities), " -> ".join(a.session_template),
             ", ".join(a.target_kinds), a.scheduler.id,
             ", ".join(f"{k}={v}" for k, v in a.scheduler.config.items()),
             sources.ref(a.source), review_cell(a.review), a.review.note or ""]
            for a in ref.approaches.values()
        ],
    )  # fmt: skip
    lines += ["", "## Sources", ""]
    lines += [f"{i}. {s}" for i, s in enumerate(sources.items, start=1)]
    return "\n".join(lines) + "\n"


def _age_order(pr: Process) -> tuple[bool, int, str]:
    # Sourced ages first, youngest first; null ages last for the SLP to fill in.
    age = pr.elimination_age_months
    return (age is None, age or 0, pr.id)


def _substitution(s: Substitution) -> str:
    text = f"{s.from_} -> {s.to or 'deleted'}"
    qualifiers = list(s.positions or [])
    if s.in_cluster is not None:
        qualifiers.append("in clusters" if s.in_cluster else "singletons")
    return f"{text} ({', '.join(qualifiers)})" if qualifiers else text


def main() -> None:
    content_dir = Path(os.environ.get("CONTENT_DIR") or REPO_ROOT / "content")
    sys.stdout.write(render(load_reference(content_dir)))


if __name__ == "__main__":
    main()
