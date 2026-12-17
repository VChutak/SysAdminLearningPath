"""Linkbox: a small link-sharing service to run in your homelab.

Small on purpose: the point of the homelab is running it well, not the app.
It has what operations work needs: a database, a health check that tests it,
Prometheus metrics, structured logs and settings from environment variables.
"""
import logging
import os
import time
from contextlib import asynccontextmanager

import psycopg
from fastapi import FastAPI, Form, HTTPException, Request, Response
from fastapi.responses import HTMLResponse, RedirectResponse
from prometheus_client import CONTENT_TYPE_LATEST, Counter, Histogram, generate_latest

DATABASE_URL = os.environ.get("DATABASE_URL", "postgresql://linkbox:linkbox@localhost:5432/linkbox")
VERSION = os.environ.get("APP_VERSION", "dev")

logging.basicConfig(level=os.environ.get("LOG_LEVEL", "INFO"), format='{"time":"%(asctime)s","level":"%(levelname)s","msg":"%(message)s"}')
log = logging.getLogger("linkbox")

REQUESTS = Counter("linkbox_requests_total", "HTTP requests", ["method", "path", "status"])
LATENCY = Histogram("linkbox_request_seconds", "Request duration", ["path"])
LINKS_ADDED = Counter("linkbox_links_added_total", "Links added")

def db():
    return psycopg.connect(DATABASE_URL, connect_timeout=3)


def migrate():
    with db() as conn:
        conn.execute(
            "CREATE TABLE IF NOT EXISTS links ("
            " id serial PRIMARY KEY, url text NOT NULL, title text NOT NULL,"
            " created timestamptz NOT NULL DEFAULT now())"
        )


@asynccontextmanager
async def lifespan(_app: FastAPI):
    for attempt in range(10):  # the database may start after the app
        try:
            migrate()
            log.info("database ready, version %s", VERSION)
            break
        except psycopg.OperationalError as e:
            log.warning("database not ready (%s), retry %d", e.__class__.__name__, attempt + 1)
            time.sleep(2)
    else:
        raise RuntimeError("database never became ready")
    yield


app = FastAPI(title="Linkbox", lifespan=lifespan)


@app.middleware("http")
async def measure(request: Request, call_next):
    start = time.perf_counter()
    response = await call_next(request)
    path = request.url.path if request.url.path in {"/", "/links", "/health", "/metrics"} else "other"
    LATENCY.labels(path).observe(time.perf_counter() - start)
    REQUESTS.labels(request.method, path, str(response.status_code)).inc()
    return response


@app.get("/", response_class=HTMLResponse)
def index():
    with db() as conn:
        rows = conn.execute("SELECT url, title FROM links ORDER BY created DESC LIMIT 50").fetchall()
    items = "".join(f'<li><a href="{u}">{t}</a></li>' for u, t in rows)
    return (
        "<!doctype html><title>Linkbox</title><h1>Linkbox</h1>"
        '<form method="post" action="/links"><input name="url" placeholder="https://..." required> '
        '<input name="title" placeholder="Title" required> <button>Add</button></form>'
        f"<ul>{items}</ul><p><small>version {VERSION}</small></p>"
    )


@app.post("/links")
def add_link(url: str = Form(...), title: str = Form(...)):
    if not url.startswith(("http://", "https://")):
        raise HTTPException(400, "url must start with http:// or https://")
    with db() as conn:
        conn.execute("INSERT INTO links (url, title) VALUES (%s, %s)", (url, title[:200]))
    LINKS_ADDED.inc()
    log.info("link added")
    return RedirectResponse("/", status_code=303)


@app.get("/health")
def health():
    """200 only when the app can reach its database: what a load balancer should check."""
    try:
        with db() as conn:
            conn.execute("SELECT 1")
    except psycopg.OperationalError:
        raise HTTPException(503, "database unreachable")
    return {"status": "ok", "version": VERSION}


@app.get("/metrics")
def metrics():
    return Response(generate_latest(), media_type=CONTENT_TYPE_LATEST)
