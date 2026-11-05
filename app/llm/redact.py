"""The redactor (SPEC 16 privacy, SPEC 18 data minimization).

A deterministic pattern pass over pasted SLP text before anything reaches the LLM. It replaces:

- the child's name (whole name and each part) and nicknames with `[CHILD]`;
- dates of birth and other date-like strings with `[DATE]` (numeric day-month-year forms, ISO
  dates, month/year, and month-name dates); bare fractions such as "4/5 trials", percentages
  and lone years are clinical wording and stay;
- email addresses and phone numbers with `[EMAIL]` and `[PHONE]`;
- the household's redaction list (SLP name, clinic, school, siblings, anything else) with a
  placeholder per kind.

Matching is case-insensitive on whole words with any run of whitespace between the words of a
term; the longest term wins. Placeholders already in the text are left alone, so redacting the
redacted text again changes nothing (the proposal route re-runs it on the parent-edited text).
It misses identifiers it hasn't been told about, which is why the parent reviews and edits the
redacted text before it is sent.
"""

import re
from collections import Counter
from collections.abc import Iterable, Sequence
from datetime import date
from typing import Literal

from pydantic import BaseModel, ConfigDict

RedactionKind = Literal["slp", "clinic", "school", "sibling", "other"]

KIND_LABELS: dict[RedactionKind, str] = {
    "slp": "SLP",
    "clinic": "CLINIC",
    "school": "SCHOOL",
    "sibling": "SIBLING",
    "other": "REDACTED",
}
LABELS = ("CHILD", "DATE", "EMAIL", "PHONE", *KIND_LABELS.values())
MIN_TERM_LENGTH = 2

_PLACEHOLDER = r"\[(?:" + "|".join(LABELS) + r")\]"
_EMAIL = r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+"
_PHONE = r"(?<![\w(])(?:\+?1[\s.-]?)?(?:\(\d{3}\)\s?|\d{3}[\s.-])\d{3}[\s.-]\d{4}(?!\d)"
# Month names must start with a capital ("May 3" is a date, "may say" is not).
_MONTH = (
    r"(?=[A-Z])(?i:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?"
    r"|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b\.?"
)
_DAY = r"\d{1,2}(?:st|nd|rd|th)?"
_YEAR = r"\d{4}"
_DATE = "|".join(
    [
        rf"{_MONTH}\s+{_DAY},?\s+{_YEAR}",  # July 1, 2022 / Jul 1st 2022
        rf"(?<!\d){_DAY}\s+{_MONTH},?\s+{_YEAR}",  # 1 July 2022
        rf"{_MONTH},?\s+{_YEAR}",  # July 2022
        rf"{_MONTH}\s+{_DAY}(?![\d:])",  # March 3rd, Sept. 3
        r"(?<![\d/.-])\d{4}-\d{1,2}-\d{1,2}(?![\d/-])",  # 2022-07-01
        # 7/1/22, 1.7.2022 (the same separator twice)
        r"(?<![\d/.-])\d{1,2}(?P<sep>[/.-])\d{1,2}(?P=sep)(?:\d{4}|\d{2})(?![\d/-])",
        r"(?<![\d/.-])\d{1,2}/\d{4}(?![\d/])",  # 03/2026
    ]
)


class RedactionTerm(BaseModel):
    """One entry of a household's redaction list."""

    model_config = ConfigDict(frozen=True)

    kind: RedactionKind
    text: str


class Replacement(BaseModel):
    model_config = ConfigDict(frozen=True)

    label: str  # the placeholder without brackets, e.g. CHILD
    count: int


class RedactionResult(BaseModel):
    model_config = ConfigDict(frozen=True)

    text: str
    replacements: list[Replacement]  # what was replaced, never the original words


def _norm(term: str) -> str:
    return " ".join(term.split()).casefold()


def _term_pattern(term: str) -> str:
    words = [re.escape(w) for w in term.split()]
    return r"(?<!\w)" + r"\s+".join(words) + r"(?!\w)"


class Redactor:
    """Built per request from the child's profile and the household's redaction list."""

    def __init__(
        self,
        *,
        child_name: str,
        nicknames: Iterable[str] = (),
        dob: date | None = None,  # covered by the date patterns; kept for clarity of intent
        terms: Sequence[RedactionTerm] = (),
    ) -> None:
        labels: dict[str, str] = {}
        for t in terms:
            labels[_norm(t.text)] = KIND_LABELS[t.kind]
        child_terms = [child_name, *child_name.split()]
        for nick in nicknames:
            child_terms += [nick, *nick.split()]
        for t in child_terms:  # the child's own names win over a household entry
            labels[_norm(t)] = "CHILD"
        self._labels = {k: v for k, v in labels.items() if len(k) >= MIN_TERM_LENGTH}
        alternatives = [
            f"(?P<keep>{_PLACEHOLDER})",
            f"(?P<EMAIL>{_EMAIL})",
            f"(?P<PHONE>{_PHONE})",
            f"(?P<DATE>{_DATE})",
        ]
        if self._labels:
            ordered = sorted(self._labels, key=lambda k: (-len(k), k))
            alternatives.append(
                "(?P<term>(?i:" + "|".join(_term_pattern(k) for k in ordered) + "))"
            )
        self._pattern = re.compile("|".join(alternatives))
        self.dob = dob

    def redact(self, text: str) -> RedactionResult:
        counts: Counter[str] = Counter()

        def replace(m: re.Match[str]) -> str:
            if m.group("keep"):
                return m.group(0)
            if "term" in m.re.groupindex and m.group("term"):
                label = self._labels[_norm(m.group(0))]
            else:
                label = next(g for g in ("EMAIL", "PHONE", "DATE") if m.group(g))
            counts[label] += 1
            return f"[{label}]"

        out = self._pattern.sub(replace, text)
        return RedactionResult(
            text=out,
            replacements=[Replacement(label=k, count=v) for k, v in sorted(counts.items())],
        )
