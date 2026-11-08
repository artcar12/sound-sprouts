"""Server text through the dictionary (SPEC 3.1, TASK-34.4).

Every piece of server text a parent can see carries a stable code plus parameters next to the
English; the frontend renders `server.<code>` from the dictionary in the active term set. These
tests check the server side: responses carry codes, every code is registered, the registry and
the frontend's copy of it can't drift, every code has a key in both term sets, and no
parent-facing code raises a bare HTTPException.
"""

import re
import uuid
from pathlib import Path

from fastapi.testclient import TestClient

from app.messages import CODES
from scripts.export_server_codes import render
from tests.api.conftest import WEBM, approve_k_goal, attempt_body, create_child

ROOT = Path(__file__).resolve().parents[2]
APP = ROOT / "app"
TEXT = ROOT / "web" / "src" / "text"
CODES_TS = ROOT / "web" / "src" / "api" / "serverCodes.ts"

# Ops endpoints a parent never sees keep FastAPI's plain {detail}.
BARE_HTTP_EXCEPTION_OK = {APP / "messages.py", APP / "api" / "health.py"}


def _assert_coded(r, status: int, code: str) -> dict:
    assert r.status_code == status, r.text
    body = r.json()
    assert body["code"] == code
    assert isinstance(body["params"], dict)
    assert body["detail"]  # English kept for logs and old clients
    return body["params"]


# --- Registry and dictionary ------------------------------------------------------------------


def test_generated_codes_file_is_current() -> None:
    """`make types` writes web/src/api/serverCodes.ts from CODES; a stale copy fails here."""
    assert CODES_TS.read_text() == render(), "run `make types` and commit serverCodes.ts"


def _keys(path: Path) -> set[str]:
    return set(re.findall(r'^\s*"(server\.[\w.]+)":', path.read_text(), re.M))


def test_every_code_has_a_key_in_both_term_sets() -> None:
    """A code the server sends with no dictionary key fails here (and in tsc and vitest)."""
    plain, clinical = _keys(TEXT / "plain.ts"), _keys(TEXT / "clinical.ts")
    common = set().union(*(_keys(p) for p in [TEXT / "common.ts", *TEXT.glob("parent/*.ts")]))
    missing = [
        c
        for c in CODES
        if f"server.{c}" not in common
        and not (f"server.{c}" in plain and f"server.{c}" in clinical)
    ]
    assert missing == []


def test_no_dictionary_key_for_a_code_the_server_dropped() -> None:
    plain, clinical = _keys(TEXT / "plain.ts"), _keys(TEXT / "clinical.ts")
    codes = {f"server.{c}" for c in CODES}
    stale = sorted(k for k in plain | clinical if k.count(".") == 1 and k not in codes)
    assert stale == []


def _sources() -> list[Path]:
    return [p for p in APP.rglob("*.py") if p not in BARE_HTTP_EXCEPTION_OK]


def test_parent_facing_errors_are_problems_not_bare_http_exceptions() -> None:
    offenders = [
        f"{p.relative_to(ROOT)}:{i}"
        for p in _sources()
        for i, line in enumerate(p.read_text().splitlines(), 1)
        if "HTTPException(" in line
    ]
    assert offenders == []


def test_every_code_used_is_registered_and_every_registered_code_is_used() -> None:
    used: set[str] = set()
    for p in _sources():
        text = p.read_text()
        used |= set(re.findall(r'\bsay\(\s*"(\w+)"', text))
        used |= set(re.findall(r'\bProblem\(\s*\d+,\s*"(\w+)"', text))
    assert used - set(CODES) == set()
    # invalid_request comes from the validation handler, not a say() call.
    assert set(CODES) - used == {"invalid_request"}


# --- HTTP errors ------------------------------------------------------------------------------


def test_not_signed_in_and_not_found_carry_codes(client: TestClient, signed_in) -> None:
    _assert_coded(client.get("/api/children"), 401, "not_signed_in")
    c, _ = signed_in()
    _assert_coded(c.get("/api/children/999999"), 404, "not_found")
    _assert_coded(c.get("/api/no-such-route"), 404, "not_found")


def test_bad_login_has_a_code(client: TestClient) -> None:
    r = client.post(
        "/api/auth/login",
        json={"email": "nobody@example.test", "password": "wrong-password"},
        headers={"X-Requested-With": "test"},
    )
    _assert_coded(r, 401, "bad_login")


def test_request_validation_errors_name_their_fields(signed_in) -> None:
    c, _ = signed_in()
    child = create_child(c)
    r = c.patch(f"/api/children/{child['id']}", json={"name": ""})
    params = _assert_coded(r, 422, "invalid_request")
    assert params["fields"] == ["name"]
    assert isinstance(r.json()["detail"], list)  # FastAPI's error list, unchanged


def test_errors_carry_ids_not_names(signed_in) -> None:
    c, _ = signed_in()
    child = create_child(c)  # traditional: no pattern targets
    r = c.post(
        f"/api/children/{child['id']}/goals/from-lists",
        json={"picks": [{"kind": "pattern", "process_id": "fronting"}]},
    )
    params = _assert_coded(r, 422, "kind_not_in_approach")
    assert params == {
        "approach": "traditional",
        "kind": "pattern",
        "approaches": ["cycles", "minimal_pairs"],
    }


def test_level_not_in_approach_lists_the_levels_it_runs(signed_in) -> None:
    c, _ = signed_in()
    child = create_child(c, approach_id="minimal_pairs")  # word level only
    r = c.post(
        f"/api/children/{child['id']}/goals/from-lists",
        json={"picks": [{"kind": "pattern", "process_id": "fronting", "level": "sentence"}]},
    )
    params = _assert_coded(r, 422, "level_not_in_approach")
    assert params == {"approach": "minimal_pairs", "level": "sentence", "levels": ["word"]}


def test_unrunnable_level_on_approval_is_needs_recording(signed_in) -> None:
    c, _ = signed_in()
    child = create_child(c)
    r = c.post(
        f"/api/children/{child['id']}/goals/from-lists",
        json={"picks": [{"kind": "sound", "phoneme_id": "s", "level": "isolation"}]},
    )
    assert r.status_code == 201, r.text
    goal = r.json()
    need = goal["targets"][0]["recording_needs"][0]
    assert need["level"] == "isolation" and need["code"] == "needs_recording"
    assert need["params"]["sounds"] == ["s"] and need["params"]["level"] == "isolation"
    r = c.post(f"/api/goals/{goal['id']}/approve")
    params = _assert_coded(r, 422, "needs_recording")
    assert params == need["params"]
    assert params["target"]["phoneme_id"] == "s" and params["target"]["kind"] == "sound"


def test_invalid_attempts_keep_their_list(world_a) -> None:
    c = world_a.client
    bad = attempt_body(str(uuid.uuid4()), world_a.target_id, word_id="no-such-word")
    r = c.post(f"/api/sessions/{world_a.session_id}/attempts", json={"attempts": [bad]})
    _assert_coded(r, 422, "invalid_attempts")
    assert isinstance(r.json()["detail"], list)


# --- Planner skip reasons ---------------------------------------------------------------------


def test_nothing_to_practise_has_coded_skip_reasons(signed_in) -> None:
    c, _ = signed_in()
    child = create_child(c)
    r = c.post(f"/api/children/{child['id']}/sessions")
    _assert_coded(r, 409, "nothing_to_practice")
    skipped = r.json()["detail"]["skipped"]  # the object old clients read
    assert [(s["code"], s["reason"]) for s in skipped] == [
        ("no_active_targets", "no active targets")
    ]


def test_skips_in_a_running_plan_carry_codes(signed_in) -> None:
    c, household_id = signed_in()
    child = create_child(c)
    approve_k_goal(c, child["id"])
    rec = c.post(
        f"/api/households/{household_id}/recordings",
        data={"word_id": "model:isolation:s:sss"},
        files={"file": ("a.webm", WEBM, "audio/webm")},
    ).json()
    picks = [{"kind": "sound", "phoneme_id": "s", "level": "isolation"}]
    goal = c.post(f"/api/children/{child['id']}/goals/from-lists", json={"picks": picks}).json()
    assert c.post(f"/api/goals/{goal['id']}/approve").status_code == 200
    c.delete(f"/api/households/{household_id}/recordings/{rec['id']}")
    r = c.post(f"/api/children/{child['id']}/sessions")
    assert r.status_code == 201, r.text
    skipped = r.json()["plan"]["skipped"]
    assert [s["code"] for s in skipped] == ["needs_recording"]
    assert skipped[0]["params"]["level"] == "isolation"


# --- LLM goal import (SPEC 16: prompts stay clinical) -------------------------------------------


def test_llm_reply_schema_has_no_dictionary_fields() -> None:
    """Codes are added after the reply validates; the schema in the prompt is unchanged."""
    from app.llm.schemas import UnmappedItem

    assert set(UnmappedItem.model_fields) == {"text", "reason"}
