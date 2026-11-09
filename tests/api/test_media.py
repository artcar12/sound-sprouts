"""Media authorization (SPEC 18, 20) and uploads: recordings and pictures per household."""

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlmodel import Session

from app.models import HouseholdWord
from tests.api.conftest import MP4, PNG, WEBM, World, create_child


def test_member_streams_file_with_sniffed_type(world_a: World) -> None:
    r = world_a.client.get(f"/api/media/{world_a.recording_key}")
    assert r.status_code == 200
    assert r.content == WEBM
    assert r.headers["content-type"] == "audio/webm"
    assert r.headers["x-content-type-options"] == "nosniff"


def test_non_member_and_anonymous_refused(world_a: World, client: TestClient) -> None:
    assert client.get(f"/api/media/{world_a.recording_key}").status_code == 401


def test_unknown_and_traversal_keys(world_a: World) -> None:
    c = world_a.client
    for key in (
        "a" * 24,
        "..%2F..%2Fetc%2Fpasswd",
        "..",
        f"{world_a.household_id}%2F{world_a.recording_key}",
        "short",
    ):
        r = c.get(f"/api/media/{key}")
        assert r.status_code == 404, key


def test_nothing_under_media_served_by_other_routes(app: FastAPI, world_a: World, settings) -> None:
    # Even with a built frontend next to it, the SPA fallback never serves media files.
    settings.web_dist_dir.mkdir(parents=True, exist_ok=True)
    (settings.web_dist_dir / "index.html").write_text("<html>spa</html>")
    c = world_a.client
    for url in (
        f"/media/{world_a.household_id}/{world_a.recording_key}",
        f"/{world_a.household_id}/{world_a.recording_key}",
        f"/../media/{world_a.household_id}/{world_a.recording_key}",
        f"/%2e%2e/media/{world_a.household_id}/{world_a.recording_key}",
    ):
        r = c.get(url)
        assert WEBM not in r.content, url


def test_recording_types_are_checked(world_a: World) -> None:
    url = f"/api/households/{world_a.household_id}/recordings"
    ok = world_a.client.post(
        url, data={"word_id": "cat"}, files={"file": ("a.mp4", MP4, "audio/mp4")}
    )
    assert ok.status_code == 201
    assert world_a.client.get(f"/api/media/{ok.json()['recording_key']}").headers[
        "content-type"
    ] == ("audio/mp4")
    html = world_a.client.post(
        url,
        data={"word_id": "cat"},
        files={"file": ("a.webm", b"<html><script>", "audio/webm")},
    )
    assert html.status_code == 415
    png = world_a.client.post(
        url, data={"word_id": "cat"}, files={"file": ("a.png", PNG, "image/png")}
    )
    assert png.status_code == 415


def test_recording_word_ids(world_a: World) -> None:
    url = f"/api/households/{world_a.household_id}/recordings"

    def post(word_id: str) -> int:
        return world_a.client.post(
            url, data={"word_id": word_id}, files={"file": ("a.webm", WEBM, "audio/webm")}
        ).status_code

    assert post("model:isolation:k:kkk") == 201
    assert post("model:syllable:s:see") == 201
    assert post("model:word:k:kkk") == 422
    assert post("model:isolation:nope:x") == 422
    assert post("not-a-word") == 422


def test_isolation_model_recording_offers_isolation_level(world_a: World) -> None:
    c = world_a.client
    r = c.patch(f"/api/targets/{world_a.target_id}", json={"level": "isolation"})
    assert r.status_code == 422  # no isolation model for /k/ yet (TASK-30)
    c.post(
        f"/api/households/{world_a.household_id}/recordings",
        data={"word_id": "model:isolation:k:kkk"},
        files={"file": ("a.webm", WEBM, "audio/webm")},
    )
    r = c.patch(f"/api/targets/{world_a.target_id}", json={"level": "isolation"})
    assert r.status_code == 200, r.text
    started = c.post(f"/api/children/{world_a.child_id}/sessions")
    assert started.status_code == 201, started.text
    item = started.json()["rounds"][0]["items"][0]
    assert item["word_id"] == "model:isolation:k:kkk"


def test_delete_recording_removes_file(world_a: World, settings) -> None:
    c = world_a.client
    path = settings.media_dir / str(world_a.household_id) / world_a.recording_key
    assert path.is_file()
    r = c.delete(f"/api/households/{world_a.household_id}/recordings/{world_a.recording_id}")
    assert r.status_code == 204
    assert not path.exists()
    assert c.get(f"/api/media/{world_a.recording_key}").status_code == 404


def test_upload_makes_word_picturable(signed_in, db: Session) -> None:
    """AC6: an uploaded picture resolves first, so the word leaves the unpicturable list and is
    usable in word lists and derived pairs."""
    c, hid = signed_in()
    tar = HouseholdWord(
        household_id=hid,
        word="tar",
        ipa=[["t", "aa", "r"]],
        picture_key="upload:" + "x" * 24,  # not a key this household owns
        categories=["things"],
    )
    db.add(tar)
    db.commit()
    db.refresh(tar)
    word_id = f"hw:{tar.id}"
    unpicturable = c.get(f"/api/households/{hid}/words/unpicturable").json()
    assert word_id in {w["id"] for w in unpicturable}

    child = create_child(c, approach_id="minimal_pairs")
    pick = {"kind": "pattern", "process_id": "fronting"}
    draft = c.post(f"/api/children/{child['id']}/goals/from-lists", json={"picks": [pick]}).json()
    assert word_id in draft["unpicturable_words"]
    pair_id = f"derived:fronting:car:{word_id}"
    assert pair_id not in {p["id"] for p in draft["targets"][0]["pair_sets"]}

    r = c.put(f"/api/households/{hid}/pictures/{word_id}", files={"file": ("t.png", PNG)})
    assert r.status_code == 200, r.text
    assert r.json()["picture"]["kind"] == "upload"
    unpicturable = c.get(f"/api/households/{hid}/words/unpicturable").json()
    assert word_id not in {w["id"] for w in unpicturable}

    draft = c.post(f"/api/children/{child['id']}/goals/from-lists", json={"picks": [pick]}).json()
    assert pair_id in {p["id"] for p in draft["targets"][0]["pair_sets"]}
    assert word_id not in draft["unpicturable_words"]

    # Same for a sound goal's word list: /t/ initial now includes tar.
    t_pick = {"kind": "sound_position", "phoneme_id": "t", "position": "initial"}
    draft = c.post(f"/api/children/{child['id']}/goals/from-lists", json={"picks": [t_pick]}).json()
    assert word_id in {w["word_id"] for w in draft["targets"][0]["words"]}


def test_upload_replaces_seed_picture(world_a: World) -> None:
    words = world_a.client.get(f"/api/households/{world_a.household_id}/words").json()
    key = next(w for w in words if w["id"] == "key")
    assert key["picture"] == {"kind": "upload", "value": world_a.picture_key}
    cat = next(w for w in words if w["id"] == "cat")
    assert cat["picture"]["kind"] == "emoji"


def test_pictures_must_be_images(world_a: World) -> None:
    r = world_a.client.put(
        f"/api/households/{world_a.household_id}/pictures/cat",
        files={"file": ("x.svg", b"<svg onload=alert(1)>", "image/svg+xml")},
    )
    assert r.status_code == 415
    r = world_a.client.put(
        f"/api/households/{world_a.household_id}/pictures/nope",
        files={"file": ("x.png", PNG, "image/png")},
    )
    assert r.status_code == 404


def test_session_rounds_carry_recordings_and_uploads(world_a: World) -> None:
    # The world's session was started after the "key" recording and picture were uploaded, with
    # one target of 35 words and 40 items, so "key" is in it.
    r = world_a.client.get(f"/api/sessions/{world_a.session_id}")
    items = [i for rnd in r.json()["rounds"] for i in rnd["items"]]
    key_items = [i for i in items if i["word_id"] == "key"]
    assert key_items
    assert key_items[0]["model_recording_key"] == world_a.recording_key
    assert key_items[0]["picture"] == {"kind": "upload", "value": world_a.picture_key}


def test_media_is_revalidated_on_every_use(world_a: World, world_b: World, client) -> None:
    """SPEC 18, 19.1 (TASK-37): `private, no-cache` plus an ETag, so a browser may keep a copy
    but must ask the server, past the household check, before each use; a match is a 304."""
    url = f"/api/media/{world_a.recording_key}"
    first = world_a.client.get(url)
    assert first.status_code == 200
    assert first.headers["cache-control"] == "private, no-cache"
    etag = first.headers["etag"]
    assert etag

    same = world_a.client.get(url, headers={"If-None-Match": etag})
    assert same.status_code == 304
    assert same.content == b""
    assert same.headers["etag"] == etag
    assert same.headers["cache-control"] == "private, no-cache"
    # A weak validator and a list naming it match too; another tag gets the file.
    assert world_a.client.get(url, headers={"If-None-Match": f'"x", W/{etag}'}).status_code == 304
    assert world_a.client.get(url, headers={"If-None-Match": "*"}).status_code == 304
    other = world_a.client.get(url, headers={"If-None-Match": '"not-it"'})
    assert other.status_code == 200
    assert other.content == WEBM

    # The tag is no key: another household and a signed-out browser are refused as before.
    assert world_b.client.get(url, headers={"If-None-Match": etag}).status_code == 404
    assert client.get(url, headers={"If-None-Match": etag}).status_code == 401


def test_media_range_still_served(world_a: World) -> None:
    # Safari loads audio with Range; the household check and the new headers hold there too.
    r = world_a.client.get(f"/api/media/{world_a.recording_key}", headers={"Range": "bytes=0-3"})
    assert r.status_code == 206
    assert r.content == WEBM[:4]
    assert r.headers["cache-control"] == "private, no-cache"
