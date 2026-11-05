"""Scaffold tests: the app factory, /api routing and the SPA fallback (TASK-1)."""

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app

INDEX_HTML = "<!doctype html><html><body><div id='root'>spa-index</div></body></html>"


@pytest.fixture
def dist(tmp_path: Path) -> Path:
    dist = tmp_path / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text(INDEX_HTML)
    (dist / "assets" / "app.js").write_text("console.log('app');")
    return dist


def make_client(web_dist_dir: Path) -> TestClient:
    settings = Settings(_env_file=None, web_dist_dir=web_dist_dir)
    return TestClient(create_app(settings))


def test_health_returns_ok(dist: Path) -> None:
    response = make_client(dist).get("/api/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_openapi_lists_api_routes_only(dist: Path) -> None:
    paths = make_client(dist).get("/openapi.json").json()["paths"]
    assert "/api/health" in paths
    assert all(p.startswith("/api/") for p in paths)


def test_unknown_spa_path_returns_index(dist: Path) -> None:
    client = make_client(dist)
    for path in ("/", "/parent/children/3", "/kid"):
        response = client.get(path)
        assert response.status_code == 200, path
        assert "spa-index" in response.text
        assert response.headers["content-type"].startswith("text/html")


def test_built_asset_is_served(dist: Path) -> None:
    response = make_client(dist).get("/assets/app.js")
    assert response.status_code == 200
    assert response.text == "console.log('app');"


def test_path_traversal_does_not_escape_dist(dist: Path) -> None:
    (dist.parent / "secret.txt").write_text("secret")
    response = make_client(dist).get("/..%2Fsecret.txt")
    assert "secret" not in response.text


@pytest.mark.parametrize("method", ["get", "post", "delete"])
def test_unknown_api_path_is_json_404(dist: Path, method: str) -> None:
    response = getattr(make_client(dist), method)("/api/does-not-exist")
    assert response.status_code == 404
    assert response.headers["content-type"] == "application/json"
    assert "spa-index" not in response.text


def test_missing_dist_gives_clear_error(tmp_path: Path) -> None:
    client = make_client(tmp_path / "no-dist")
    assert client.get("/api/health").status_code == 200
    response = client.get("/parent")
    assert response.status_code == 404
    assert "make build" in response.json()["detail"]
