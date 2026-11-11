"""Progress views (SPEC 14, TASK-17): `GET /api/children/{child_id}/progress`.

Every series is worked out from attempts, level changes and probe ratings on read. The route
is household-scoped like the rest (test_isolation.py sweeps it through World's child id; one
test here also checks it directly). Children, words and relations are invented.
"""

import dataclasses
import uuid
from datetime import UTC, datetime
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlmodel import Session

from app.models import Child
from tests.api.conftest import NOW, WEBM, FakeClock, World, approve_k_goal, create_child


def day(d: int, hour: int = 12, month: int = 11) -> datetime:
    return datetime(2026, month, d, hour, 0, tzinfo=UTC)


@pytest.fixture
def parent(signed_in) -> tuple[TestClient, int, int]:
    """(client, child id, target id): a child with an approved /k/ initial goal at word level."""
    client, _household = signed_in("progress")
    child_id = create_child(client)["id"]
    goal = approve_k_goal(client, child_id)
    return client, child_id, goal["target_ids"][0]


def start_session(client: TestClient, clock: FakeClock, child_id: int, when: datetime) -> int:
    clock.current = when
    r = client.post(f"/api/children/{child_id}/sessions")
    assert r.status_code == 201, r.text
    return r.json()["id"]


def log(client: TestClient, session_id: int, attempts: list[dict[str, Any]]) -> None:
    r = client.post(f"/api/sessions/{session_id}/attempts", json={"attempts": attempts})
    assert r.status_code == 200, r.text


def scored(target_id: int, when: datetime, result: str = "correct", **kw: Any) -> dict[str, Any]:
    return {
        "client_id": str(uuid.uuid4()),
        "target_id": target_id,
        "word_id": "key",
        "activity_id": "say_it",
        "level": "word",
        "result": result,
        "scorer": "parent",
        "created_at": when.isoformat(),
    } | kw


def exposure(target_id: int, when: datetime) -> dict[str, Any]:
    return scored(target_id, when, activity_id="listening", result=None, scorer=None)


def progress(client: TestClient, child_id: int, **query: Any) -> dict[str, Any]:
    r = client.get(f"/api/children/{child_id}/progress", params=query)
    assert r.status_code == 200, r.text
    return r.json()


# --- defaults and empty states -----------------------------------------------------------------


def test_a_child_with_no_practice_has_empty_series(signed_in) -> None:
    client, _ = signed_in("empty")
    child_id = create_child(client)["id"]
    body = progress(client, child_id)
    # Default: the 12 weeks up to today (NOW is Thursday 2026-11-05), weekly, in UTC.
    assert (body["start"], body["end"], body["group"], body["tz"]) == (
        "2026-08-17",
        "2026-11-05",
        "week",
        "UTC",
    )
    assert len(body["periods"]) == 12
    assert body["periods"][0] == "2026-08-17" and body["periods"][-1] == "2026-11-02"
    assert body["targets"] == []
    assert body["errors"]["error_types"] == []
    assert all(p["missed"] == 0 for p in body["errors"]["periods"])
    assert [v["period"] for v in body["volume"]] == body["periods"]
    assert all(v["sessions"] == v["scored_attempts"] == v["exposures"] == 0 for v in body["volume"])
    assert body["intelligibility"] == []
    assert body["close_weight"] == 0.5


def test_an_active_target_with_no_practice_is_listed_with_no_points(parent) -> None:
    client, child_id, target_id = parent
    (target,) = progress(client, child_id)["targets"]
    assert target["target_id"] == target_id
    assert (target["kind"], target["phoneme_id"], target["position"]) == (
        "sound_position",
        "k",
        "initial",
    )
    assert (target["level"], target["status"]) == ("word", "active")
    assert target["points"] == [] and target["level_changes"] == []


# --- accuracy and level changes ----------------------------------------------------------------


def test_accuracy_per_target_and_level_over_time_with_level_changes(
    parent, clock: FakeClock
) -> None:
    client, child_id, target_id = parent
    s1 = start_session(client, clock, child_id, day(2, 9))
    log(
        client,
        s1,
        [
            scored(target_id, day(2, 9), "correct"),
            scored(target_id, day(2, 9), "close"),
            scored(target_id, day(2, 9), "not_yet"),
            scored(target_id, day(2, 9), "correct"),
        ],
    )
    clock.current = day(3, 9)
    r = client.patch(f"/api/targets/{target_id}", json={"level": "phrase"})
    assert r.status_code == 200, r.text
    s2 = start_session(client, clock, child_id, day(4, 9))
    log(
        client,
        s2,
        [
            scored(target_id, day(4, 9), "correct", level="phrase"),
            scored(target_id, day(4, 9), "not_yet", level="phrase"),
        ],
    )
    clock.current = NOW
    (target,) = progress(client, child_id)["targets"]
    assert target["level"] == "phrase"  # the current level
    points = [(p["period"], p["level"], p["attempts"], p["accuracy"]) for p in target["points"]]
    assert points == [("2026-11-02", "word", 4, 0.625), ("2026-11-02", "phrase", 2, 0.5)]
    (change,) = target["level_changes"]
    assert (change["from_level"], change["to_level"], change["reason"]) == (
        "word",
        "phrase",
        "manual",
    )
    assert change["period"] == "2026-11-02"
    assert change["at"].startswith("2026-11-03T09:00")

    daily = progress(client, child_id, group="day", start="2026-11-01", end="2026-11-05")
    by_day = [(p["period"], p["level"]) for p in daily["targets"][0]["points"]]
    assert by_day == [("2026-11-02", "word"), ("2026-11-04", "phrase")]
    assert daily["targets"][0]["level_changes"][0]["period"] == "2026-11-03"


def test_listening_exposures_never_change_accuracy(parent, clock: FakeClock) -> None:
    client, child_id, target_id = parent
    s = start_session(client, clock, child_id, day(4, 9))
    log(
        client,
        s,
        [
            exposure(target_id, day(4, 9)),
            exposure(target_id, day(4, 9)),
            scored(target_id, day(4, 9), "not_yet"),
        ],
    )
    clock.current = NOW
    body = progress(client, child_id)
    (point,) = body["targets"][0]["points"]
    assert (point["attempts"], point["accuracy"]) == (1, 0.0)
    week = body["volume"][-1]
    assert (week["sessions"], week["scored_attempts"], week["exposures"]) == (1, 1, 2)


def test_a_learned_or_archived_target_shows_only_with_data_in_range(
    parent, clock: FakeClock
) -> None:
    client, child_id, target_id = parent
    s = start_session(client, clock, child_id, day(2, 9))
    log(client, s, [scored(target_id, day(2, 9))])
    clock.current = day(3, 9)
    assert client.patch(f"/api/targets/{target_id}", json={"status": "archived"}).status_code == 200
    clock.current = NOW
    (target,) = progress(client, child_id)["targets"]
    assert target["status"] == "archived"
    assert target["level_changes"][0]["to_status"] == "archived"
    # A range before any of it: the archived target drops out.
    assert progress(client, child_id, start="2026-09-01", end="2026-09-30")["targets"] == []


# --- error types and volume --------------------------------------------------------------------


def test_error_type_trend(parent, clock: FakeClock) -> None:
    client, child_id, target_id = parent
    s1 = start_session(client, clock, child_id, day(27, 9, month=10))
    log(
        client,
        s1,
        [
            scored(target_id, day(27, 9, month=10), "not_yet", error_process_id="fronting"),
            scored(target_id, day(27, 9, month=10), "close", error_process_id="distortion"),
        ],
    )
    s2 = start_session(client, clock, child_id, day(4, 9))
    log(
        client,
        s2,
        [
            scored(target_id, day(4, 9), "not_yet", error_process_id="fronting"),
            scored(target_id, day(4, 9), "not_yet", error_process_id="fronting"),
            scored(target_id, day(4, 9), "close"),
            scored(target_id, day(4, 9), "correct"),
        ],
    )
    clock.current = NOW
    errors = progress(client, child_id)["errors"]
    assert errors["error_types"] == ["fronting", "distortion"]
    last, before = errors["periods"][-1], errors["periods"][-2]
    assert before["period"] == "2026-10-26"
    assert before["counts"] == {"fronting": 1, "distortion": 1}
    assert (last["missed"], last["untagged"], last["counts"]) == (3, 1, {"fronting": 2})


def test_volume_counts_sessions_with_practice_per_period(parent, clock: FakeClock) -> None:
    client, child_id, target_id = parent
    s1 = start_session(client, clock, child_id, day(2, 9))
    log(client, s1, [scored(target_id, day(2, 9)), scored(target_id, day(2, 9))])
    start_session(client, clock, child_id, day(3, 9))  # opened, nothing logged
    s3 = start_session(client, clock, child_id, day(4, 9))
    log(client, s3, [exposure(target_id, day(4, 9))])
    clock.current = NOW
    body = progress(client, child_id, group="day", start="2026-11-02", end="2026-11-05")
    rows = [
        (v["period"], v["sessions"], v["scored_attempts"], v["exposures"]) for v in body["volume"]
    ]
    assert rows == [
        ("2026-11-02", 1, 2, 0),
        ("2026-11-03", 0, 0, 0),
        ("2026-11-04", 1, 0, 1),
        ("2026-11-05", 0, 0, 0),
    ]


def test_periods_follow_the_time_zone_parameter(parent, clock: FakeClock) -> None:
    client, child_id, target_id = parent
    late = datetime(2026, 11, 5, 1, 0, tzinfo=UTC)  # evening of the 4th in New York
    s = start_session(client, clock, child_id, late)
    log(client, s, [scored(target_id, late)])
    clock.current = NOW
    utc = progress(client, child_id, group="day", start="2026-11-04", end="2026-11-05")
    ny = progress(
        client, child_id, group="day", start="2026-11-04", end="2026-11-05", tz="America/New_York"
    )
    assert utc["targets"][0]["points"][0]["period"] == "2026-11-05"
    assert ny["targets"][0]["points"][0]["period"] == "2026-11-04"
    assert ny["tz"] == "America/New_York"


def test_attempts_outside_the_range_are_left_out(parent, clock: FakeClock) -> None:
    client, child_id, target_id = parent
    early = start_session(client, clock, child_id, day(1, 9, month=8))  # before the 12 weeks
    log(client, early, [scored(target_id, day(1, 9, month=8))])
    s = start_session(client, clock, child_id, day(2, 9))
    log(client, s, [scored(target_id, day(2, 9))])
    clock.current = NOW
    body = progress(client, child_id)
    assert sum(v["sessions"] for v in body["volume"]) == 1
    (point,) = body["targets"][0]["points"]
    assert point["attempts"] == 1


def test_first_practice_is_the_first_try_ever_on_the_local_calendar(
    parent, clock: FakeClock
) -> None:
    """TASK-61: the screen picks its opening range from this, so it ignores the range asked."""
    client, child_id, target_id = parent
    assert progress(client, child_id)["first_practice"] is None
    start_session(client, clock, child_id, day(3, 9))  # opened, nothing logged
    clock.current = NOW
    assert progress(client, child_id)["first_practice"] is None
    late = datetime(2026, 8, 1, 2, 0, tzinfo=UTC)  # evening of 31 July in New York
    s = start_session(client, clock, child_id, late)
    log(client, s, [exposure(target_id, late)])
    s2 = start_session(client, clock, child_id, day(4, 9))
    log(client, s2, [scored(target_id, day(4, 9))])
    clock.current = NOW
    assert progress(client, child_id, start="2026-11-02")["first_practice"] == "2026-08-01"
    ny = progress(client, child_id, start="2026-11-02", tz="America/New_York")
    assert ny["first_practice"] == "2026-07-31"


def test_an_attempt_in_the_repeated_dst_hour_counts_on_its_local_day(
    parent, clock: FakeClock
) -> None:
    """New York's 2026-11-01 has 25 hours; 01:30 happens twice (TASK-38)."""
    client, child_id, target_id = parent
    first = datetime(2026, 11, 1, 5, 30, tzinfo=UTC)  # 01:30 EDT
    second = datetime(2026, 11, 1, 6, 30, tzinfo=UTC)  # 01:30 EST
    late = datetime(2026, 11, 2, 4, 30, tzinfo=UTC)  # 23:30 EST, still the 1st
    next_day = datetime(2026, 11, 2, 5, 30, tzinfo=UTC)  # 00:30 on the 2nd
    s = start_session(client, clock, child_id, first)
    clock.current = next_day  # attempts from the future are clamped to the server's time
    log(
        client,
        s,
        [
            scored(target_id, first),
            scored(target_id, second, "not_yet"),
            scored(target_id, late),
            scored(target_id, next_day),
        ],
    )
    clock.current = NOW
    body = progress(
        client, child_id, group="day", start="2026-11-01", end="2026-11-02", tz="America/New_York"
    )
    points = [(p["period"], p["attempts"], p["correct"]) for p in body["targets"][0]["points"]]
    assert points == [("2026-11-01", 3, 2), ("2026-11-02", 1, 1)]
    assert [v["scored_attempts"] for v in body["volume"]] == [3, 1]


@pytest.mark.parametrize(
    ("approach_id", "scheduler_id", "weight", "accuracy"),
    [
        ("traditional", "accuracy", 0.25, 0.3125),  # (1 + 0.25) / 4
        ("cycles", "time_based", 0.75, 0.4375),  # (1 + 0.75) / 4
    ],
)
def test_close_weight_follows_the_approach_s_scheduler_config(
    parent,
    app: FastAPI,
    db: Session,
    clock: FakeClock,
    monkeypatch: pytest.MonkeyPatch,
    approach_id: str,
    scheduler_id: str,
    weight: float,
    accuracy: float,
) -> None:
    """A fixture reference whose scheduler sets a close weight other than 0.5 (TASK-38)."""
    ref = app.state.reference
    approach = ref.approaches[approach_id]
    assert approach.scheduler.id == scheduler_id
    changed = approach.model_copy(
        update={
            "scheduler": approach.scheduler.model_copy(
                update={"config": {**approach.scheduler.config, "close_weight": weight}}
            )
        }
    )
    monkeypatch.setattr(
        app.state,
        "reference",
        dataclasses.replace(ref, approaches={**ref.approaches, approach_id: changed}),
    )
    client, child_id, target_id = parent
    s = start_session(client, clock, child_id, day(2, 9))
    log(
        client,
        s,
        [
            scored(target_id, day(2, 9), "correct"),
            scored(target_id, day(2, 9), "close"),
            scored(target_id, day(2, 9), "not_yet"),
            scored(target_id, day(2, 9), "not_yet"),
        ],
    )
    child = db.get(Child, child_id)
    assert child is not None
    child.approach_id = approach_id
    db.add(child)
    db.commit()
    clock.current = NOW
    body = progress(client, child_id)
    assert body["close_weight"] == weight
    (point,) = body["targets"][0]["points"]
    assert point["accuracy"] == pytest.approx(accuracy)


# --- range checks ------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("query", "code"),
    [
        ({"start": "2026-11-05", "end": "2026-11-01"}, "progress_range_invalid"),
        ({"start": "2023-01-01", "end": "2026-11-05"}, "progress_range_invalid"),
        ({"tz": "Mars/Olympus_Mons"}, "unknown_timezone"),
        ({"tz": "../../etc/passwd"}, "unknown_timezone"),
    ],
)
def test_bad_ranges_and_time_zones_are_refused(parent, query: dict[str, str], code: str) -> None:
    client, child_id, _ = parent
    r = client.get(f"/api/children/{child_id}/progress", params=query)
    assert r.status_code == 422, r.text
    assert r.json()["code"] == code


def test_only_an_end_date_moves_the_default_window(parent) -> None:
    client, child_id, _ = parent
    body = progress(client, child_id, end="2026-10-04")  # a Sunday
    assert (body["start"], body["end"]) == ("2026-07-13", "2026-10-04")
    assert len(body["periods"]) == 12


# --- intelligibility ---------------------------------------------------------------------------


def rate(app: FastAPI, token: str, items: list[dict[str, Any]], relation: str) -> None:
    r = TestClient(app, base_url="https://testserver").post(
        f"/api/rate/{token}", json={"rater_relation": relation, "items": items}
    )
    assert r.status_code == 201, r.text


def test_intelligibility_trend_leaves_out_unrated_probes_and_item_words(
    app: FastAPI, parent, clock: FakeClock
) -> None:
    client, child_id, _ = parent
    clock.current = day(2, 9)
    talk = client.post(f"/api/children/{child_id}/probes", json={"kind": "free_speech"}).json()
    assert (
        client.put(
            f"/api/probes/{talk['id']}/recording", files={"file": ("p.webm", WEBM, "audio/webm")}
        ).status_code
        == 200
    )
    r = client.put(
        f"/api/probes/{talk['id']}/items", json={"text": "Quokka wombat platypus numbat"}
    )
    assert r.status_code == 200, r.text
    token = client.post(f"/api/probes/{talk['id']}/rater-link", json={}).json()["rater_link"][
        "token"
    ]
    rate(
        app,
        token,
        [
            {"understood": True},
            {"understood": False, "heard": "Zorblax"},
            {"understood": True},
            {"understood": True},
        ],
        "neighbour",
    )
    clock.current = day(4, 9)
    unrated = client.post(f"/api/children/{child_id}/probes", json={"kind": "naming"})
    assert unrated.status_code == 201
    clock.current = NOW

    r = client.get(f"/api/children/{child_id}/progress")
    assert r.status_code == 200
    (point,) = r.json()["intelligibility"]
    assert point["probe_id"] == talk["id"]
    assert point["kind"] == "free_speech"
    assert (point["words_understood"], point["words_total"], point["percent_understood"]) == (
        3,
        4,
        75.0,
    )
    assert point["recorded_at"].startswith("2026-11-02T09:00")
    assert [(x["rater_relation"], x["percent"]) for x in point["ratings"]] == [("neighbour", 75.0)]
    # Redaction: no probe item word and no transcription anywhere in the response.
    text = r.text.lower()
    for word in ("quokka", "wombat", "platypus", "numbat", "zorblax"):
        assert word not in text
    for picture_word in (i["word"].lower() for i in unrated.json()["items"]):
        assert f'"{picture_word}"' not in text


# --- isolation ---------------------------------------------------------------------------------


def test_another_households_child_is_not_found(world_a: World, world_b: World) -> None:
    r = world_a.client.get(f"/api/children/{world_b.child_id}/progress")
    assert r.status_code == 404
    assert world_a.client.get(f"/api/children/{world_a.child_id}/progress").status_code == 200


def test_a_sibling_s_practice_stays_out(parent, clock: FakeClock) -> None:
    client, child_id, target_id = parent
    other = create_child(client, name="Other Testchild")["id"]
    other_target = approve_k_goal(client, other)["target_ids"][0]
    s = start_session(client, clock, other, day(4, 9))
    log(client, s, [scored(other_target, day(4, 9))])
    clock.current = NOW
    body = progress(client, child_id)
    assert [t["target_id"] for t in body["targets"]] == [target_id]
    assert body["targets"][0]["points"] == []
    assert all(v["scored_attempts"] == 0 for v in body["volume"])
