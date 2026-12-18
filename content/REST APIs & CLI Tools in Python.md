---
title: "REST APIs & CLI Tools in Python"
parent: "[[D02 - Programming for Ops]]"
order: 3
status: sub-node
difficulty: medium
aliases:
  - "httpx"
  - "argparse"
  - "Python REST API"
  - "boto3"
tags: [devops, python, rest-api, httpx, requests, argparse, boto3, cloud-sdk]
category: DevOps Roadmap
verified: 2026-12-15
---

# REST APIs & CLI Tools in Python

**Parent:** [[D02 - Programming for Ops]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> Almost everything in DevOps has an HTTP API: GitHub, monitoring, ticketing, DNS providers, every cloud. This note covers calling REST APIs from Python properly (timeouts, authentication from the environment, errors, retries and pagination), using a cloud SDK instead of raw HTTP when one exists, and wrapping it all in a command-line interface with `argparse`. At the end, `diskcheck` gets real options and posts failures to a webhook.

> [!abstract] What you will be able to do after this note
> - Explain the parts of a REST call: method, URL, headers, body, status code
> - Call an API with `httpx` (or `requests`) with a timeout, a token from the environment and `raise_for_status()`
> - Retry only the failures worth retrying, with backoff and `Retry-After`, and walk every page of a paginated API
> - Use a cloud SDK (boto3 as the example) with its paginators and credential chain
> - Build a command-line interface with `argparse`: options, defaults, types, `--help`, subcommands
> - Know when a tool should exit `0`, `1` or `2`, and why `--json` output matters

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA Linux+ (XK0-006)** | **4.3** Python basics (modules, packages, running scripts) |
> | **PCEP (Python Institute)** | Sections 3 and 4: dictionaries and lists from JSON, functions, exceptions |
> | **RHCSA, LPIC-1, LFCS** | Not tested |
> | **DevOps and platform roles** | API glue code, chat-ops bots, inventory scripts and cloud automation are a large part of the job |

---

## 0. Set Up a Practice Area

```bash
cd ~/lab-python/diskcheck
uv add httpx
```

The examples use `https://api.github.com`, which answers without a token for public data (with a low rate limit), and `curl` for comparison ([[HTTP Clients & File Transfers]]).

---

## 1. A REST Call, Piece by Piece

> [!model] Mental model: a REST call is a letter with a reply
> Every REST call has the same parts: a **method** (what to do), a **URL** (to what), **headers** (who you are, what format), an optional **body**, and a reply with a **status code** and body. Robust tools add three habits around that: a timeout on every call, retries only for failures that can succeed later (429, 503, timeouts), and following pagination until the last page.

```bash
curl -sS -i -H "Accept: application/vnd.github+json" https://api.github.com/repos/python/cpython | head -20
```

| Part | Example | Meaning |
| :--- | :--- | :--- |
| Method | `GET`, `POST`, `PUT`, `PATCH`, `DELETE` | Read, create, replace, change, remove |
| URL | `/repos/{owner}/{repo}` | Which resource; `?key=value` adds query parameters |
| Request headers | `Authorization: Bearer ...`, `Accept: ...` | Who you are, what format you want |
| Body | `{"title": "Disk full"}` | Data for `POST`/`PUT`/`PATCH`, usually JSON |
| Status code | `200`, `201`, `204`, `404`, `429`, `503` | What happened |
| Response headers | `Retry-After`, `Link`, `X-RateLimit-Remaining` | Rate limits, next page |

| Code range | Meaning | What your code should do |
| :--- | :--- | :--- |
| `2xx` | Success (`200` OK, `201` Created, `204` No Content) | Use the result |
| `3xx` | Redirect | Follow it if you trust the target (`follow_redirects=True` in httpx) |
| `400`, `404`, `422` | Your request is wrong | Fix the request; retrying will not help |
| `401`, `403` | Missing or insufficient credentials | Check the token and its permissions |
| `429` | Too many requests | Wait (`Retry-After`), then retry |
| `5xx` | The server failed | Retry a few times with backoff |

`GET`, `PUT` and `DELETE` are meant to be **idempotent**: sending them twice has the same effect as once, so they are safe to retry. A `POST` may create a second ticket when retried; retry it only if the API supports an idempotency key.

**Practice:**

- [ ] Call `https://api.github.com/repos/python/cpython` with `curl -i` and name every part from section 1

---

## 2. Calling an API with `httpx`

`httpx` and `requests` have almost the same interface. `requests` is older and everywhere; `httpx` adds HTTP/2, async support and default timeouts. The code below works with both if you change the import (except where noted).

```python
import httpx

resp = httpx.get(
    "https://api.github.com/repos/python/cpython",
    headers={"Accept": "application/vnd.github+json"},
    timeout=10,
)
resp.raise_for_status()                  # raises HTTPStatusError for 4xx and 5xx
repo = resp.json()                       # body parsed as JSON
print(repo["full_name"], repo["stargazers_count"])
print(resp.headers["x-ratelimit-remaining"])
```

> [!important] Always set a timeout
> `requests` has **no** timeout by default: a server that accepts the connection and never answers hangs your script forever. `httpx` defaults to 5 seconds. Set it explicitly either way, so the next reader knows what you intended.

### A client for many calls

A `Client` reuses connections, and holds the base URL, headers and timeout in one place:

```python
import os

import httpx

token = os.environ.get("GITHUB_TOKEN")             # never in the code, never in git
headers = {"Accept": "application/vnd.github+json"}
if token:
    headers["Authorization"] = f"Bearer {token}"

with httpx.Client(base_url="https://api.github.com", headers=headers, timeout=10) as gh:
    for name in ["cpython", "pip"]:
        r = gh.get(f"/repos/python/{name}")
        r.raise_for_status()
        print(name, r.json()["open_issues_count"])
```

Sending data:

```python
resp = client.post("/issues", json={"title": "Disk full on web1", "labels": ["ops"]})
# json= serialises the dict and sets Content-Type: application/json
```

### Secrets

| Do | Do not |
| :--- | :--- |
| Read tokens from environment variables or a secrets manager | Put a token in the source, a config file in git, or a command-line argument (visible in `ps`) |
| Fail at start-up if a required variable is missing: `os.environ["API_TOKEN"]` raises `KeyError` | Discover a missing token at the 500th request |
| Use the smallest scope the token needs (read-only where possible) | Use your personal admin token in a cron job |
| Keep tokens out of logs and exception messages | `log.debug("headers %s", headers)` |

[[Signed Commits & Secret Scanning]] covers catching a token before it reaches git. A `.env` file (loaded by your shell, `direnv` or `uv run --env-file .env`) is fine locally if `.env` is in `.gitignore`.

**Practice:**

- [ ] Do the same call with `httpx` and print `x-ratelimit-remaining`
- [ ] Create a fine-grained GitHub token with read-only access, export it as `GITHUB_TOKEN`, and see the rate limit go up

---

## 3. Retries and Pagination

Retry only what can succeed on a second try (`429` and `5xx`), wait longer each time, and respect `Retry-After` when the server sends it:

```python
import os
import time

import httpx

API = os.environ.get("API_URL", "https://api.example.com")
TOKEN = os.environ["API_TOKEN"]  # KeyError at start-up beats a 401 later

def get_with_retry(client: httpx.Client, url: str, tries: int = 4, **kw) -> httpx.Response:
    for attempt in range(tries):
        resp = client.get(url, **kw)
        if resp.status_code not in (429, 500, 502, 503, 504):
            resp.raise_for_status()
            return resp
        wait = float(resp.headers.get("Retry-After", 2**attempt))
        print(f"{resp.status_code}, retry in {wait}s")
        time.sleep(wait)
    resp.raise_for_status()
    return resp

def all_items(client: httpx.Client, path: str) -> list[dict]:
    items, page = [], 1
    while True:
        data = get_with_retry(client, path, params={"page": page, "per_page": 100}).json()
        items += data["items"]
        if not data.get("next"):
            return items
        page += 1
```

The backoff is 1, 2, 4 seconds, unless the server says otherwise. For network errors (connection refused, DNS), httpx can retry the connection itself: `httpx.Client(transport=httpx.HTTPTransport(retries=3))`. Libraries such as `tenacity` (for any function) or `urllib3.Retry` (built into `requests` adapters) do the same with more options.

**Pagination** comes in three common styles. Read the API's documentation to see which one it uses:

| Style | How you get the next page | Example |
| :--- | :--- | :--- |
| Page number | `?page=2&per_page=100` until a short or empty page | Many internal APIs |
| Link header | `Link: <...?page=2>; rel="next"`; httpx parses it as `resp.links["next"]["url"]` | GitHub |
| Cursor / token | The response has `next_cursor` or `NextToken`; send it back | Slack, AWS |

> [!warning] The first page is not the whole answer
> The most common API bug in ops scripts: listing "all" users, instances or repositories and getting the first 30, because the default page size is small and nobody looped. Any list endpoint is paginated until proven otherwise.

**Practice:**

- [ ] List every repository of an organisation with more than 30 repositories, following the `Link` header (`resp.links`)
- [ ] Write `get_with_retry` and test it against `https://httpbin.org/status/503` (or a local fake, as in the next note)

---

## 4. Cloud SDKs Instead of Raw HTTP

When a service has an official SDK, use it. It signs requests, finds credentials, retries throttling errors and knows the pagination of every call. For AWS that is **boto3**:

```python
import boto3

ec2 = boto3.client("ec2", region_name="eu-west-1")
paginator = ec2.get_paginator("describe_instances")
for page in paginator.paginate(Filters=[{"Name": "instance-state-name", "Values": ["running"]}]):
    for res in page["Reservations"]:
        for inst in res["Instances"]:
            tags = {t["Key"]: t["Value"] for t in inst.get("Tags", [])}
            print(inst["InstanceId"], tags.get("Name", "-"))
```

Where boto3 finds credentials, in order: environment variables (`AWS_ACCESS_KEY_ID` ...), the shared files `~/.aws/credentials` and `~/.aws/config` (the profile in `AWS_PROFILE`), and finally the role of the machine or container it runs on. In production you use that last one: an EC2 instance role or a Kubernetes service account, so **no key is stored anywhere**.

| Cloud | Python SDK | Credentials on a laptop | Credentials in the cloud |
| :--- | :--- | :--- | :--- |
| AWS | `boto3` | `aws sso login` / `aws configure` | Instance profile, IRSA / Pod Identity |
| Azure | `azure-identity` + `azure-mgmt-*` | `az login` (`DefaultAzureCredential`) | Managed identity |
| Google Cloud | `google-cloud-*` | `gcloud auth application-default login` | Attached service account |

> [!tip] Test without a cloud account
> `botocore.stub.Stubber` lets a test give boto3 a canned answer, and `moto` fakes whole AWS services in memory. The example above was checked with `Stubber`, which you will use in [[Testing Python with pytest & Type Hints]].

**Practice:**

- [ ] Read the boto3 credential chain documentation and write down which source your laptop uses

---

## 5. Command-Line Interfaces with `argparse`

`argparse` is in the standard library. It parses options, converts types, checks required arguments and writes `--help` for you.

```python
import argparse
from pathlib import Path

p = argparse.ArgumentParser(prog="diskcheck", description="Check disk usage against thresholds.")
p.add_argument("-c", "--config", type=Path, default=Path("diskcheck.yaml"),
               help="YAML file with limits (default: %(default)s)")
p.add_argument("--json", action="store_true", help="print results as JSON")
p.add_argument("--webhook", help="POST failures to this URL")
p.add_argument("-v", "--verbose", action="store_true")
args = p.parse_args(["--json", "-c", "/etc/diskcheck.yaml"])
print(args.config, args.json, args.webhook)      # /etc/diskcheck.yaml True None
```

| Argument form | Result |
| :--- | :--- |
| `p.add_argument("host")` | A required positional argument |
| `nargs="+"` / `nargs="*"` | One or more / zero or more values, as a list |
| `type=int`, `type=Path` | Converted, with an error message if it fails |
| `choices=["dev", "prod"]` | Only these values accepted |
| `action="store_true"` | A flag: `True` if given |
| `action="count"` | `-vvv` gives 3 |
| `required=True` | An option that must be given (prefer a positional instead) |
| `default=os.environ.get("X")` | Fall back to an environment variable |

Wrong input exits with code **2** and a usage message, which matches the convention `diskcheck` already uses for "could not run".

### Subcommands

Tools like `git` and `kubectl` have subcommands, each with its own options:

```python
import argparse

p = argparse.ArgumentParser(prog="hostctl")
sub = p.add_subparsers(dest="command", required=True)
ls = sub.add_parser("list", help="list hosts")
ls.add_argument("--env", choices=["dev", "prod"], default="dev")
rb = sub.add_parser("reboot", help="reboot one host")
rb.add_argument("host")
rb.add_argument("--yes", action="store_true", help="do not ask for confirmation")

args = p.parse_args(["reboot", "web1", "--yes"])
print(args.command, args.host, args.yes)      # reboot web1 True
```

For larger tools, `click` and `typer` (third-party) build the same thing from decorators or type hints. `argparse` is enough for most ops tools and needs no dependency.

### CLI habits worth copying

- `--help` that explains defaults
- `--dry-run` for anything that changes things, and confirmation (or `--yes`) for anything destructive
- `--json` output for machines, a short table for people
- Quiet by default; `-v` for detail, on stderr
- Exit codes that mean something: `0` success, `1` the check failed, `2` usage or configuration error
- Configuration from a file, overridable by environment variables, overridable by flags

**Practice:**

- [ ] Build the `hostctl` subcommand example and run `hostctl --help` and `hostctl reboot --help`

---

## 6. Put It Together: The Final `diskcheck`

Replace `main` and add `post`. `load_config`, `check` and `Result` stay as in [[Files, Data Formats & Subprocess in Python]]:

```python
import argparse
import json
import logging
import platform
from dataclasses import asdict
from pathlib import Path

import httpx
import yaml

log = logging.getLogger("diskcheck")

def kernel() -> str:
    return platform.release()  # uname -r, without running a command

def post(url: str, results: list[Result], client: httpx.Client) -> None:
    payload = {"kernel": kernel(), "failed": [asdict(r) for r in results if not r.ok]}
    resp = client.post(url, json=payload, timeout=10)
    resp.raise_for_status()

def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="diskcheck", description=__doc__)
    p.add_argument("-c", "--config", type=Path, default=Path("diskcheck.yaml"))
    p.add_argument("--json", action="store_true", help="print results as JSON")
    p.add_argument("--webhook", help="POST failures to this URL")
    p.add_argument("-v", "--verbose", action="store_true")
    args = p.parse_args(argv)
    logging.basicConfig(
        level=logging.DEBUG if args.verbose else logging.WARNING,
        format="%(levelname)s %(name)s: %(message)s",
    )
    try:
        limits = load_config(args.config)
    except (OSError, ValueError, yaml.YAMLError) as e:
        log.error("%s", e)
        return 2
    results = [check(m, limit) for m, limit in limits.items()]
    for r in results:
        log.debug("%s at %s%% (limit %s%%)", r.mount, r.used_pct, r.limit)
    if args.json:
        print(json.dumps([asdict(r) | {"ok": r.ok} for r in results], indent=2))
    else:
        for r in results:
            status = "OK  " if r.ok else "FAIL"
            print(f"{status} {r.mount:<10} {r.used_pct:5.1f}% (limit {r.limit}%)")
    if args.webhook and not all(r.ok for r in results):
        try:
            with httpx.Client() as client:
                post(args.webhook, results, client)
        except httpx.HTTPError as e:
            log.error("webhook failed: %s", e)
            return 2
    return 0 if all(r.ok for r in results) else 1
```

`post` takes the `httpx.Client` as a parameter instead of creating one. That small choice is what lets the next note test it without a network: the test passes in a client with a fake transport.

```bash
uv run diskcheck --help
uv run diskcheck -v -c diskcheck.yaml
uv run diskcheck --webhook https://example.invalid/hook; echo "exit=$?"
# ERROR diskcheck: webhook failed: [Errno -2] Name or service not known   (wording varies)
# exit=2
```

**Practice:**

- [ ] Finish `diskcheck` with `argparse` and the webhook; send to a request catcher such as a local `python3 -m http.server` (it answers `501` to POST: see how `diskcheck` reports it)

---

## 7. What You Will Stumble Upon at Work

- **Scripts that work for 30 items and silently miss the rest.** Missing pagination; check every list call.
- **`requests.get(url)` with no timeout** in a cron job that occasionally never finishes and piles up processes.
- **`verify=False`** to "fix" a certificate error. It turns off TLS checking completely. Fix the trust store instead: point `SSL_CERT_FILE` or `REQUESTS_CA_BUNDLE` at your company CA ([[TLS Certificates]]).
- **Tokens in shell history** from `--token abc123` arguments. Read them from the environment.
- **Rate limits** during a bulk change: 429 responses with `Retry-After`. Respect them, or your token gets blocked.
- **A loop of `POST` requests retried after a timeout** that created duplicates. Only retry idempotent calls, or use the API's idempotency key.
- **Internal tools built on `click`** and others on `argparse`: same ideas, different spelling.

---

## Self-Check Questions

> [!question]- 1. Which HTTP status codes are worth retrying, and which are not?
> Retry `429` (rate limited) and `5xx` server errors such as `500`, `502`, `503`, `504`, with backoff. Do not retry `400`, `401`, `403`, `404` or `422`: the request itself is wrong and will fail the same way.

> [!question]- 2. Why is a timeout important, and what is the default in `requests` and `httpx`?
> Without a timeout, a server that never answers blocks the program forever. `requests` has no default timeout; `httpx` defaults to 5 seconds. Set one explicitly.

> [!question]- 3. What does "idempotent" mean, and why does it matter for retries?
> Sending the request several times has the same effect as sending it once (GET, PUT, DELETE). Such requests are safe to retry. A POST may create a duplicate when retried, unless the API supports an idempotency key.

> [!question]- 4. Where should an API token come from, and where should it never be?
> From an environment variable, a secrets manager, or (in the cloud) the role of the machine. Never in source code, a config file in git, a command-line argument, or a log line.

> [!question]- 5. What does a boto3 paginator do for you?
> It calls the API repeatedly, passing the `NextToken` from each response into the next request, and yields each page until there are no more, so you never miss results past the first page.

> [!question]- 6. Why does `post()` take the HTTP client as a parameter?
> So a caller can pass a different client, for example one with a fake transport in a test, instead of the function always making real network calls. This is called dependency injection.

---

## Quick Cheat Sheet

| Task | Code |
| :--- | :--- |
| GET with timeout | `httpx.get(url, timeout=10)` |
| Fail on 4xx/5xx | `resp.raise_for_status()` |
| Parse JSON body | `resp.json()` |
| Query parameters | `client.get(url, params={"page": 2})` |
| POST JSON | `client.post(url, json={...})` |
| Reused client | `httpx.Client(base_url=..., headers=..., timeout=10)` |
| Bearer token | `headers={"Authorization": f"Bearer {os.environ['TOKEN']}"}` |
| Next page from Link header | `resp.links.get("next", {}).get("url")` |
| Connection retries | `httpx.HTTPTransport(retries=3)` |
| AWS paginator | `client.get_paginator("op").paginate(...)` |
| Parser | `argparse.ArgumentParser(prog=..., description=...)` |
| Flag / option / positional | `action="store_true"` / `"--name"` / `"name"` |
| Subcommands | `p.add_subparsers(dest="command", required=True)` |

---

## Connections

- **Parent:** [[D02 - Programming for Ops]]
- **Before this:** [[Files, Data Formats & Subprocess in Python]], [[HTTP Clients & File Transfers]] (the same calls with `curl`)
- **Next:** [[Testing Python with pytest & Type Hints]]
- **Related:** [[Environment Variables]], [[Signed Commits & Secret Scanning]], [[TLS Certificates]], [[Calling an LLM API from a Script]] (one more REST API, with an SDK)
- **Where this leads:** [[D11 - A Cloud Provider (AWS)]] (cloud SDKs and their credential chains), [[D07 - Infrastructure as Code]] (providers are API clients), [[D06 - CI-CD]] (calling APIs from pipelines)
