"""Household isolation (SPEC 6 and 20): no endpoint returns another household's data.

The sweeps run over the app's own route table, so a new route is covered automatically, and a
route with a path parameter the sweep doesn't know fails the test instead of being skipped.
"""

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlmodel import Session

from app.config import Settings
from app.main import create_app
from tests.api.conftest import PASSWORD, World, login, make_client

# Rater links (SPEC 13, 18): the one exception to household media access. These routes take a
# probe's unexpired token instead of a session, so they are left out of the login, CSRF and
# cross-household sweeps on purpose; test_rater_routes_* below and tests/api/
# test_intelligibility.py prove the token gate instead.
RATER = {
    ("GET", "/api/rate/{token}"),
    ("GET", "/api/rate/{token}/recording"),
    ("POST", "/api/rate/{token}"),
}
# Routes that need no login.
PUBLIC = {("POST", "/api/auth/login"), ("GET", "/api/health"), *RATER}


def _routes() -> list[tuple[str, str]]:
    """(method, path) for every API operation, from the OpenAPI schema (included routers are
    nested in app.routes, the schema lists them all)."""
    schema = create_app(Settings(_env_file=None)).openapi()  # type: ignore[call-arg]
    return sorted(
        (method.upper(), path)
        for path, ops in schema["paths"].items()
        for method in ops
        if method in ("get", "post", "put", "patch", "delete")
    )


ROUTES = _routes()
SCOPED = [r for r in ROUTES if "{" in r[1] and r not in RATER]


def _fill(path: str, ids: dict[str, object]) -> str:
    for name, value in ids.items():
        path = path.replace("{" + name + "}", str(value))
    assert "{" not in path, f"isolation sweep doesn't know a path parameter in {path}: add it"
    return path


def _call(client: TestClient, method: str, url: str):
    if method in ("POST", "PUT", "PATCH"):
        return client.request(method, url, json={})
    return client.request(method, url)


def test_route_table_is_not_empty() -> None:
    assert len(SCOPED) >= 20


@pytest.mark.parametrize(("method", "path"), SCOPED, ids=[f"{m} {p}" for m, p in SCOPED])
def test_other_household_ids_are_not_found(
    method: str, path: str, world_a: World, world_b: World
) -> None:
    url = _fill(path, world_a.ids())
    r = _call(world_b.client, method, url)
    # Exactly 404, never 403: a 403 would reveal that the id exists.
    assert r.status_code == 404, f"{method} {url} as B: {r.status_code} {r.text[:200]}"
    assert "Testy" not in r.text
    # Positive control: the same request is not refused for the owner, so the ids were real.
    owner = _call(world_a.client, method, url)
    assert owner.status_code not in (403, 404), f"{method} {url} as A: {owner.text[:200]}"


@pytest.mark.parametrize(
    ("method", "path"),
    [r for r in ROUTES if r not in PUBLIC],
    ids=[f"{m} {p}" for m, p in ROUTES if (m, p) not in PUBLIC],
)
def test_every_route_needs_login(method: str, path: str, client: TestClient) -> None:
    ids = {k: 1 for k in ("household_id", "child_id", "goal_id", "target_id", "session_id")}
    ids |= {"recording_id": 1, "key": "a" * 24, "word_id": "key", "entry_id": 1}
    ids |= {"suggestion_id": 1, "household_word_id": 1, "probe_id": 1, "rating_id": 1}
    r = _call(client, method, _fill(path, ids))
    assert r.status_code == 401, f"{method} {path}: {r.status_code}"


def test_lists_show_only_own_household(world_a: World, world_b: World) -> None:
    for url in ("/api/children", "/api/households"):
        mine = world_b.client.get(url).json()
        assert {c["id"] for c in mine}.isdisjoint(
            {world_a.child_id if url == "/api/children" else world_a.household_id}
        )
        assert len(mine) == 1


def test_cannot_create_child_in_other_household(world_a: World, world_b: World) -> None:
    r = world_b.client.post(
        "/api/children",
        json={
            "household_id": world_a.household_id,
            "name": "Fakey",
            "dob": "2022-01-01",
            "approach_id": "traditional",
        },
    )
    assert r.status_code == 404


def test_attempt_cannot_point_at_other_households_target(world_a: World, world_b: World) -> None:
    import uuid

    from tests.api.conftest import attempt_body

    r = world_b.client.post(
        f"/api/sessions/{world_b.session_id}/attempts",
        json={"attempts": [attempt_body(str(uuid.uuid4()), world_a.target_id)]},
    )
    assert r.status_code == 422


def test_other_households_attempt_client_id_is_not_revealed(world_a: World, world_b: World) -> None:
    """Reusing A's client id in B's session is a duplicate, and B never sees A's attempt."""
    from tests.api.conftest import attempt_body

    r = world_b.client.post(
        f"/api/sessions/{world_b.session_id}/attempts",
        json={"attempts": [attempt_body(world_a.attempt_client_id, world_b.target_id)]},
    )
    assert r.status_code == 200
    attempts = world_b.client.get(f"/api/sessions/{world_b.session_id}/attempts").json()
    assert world_a.attempt_client_id not in {a["client_id"] for a in attempts}


def test_media_keys_of_other_household(app: FastAPI, world_a: World, world_b: World) -> None:
    for key in (
        world_a.recording_key,
        world_a.picture_key,
        world_a.confusion_key,
        world_a.probe_key,
    ):
        assert world_b.client.get(f"/api/media/{key}").status_code == 404
        assert world_a.client.get(f"/api/media/{key}").status_code == 200


UNSAFE = [r for r in ROUTES if r[0] != "GET" and r not in RATER]


@pytest.mark.parametrize(("method", "path"), UNSAFE, ids=[f"{m} {p}" for m, p in UNSAFE])
def test_every_state_changing_route_needs_csrf_header(method: str, path: str, app: FastAPI) -> None:
    ids = {k: 1 for k in ("household_id", "child_id", "goal_id", "target_id", "session_id")}
    ids |= {"recording_id": 1, "key": "a" * 24, "word_id": "key", "entry_id": 1}
    ids |= {"suggestion_id": 1, "household_word_id": 1, "probe_id": 1, "rating_id": 1}
    bare = TestClient(app, base_url="https://testserver")
    r = _call(bare, method, _fill(path, ids))
    assert r.status_code == 403, f"{method} {path}: {r.status_code}"
    assert "X-Requested-With" in r.text


def test_rater_routes_are_the_only_token_routes() -> None:
    """A new route under /api/rate must be added to RATER deliberately (and so get a token
    gate test), never slip out of the login sweep by accident."""
    assert {r for r in ROUTES if r[1].startswith("/api/rate")} == RATER
    assert {r for r in ROUTES if "{token}" in r[1]} == RATER


def test_a_rater_token_opens_nothing_else(app: FastAPI, world_a: World) -> None:
    """The token is not a login: offered as the session cookie, a bearer header or a query
    parameter, every other route still answers 401 (or 403 for a missing CSRF header)."""
    from app.auth import COOKIE_NAME

    token = world_a.rater_token
    bare = TestClient(app, base_url="https://testserver", headers={"X-Requested-With": "x"})
    bare.cookies.set(COOKIE_NAME, token)
    for method, path in ROUTES:
        if (method, path) in PUBLIC:
            continue
        url = _fill(path, world_a.ids()) + f"?token={token}"
        r = bare.request(
            method,
            url,
            headers={"Authorization": f"Bearer {token}"},
            **({"json": {}} if method in ("POST", "PUT", "PATCH") else {}),
        )
        assert r.status_code == 401, f"{method} {path}: {r.status_code}"
    # And the token itself still works for its own probe, without a session.
    assert (
        TestClient(app, base_url="https://testserver").get(f"/api/rate/{token}").status_code == 200
    )


def test_another_households_token_still_serves_only_its_probe(
    app: FastAPI, world_a: World, world_b: World
) -> None:
    """Holding B's link gives B's probe and nothing of A's, whoever holds it."""
    seen = world_a.client.get(f"/api/rate/{world_b.rater_token}").json()
    b = world_b.client.get(f"/api/probes/{world_b.probe_id}").json()
    assert seen["items"] == [{"word": i["word"]} for i in b["items"]]
    assert world_a.probe_key not in str(seen) and "id" not in seen


def test_user_with_two_memberships_is_isolated_from_a_third_household(
    app: FastAPI, db: Session, world_a: World, world_b: World
) -> None:
    """A user who belongs to two households can read and modify children in both, but still
    cannot see a third household's data (TASK-46)."""
    from app.auth import hash_password
    from app.models import Membership, User
    from app.seed import seed_household
    from tests.api.conftest import create_child

    user = User(email="two@example.test", password_hash=hash_password(PASSWORD))
    db.add(user)
    db.commit()
    db.add(
        Membership(user_id=user.id, household_id=world_a.household_id, role="member")  # type: ignore[arg-type]
    )
    db.add(
        Membership(user_id=user.id, household_id=world_b.household_id, role="member")  # type: ignore[arg-type]
    )
    db.commit()

    client = make_client(app)
    login(client, "two@example.test")
    # Both households are visible and editable.
    assert client.get(f"/api/children/{world_a.child_id}").status_code == 200
    assert client.get(f"/api/children/{world_b.child_id}").status_code == 200
    households = {h["id"] for h in client.get("/api/households").json()}
    assert households == {world_a.household_id, world_b.household_id}

    # A third household's child is still not found.
    _other_household, _ = seed_household(db, "Other household", "other@example.test", PASSWORD)
    other_client = make_client(app)
    login(other_client, "other@example.test")
    other_child = create_child(other_client)
    assert client.get(f"/api/children/{other_child['id']}").status_code == 404
