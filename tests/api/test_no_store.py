"""Responses that carry a rater token or a child's report are never stored (SPEC 18, 19, 19.1).

The service worker leaves `/api/rate/*` and the PDF to the network (web/src/pwa/rules.ts); these
headers are the second line, for any cache between the browser and the app.
"""

from fastapi import FastAPI

from app.api import reports as reports_api
from tests.api.conftest import create_child
from tests.api.test_intelligibility import rate, rater, ready_probe, verdicts


def test_every_rater_route_answers_no_store(app: FastAPI, signed_in) -> None:
    client, _ = signed_in("rater-headers")
    child_id = create_child(client)["id"]
    probe, token = ready_probe(client, child_id)
    bare = rater(app)
    answers = {
        "get": bare.get(f"/api/rate/{token}"),
        "recording": bare.get(f"/api/rate/{token}/recording"),
        "post": rate(app, token, verdicts(len(probe["items"]), 1, "tea")),
        "unknown": bare.get(f"/api/rate/{'x' * 43}"),
        "unknown recording": bare.get(f"/api/rate/{'x' * 43}/recording"),
        "unknown post": bare.post(f"/api/rate/{'x' * 43}", json={}),
    }
    assert answers["get"].status_code == 200
    assert answers["post"].status_code == 201, answers["post"].text
    assert answers["unknown"].status_code == 404
    for name, r in answers.items():
        assert "no-store" in r.headers.get("cache-control", ""), name


def test_the_slp_summary_pdf_stays_private_no_store(signed_in, monkeypatch) -> None:
    monkeypatch.setattr(reports_api, "render_pdf", lambda html: b"%PDF-1.7 stub")
    client, _ = signed_in("pdf-headers")
    child_id = create_child(client)["id"]
    r = client.get(f"/api/children/{child_id}/slp-summary.pdf", params={"tz": "UTC"})
    assert r.status_code == 200, r.text
    assert r.headers["cache-control"] == "private, no-store"
