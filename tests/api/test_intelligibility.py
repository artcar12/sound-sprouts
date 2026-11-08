"""Intelligibility probes, rater links and goal source 4 (SPEC 13, 18, 8; TASK-16).

Parent routes are household-scoped like every other route (the route-table sweeps in
test_isolation.py cover them through World's probe, link and rating). The rater routes take a
probe's token instead of a session: these tests prove the token gate (unknown, malformed,
expired, revoked and deleted all answer the same 404), that the token serves only that
probe's words and recording, and that a rating stores per-item verdicts and a relation but
never a name. The LLM is a replay of hand-written replies. Children, words and relations are
invented.
"""

import json
import logging
from datetime import timedelta
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlmodel import Session, select

from app.llm import LLMClient, ReplayCompletion
from app.main import RaterTokenFilter
from app.models import Goal, IntelligibilityProbe, MediaFile, ProbeRating
from tests.api.conftest import MP4, NOW, PNG, WEBM, FakeClock, create_child

# --- helpers ----------------------------------------------------------------------------------


def rater(app: FastAPI) -> TestClient:
    """Someone with only the link: no login cookie and no CSRF header."""
    return TestClient(app, base_url="https://testserver")


def new_probe(client: TestClient, child_id: int, **body: Any) -> dict[str, Any]:
    r = client.post(f"/api/children/{child_id}/probes", json={"kind": "naming"} | body)
    assert r.status_code == 201, r.text
    return r.json()


def record(client: TestClient, probe_id: int, data: bytes = WEBM, name: str = "probe.webm"):
    return client.put(
        f"/api/probes/{probe_id}/recording", files={"file": (name, data, "audio/webm")}
    )


def link(client: TestClient, probe_id: int, **body: Any) -> dict[str, Any]:
    r = client.post(f"/api/probes/{probe_id}/rater-link", json=body)
    assert r.status_code == 200, r.text
    return r.json()["rater_link"]


def ready_probe(client: TestClient, child_id: int) -> tuple[dict[str, Any], str]:
    """A naming probe with a recording and a live link: (probe, token)."""
    probe = new_probe(client, child_id)
    assert record(client, probe["id"]).status_code == 200
    return probe, link(client, probe["id"])["token"]


def verdicts(n: int, understood: int, heard: str | None = None) -> list[dict[str, Any]]:
    return [
        {"understood": i < understood, "heard": None if i < understood else heard} for i in range(n)
    ]


def rate(app: FastAPI, token: str, items: list[dict[str, Any]], relation: str = "grandparent"):
    return rater(app).post(f"/api/rate/{token}", json={"rater_relation": relation, "items": items})


@pytest.fixture
def parent(signed_in) -> tuple[TestClient, int]:
    client, _household = signed_in("probes")
    return client, create_child(client)["id"]


# --- probes -----------------------------------------------------------------------------------


def test_naming_probe_has_picture_items_and_takes_a_recording(
    app: FastAPI, db: Session, parent
) -> None:
    client, child_id = parent
    probe = new_probe(client, child_id)
    assert probe["kind"] == "naming" and probe["child_id"] == child_id
    assert len(probe["items"]) == 15  # the default
    assert all(i["word_id"] and i["word"] and i["picture"] for i in probe["items"])
    assert all(not i["word_id"].startswith("hw:") for i in probe["items"])
    assert probe["recording_key"] is None and probe["rater_link"] is None
    assert probe["ratings"] == [] and probe["percent_understood"] is None

    r = record(client, probe["id"])
    assert r.status_code == 200, r.text
    key = r.json()["recording_key"]
    media = db.get(MediaFile, key)
    assert media is not None and media.kind == "probe" and media.content_type == "audio/webm"
    assert client.get(f"/api/media/{key}").content == WEBM

    # One recording per probe: a new upload replaces the old one, row and file.
    old_path = app.state.settings.media_dir / str(media.household_id) / key
    assert old_path.is_file()
    r = record(client, probe["id"], MP4, "probe.mp4")
    assert r.status_code == 200
    assert r.json()["recording_key"] != key
    db.expire_all()
    assert db.get(MediaFile, key) is None and not old_path.exists()

    listed = client.get(f"/api/children/{child_id}/probes").json()
    assert [p["id"] for p in listed] == [probe["id"]]
    assert (
        client.get(f"/api/probes/{probe['id']}").json()["recording_key"]
        == r.json()["recording_key"]
    )


def test_recording_upload_checks_the_file(parent) -> None:
    client, child_id = parent
    probe = new_probe(client, child_id)
    r = client.put(
        f"/api/probes/{probe['id']}/recording", files={"file": ("p.png", PNG, "image/png")}
    )
    assert r.status_code == 415 and r.json()["code"] == "expected_audio"
    r = client.put(f"/api/probes/{probe['id']}/recording", files={"file": ("p.webm", b"", "x")})
    assert r.status_code == 422 and r.json()["code"] == "file_empty"
    r = client.put(f"/api/probes/{probe['id']}/recording")
    assert r.status_code == 422


@pytest.mark.parametrize(("count", "status"), [(9, 422), (10, 201), (20, 201), (21, 422)])
def test_item_count_is_ten_to_twenty(parent, count: int, status: int) -> None:
    client, child_id = parent
    r = client.post(
        f"/api/children/{child_id}/probes", json={"kind": "naming", "item_count": count}
    )
    assert r.status_code == status, r.text
    if status == 201:
        assert len(r.json()["items"]) == count


def test_probes_list_newest_first(parent, clock: FakeClock) -> None:
    client, child_id = parent
    first = new_probe(client, child_id)
    clock.current = NOW + timedelta(days=7)
    second = new_probe(client, child_id, kind="free_speech")
    listed = client.get(f"/api/children/{child_id}/probes").json()
    assert [p["id"] for p in listed] == [second["id"], first["id"]]


def test_free_talk_items_are_the_words_the_parent_types(parent) -> None:
    client, child_id = parent
    probe = new_probe(client, child_id, kind="free_speech")
    assert probe["items"] == []
    url = f"/api/probes/{probe['id']}/items"
    r = client.put(url, json={"text": "I want the big “red” truck!"})
    assert r.status_code == 200, r.text
    assert [i["word"] for i in r.json()["items"]] == ["I", "want", "the", "big", "red", "truck"]
    assert all(i["word_id"] is None and i["picture"] is None for i in r.json()["items"])

    r = client.put(url, json={"text": " ... "})
    assert r.status_code == 422 and r.json()["code"] == "probe_items_empty"
    r = client.put(url, json={"text": "go " * 101})
    assert r.status_code == 422 and r.json()["code"] == "probe_items_too_many"
    assert r.json()["params"] == {"max": 100}

    naming = new_probe(client, child_id)
    r = client.put(f"/api/probes/{naming['id']}/items", json={"text": "cat dog"})
    assert r.status_code == 409 and r.json()["code"] == "probe_items_naming"


def set_terms(client: TestClient, child_id: int, *terms: tuple[str, str]) -> None:
    household_id = client.get(f"/api/children/{child_id}").json()["household_id"]
    body = {"terms": [{"kind": k, "text": t} for k, t in terms]}
    r = client.put(f"/api/households/{household_id}/redaction-terms", json=body)
    assert r.status_code == 200, r.text


def test_typed_words_the_redactor_changes_are_refused(signed_in) -> None:
    """The listener sees the typed words (SPEC 13, 18), so the child's name or nickname, a
    sibling on the redaction list (also of several words) or a date is refused, each named
    once, and nothing is stored."""
    client, _ = signed_in("private")
    child_id = create_child(client, nicknames=["Bunbun"])["id"]
    set_terms(client, child_id, ("sibling", "Pipkin"), ("sibling", "Mary Ann"))
    probe = new_probe(client, child_id, kind="free_speech")
    url = f"/api/probes/{probe['id']}/items"
    for text, words in (
        ("Testy want juice", ["Testy"]),
        ("more bunbun please, Bunbun!", ["bunbun", "Bunbun"]),
        ("go pipkin go", ["pipkin"]),
        ("where Mary Ann go", ["Mary Ann"]),
        ("cake on 3/14/2022", ["3/14/2022"]),
    ):
        r = client.put(url, json={"text": text})
        assert r.status_code == 422, (text, r.text)
        assert r.json()["code"] == "probe_items_private"
        assert r.json()["params"] == {"words": words}, text
    assert client.get(f"/api/probes/{probe['id']}").json()["items"] == []
    r = client.put(url, json={"text": "Mary wants an apple"})  # one part of a sibling's name
    assert r.status_code == 200, r.text


def test_recording_and_words_stay_while_a_link_is_out(
    app: FastAPI, parent, clock: FakeClock
) -> None:
    """A listener may have the page open: changing the words under them would store their
    verdicts against words they never saw (SPEC 13). Stopping the link, or its expiry,
    allows changes again; the new link carries the new words."""
    client, child_id = parent
    probe = new_probe(client, child_id, kind="free_speech")
    record(client, probe["id"])
    url = f"/api/probes/{probe['id']}/items"
    assert client.put(url, json={"text": "more juice please"}).status_code == 200
    token = link(client, probe["id"])["token"]
    for r in (record(client, probe["id"]), client.put(url, json={"text": "less milk now"})):
        assert r.status_code == 409 and r.json()["code"] == "probe_link_live"
    seen = rater(app).get(f"/api/rate/{token}").json()["items"]
    assert [w["word"] for w in seen] == ["more", "juice", "please"]

    assert client.delete(f"/api/probes/{probe['id']}/rater-link").status_code == 200
    assert client.put(url, json={"text": "less milk now"}).status_code == 200
    token = link(client, probe["id"], days=1)["token"]
    assert [w["word"] for w in rater(app).get(f"/api/rate/{token}").json()["items"]] == [
        "less",
        "milk",
        "now",
    ]
    clock.current = NOW + timedelta(days=2)  # expired: editable again
    assert record(client, probe["id"]).status_code == 200


def test_too_few_picturable_words(app: FastAPI, parent, monkeypatch: pytest.MonkeyPatch) -> None:
    import app.api.intelligibility as module
    from app.engine.probes import TooFewWords

    def none(*args: object, **kw: object) -> list[object]:
        raise TooFewWords(4)

    monkeypatch.setattr(module, "naming_items", none)
    client, child_id = parent
    r = client.post(f"/api/children/{child_id}/probes", json={"kind": "naming"})
    assert r.status_code == 409 and r.json()["code"] == "probe_too_few_words"
    assert r.json()["params"] == {"available": 4, "needed": 15}


# --- rater links ------------------------------------------------------------------------------


def test_link_needs_a_recording_and_items(parent) -> None:
    client, child_id = parent
    probe = new_probe(client, child_id, kind="free_speech")
    r = client.post(f"/api/probes/{probe['id']}/rater-link", json={})
    assert r.status_code == 409 and r.json()["code"] == "probe_not_ready"
    assert r.json()["params"] == {"missing": ["recording", "items"]}
    record(client, probe["id"])
    r = client.post(f"/api/probes/{probe['id']}/rater-link", json={})
    assert r.json()["params"] == {"missing": ["items"]}
    client.put(f"/api/probes/{probe['id']}/items", json={"text": "more juice"})
    assert client.post(f"/api/probes/{probe['id']}/rater-link", json={}).status_code == 200


def test_link_create_renew_revoke(app: FastAPI, parent, clock: FakeClock) -> None:
    client, child_id = parent
    probe, token = ready_probe(client, child_id)
    got = client.get(f"/api/probes/{probe['id']}").json()["rater_link"]
    assert got["token"] == token and len(token) >= 40
    assert got["expires_at"].startswith((NOW + timedelta(days=14)).date().isoformat())
    assert got["expired"] is False

    short = link(client, probe["id"], days=3)  # renew: a new token, the old one stops
    assert short["token"] != token
    assert short["expires_at"].startswith((NOW + timedelta(days=3)).date().isoformat())
    assert rater(app).get(f"/api/rate/{token}").status_code == 404
    assert rater(app).get(f"/api/rate/{short['token']}").status_code == 200

    for days in (0, 61):
        r = client.post(f"/api/probes/{probe['id']}/rater-link", json={"days": days})
        assert r.status_code == 422

    clock.current = NOW + timedelta(days=4)
    assert client.get(f"/api/probes/{probe['id']}").json()["rater_link"]["expired"] is True

    r = client.delete(f"/api/probes/{probe['id']}/rater-link")
    assert r.status_code == 200 and r.json()["rater_link"] is None
    assert rater(app).get(f"/api/rate/{short['token']}").status_code == 404


def test_rater_sees_only_the_words_and_the_recording(app: FastAPI, parent) -> None:
    client, child_id = parent
    probe, token = ready_probe(client, child_id)
    bare = rater(app)
    r = bare.get(f"/api/rate/{token}")
    assert r.status_code == 200, r.text
    body = r.json()
    assert set(body) == {"kind", "items", "has_recording", "already_rated", "expires_at"}
    assert body["kind"] == "naming" and body["has_recording"] is True
    assert body["already_rated"] is False
    assert body["items"] == [{"word": i["word"]} for i in probe["items"]]
    key = client.get(f"/api/probes/{probe['id']}").json()["recording_key"]
    for private in ("Testy", "probes household", "word_id", "child_id", key):
        assert private not in r.text

    audio = bare.get(f"/api/rate/{token}/recording")
    assert audio.status_code == 200 and audio.content == WEBM
    assert audio.headers["content-type"] == "audio/webm"
    assert audio.headers["x-content-type-options"] == "nosniff"
    assert "no-store" in audio.headers["cache-control"]
    # The token is not a login: the household media endpoint still wants a session.
    assert bare.get(f"/api/media/{key}").status_code == 401


def test_token_gate_answers_the_same_404(
    app: FastAPI, db: Session, parent, clock: FakeClock
) -> None:
    client, child_id = parent
    probe, token = ready_probe(client, child_id)
    bare = rater(app)
    items = verdicts(15, 15)

    def refused(t: str) -> None:
        for r in (
            bare.get(f"/api/rate/{t}"),
            bare.get(f"/api/rate/{t}/recording"),
            bare.post(f"/api/rate/{t}", json={"rater_relation": "aunt", "items": items}),
        ):
            assert r.status_code == 404, (t, r.status_code)
            assert r.json() == {"detail": "Not Found", "code": "not_found", "params": {}}

    refused("x" * 43)  # unknown
    refused("short")  # not token-shaped
    refused(token[:-1] + ".")
    clock.current = NOW + timedelta(days=14)  # expires exactly now
    refused(token)
    clock.current = NOW
    assert bare.get(f"/api/rate/{token}").status_code == 200
    client.delete(f"/api/probes/{probe['id']}/rater-link")
    refused(token)  # revoked
    token = link(client, probe["id"])["token"]
    assert client.delete(f"/api/probes/{probe['id']}").status_code == 204
    refused(token)  # probe deleted
    assert db.exec(select(ProbeRating)).all() == []


def test_rating_stores_verdicts_and_relation_never_a_name(
    app: FastAPI, db: Session, parent
) -> None:
    client, child_id = parent
    probe, token = ready_probe(client, child_id)
    items = verdicts(15, 12, heard="tootie")
    r = rater(app).post(
        f"/api/rate/{token}", json={"rater_relation": "  family friend ", "items": items}
    )
    assert r.status_code == 201, r.text
    assert r.json() == {"words_total": 15, "words_understood": 12}

    row = db.exec(select(ProbeRating)).one()
    assert row.probe_id == probe["id"] and row.rater_relation == "family friend"
    assert (row.words_total, row.words_understood) == (15, 12)
    assert row.items[0] == {"word": probe["items"][0]["word"], "understood": True, "heard": None}
    assert row.items[14] == {
        "word": probe["items"][14]["word"],
        "understood": False,
        "heard": "tootie",
    }
    assert row.rated_at == NOW
    assert not hasattr(row, "rater_name") and "name" not in json.dumps(row.items)

    rating = client.get(f"/api/probes/{probe['id']}").json()["ratings"][0]
    assert rating["rater_relation"] == "family friend" and rating["percent"] == 80.0
    assert rating["items"][14]["heard"] == "tootie"
    assert rater(app).get(f"/api/rate/{token}").json()["already_rated"] is True


@pytest.mark.parametrize(
    ("change", "code"),
    [
        ({"rater_name": "Someone"}, "invalid_request"),  # no name field anywhere
        ({"rater_relation": ""}, "invalid_request"),
        ({"rater_relation": "x" * 41}, "invalid_request"),
        ({"items": verdicts(14, 14)}, "rating_items_mismatch"),
        ({"items": [{"understood": True, "heard": "x" * 81}] * 15}, "invalid_request"),
        ({"items": [{"understood": True, "name": "x"}] * 15}, "invalid_request"),
    ],
)
def test_bad_ratings_store_nothing(
    app: FastAPI, db: Session, parent, change: dict[str, Any], code: str
) -> None:
    client, child_id = parent
    _probe, token = ready_probe(client, child_id)
    body = {"rater_relation": "neighbour", "items": verdicts(15, 15)} | change
    r = rater(app).post(f"/api/rate/{token}", json=body)
    assert r.status_code == 422 and r.json()["code"] == code, r.text
    if code == "rating_items_mismatch":
        assert r.json()["params"] == {"expected": 15}
    assert db.exec(select(ProbeRating)).all() == []


def test_percent_is_read_from_the_items(app: FastAPI, db: Session, parent) -> None:
    client, child_id = parent
    probe, token = ready_probe(client, child_id)
    assert rate(app, token, verdicts(15, 6)).status_code == 201
    assert rate(app, token, verdicts(15, 9), relation="teacher").status_code == 201
    row = db.exec(select(ProbeRating).where(ProbeRating.rater_relation == "teacher")).one()
    row.words_understood, row.words_total = 15, 15  # stored totals that disagree with items
    db.add(row)
    db.commit()
    got = client.get(f"/api/probes/{probe['id']}").json()
    by = {r["rater_relation"]: r for r in got["ratings"]}
    assert (by["teacher"]["words_understood"], by["teacher"]["words_total"]) == (9, 15)
    assert by["teacher"]["percent"] == 60.0 and by["grandparent"]["percent"] == 40.0
    # Per probe: every rater's words together.
    assert (got["words_understood"], got["words_total"], got["percent_understood"]) == (
        15,
        30,
        50.0,
    )


def test_several_raters_share_a_link_up_to_a_limit(app: FastAPI, parent) -> None:
    client, child_id = parent
    _probe, token = ready_probe(client, child_id)
    for i in range(10):
        assert rate(app, token, verdicts(15, i), relation=f"rater {i}").status_code == 201
    r = rate(app, token, verdicts(15, 1))
    assert r.status_code == 409 and r.json()["code"] == "rating_limit"
    assert r.json()["params"] == {"max": 10}


def test_a_rated_probe_keeps_its_recording_and_items(app: FastAPI, parent) -> None:
    client, child_id = parent
    probe = new_probe(client, child_id, kind="free_speech")
    record(client, probe["id"])
    client.put(f"/api/probes/{probe['id']}/items", json={"text": "more juice please"})
    token = link(client, probe["id"])["token"]
    assert rate(app, token, verdicts(3, 2)).status_code == 201
    r = record(client, probe["id"])
    assert r.status_code == 409 and r.json()["code"] == "probe_rated"
    r = client.put(f"/api/probes/{probe['id']}/items", json={"text": "other words"})
    assert r.status_code == 409 and r.json()["code"] == "probe_rated"


def test_rater_post_needs_no_session_or_csrf_header(app: FastAPI, parent) -> None:
    client, child_id = parent
    _probe, token = ready_probe(client, child_id)
    bare = rater(app)
    assert "X-Requested-With" not in bare.headers and not bare.cookies
    assert rate(app, token, verdicts(15, 15)).status_code == 201


def test_delete_probe_removes_recording_ratings_and_link(app: FastAPI, db: Session, parent) -> None:
    client, child_id = parent
    probe, token = ready_probe(client, child_id)
    rate(app, token, verdicts(15, 10))
    key = client.get(f"/api/probes/{probe['id']}").json()["recording_key"]
    media = db.get(MediaFile, key)
    assert media is not None
    path = app.state.settings.media_dir / str(media.household_id) / key
    assert client.delete(f"/api/probes/{probe['id']}").status_code == 204
    db.expire_all()
    assert db.get(MediaFile, key) is None and not path.exists()
    assert db.exec(select(ProbeRating)).all() == []
    assert client.get(f"/api/probes/{probe['id']}").status_code == 404
    assert rater(app).get(f"/api/rate/{token}").status_code == 404


def test_parent_deletes_a_rating(app: FastAPI, db: Session, parent) -> None:
    client, child_id = parent
    probe, token = ready_probe(client, child_id)
    rate(app, token, verdicts(15, 3), relation="junk")
    rating_id = client.get(f"/api/probes/{probe['id']}").json()["ratings"][0]["id"]
    assert client.delete(f"/api/probe-ratings/{rating_id}").status_code == 204
    assert client.get(f"/api/probes/{probe['id']}").json()["ratings"] == []
    assert client.delete(f"/api/probe-ratings/{rating_id}").status_code == 404


def test_deleting_the_child_removes_probe_recordings(app: FastAPI, db: Session, parent) -> None:
    client, child_id = parent
    probe, token = ready_probe(client, child_id)
    assert rate(app, token, verdicts(15, 9)).status_code == 201
    key = client.get(f"/api/probes/{probe['id']}").json()["recording_key"]
    media = db.get(MediaFile, key)
    assert media is not None
    path = app.state.settings.media_dir / str(media.household_id) / key
    assert path.is_file()
    assert len(db.exec(select(ProbeRating)).all()) == 1
    assert client.delete(f"/api/children/{child_id}").status_code == 204
    db.expire_all()
    assert db.get(MediaFile, key) is None and not path.exists()
    assert db.exec(select(IntelligibilityProbe)).all() == []
    assert db.exec(select(ProbeRating)).all() == []
    assert rater(app).get(f"/api/rate/{token}").status_code == 404


def test_the_token_never_reaches_the_access_log(app: FastAPI, parent) -> None:
    client, child_id = parent
    _probe, token = ready_probe(client, child_id)
    flt = RaterTokenFilter()
    for path in (f"/api/rate/{token}", f"/api/rate/{token}/recording", f"/rate/{token}"):
        record_ = logging.LogRecord(
            "uvicorn.access",
            logging.INFO,
            __file__,
            1,
            '%s - "%s %s HTTP/%s" %d',
            ("127.0.0.1:1", "GET", path + "?x=1", "1.1", 200),
            None,
        )
        assert flt.filter(record_) is True
        assert token not in record_.getMessage()
        assert "/rate/[token]" in record_.getMessage()
    assert any(isinstance(f, RaterTokenFilter) for f in logging.getLogger("uvicorn.access").filters)


# --- goal source 4 ----------------------------------------------------------------------------


@pytest.fixture
def replay(app: FastAPI):
    def install(*replies: str | BaseException) -> ReplayCompletion:
        completion = ReplayCompletion(replies)
        settings = app.state.settings.model_copy(update={"llm_model": "replay/model"})
        app.state.llm = LLMClient(settings, completion)
        return completion

    return install


def proposal(*targets: dict[str, Any], approach: str | None = "minimal_pairs") -> str:
    return json.dumps({"targets": list(targets), "unmapped": [], "suggested_approach_id": approach})


FRONTING = {
    "kind": "pattern",
    "process_id": "fronting",
    "reason": "cookie and car were not understood; both start with k",
}


def rated_free_talk(app: FastAPI, client: TestClient, child_id: int) -> int:
    """Free talk 'cookie car sun Biscuit': cookie and car missed, sun understood, Biscuit
    missed and heard as the child's own name. Biscuit goes on the redaction list after the
    rating (typing a listed word is refused), so neither may reach the prompt."""
    probe = new_probe(client, child_id, kind="free_speech")
    record(client, probe["id"])
    r = client.put(f"/api/probes/{probe['id']}/items", json={"text": "cookie car sun Biscuit"})
    assert r.status_code == 200, r.text
    token = link(client, probe["id"])["token"]
    items = [
        {"understood": False, "heard": "tootie"},
        {"understood": False, "heard": None},
        {"understood": True, "heard": None},
        {"understood": False, "heard": "Testy McTestface"},
    ]
    assert rate(app, token, items, relation="neighbour").status_code == 201
    household_id = client.get(f"/api/children/{child_id}").json()["household_id"]
    terms = {"terms": [{"kind": "sibling", "text": "Biscuit"}]}
    assert client.put(f"/api/households/{household_id}/redaction-terms", json=terms).is_success
    return probe["id"]


def test_source_four_needs_ratings(replay, parent) -> None:
    completion = replay(proposal(FRONTING))
    client, child_id = parent
    new_probe(client, child_id)  # a probe, but nobody rated it
    r = client.post(f"/api/children/{child_id}/goals/from-intelligibility", json={})
    assert r.status_code == 409 and r.json()["code"] == "intelligibility_no_ratings"
    assert completion.calls == []


def test_source_four_drafts_a_goal_from_the_ratings(
    app: FastAPI, db: Session, replay, signed_in
) -> None:
    client, _ = signed_in("source4")
    child_id = create_child(client, approach_id="minimal_pairs")["id"]
    rated_free_talk(app, client, child_id)
    completion = replay(proposal(FRONTING))
    r = client.post(f"/api/children/{child_id}/goals/from-intelligibility", json={})
    assert r.status_code == 201, r.text
    goal = r.json()
    assert goal["source"] == "intelligibility" and goal["status"] == "draft"
    assert [(t["kind"], t["process"]["id"]) for t in goal["targets"]] == [("pattern", "fronting")]
    assert goal["targets"][0]["words"]  # word lists come from the bank
    assert goal["suggested_approach"]["id"] == "minimal_pairs"
    reasons = [n for n in goal["notes"] if n["code"] == "intelligibility_reason"]
    assert reasons and reasons[0]["params"]["reason"] == FRONTING["reason"]
    assert reasons[0]["params"]["target"]["process_id"] == "fronting"

    system, user = (m["content"] for m in completion.calls[0]["messages"])
    assert "Velar fronting" in system
    assert "cookie" in user and "tootie" in user and "car" in user
    assert "months" in user and "Testy" not in user and "neighbour" not in user
    assert "Biscuit" not in user
    for plain in ("Saying t for k", "Word pairs"):
        assert plain not in system

    # Regenerate: a new draft, the old one archived.
    replay(proposal(FRONTING, {"kind": "sound", "phoneme_id": "s", "reason": "sun"}))
    r = client.post(
        f"/api/children/{child_id}/goals/from-intelligibility",
        json={"replaces_goal_id": goal["id"]},
    )
    assert r.status_code == 201, r.text
    db.expire_all()
    old = db.get(Goal, goal["id"])
    assert old is not None and old.status == "archived"


def test_source_four_sends_the_most_practised_words(app: FastAPI, replay, signed_in) -> None:
    import uuid

    from tests.api.conftest import approve_k_goal, attempt_body

    client, _ = signed_in("common")
    child_id = create_child(client)["id"]
    target_id = approve_k_goal(client, child_id)["target_ids"][0]
    session_id = client.post(f"/api/children/{child_id}/sessions").json()["id"]
    attempts = [attempt_body(str(uuid.uuid4()), target_id) for _ in range(3)]
    r = client.post(f"/api/sessions/{session_id}/attempts", json={"attempts": attempts})
    assert r.status_code == 200, r.text
    rated_free_talk(app, client, child_id)
    completion = replay(
        proposal({"kind": "sound", "phoneme_id": "k", "reason": "key"}, approach=None)
    )
    r = client.post(f"/api/children/{child_id}/goals/from-intelligibility", json={})
    assert r.status_code == 201, r.text
    user = completion.calls[0]["messages"][1]["content"]
    assert "key (k iy): 3 tries" in user


def test_source_four_never_sends_a_practised_private_word(app: FastAPI, replay, signed_in) -> None:
    """Household words are in the bank, so the most practised words can include the child's
    own name, a nickname or a sibling on the redaction list (SPEC 16, 8 source 4). Those are
    left out of the prompt like probe items are; other practised words still go."""
    import uuid

    from tests.api.conftest import approve_k_goal, attempt_body
    from tests.api.test_household_words import add, syllables, words_url

    client, household_id = signed_in("practised")
    child_id = create_child(client, nicknames=["Bunbun"])["id"]
    names = {
        "Testy": syllables("t eh", "s t iy"),
        "Bunbun": syllables("b ah n", "b ah n"),
        "Pipkin": syllables("p ih p", "k ih n"),
    }
    # Adding a household word checks no redaction list: these were added and practised.
    ids = {w: f"hw:{add(client, household_id, w, ipa=ipa)['id']}" for w, ipa in names.items()}
    assert client.get(words_url(household_id)).status_code == 200
    target_id = approve_k_goal(client, child_id)["target_ids"][0]
    session_id = client.post(f"/api/children/{child_id}/sessions").json()["id"]
    attempts = [attempt_body(str(uuid.uuid4()), target_id) for _ in range(2)]
    for word_id in ids.values():
        attempts += [attempt_body(str(uuid.uuid4()), target_id, word_id=word_id) for _ in range(30)]
    r = client.post(f"/api/sessions/{session_id}/attempts", json={"attempts": attempts})
    assert r.status_code == 200, r.text
    rated_free_talk(app, client, child_id)
    set_terms(client, child_id, ("sibling", "Biscuit"), ("sibling", "Pipkin"))
    completion = replay(
        proposal({"kind": "sound", "phoneme_id": "k", "reason": "key"}, approach=None)
    )
    r = client.post(f"/api/children/{child_id}/goals/from-intelligibility", json={})
    assert r.status_code == 201, r.text
    user = completion.calls[0]["messages"][1]["content"]
    assert "key (k iy): 2 tries" in user
    for word in ("Testy", "Bunbun", "Pipkin", "30 tries"):
        assert word.casefold() not in user.casefold(), word


def test_source_four_cannot_replace_another_childs_draft(
    app: FastAPI, db: Session, replay, signed_in
) -> None:
    """`replaces_goal_id` naming a sibling's or another household's draft is a 404 and
    archives nothing, checked before the ratings (the others have none, so a 409 would mean
    the id was never looked at) and before any LLM call."""
    client, _ = signed_in("replacer")
    child_id = create_child(client, approach_id="minimal_pairs")["id"]
    rated_free_talk(app, client, child_id)
    replay(proposal(FRONTING))
    draft = client.post(f"/api/children/{child_id}/goals/from-intelligibility", json={}).json()
    sibling = create_child(client, name="Other Testchild")["id"]
    other_client, _ = signed_in("elsewhere")
    stranger = create_child(other_client)["id"]
    completion = replay(proposal(FRONTING))
    body = {"replaces_goal_id": draft["id"]}
    for c, cid in [(client, sibling), (other_client, stranger)]:
        r = c.post(f"/api/children/{cid}/goals/from-intelligibility", json=body)
        assert r.status_code == 404, r.text
    assert completion.calls == []
    db.expire_all()
    goal = db.get(Goal, draft["id"])
    assert goal is not None and goal.status == "draft"
    assert len(db.exec(select(Goal).where(Goal.source == "intelligibility")).all()) == 1


@pytest.mark.parametrize(
    ("replies", "status", "code"),
    [
        ((), 503, "intelligibility_llm_not_configured"),
        (("not json",) * 3, 502, "intelligibility_llm_invalid_reply"),
    ],
)
def test_source_four_llm_failures_store_nothing(
    app: FastAPI, db: Session, replay, parent, replies: tuple[str, ...], status: int, code: str
) -> None:
    client, child_id = parent
    rated_free_talk(app, client, child_id)
    if replies:
        replay(*replies)
    r = client.post(f"/api/children/{child_id}/goals/from-intelligibility", json={})
    assert r.status_code == status and r.json()["code"] == code
    assert db.exec(select(Goal).where(Goal.source == "intelligibility")).all() == []
