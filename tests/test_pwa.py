"""Serving the PWA files (SPEC 19, 19.1; TASK-21).

The app owns the cache headers of the built frontend: the service worker and the manifest are
revalidated on every load so a deploy's new worker is found, the manifest has its own content
type, and the SPA index served under a rater link is never stored. The shipped manifest and
icons are checked here too, so a missing or wrongly sized icon fails before a phone sees it.
"""

import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from tests.test_app import INDEX_HTML, make_client

WEB = Path(__file__).resolve().parent.parent / "web"
TOKEN = "A" * 43


@pytest.fixture
def dist(tmp_path: Path) -> Path:
    dist = tmp_path / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "icons").mkdir()
    (dist / "index.html").write_text(INDEX_HTML)
    (dist / "assets" / "app-abc123.js").write_text("console.log('app');")
    (dist / "sw.js").write_text("self.addEventListener('fetch', () => {});")
    (dist / "manifest.webmanifest").write_text('{"name": "Sound Sprouts"}')
    (dist / "icons" / "icon-192.png").write_bytes((WEB / "public/icons/icon-192.png").read_bytes())
    (dist / "icons" / "icon.svg").write_text("<svg xmlns='http://www.w3.org/2000/svg'/>")
    return dist


@pytest.fixture
def client(dist: Path) -> TestClient:
    return make_client(dist)


def test_service_worker_is_javascript_and_revalidated(client: TestClient) -> None:
    r = client.get("/sw.js")
    assert r.status_code == 200
    assert r.headers["content-type"].split(";")[0] in {"text/javascript", "application/javascript"}
    assert r.headers["cache-control"] == "no-cache"
    assert "service-worker-allowed" not in r.headers  # root scope needs none


def test_manifest_has_its_content_type_and_is_revalidated(client: TestClient) -> None:
    r = client.get("/manifest.webmanifest")
    assert r.status_code == 200
    assert r.headers["content-type"].split(";")[0] == "application/manifest+json"
    assert r.headers["cache-control"] == "no-cache"


@pytest.mark.parametrize(
    ("path", "content_type"),
    [("/icons/icon-192.png", "image/png"), ("/icons/icon.svg", "image/svg+xml")],
)
def test_icons_are_served_and_revalidated(client: TestClient, path: str, content_type: str) -> None:
    r = client.get(path)
    assert r.status_code == 200
    assert r.headers["content-type"].split(";")[0] == content_type
    assert r.headers["cache-control"] == "no-cache"


def test_hashed_assets_stay_immutable(client: TestClient) -> None:
    r = client.get("/assets/app-abc123.js")
    assert r.headers["cache-control"] == "public, max-age=31536000, immutable"


def test_a_missing_pwa_file_is_a_404_not_the_index(client: TestClient) -> None:
    for path in ("/icons/icon-1024.png", "/workbox-123.js"):
        r = client.get(path)
        assert r.status_code == 404, path
        assert r.headers["cache-control"] == "no-store"


@pytest.mark.parametrize("path", [f"/rate/{TOKEN}", "/rate/x", "/rate"])
def test_the_rater_page_is_never_stored(client: TestClient, path: str) -> None:
    r = client.get(path)
    assert r.status_code == 200
    assert "spa-index" in r.text
    assert r.headers["cache-control"] == "no-store"


@pytest.mark.parametrize("path", ["/", "/parent", "/kid/3", "/parent/rate"])
def test_other_spa_routes_stay_no_cache(client: TestClient, path: str) -> None:
    assert client.get(path).headers["cache-control"] == "no-cache"


# --- the shipped manifest and icons ----------------------------------------------------------


def manifest() -> dict:
    return json.loads((WEB / "public" / "manifest.webmanifest").read_text())


def test_manifest_fields() -> None:
    m = manifest()
    assert m["name"] == "Sound Sprouts"
    assert 0 < len(m["short_name"]) <= 12
    assert m["start_url"] == "/" and m["scope"] == "/" and m["id"] == "/"
    assert m["display"] == "standalone"
    for color in ("theme_color", "background_color"):
        assert m[color].startswith("#") and len(m[color]) == 7


def test_manifest_icons_exist_with_their_declared_sizes() -> None:
    icons = manifest()["icons"]
    purposes = {(i["sizes"], i["purpose"]) for i in icons}
    assert {("192x192", "any"), ("512x512", "any"), ("512x512", "maskable")} <= purposes
    for icon in icons:
        path = WEB / "public" / icon["src"].lstrip("/")
        assert path.is_file(), icon["src"]
        if icon["type"] == "image/png":
            with Image.open(path) as image:
                assert f"{image.width}x{image.height}" == icon["sizes"]
                assert image.mode == "RGB"  # opaque: iOS and maskable icons need no alpha


def test_index_links_the_manifest_and_the_ios_tags() -> None:
    html = (WEB / "index.html").read_text()
    for needle in (
        '<link rel="manifest" href="/manifest.webmanifest"',
        '<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png"',
        'name="apple-mobile-web-app-capable" content="yes"',
        f'name="theme-color" content="{manifest()["theme_color"]}"',
        '<meta name="referrer" content="no-referrer"',
    ):
        assert needle in html, needle
    with Image.open(WEB / "public/icons/apple-touch-icon.png") as image:
        assert image.size == (180, 180)
