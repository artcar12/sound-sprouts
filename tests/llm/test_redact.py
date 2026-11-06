"""Redactor (SPEC 16 privacy). Every name, place and date here is invented."""

from datetime import date

import pytest

from app.llm.redact import RedactionTerm, Redactor

DOB = date(2022, 7, 1)


def make(**kw) -> Redactor:
    args = {
        "child_name": "Testy",
        "nicknames": ["Tes", "Bug"],
        "dob": DOB,
        "terms": [
            RedactionTerm(kind="slp", text="Dr. Fakename"),
            RedactionTerm(kind="clinic", text="Pretend Speech Clinic"),
            RedactionTerm(kind="school", text="Nowhere Elementary"),
            RedactionTerm(kind="sibling", text="Siblingo"),
        ],
    } | kw
    return Redactor(**args)


def test_child_name_and_nicknames() -> None:
    r = make().redact("Testy will say /k/. TESTY's brother calls him Bug; tes is short.")
    assert r.text == "[CHILD] will say /k/. [CHILD]'s brother calls him [CHILD]; [CHILD] is short."
    assert {c.label: c.count for c in r.replacements} == {"CHILD": 4}


def test_name_matches_whole_words_only() -> None:
    r = make().redact("Testing and bugs are not names. Debug neither.")
    assert r.text == "Testing and bugs are not names. Debug neither."
    assert r.replacements == []


def test_full_name_and_each_part() -> None:
    r = make(child_name="Testy McTestface", nicknames=[]).redact(
        "Testy McTestface (Testy) and McTestface"
    )
    assert r.text == "[CHILD] ([CHILD]) and [CHILD]"


def test_household_terms_by_kind_and_flexible_whitespace() -> None:
    text = "Seen by dr. fakename at Pretend   Speech\nClinic; Siblingo attends Nowhere Elementary."
    r = make().redact(text)
    assert r.text == "Seen by [SLP] at [CLINIC]; [SIBLING] attends [SCHOOL]."


@pytest.mark.parametrize(
    "date_text",
    [
        "07/01/2022",
        "7/1/22",
        "2022-07-01",
        "07-01-2022",
        "1.7.2022",
        "July 1, 2022",
        "Jul 1st 2022",
        "1 July 2022",
        "July 2022",
        "Sept. 3",
        "March 3rd",
        "03/2026",
    ],
)
def test_date_like_strings(date_text: str) -> None:
    r = make().redact(f"Evaluated on {date_text} by the team.")
    assert r.text == "Evaluated on [DATE] by the team."


def test_dob_label_and_value() -> None:
    r = make().redact("DOB: 07/01/2022. Age 4;4.")
    assert r.text == "DOB: [DATE]. Age 4;4."


@pytest.mark.parametrize(
    "keep",
    [
        "in 4/5 trials",
        "with 80% accuracy",
        "in 3 of 4 opportunities",
        "over 2026 sessions",
        "the child may say",
        "/s/ in 20 words",
        "4;4 years",
    ],
)
def test_clinical_numbers_are_kept(keep: str) -> None:
    assert make().redact(keep).text == keep


def test_emails_and_phone_numbers() -> None:
    r = make().redact("Call (555) 010-0199 or 555.010.0199 or mail someone@example.test.")
    assert r.text == "Call [PHONE] or [PHONE] or mail [EMAIL]."


def test_idempotent_on_its_own_placeholders() -> None:
    redactor = make(terms=[RedactionTerm(kind="other", text="Child")])
    once = redactor.redact("Testy the child, 7/1/22").text
    assert once == "[CHILD] the [REDACTED], [DATE]"
    assert redactor.redact(once).text == once


def test_longest_term_wins() -> None:
    r = make(
        terms=[
            RedactionTerm(kind="clinic", text="Pretend"),
            RedactionTerm(kind="school", text="Pretend Academy"),
        ]
    ).redact("Pretend Academy and Pretend")
    assert r.text == "[SCHOOL] and [CLINIC]"


def test_regex_characters_in_terms_are_literal() -> None:
    r = make(terms=[RedactionTerm(kind="other", text="A+B (Kids)")]).redact("At A+B (Kids) today")
    assert r.text == "At [REDACTED] today"


def test_short_terms_ignored() -> None:
    r = make(nicknames=["T", " "]).redact("T is a letter")
    assert r.text == "T is a letter"


def test_deterministic() -> None:
    text = "Testy, DOB 7/1/22, sees Dr. Fakename at Pretend Speech Clinic."
    assert make().redact(text) == make().redact(text)


# --- review round 1: more date forms, the DOB backstop, name variants -----------------------


@pytest.mark.parametrize(
    "date_text",
    [
        "01-Jul-2022",
        "1-JUL-22",
        "Jul-01-2022",
        "2022/07/01",
        "2022.07.01",
        "07012022",
        "20220701",
        "jul 1 2022",
        "1 jul 2022",
        "jul-2022",
        "01 JUL 2022",
    ],
)
def test_more_date_forms(date_text: str) -> None:
    r = make(dob=None).redact(f"Seen {date_text} at home.")
    assert r.text == "Seen [DATE] at home."


@pytest.mark.parametrize(
    "rendering", ["7 1 2022", "07 01 22", "070122", "010722", "1 7 2022", "2022 07 01"]
)
def test_dob_backstop(rendering: str) -> None:
    assert make().redact(f"Born {rendering}.").text == "Born [DATE]."
    assert make(dob=None).redact(f"Born {rendering}.").text == f"Born {rendering}."


def test_unseparated_phone_number() -> None:
    assert make().redact("Call 5551234567 or +15551234567").text == "Call [PHONE] or [PHONE]"


@pytest.mark.parametrize(
    ("name", "text"),
    [
        ("Mary-Kate", "Mary-Kate"),
        ("Mary-Kate", "Mary Kate"),
        ("Mary-Kate", "MaryKate"),
        ("Mary-Kate", "Mary"),
        ("Mary-Kate", "Kate"),
        ("Mary-Kate", "Mary\u2011Kate"),  # non-breaking hyphen
        ("Zoë", "Zoe"),
        ("Zoe", "Zoë"),
        ("Zoë", "Zoe\u0308"),  # decomposed accent
        ("Renée", "RENEE"),
        ("O'Malley", "O\u2019Malley"),
        ("O'Malley", "OMalley"),
        ("O'Malley", "Malley"),
        ("Jo Ann", "JoAnn"),
        ("Jo Ann", "Jo-Ann"),
        ("Ingrid", "\u0130ngrid"),  # dotted capital I folds to I
    ],
)
def test_name_variants(name: str, text: str) -> None:
    r = make(child_name=name, nicknames=[]).redact(f"Then {text}'s turn, {text}.")
    assert r.text == "Then [CHILD]'s turn, [CHILD]."


def test_household_term_accents_and_dashes() -> None:
    r = make(terms=[RedactionTerm(kind="clinic", text="Clínica Fakeña")]).redact(
        "At CLINICA FAKENA and Clinica-Fakeña"
    )
    assert r.text == "At [CLINIC] and [CLINIC]"


def test_unrelated_accented_text_is_untouched() -> None:
    text = "Café naïve façade, 4/5 trials"
    assert make().redact(text).text == text
