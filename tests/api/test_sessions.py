"""Sessions and attempts (SPEC 10, 20): plan and rounds, lifecycle, idempotent attempt batches."""

import uuid
from datetime import timedelta

from fastapi.testclient import TestClient
from sqlmodel import Session, select

from app.models import Attempt, PracticeSession
from tests.api.conftest import NOW, FakeClock, World, approve_k_goal, attempt_body, create_child


def _start(c: TestClient, child_id: int) -> dict:
    r = c.post(f"/api/children/{child_id}/sessions")
    assert r.status_code == 201, r.text
    return r.json()


def _post(c: TestClient, session_id: int, *attempts: dict):
    return c.post(f"/api/sessions/{session_id}/attempts", json={"attempts": list(attempts)})


def test_start_returns_plan_and_tagged_rounds(signed_in) -> None:
    c, _ = signed_in()
    child = create_child(c, approach_id="minimal_pairs")
    approve_k_goal(
        c, child["id"], kind="pattern", process_id="fronting", phoneme_id=None, position=None
    )
    s = _start(c, child["id"])
    assert s["plan"]["approach_id"] == "minimal_pairs"
    assert s["plan"]["attempt_goal"] == 40
    assert s["plan"]["skipped"] == []
    assert [r["activity_id"] for r in s["rounds"]] == ["listening", "minimal_pairs"]
    assert s["rounds"][1]["items"][0]["pair_set_id"] == "derived:fronting:key:tea"
    listening = s["rounds"][0]
    assert listening["items"] and all(i["picture"] and i["word"] for i in listening["items"])
    assert s["ended_at"] is None


def test_empty_plan_refused_with_reasons(signed_in) -> None:
    c, _ = signed_in()
    child = create_child(c)
    r = c.post(f"/api/children/{child['id']}/sessions")
    assert r.status_code == 409
    assert "no active targets" in str(r.json()["detail"])


def test_openapi_round_union_is_discriminated(client: TestClient) -> None:
    schema = client.get("/openapi.json").json()
    start = schema["components"]["schemas"]["SessionStart"]["properties"]["rounds"]["items"]
    assert start["discriminator"]["propertyName"] == "activity_id"
    assert set(start["discriminator"]["mapping"]) == {"say_it", "minimal_pairs", "listening"}


def test_start_closes_stale_session_at_last_attempt(
    world_a: World, clock: FakeClock, db: Session
) -> None:
    c = world_a.client
    clock.current = NOW + timedelta(minutes=7)
    last = str(uuid.uuid4())
    _post(c, world_a.session_id, attempt_body(last, world_a.target_id))
    clock.current = NOW + timedelta(hours=5)
    new = _start(c, world_a.child_id)
    db.expire_all()
    old = db.get(PracticeSession, world_a.session_id)
    assert old.ended_at == NOW + timedelta(minutes=7)
    assert db.get(PracticeSession, new["id"]).ended_at is None


def test_start_closes_session_without_attempts_at_its_start(
    signed_in, clock: FakeClock, db: Session
) -> None:
    c, _ = signed_in()
    child = create_child(c)
    approve_k_goal(c, child["id"])
    first = _start(c, child["id"])
    clock.current = NOW + timedelta(days=1)
    _start(c, child["id"])
    db.expire_all()
    assert db.get(PracticeSession, first["id"]).ended_at == NOW


def test_end_is_idempotent(world_a: World, clock: FakeClock) -> None:
    c = world_a.client
    clock.current = NOW + timedelta(minutes=3)
    first = c.post(f"/api/sessions/{world_a.session_id}/end")
    assert first.status_code == 200
    clock.current = NOW + timedelta(minutes=30)
    second = c.post(f"/api/sessions/{world_a.session_id}/end")
    assert second.status_code == 200
    assert first.json() == second.json()
    assert first.json()["ended_at"] is not None
    assert first.json()["attempt_count"] == 1
    assert first.json()["scored"] == {"correct": 1, "close": 0, "not_yet": 0}
    assert first.json()["suggestions"] == []


def test_end_uses_last_attempt_time(world_a: World, clock: FakeClock) -> None:
    clock.current = NOW + timedelta(hours=3)
    r = world_a.client.post(f"/api/sessions/{world_a.session_id}/end")
    # The world's one attempt was logged at NOW.
    assert r.json()["ended_at"].startswith("2026-11-05T12:00:00")


def test_same_batch_twice_logs_once(world_a: World, db: Session) -> None:
    c = world_a.client
    batch = [attempt_body(str(uuid.uuid4()), world_a.target_id) for _ in range(3)]
    first = _post(c, world_a.session_id, *batch).json()
    second = _post(c, world_a.session_id, *batch).json()
    ids = [a["client_id"] for a in batch]
    assert first == {"accepted": ids, "duplicates": []}
    assert second == {"accepted": [], "duplicates": ids}
    assert len(db.exec(select(Attempt)).all()) == 4  # 3 + the world's own


def test_partial_overlap_logs_only_new(world_a: World, db: Session) -> None:
    c = world_a.client
    a, b, n = (str(uuid.uuid4()) for _ in range(3))
    _post(
        c,
        world_a.session_id,
        attempt_body(a, world_a.target_id),
        attempt_body(b, world_a.target_id),
    )
    r = _post(
        c,
        world_a.session_id,
        attempt_body(b, world_a.target_id),
        attempt_body(n, world_a.target_id),
    ).json()
    assert r == {"accepted": [n], "duplicates": [b]}
    assert len(db.exec(select(Attempt)).all()) == 4


def test_duplicate_within_one_batch(world_a: World) -> None:
    a = str(uuid.uuid4())
    r = _post(
        world_a.client,
        world_a.session_id,
        attempt_body(a, world_a.target_id),
        attempt_body(a, world_a.target_id),
    ).json()
    assert r == {"accepted": [a], "duplicates": [a]}


def test_attempt_validation(world_a: World) -> None:
    c = world_a.client
    for bad in (
        {"activity_id": "nope"},
        {"result": "wrong"},
        {"client_id": "not-a-uuid"},
        {"error_process_id": "nope"},
        {"level": "paragraph"},
        {"activity_id": "minimal_pairs", "level": "sentence"},
        {"recording_key": world_a.picture_key},  # a picture, not a recording
    ):
        body = attempt_body(str(uuid.uuid4()), world_a.target_id) | bad
        assert _post(c, world_a.session_id, body).status_code == 422, bad
    ok = attempt_body(
        str(uuid.uuid4()), world_a.target_id, result="not_yet", error_process_id="distortion"
    )
    assert _post(c, world_a.session_id, ok).status_code == 200


def test_attempt_time_from_client_is_clamped(world_a: World, clock: FakeClock, db: Session) -> None:
    clock.current = NOW + timedelta(minutes=10)
    early, future, ok = (str(uuid.uuid4()) for _ in range(3))
    _post(
        world_a.client,
        world_a.session_id,
        attempt_body(early, world_a.target_id, created_at="2020-01-01T00:00:00Z"),
        attempt_body(future, world_a.target_id, created_at="2030-01-01T00:00:00Z"),
        attempt_body(ok, world_a.target_id, created_at="2026-11-05T12:04:00"),
    )
    times = {str(a.client_id): a.created_at for a in db.exec(select(Attempt)).all()}
    assert times[early] == NOW
    assert times[future] == NOW + timedelta(minutes=10)
    assert times[ok] == NOW + timedelta(minutes=4)


def test_late_attempts_after_end_are_kept(world_a: World, clock: FakeClock) -> None:
    """An offline batch that arrives after the session closed is still logged (once)."""
    c = world_a.client
    c.post(f"/api/sessions/{world_a.session_id}/end")
    late = str(uuid.uuid4())
    r = _post(c, world_a.session_id, attempt_body(late, world_a.target_id)).json()
    assert r["accepted"] == [late]


def test_list_sessions_and_attempts(world_a: World) -> None:
    c = world_a.client
    sessions = c.get(f"/api/children/{world_a.child_id}/sessions").json()
    assert [s["id"] for s in sessions] == [world_a.session_id]
    attempts = c.get(f"/api/sessions/{world_a.session_id}/attempts").json()
    assert [a["client_id"] for a in attempts] == [world_a.attempt_client_id]


def test_recent_attempts_feed_selection(world_a: World) -> None:
    """The word attempted last comes after fresh words in the next session."""
    s = _start(world_a.client, world_a.child_id)
    first_items = [i["word_id"] for i in s["rounds"][0]["items"]]
    assert first_items[0] != "key"


def test_recent_attempts_are_in_arrival_order(
    world_a: World, clock: FakeClock, db: Session
) -> None:
    """Finding 6: a retried batch with earlier client times doesn't jump ahead of attempts that
    arrived after it was first sent."""
    from app.api.sessions import recent_attempts

    clock.current = NOW + timedelta(minutes=10)
    newer, retried = str(uuid.uuid4()), str(uuid.uuid4())
    _post(
        world_a.client,
        world_a.session_id,
        attempt_body(newer, world_a.target_id, word_id="cat", created_at="2026-11-05T12:09:00Z"),
    )
    # A batch retried after "newer" was logged, stamped earlier by its device clock.
    _post(
        world_a.client,
        world_a.session_id,
        attempt_body(retried, world_a.target_id, word_id="cup", created_at="2026-11-05T12:05:00Z"),
    )
    recent = recent_attempts(db, world_a.child_id)
    assert [a.word_id for a in recent[:2]] == ["cup", "cat"]


def test_recent_attempts_skip_exposures_before_the_limit(world_a: World, db: Session) -> None:
    """TASK-11 fix round 1 (SPEC 9.3): exposures are not recent use, so the newest exposures
    never push scored attempts out of the word rotation's window."""
    from app.api.sessions import RECENT_ATTEMPTS, recent_attempts

    scored = [str(uuid.uuid4()) for _ in range(RECENT_ATTEMPTS)]
    for cid in scored:
        _post(world_a.client, world_a.session_id, attempt_body(cid, world_a.target_id))
    for _ in range(20):
        _post(
            world_a.client,
            world_a.session_id,
            _exposure(str(uuid.uuid4()), world_a.target_id),
        )
    recent = recent_attempts(db, world_a.child_id)
    assert len(recent) == RECENT_ATTEMPTS
    assert all(a.result is not None for a in recent)
    assert all(a.activity_id != "listening" for a in recent)


# --- Listening exposures (SPEC 9.3, TASK-11) ------------------------------------------------------


def _exposure(client_id: str, target_id: int, **kw) -> dict:
    return attempt_body(client_id, target_id, activity_id="listening", result=None) | kw


def test_listening_logs_exposures_with_a_null_result(world_a: World, db: Session) -> None:
    c = world_a.client
    ok = _exposure(str(uuid.uuid4()), world_a.target_id)
    phrase = _exposure(str(uuid.uuid4()), world_a.target_id, level="phrase")
    assert _post(c, world_a.session_id, ok, phrase).status_code == 200
    logged = {str(a.client_id): a for a in db.exec(select(Attempt)).all()}
    assert logged[ok["client_id"]].result is None
    assert logged[ok["client_id"]].activity_id == "listening"


def test_null_results_only_for_listening(world_a: World) -> None:
    c = world_a.client
    for bad in (
        attempt_body(str(uuid.uuid4()), world_a.target_id, result=None),  # say it
        attempt_body(
            str(uuid.uuid4()), world_a.target_id, activity_id="minimal_pairs", result=None
        ),
        _exposure(str(uuid.uuid4()), world_a.target_id, result="correct"),  # listening scored
    ):
        r = _post(c, world_a.session_id, bad)
        assert r.status_code == 422, bad
        assert r.json()["code"] == "invalid_attempts"


def test_summary_counts_exposures_apart_from_attempts(world_a: World) -> None:
    c = world_a.client
    batch = [_exposure(str(uuid.uuid4()), world_a.target_id) for _ in range(5)]
    batch.append(attempt_body(str(uuid.uuid4()), world_a.target_id, result="close"))
    assert _post(c, world_a.session_id, *batch).status_code == 200
    summary = c.post(f"/api/sessions/{world_a.session_id}/end").json()
    # The world's own correct attempt plus one close; five words heard.
    assert summary["attempt_count"] == 2
    assert summary["exposure_count"] == 5
    assert summary["scored"] == {"correct": 1, "close": 1, "not_yet": 0}
    listed = c.get(f"/api/children/{world_a.child_id}/sessions").json()
    assert (listed[0]["attempt_count"], listed[0]["exposure_count"]) == (2, 5)


def _play(c: TestClient, session: dict) -> None:
    """Play every round as kid mode would: an exposure per listening word, a score per item."""
    attempts = []
    for rnd in session["rounds"]:
        for item in rnd["items"]:
            word = item.get("word_id") or item.get("intended_word_id")
            scored = rnd["activity_id"] != "listening"
            attempts.append(
                attempt_body(
                    str(uuid.uuid4()),
                    int(rnd["target_id"]),
                    word_id=word,
                    activity_id=rnd["activity_id"],
                    level=rnd["level"],
                    result="correct" if scored else None,
                )
            )
    assert _post(c, session["id"], *attempts).status_code == 200


def test_every_approach_plans_and_plays_end_to_end(signed_in) -> None:
    """Stage 2 (SPEC 21): each approach's session template plans through its scheduler, every
    round builds, and a played session logs and ends with exposures kept apart from the attempt
    goal; the end evaluates with the approach's scheduler (TASK-12)."""
    c, _ = signed_in()
    fronting = {"kind": "pattern", "process_id": "fronting", "phoneme_id": None, "position": None}
    picks = {"traditional": {}, "minimal_pairs": fronting, "cycles": fronting}
    # All correct: the accuracy schedulers' window fills (40 tries) and suggests a move up;
    # minimal pairs runs word only, so its move up is to mastered. Cycles' first turn is its
    # baseline: no suggestion.
    suggested = {
        "traditional": [("level_up", "phrase")],
        "minimal_pairs": [("level_up", None)],
        "cycles": [],
    }
    expected = {
        "traditional": ["say_it"],
        "minimal_pairs": ["listening", "minimal_pairs"],
        "cycles": ["listening", "say_it", "listening"],
    }
    for approach, pick in picks.items():
        child = create_child(c, approach_id=approach)
        approve_k_goal(c, child["id"], **pick)
        s = _start(c, child["id"])
        assert [r["activity_id"] for r in s["rounds"]] == expected[approach], approach
        _play(c, s)
        summary = c.post(f"/api/sessions/{s['id']}/end").json()
        heard = sum(len(r["items"]) for r in s["rounds"] if r["activity_id"] == "listening")
        assert summary["attempt_count"] == s["plan"]["attempt_goal"], approach
        assert summary["exposure_count"] == heard, approach
        assert (heard > 0) == ("listening" in expected[approach])
        got = [(x["kind"], x["detail"]["to_level"]) for x in summary["suggestions"]]
        assert got == suggested[approach], approach


def test_three_approaches_run_end_to_end_with_a_switch(signed_in, clock: FakeClock) -> None:
    """Stage 2 done when (SPEC 21, TASK-14): for each approach a child gets a goal, plays a
    session (exposures where the template listens), ends it, the parent approves the
    scheduler's suggestion (Cycles: the rotation moves on by itself), switches approach, and
    the next session plans under the new approach."""
    c, _ = signed_in()
    fronting = {"kind": "pattern", "process_id": "fronting", "phoneme_id": None, "position": None}
    stopping = fronting | {"process_id": "stopping"}
    minutes = iter(range(1, 1000))

    def tick() -> None:
        clock.current = NOW + timedelta(minutes=next(minutes))

    def play_and_end(child_id: int) -> tuple[dict, dict]:
        tick()
        s = _start(c, child_id)
        _play(c, s)
        tick()
        summary = c.post(f"/api/sessions/{s['id']}/end").json()
        assert summary["attempt_count"] == s["plan"]["attempt_goal"]
        listens = any(r["activity_id"] == "listening" for r in s["rounds"])
        assert (summary["exposure_count"] > 0) == listens
        return s, summary

    def approve(summary: dict, kind: str, to_level: str | None) -> dict:
        [sug] = summary["suggestions"]
        assert (sug["kind"], sug["detail"]["to_level"]) == (kind, to_level)
        tick()
        r = c.post(f"/api/suggestions/{sug['id']}/approve")
        assert r.status_code == 200, r.text
        return sug

    def switch(child_id: int, approach_id: str) -> None:
        tick()
        r = c.post(f"/api/children/{child_id}/approach", json={"approach_id": approach_id})
        assert r.status_code == 200, r.text

    def reasons(tid: int) -> list[tuple[str, str, str]]:
        history = c.get(f"/api/targets/{tid}/level-changes").json()
        return [(h["reason"], h["from_level"], h["to_level"]) for h in history]

    def rounds(s: dict) -> list[tuple[str, int, str]]:
        return [(r["activity_id"], int(r["target_id"]), r["level"]) for r in s["rounds"]]

    # Traditional: level up to phrases, approved; then minimal pairs, which runs words only.
    child = create_child(c, approach_id="traditional")["id"]
    k = approve_k_goal(c, child)["target_ids"][0]
    _, summary = play_and_end(child)
    approve(summary, "level_up", "phrase")
    assert c.get(f"/api/targets/{k}").json()["level"] == "phrase"
    switch(child, "minimal_pairs")
    assert reasons(k) == [("scheduler", "word", "phrase"), ("approach_change", "phrase", "word")]
    tick()
    s = _start(c, child)
    assert rounds(s) == [("listening", k, "word"), ("minimal_pairs", k, "word")]

    # Minimal pairs: word is its only level, so the move up is to learned; approved. A second
    # goal, then Cycles takes both patterns and plans one turn.
    child = create_child(c, approach_id="minimal_pairs")["id"]
    first = approve_k_goal(c, child, **fronting)["target_ids"][0]
    _, summary = play_and_end(child)
    approve(summary, "level_up", None)
    assert c.get(f"/api/targets/{first}").json()["status"] == "mastered"
    second = approve_k_goal(c, child, **stopping)["target_ids"][0]
    switch(child, "cycles")
    assert c.get(f"/api/targets/{first}").json()["status"] == "mastered"
    assert reasons(first)[-1] == ("approach_change", "word", "word")
    tick()
    s = _start(c, child)
    assert [(a, t) for a, t, _ in rounds(s)] == [
        ("listening", second),
        ("say_it", second),
        ("listening", second),
    ]

    # Cycles: three sessions on the first target, then the rotation moves on to the second
    # (no approval: rotation is the method). Then minimal pairs plans both every session.
    child = create_child(c, approach_id="cycles")["id"]
    first = approve_k_goal(c, child, **fronting)["target_ids"][0]
    second = approve_k_goal(c, child, **stopping)["target_ids"][0]
    turns = []
    for _ in range(4):
        s, summary = play_and_end(child)
        turns.append({t for _, t, _ in rounds(s)})
        assert summary["suggestions"] == []  # first turns are baselines
    assert turns == [{first}, {first}, {first}, {second}]
    switch(child, "minimal_pairs")
    tick()
    s = _start(c, child)
    assert {a for a, _, _ in rounds(s)} == {"listening", "minimal_pairs"}
    assert {t for _, t, _ in rounds(s)} == {first, second}
