"""The redactor (SPEC 16 privacy, SPEC 18 data minimization).

A deterministic pattern pass over pasted SLP text before anything reaches the LLM. It replaces:

- the child's name and nicknames with `[CHILD]`: the whole name and each part (parts split on
  spaces, hyphens and apostrophes), matched with a space, hyphen, apostrophe or nothing between
  parts ("Mary-Kate", "Mary Kate", "MaryKate"; "O'Malley", "OMalley");
- dates of birth and other date-like strings with `[DATE]`: numeric d/m/y and y/m/d forms with
  one separator, compact 8-digit dates, month/year, month-name dates in any case when digits
  are next to the month ("01-Jul-2022", "jul 1 2022"), capitalised month + day ("March 3rd");
  the child's own date of birth in every common rendering is a backstop. Bare fractions such
  as "4/5 trials", percentages and lone years are clinical wording and stay;
- email addresses and phone numbers (also unseparated 10-digit ones) with `[EMAIL]`/`[PHONE]`;
- the household's redaction list (SLP name, clinic, school, siblings, anything else) with a
  placeholder per kind.

Matching is case- and accent-insensitive ("Zoe" matches "Zoë"; curly and straight apostrophes
and dash variants are the same) on whole words; the longest term wins. Matching runs on a
folded copy of the text and replaces the original span, so nothing else changes. Placeholders
already in the text are left alone, so redacting the redacted text again changes nothing (the
proposal route re-runs it on the parent-edited text). It misses identifiers it hasn't been told
about, which is why the parent reviews and edits the redacted text before it is sent.
"""

import re
import unicodedata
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
_PHONE = (
    r"(?<![\w(])(?:\+?1[\s.-]?)?(?:\(\d{3}\)\s?|\d{3}[\s.-])\d{3}[\s.-]\d{4}(?!\d)"
    r"|(?<![\w+])(?:\+?1)?\d{10}(?!\d)"
)
_MONTHS = (
    r"jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?"
    r"|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?"
)
# Alone or with a day only, a month name must start with a capital ("May 3" is a date, "may
# say" is not); next to a year (or a day and a year) any case counts.
_MONTH_CAP = rf"(?<!\w)(?=[A-Z])(?i:{_MONTHS})\b\.?"
_MONTH_ANY = rf"(?<!\w)(?i:{_MONTHS})\b\.?"
_DAY = r"\d{1,2}(?:st|nd|rd|th)?"
_Y = r"(?:\d{4}|\d{2})"
_MM = r"(?:0[1-9]|1[0-2])"
_DD = r"(?:0[1-9]|[12]\d|3[01])"
_YYYY = r"(?:19|20)\d{2}"
_DATE = "|".join(
    [
        rf"{_MONTH_ANY}[-/. ]\s*{_DAY},?[-/. ]\s*{_Y}(?!\d)",  # July 1, 2022 / jul-01-22
        rf"(?<![\d/.-]){_DAY}[-/. ]\s*{_MONTH_ANY},?[-/. ]\s*{_Y}(?!\d)",  # 1 July 2022 / 1-JUL-22
        rf"{_MONTH_ANY},?[-/ ]\s*\d{{4}}(?!\d)",  # July 2022 / jul-2022
        rf"{_MONTH_CAP}\s+{_DAY}(?![\d:])",  # March 3rd, Sept. 3
        # 2022-07-01, 2022/07/01, 2022.07.01 (the same separator twice)
        r"(?<![\d/.-])\d{4}(?P<sep2>[/.-])\d{1,2}(?P=sep2)\d{1,2}(?![\d/-])",
        # 7/1/22, 1.7.2022, 07-01-2022 (the same separator twice)
        r"(?<![\d/.-])\d{1,2}(?P<sep>[/.-])\d{1,2}(?P=sep)(?:\d{4}|\d{2})(?![\d/-])",
        r"(?<![\d/.-])\d{1,2}/\d{4}(?![\d/])",  # 03/2026
        # compact: 20220701, 07012022, 01072022
        rf"(?<!\d)(?:{_YYYY}{_MM}{_DD}|{_MM}{_DD}{_YYYY}|{_DD}{_MM}{_YYYY})(?!\d)",
    ]
)
_APOSTROPHES = "\u2019\u2018\u02bc\u0060\u00b4\u2032"  # curly, modifier, grave, acute, prime
_DASHES = "\u2010\u2011\u2012\u2013\u2014\u2212"  # hyphens, en/em dash, minus


def _fold_char(ch: str) -> str:
    """Accents dropped, apostrophe and dash variants unified. May be empty (a lone accent)."""
    if ch in _APOSTROPHES:
        return "'"
    if ch in _DASHES:
        return "-"
    return "".join(c for c in unicodedata.normalize("NFKD", ch) if not unicodedata.combining(c))


def fold(text: str) -> tuple[str, list[int]]:
    """The folded text and, for each folded character, the index of its original character."""
    out: list[str] = []
    index: list[int] = []
    for i, ch in enumerate(text):
        for c in _fold_char(ch):
            out.append(c)
            index.append(i)
    return "".join(out), index


def dob_renderings(dob: date) -> set[str]:
    """The child's date of birth as it is commonly written (a backstop for the patterns)."""
    yyyy, yy = f"{dob.year:04d}", f"{dob.year % 100:02d}"
    m, d = str(dob.month), str(dob.day)
    mm, dd = f"{dob.month:02d}", f"{dob.day:02d}"
    out = {yyyy + mm + dd, mm + dd + yyyy, dd + mm + yyyy, mm + dd + yy, dd + mm + yy}
    for sep in "/-. ":
        out |= {f"{yyyy}{sep}{a}{sep}{b}" for a, b in ((mm, dd), (m, d))}
        for a, b in ((m, d), (mm, dd), (d, m), (dd, mm)):
            out |= {f"{a}{sep}{b}{sep}{yyyy}", f"{a}{sep}{b}{sep}{yy}"}
    return out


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


def _parts(term: str, *, name: bool) -> list[str]:
    split = r"[\s'\-]+" if name else r"[\s\-]+"
    return [p for p in re.split(split, term) if p]


def _key(term: str, *, name: bool) -> str:
    return " ".join(_parts(fold(term)[0], name=name)).casefold()


def _term_pattern(key: str, *, name: bool) -> str:
    """Whole-word pattern for a folded, space-joined term. Names allow a space, hyphen,
    apostrophe or nothing between parts; other terms a run of spaces or hyphens."""
    joiner = r"[\s'\-]*" if name else r"[\s\-]+"
    return r"(?<!\w)" + joiner.join(re.escape(p) for p in key.split(" ")) + r"(?!\w)"


class Redactor:
    """Built per request from the child's profile and the household's redaction list."""

    def __init__(
        self,
        *,
        child_name: str,
        nicknames: Iterable[str] = (),
        dob: date | None = None,
        terms: Sequence[RedactionTerm] = (),
    ) -> None:
        # key -> (label, is a name)
        entries: dict[str, tuple[str, bool]] = {}
        for t in terms:
            entries[_key(t.text, name=False)] = (KIND_LABELS[t.kind], False)
        for whole in (child_name, *nicknames):  # the child's own names win over a household entry
            entries[_key(whole, name=True)] = ("CHILD", True)
            for part in _parts(fold(whole)[0], name=True):
                entries[_key(part, name=True)] = ("CHILD", True)
        entries = {k: v for k, v in entries.items() if len(k) >= MIN_TERM_LENGTH}
        dates = _DATE
        if dob is not None:
            backstop = sorted(dob_renderings(dob), key=lambda r: (-len(r), r))
            dates += "|(?<![\\d/.-])(?:" + "|".join(map(re.escape, backstop)) + ")(?![\\d/-])"
        alternatives = [
            f"(?P<keep>{_PLACEHOLDER})",
            f"(?P<EMAIL>{_EMAIL})",
            f"(?P<PHONE>{_PHONE})",
            f"(?P<DATE>{dates})",
        ]
        # One group per term, so the label comes from the group, never from re-normalizing.
        self._term_labels: dict[str, str] = {}
        ordered = sorted(entries, key=lambda k: (-len(k), k))
        for i, key in enumerate(ordered):
            label, is_name = entries[key]
            self._term_labels[f"t{i}"] = label
            alternatives.append(f"(?P<t{i}>(?i:{_term_pattern(key, name=is_name)}))")
        self._groups = ["keep", "EMAIL", "PHONE", "DATE", *self._term_labels]
        self._pattern = re.compile("|".join(alternatives))

    def _label(self, m: re.Match[str]) -> str | None:
        group = next(g for g in self._groups if m.group(g) is not None)
        if group == "keep":
            return None
        return self._term_labels.get(group, group)

    def redact(self, text: str) -> RedactionResult:
        counts: Counter[str] = Counter()
        folded, index = fold(text)
        out: list[str] = []
        pos = 0  # in the original text
        for m in self._pattern.finditer(folded):
            label = self._label(m)
            if label is None or m.end() == m.start():
                continue
            start, end = index[m.start()], index[m.end() - 1] + 1
            while end < len(text) and not _fold_char(text[end]):  # trailing lone accents
                end += 1
            out.append(text[pos:start])
            out.append(f"[{label}]")
            pos = end
            counts[label] += 1
        out.append(text[pos:])
        return RedactionResult(
            text="".join(out),
            replacements=[Replacement(label=k, count=v) for k, v in sorted(counts.items())],
        )
