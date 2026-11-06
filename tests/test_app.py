"""Scaffold tests: the app factory, /api routing and the SPA fallback (TASK-1)."""

from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlmodel import SQLModel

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


def make_client(web_dist_dir: Path, *, tables: bool = True) -> TestClient:
    """A client on a database beside web_dist_dir, with every table unless tables=False."""
    db = f"sqlite:///{web_dist_dir.parent / 'app.db'}"
    app = create_app(Settings(_env_file=None, web_dist_dir=web_dist_dir, database_url=db))
    if tables:
        SQLModel.metadata.create_all(app.state.engine)
    return TestClient(app)


def test_health_returns_ok(dist: Path) -> None:
    response = make_client(dist).get("/api/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


# Review finding 4 (TASK-8): the deploy's health check must notice a broken database.


def test_health_fails_on_an_empty_database(dist: Path) -> None:
    response = make_client(dist, tables=False).get("/api/health")
    assert response.status_code == 503
    assert response.json() == {"detail": "Database schema incomplete."}


def test_health_fails_when_a_table_is_missing(dist: Path) -> None:
    # A batch-mode table rebuild that failed between drop and rename.
    client = make_client(dist)
    with client.app.state.engine.begin() as conn:
        conn.exec_driver_sql("PRAGMA foreign_keys=OFF")
        conn.exec_driver_sql("DROP TABLE target_word")
    response = client.get("/api/health")
    assert response.status_code == 503


def test_health_fails_when_the_database_cannot_be_opened(dist: Path) -> None:
    db = dist.parent / "app.db"
    db.write_bytes(b"not a database" * 100)
    response = make_client(dist, tables=False).get("/api/health")
    assert response.status_code == 503
    assert response.json() == {"detail": "Database unavailable."}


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


# Production serving (TASK-8). The app owns 404s and cache headers for the built frontend;
# Caddy only proxies (docs/DEPLOY.md, "What serves what").


@pytest.mark.parametrize("method", ["get", "head", "post"])
@pytest.mark.parametrize("path", ["/api", "/api/"])
def test_bare_api_path_is_json_404(dist: Path, method: str, path: str) -> None:
    response = getattr(make_client(dist), method)(path)
    assert response.status_code == 404
    assert response.headers["content-type"] == "application/json"
    assert "spa-index" not in response.text


@pytest.mark.parametrize("path", ["/%00", "/a%00b", "/assets/app.js%00", "/parent/%00/x"])
def test_nul_byte_in_path_is_404(dist: Path, path: str) -> None:
    client = TestClient(
        create_app(Settings(_env_file=None, web_dist_dir=dist)), raise_server_exceptions=False
    )
    response = client.get(path)
    assert response.status_code == 404


@pytest.mark.parametrize("path", ["/assets/index-AbC123.js", "/assets/nested/x.css", "/assets/"])
def test_missing_asset_is_404_not_index(dist: Path, path: str) -> None:
    response = make_client(dist).get(path)
    assert response.status_code == 404
    assert "spa-index" not in response.text


@pytest.mark.parametrize("path", ["/favicon.ico", "/robots.txt", "/parent/thing.png"])
def test_missing_file_with_extension_is_404(dist: Path, path: str) -> None:
    response = make_client(dist).get(path)
    assert response.status_code == 404
    assert "spa-index" not in response.text


@pytest.mark.parametrize(
    "path", ["/assets/index-AbC123.js", "/favicon.ico", "/%00", "/api", "/api/nope"]
)
def test_not_found_is_never_cached(dist: Path, path: str) -> None:
    # Without its own header Cloudflare gives a 404 its 4 hour browser TTL, so a browser that
    # asks for a new hashed asset a moment before the deploy lands would keep the 404.
    response = make_client(dist).get(path)
    assert response.status_code == 404
    assert response.headers["cache-control"] == "no-store"


def test_not_built_is_never_cached(tmp_path: Path) -> None:
    response = make_client(tmp_path / "no-dist").get("/parent")
    assert response.status_code == 404
    assert response.headers["cache-control"] == "no-store"


def test_hashed_asset_is_cached_immutable(dist: Path) -> None:
    response = make_client(dist).get("/assets/app.js")
    assert response.status_code == 200
    assert response.headers["cache-control"] == "public, max-age=31536000, immutable"


@pytest.mark.parametrize("path", ["/", "/index.html", "/parent/children/3", "/kid"])
def test_index_is_served_no_cache(dist: Path, path: str) -> None:
    response = make_client(dist).get(path)
    assert response.status_code == 200
    assert "spa-index" in response.text
    assert response.headers["cache-control"] == "no-cache"


def test_other_top_level_file_is_served_revalidated(dist: Path) -> None:
    (dist / "favicon.svg").write_text("<svg/>")
    response = make_client(dist).get("/favicon.svg")
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-cache"
