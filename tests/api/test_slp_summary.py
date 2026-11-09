"""The SLP summary PDF (SPEC 14, TASK-18): `GET /api/children/{child_id}/slp-summary.pdf`.

One test renders a real PDF through WeasyPrint; the content checks read the HTML the template
renders (the route's `render_pdf` is swapped for one that keeps it). Children, words, relations
and notes are invented.
"""

import builtins
import sys
import uuid
from datetime import UTC, date, datetime
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlmodel import Session

from app.api import reports as reports_api
from app.api.confusion import AnalysisResult, EntryLabelOut, SubstitutionLabel
from app.models import (
    Child,
    ConfusionAnalysis,
    ConfusionEntry,
    IntelligibilityProbe,
    LevelChange,
    ProbeRating,
    Suggestion,
)
from app.reports.progress import resolve_range
from app.reports.slp_summary import (
    NOT_A_CLINICAL_ASSESSMENT,
    accuracy_text,
    percent_text,
    slp_summary,
)
from tests.api.conftest import NOW, FakeClock, World, approve_k_goal, create_child

CHILD_NAME = "Testy McTestface"
NICKNAME = "Bunbun"
SIBLING = "Pipkin"
ITEM_WORDS = ("quokka", "wombat", "numbat")
HEARD = "zorblax"


def at(d: int, hour: int = 12, month: int = 11) -> datetime:
    return datetime(2026, month, d, hour, 0, tzinfo=UTC)


def scored(target_id: int, when: datetime, result: str, error: str | None = None) -> dict:
    body: dict[str, Any] = {
        "client_id": str(uuid.uuid4()),
        "target_id": target_id,
        "word_id": "key",
        "activity_id": "say_it",
        "level": "word",
        "result": result,
        "scorer": "parent",
        "created_at": when.isoformat(),
    }
    if error:
        body["error_process_id"] = error
    return body


@pytest.fixture
def family(signed_in, db: Session, clock: FakeClock) -> tuple[TestClient, int, int]:
    """(client, child id, target id): a child with practice, errors, a level change, a rated
    free-talk probe whose items hold a nickname, confusion entries with a stored analysis, and
    mention_to_slp notes naming private words."""
    client, household_id = signed_in("slp")
    child_id = create_child(client, name=CHILD_NAME, nicknames=[NICKNAME])["id"]
    r = client.put(
        f"/api/households/{household_id}/redaction-terms",
        json={"terms": [{"kind": "sibling", "text": SIBLING}]},
    )
    assert r.status_code == 200, r.text
    target_id = approve_k_goal(client, child_id)["target_ids"][0]

    clock.current = at(2, 9)
    session_id = client.post(f"/api/children/{child_id}/sessions").json()["id"]
    attempts = [
        scored(target_id, at(2, 9), "correct"),
        scored(target_id, at(2, 9), "close", "fronting"),
        scored(target_id, at(2, 9), "not_yet", "distortion"),
        scored(target_id, at(2, 9), "not_yet"),
    ]
    r = client.post(f"/api/sessions/{session_id}/attempts", json={"attempts": attempts})
    assert r.status_code == 200, r.text
    clock.current = NOW

    db.add(
        LevelChange(
            target_id=target_id,
            from_level="syllable",
            to_level="word",
            reason="scheduler",
            at=at(3, 10),
        )
    )
    probe = IntelligibilityProbe(
        child_id=child_id,
        kind="free_speech",
        items=[{"word": w} for w in (*ITEM_WORDS, NICKNAME)],
        recorded_at=at(3, 9),
    )
    db.add(probe)
    db.flush()
    verdicts = [{"word": w, "understood": True} for w in ITEM_WORDS] + [
        {"word": NICKNAME, "understood": False, "heard": HEARD}
    ]
    for relation in ("Grandma", "grandma", SIBLING):
        db.add(
            ProbeRating(
                probe_id=probe.id or 0,
                rater_relation=relation,
                words_total=4,
                words_understood=3,
                items=verdicts,
                rated_at=at(4, 9),
            )
        )
    entries = [
        ConfusionEntry(child_id=child_id, meant="cookie", heard=h, created_at=at(2, 8))
        for h in ("tootie", "tookie", "cootie")
    ] + [
        ConfusionEntry(child_id=child_id, meant=NICKNAME, heard=h, created_at=at(2, 8))
        for h in ("bunnun", "nunbun", "bubbun")
    ]
    db.add_all(entries)
    db.flush()
    cookie = entries[0]
    result = AnalysisResult(
        labels=[
            EntryLabelOut(
                entry_id=cookie.id or 0,
                meant="cookie",
                heard="tootie",
                substitutions=[SubstitutionLabel(from_phoneme="k", to_phoneme="t")] * 2,
                process_ids=["fronting"],
            )
        ],
        unmapped_words=[],
        processes=[],
        substitutions=[],
        inconsistent_words=[],
        min_heard_forms=3,
        mention_to_slp=None,
    )
    db.add(
        ConfusionAnalysis(
            child_id=child_id,
            entry_ids=[e.id or 0 for e in entries],
            result=result.model_dump(mode="json"),
            created_at=at(2, 20),
        )
    )
    db.add(
        Suggestion(
            child_id=child_id,
            kind="mention_to_slp",
            detail={
                "text": f"Some words come out differently each time ({NICKNAME}).",
                "words": ["cookie", NICKNAME.lower()],
            },
            status="approved",
            created_at=at(2, 21),
        )
    )
    db.add(  # before the range: not printed
        Suggestion(
            child_id=child_id,
            kind="mention_to_slp",
            detail={"text": "An old note from the summer.", "words": []},
            status="open",
            created_at=at(1, 12, month=7),
        )
    )
    db.commit()
    return client, child_id, target_id


@pytest.fixture
def html_of(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    """Every HTML page the route renders; the PDF step returns a stub."""
    seen: list[str] = []

    def fake_pdf(html: str) -> bytes:
        seen.append(html)
        return b"%PDF-1.7 stub"

    monkeypatch.setattr(reports_api, "render_pdf", fake_pdf)
    return seen


def summary_html(client: TestClient, child_id: int, html_of: list[str], **query: Any) -> str:
    r = client.get(f"/api/children/{child_id}/slp-summary.pdf", params=query)
    assert r.status_code == 200, r.text
    return html_of[-1]


# --- the real PDF ------------------------------------------------------------------------------


def test_renders_a_real_pdf_with_a_name_free_filename(family) -> None:
    client, child_id, _ = family
    r = client.get(f"/api/children/{child_id}/slp-summary.pdf", params={"tz": "UTC"})
    assert r.status_code == 200, r.text
    assert r.headers["content-type"] == "application/pdf"
    assert r.content.startswith(b"%PDF-")
    assert len(r.content) > 5000
    disposition = r.headers["content-disposition"]
    assert disposition == 'attachment; filename="slp-summary-2026-08-17-to-2026-11-05.pdf"'
    assert "testy" not in disposition.lower() and NICKNAME.lower() not in disposition.lower()
    assert r.headers["cache-control"] == "private, no-store"


# --- content -----------------------------------------------------------------------------------


def test_the_summary_covers_every_section_in_clinical_terms(family, html_of) -> None:
    client, child_id, _ = family
    html = summary_html(client, child_id, html_of)
    assert NOT_A_CLINICAL_ASSESSMENT in html
    assert "Aug 17, 2026 to Nov 5, 2026" in html
    assert "4 years 4 months (52 months)" in html  # FAKE_DOB 2022-07-01, at NOW
    # Targets and levels, clinical names whatever the term set.
    assert "/k/ initial position" in html
    assert "Syllable → Word (app suggestion, approved by the parent)" in html
    # Accuracy per target: a chart and the numbers (1 + 0.5 of 4 = 37.5%, one decimal).
    assert html.count("<svg") == 3  # accuracy, errors, intelligibility
    assert '<td>Word</td><td class="n">4</td>' in html and "37.5%" in html
    assert "Close as 0.5" in html
    # Error trends.
    assert "Velar fronting" in html and "Distortion" in html and "Not tagged" in html
    # Intelligibility: percent per check, raters grouped case-insensitively.
    assert "75%" in html and "Free talk" in html
    assert "Grandma, listener" in html
    # Confusion highlights, recounted for the range.
    assert "6 logged in this range; 1 labelled by the analysis of Nov 2, 2026" in html
    assert "/k/ → /t/" in html
    assert "<td>cookie</td>" in html
    # Notes for the SLP in range only.
    assert "Some words come out differently each time" in html
    assert "noted by the parent" in html
    assert "An old note from the summer" not in html


def test_no_name_nickname_sibling_or_probe_words_are_printed(family, html_of) -> None:
    client, child_id, _ = family
    text = summary_html(client, child_id, html_of).lower()
    for private in ("testy", "mctestface", NICKNAME.lower(), SIBLING.lower(), HEARD):
        assert private not in text, private
    for word in ITEM_WORDS:
        assert word not in text, word
    assert "2022" not in text  # no date of birth
    assert "write the name here" in text


def test_the_term_set_does_not_change_the_labels(family, html_of) -> None:
    client, child_id, _ = family
    before = summary_html(client, child_id, html_of)
    household_id = client.get(f"/api/children/{child_id}").json()["household_id"]
    r = client.patch(f"/api/households/{household_id}/display-settings", json={"terms": "clinical"})
    assert r.status_code == 200, r.text
    assert summary_html(client, child_id, html_of) == before


def test_a_child_with_nothing_logged_gets_empty_sections(signed_in, html_of) -> None:
    client, _ = signed_in("quiet")
    child_id = create_child(client)["id"]
    html = summary_html(client, child_id, html_of)
    assert NOT_A_CLINICAL_ASSESSMENT in html
    assert "No targets were active in this range." in html
    assert "No missed attempts in this range." in html
    assert "No rated intelligibility checks in this range." in html
    assert "No mix-ups were logged in this range." in html
    assert "No notes for the SLP were raised in this range." in html
    assert "<svg" not in html


def test_a_mid_week_start_labels_the_part_week(family, html_of) -> None:
    client, child_id, _ = family
    html = summary_html(client, child_id, html_of, start="2026-10-28", end="2026-11-05")
    assert "Oct 28 to Nov 1 (part week)" in html
    assert "Nov 2 to 5 (part week)" in html
    assert "cut by the start or end of the range" in html


def test_confusion_highlights_recount_only_the_range_and_drop_private_entries_first(
    signed_in, db: Session, html_of
) -> None:
    """A labelled entry logged before the range is not recounted, and an entry whose heard form
    is private (a sibling's name) is dropped before heard forms are counted, like the analysis
    (TASK-38)."""
    client, household_id = signed_in("recount")
    child_id = create_child(client)["id"]
    r = client.put(
        f"/api/households/{household_id}/redaction-terms",
        json={"terms": [{"kind": "sibling", "text": SIBLING}]},
    )
    assert r.status_code == 200, r.text
    before = ConfusionEntry(child_id=child_id, meant="goat", heard="doat", created_at=at(1, 12, 7))
    inside = [
        ConfusionEntry(child_id=child_id, meant="cookie", heard=h, created_at=at(2, 8))
        for h in ("tootie", "tookie", SIBLING)
    ]
    db.add_all([before, *inside])
    db.flush()

    def label(e: ConfusionEntry, sub: tuple[str, str], process: str) -> EntryLabelOut:
        return EntryLabelOut(
            entry_id=e.id or 0,
            meant=e.meant,
            heard=e.heard,
            substitutions=[SubstitutionLabel(from_phoneme=sub[0], to_phoneme=sub[1])],
            process_ids=[process],
        )

    result = AnalysisResult(
        labels=[label(before, ("g", "d"), "fronting"), label(inside[0], ("k", "t"), "fronting")],
        unmapped_words=[],
        processes=[],
        substitutions=[],
        inconsistent_words=[],
        min_heard_forms=3,
        mention_to_slp=None,
    )
    db.add(
        ConfusionAnalysis(
            child_id=child_id,
            entry_ids=[before.id or 0, *(e.id or 0 for e in inside)],
            result=result.model_dump(mode="json"),
            created_at=at(2, 20),
        )
    )
    db.commit()

    html = summary_html(client, child_id, html_of)
    assert "3 logged in this range; 1 labelled by the analysis" in html
    assert "/k/ → /t/" in html
    assert "/g/ → /d/" not in html  # labelled, but logged before the range
    assert SIBLING.lower() not in html.lower()
    # Two forms are left once the private one is dropped: under the threshold of three, so
    # cookie is not listed as a word that comes out differently each time.
    assert "<td>cookie</td>" not in html
    assert "tookie" not in html


# --- the PDF engine missing ----------------------------------------------------------------------


@pytest.mark.parametrize("error", [ImportError("no weasyprint"), OSError("cannot load pango")])
def test_a_missing_pdf_engine_is_a_503_problem(
    signed_in, monkeypatch: pytest.MonkeyPatch, error: Exception
) -> None:
    """WeasyPrint or Pango failing to load answers 503 `pdf_unavailable` (TASK-38)."""
    real_import = builtins.__import__

    def failing_import(name: str, *args: Any, **kwargs: Any) -> Any:
        if name == "weasyprint" or name.startswith("weasyprint."):
            raise error
        return real_import(name, *args, **kwargs)

    monkeypatch.delitem(sys.modules, "weasyprint", raising=False)
    monkeypatch.setattr(builtins, "__import__", failing_import)
    client, _ = signed_in("nopdf")
    child_id = create_child(client)["id"]
    r = client.get(f"/api/children/{child_id}/slp-summary.pdf")
    assert r.status_code == 503, r.text
    body = r.json()
    assert body["code"] == "pdf_unavailable"
    assert body["params"] == {}
    assert r.headers["cache-control"] == "no-store"


# --- data assembly -----------------------------------------------------------------------------


def test_assembly_aligns_weeks_and_redacts_through_the_given_redactor(
    family, app: FastAPI, db: Session
) -> None:
    _client, child_id, _ = family
    child = db.get(Child, child_id)
    assert child is not None
    rng = resolve_range(NOW, start=date(2026, 11, 2), end=date(2026, 11, 8), tz="UTC")

    def redact(text: str) -> str:
        return text.replace("cookie", "[word]")

    s = slp_summary(db, app.state.reference, child, rng, today=date(2026, 11, 8), redact=redact)
    (week,) = s.weeks
    assert (week.start, week.end, week.partial, week.label) == (
        date(2026, 11, 2),
        date(2026, 11, 8),
        False,
        "Nov 2 to 8",
    )
    assert s.mentions[0].text.startswith("Some words")
    assert "cookie" not in s.mentions[0].words  # the redactor changed it: left out
    assert [w.meant for w in s.confusion.inconsistent] == [NICKNAME.lower()]  # not private here
    assert s.sessions == 1 and s.scored_attempts == 4
    assert s.intelligibility.raters == [("Grandma", 2), (SIBLING, 1)]


# --- errors and isolation ----------------------------------------------------------------------


def test_another_households_child_is_not_found(world_a: World, world_b: World) -> None:
    r = world_a.client.get(f"/api/children/{world_b.child_id}/slp-summary.pdf")
    assert r.status_code == 404


@pytest.mark.parametrize(
    ("query", "code"),
    [
        ({"start": "2026-11-05", "end": "2026-11-01"}, "progress_range_invalid"),
        ({"start": "2024-01-01", "end": "2026-11-01"}, "progress_range_invalid"),
        ({"tz": "Mars/Olympus"}, "unknown_timezone"),
    ],
)
def test_a_bad_range_is_422(signed_in, query: dict[str, str], code: str) -> None:
    client, _ = signed_in("bad")
    child_id = create_child(client)["id"]
    r = client.get(f"/api/children/{child_id}/slp-summary.pdf", params=query)
    assert r.status_code == 422 and r.json()["code"] == code


@pytest.mark.parametrize(
    ("accuracy", "text"),
    [
        (0.0625, "6.3%"),  # one Close in 8 tries at close weight 0.5, a tie: half up
        (0.3125, "31.3%"),
        (0.5625, "56.3%"),
        (0.8125, "81.3%"),
        (201 / 400, "50.3%"),  # 0.5025, whose float times 100 falls just under the tie
        (0.625, "62.5%"),
        (2 / 3, "66.7%"),
        (1.0, "100%"),
        (0.0, "0%"),
    ],
)
def test_accuracy_rounds_half_up_like_the_screen(accuracy: float, text: str) -> None:
    # SPEC 14: half up like accuracyPercent in ProgressPage.tsx (its vitest has the same ties).
    assert accuracy_text(accuracy) == text


def test_percent_text_rounds_half_up() -> None:
    assert percent_text(6.25) == "6.3%"
    assert percent_text(75.0) == "75%"
    assert percent_text(None) == ""
