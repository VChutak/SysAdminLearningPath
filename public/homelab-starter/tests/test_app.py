# Needs a running PostgreSQL (docker compose up -d db) and DATABASE_URL set.
from fastapi.testclient import TestClient

from app.main import app


def test_health_and_add_link():
    with TestClient(app) as client:
        assert client.get("/health").json()["status"] == "ok"
        r = client.post("/links", data={"url": "https://example.com", "title": "Example"}, follow_redirects=False)
        assert r.status_code == 303
        assert "Example" in client.get("/").text
        assert "linkbox_links_added_total" in client.get("/metrics").text


def test_rejects_bad_url():
    with TestClient(app) as client:
        assert client.post("/links", data={"url": "ftp://x", "title": "x"}).status_code == 400
