"""Household isolation (SPEC 6 and 20): no endpoint returns another household's data.

The sweeps run over the app's own route table, so a new route is covered automatically, and a
route with a path parameter the sweep doesn't know fails the test instead of being skipped.
"""

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app
from tests.api.conftest import World

# Routes that need no login.
PUBLIC = {("POST", "/api/auth/login"), ("GET", "/api/health")}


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
SCOPED = [r for r in ROUTES if "{" in r[1]]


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
    ids["suggestion_id"] = 1
    ids["household_word_id"] = 1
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
    for key in (world_a.recording_key, world_a.picture_key, world_a.confusion_key):
        assert world_b.client.get(f"/api/media/{key}").status_code == 404
        assert world_a.client.get(f"/api/media/{key}").status_code == 200


UNSAFE = [r for r in ROUTES if r[0] != "GET"]


@pytest.mark.parametrize(("method", "path"), UNSAFE, ids=[f"{m} {p}" for m, p in UNSAFE])
def test_every_state_changing_route_needs_csrf_header(method: str, path: str, app: FastAPI) -> None:
    ids = {k: 1 for k in ("household_id", "child_id", "goal_id", "target_id", "session_id")}
    ids |= {"recording_id": 1, "key": "a" * 24, "word_id": "key", "entry_id": 1}
    ids["suggestion_id"] = 1
    ids["household_word_id"] = 1
    bare = TestClient(app, base_url="https://testserver")
    r = _call(bare, method, _fill(path, ids))
    assert r.status_code == 403, f"{method} {path}: {r.status_code}"
    assert "X-Requested-With" in r.text
