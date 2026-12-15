---
title: "D02 - Programming for Ops"
parent: "[[DevOps Roadmap]]"
order: 102
status: core-concept
track: devops
requires:
  - "[[17 - Shell Programming]]"
tags: [devops, roadmap]
category: DevOps Roadmap
verified: 2026-12-15
outcome: "Write tested, maintainable ops tooling in Python (and read Go), including CLIs, API clients and scripts that call an LLM."
---

# D02 - Programming for Ops

**Parent:** [[DevOps Roadmap]] | **Previous:** [[D01 - Git and Version Control]] | **Next:** [[D03 - Networking for DevOps]] | **Canvas:** [[DevOps-Roadmap.canvas|DevOps Roadmap]]

> [!info] Core Spine Node (DevOps track)
> Shell gets you far, but automation that has to be tested, reused and maintained needs a real language. Python first, because most ops tooling and SDKs speak it; Go after, because most cloud-native tools are written in it.

> [!abstract] Spine node
> [[Python for Sysadmins]] (in the Linux track) teaches the language itself: data types, control flow, files, `subprocess`, `argparse`, `pip` and virtual environments. The six notes below turn that into tools other people can rely on. Notes 1 to 4 build one tool, `diskcheck`, step by step: a project with locked dependencies, a YAML config and JSON output, a command-line interface that posts to a webhook, and a test suite with type checking. Note 5 adds a language model to a script safely, and note 6 reads and builds Go.

## Before you start

Builds on (learn these first):

- [[17 - Shell Programming]]

Already in your notes (each of these links back here under *Where this leads*):

- [[Writing Scripts]]
- [[Variables]]
- [[Conditionals]]
- [[Loops]]
- [[Debugging]]
- [[Environment Variables]]
- [[Standard Streams, Pipes & tee]]
- [[HTTP Clients & File Transfers]]

## What this spine covers

| Topic | Where |
| :--- | :--- |
| Python: data types, functions, modules, files, `subprocess`, `argparse`, `pip`, PEP 8 | [[Python for Sysadmins]] |
| Projects with `uv`: `pyproject.toml`, the lock file, `uv run`, `uv tool`, single-file scripts; `ruff` lint and format; code layout | [[Python Projects with uv & ruff]] |
| `pathlib`, atomic writes, JSON, YAML (`safe_load` and its traps), CSV, `subprocess` done safely, logging, exceptions | [[Files, Data Formats & Subprocess in Python]] |
| REST APIs with `httpx`: timeouts, tokens, retries, pagination; cloud SDKs (boto3); CLIs with `argparse` | [[REST APIs & CLI Tools in Python]] |
| `pytest` (fixtures, `monkeypatch`, mock HTTP), coverage, type hints and `mypy`, pre-commit; when a shell script should become a program | [[Testing Python with pytest & Type Hints]] |
| Calling an LLM API: tokens and cost, structured JSON output, retries, testing with a fake server, what data may be sent | [[Calling an LLM API from a Script]] |
| Go: syntax, errors as values, goroutines, tests, static binaries, cross-compiling, reading cloud-native source | [[Go Basics for Ops]] |

## Using AI here

Where it helps:

- Pair programming with an AI coding assistant (Claude Code, GitHub Copilot): you describe the change, it drafts, you review
- Write the tests first, then let the assistant implement until they pass
- Explaining unfamiliar code and library APIs line by line
- Small ops tools that call an LLM: summarise logs, classify alerts, draft tickets

Keep it safe:

- Run and test everything it writes; generated code that only looks right is the common failure
- Check that every package it imports really exists before installing it (made-up names get registered by attackers)
- Never paste credentials, customer data or internal hostnames into a prompt
- Learn the language yourself first: you cannot review code you could not have written

## Certifications

- PCEP (Python), optional

## Sub-notes in reading order

Every note under this spine, in roadmap order. Work through them top to bottom; indented notes go deeper into the one above.

1. [[Python Projects with uv & ruff]]: Create a project with `uv init --package` and explain each file it makes
1. [[Files, Data Formats & Subprocess in Python]]: Work with paths and files using `pathlib` instead of string joining and `os.path`
1. [[REST APIs & CLI Tools in Python]]: Explain the parts of a REST call: method, URL, headers, body, status code
1. [[Testing Python with pytest & Type Hints]]: Write and run `pytest` tests, and read a failing test's output
1. [[Calling an LLM API from a Script]]: Explain tokens, the context window, and how a call is priced
1. [[Go Basics for Ops]]: Install Go, create a module and run, test, vet and format code

## Capstone task

> [!example] Scenario
> Your team checks certificate expiry by hand from a spreadsheet of hostnames. Replace it with a tool: `certcheck` reads a YAML list of `host:port` entries, connects to each one, and reports how many days each certificate has left.

- [ ] Create the project with `uv init --package certcheck`; commit `pyproject.toml` and `uv.lock`
- [ ] Read the hosts from YAML with `safe_load` and validate the shape; exit `2` with a clear message for a bad file
- [ ] Get each certificate with the standard library (`ssl.create_default_context()`, `socket.create_connection(..., timeout=5)`, `getpeercert()`) and compute the days left
- [ ] Add `argparse` options: `--config`, `--warn-days` (default 21), `--json`, `-v`
- [ ] Exit `0` when all certificates are fine, `1` when any is within `--warn-days` or unreachable, `2` for usage or config errors
- [ ] Optional: `--webhook URL` posts the failures as JSON, with a timeout and `raise_for_status()`
- [ ] Test it with `pytest`: config parsing with `tmp_path`, the day calculation with `parametrize` (including exactly at the limit), `main()` exit codes with the network function replaced by `monkeypatch`, and the webhook with `httpx.MockTransport`
- [ ] `ruff check`, `ruff format --check`, `mypy src` and `pytest` all pass, run from one pre-commit configuration
- [ ] Stretch: write the same checker in Go as one static binary (`crypto/tls`, `tls.DialWithDialer`, `ConnectionState().PeerCertificates[0].NotAfter`) and compare the two

Done when `uv run certcheck --json | jq` works against at least three real hosts (one of them `expired.badssl.com:443`, which fails), the tests run with the network switched off, and a teammate can install it with `uv tool install`.

### Check it

Download [verify-d02.sh](/labs/verify-d02.sh) and read it before running it. It runs the project's own checks and the tool against example.com and expired.badssl.com; it changes nothing. Run it on the lab machine:

```bash
bash verify-d02.sh ~/certcheck
```

It prints PASS, FAIL or SKIP for each task above, in the same order, and ends with a line like `CAPSTONE d02 PASS 1,2,3 FAIL 4`. Paste that line into the box below to tick the tasks that passed. SKIP marks the tasks only you can judge: tick those yourself.
