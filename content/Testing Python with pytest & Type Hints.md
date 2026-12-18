---
title: "Testing Python with pytest & Type Hints"
parent: "[[D02 - Programming for Ops]]"
order: 4
status: sub-node
difficulty: medium
aliases:
  - "pytest"
  - "mypy"
  - "Python type hints"
tags: [devops, python, pytest, testing, mypy, type-hints, pre-commit]
category: DevOps Roadmap
verified: 2026-12-15
---

# Testing Python with pytest & Type Hints

**Parent:** [[D02 - Programming for Ops]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> An ops tool is trusted with production: it deletes old backups, rotates certificates, pages people at 3 a.m. Tests are how you change it next month without breaking it, and type hints are how a checker finds the mistakes tests miss. This note tests `diskcheck` with `pytest` (fixtures, `tmp_path`, `monkeypatch`, parametrize, a fake HTTP transport), checks it with `mypy`, and ends with the question every ops person meets: when should a shell script become a program like this?

> [!abstract] What you will be able to do after this note
> - Write and run `pytest` tests, and read a failing test's output
> - Use fixtures, `tmp_path`, `capsys` and `parametrize` to keep tests short
> - Replace disks, commands, the clock and the network with `monkeypatch` and `httpx.MockTransport`, so tests run anywhere in milliseconds
> - Measure what the tests cover with `pytest-cov`
> - Add type hints and check them with `mypy`
> - Run lint, format, types and tests in one command before each commit, and in CI
> - Decide when a shell script should be rewritten as a tested program

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA Linux+ (XK0-006)** | **4.3** Python basics (modules, running code); testing itself is not an objective |
> | **PCEP (Python Institute)** | Sections 2 and 4: `assert`, functions, exceptions |
> | **RHCSA, LPIC-1, LFCS** | Not tested |
> | **DevOps and platform roles** | "Tests pass" is the first gate of every pipeline; reviewers expect a test with every fix |

---

## 0. Set Up a Practice Area

Use the `diskcheck` project as it is at the end of [[REST APIs & CLI Tools in Python]]:

```bash
cd ~/lab-python/diskcheck
uv add --dev pytest pytest-cov mypy types-PyYAML
mkdir -p tests
```

---

## 1. The First Test

> [!model] Mental model: a test is a small program that checks one promise
> A pytest test is a function whose name starts with `test_` and that uses plain `assert`. Good tests check one behaviour each and never depend on the outside world: disks, commands, the clock and the network are replaced with fakes (`tmp_path`, `monkeypatch`, mock transports), so the suite runs in milliseconds anywhere. Type hints plus `mypy` catch a different class of bug before any test runs.

`pytest` finds files named `test_*.py`, runs every function named `test_*`, and treats a plain `assert` as the check. Create `tests/test_diskcheck.py`:

```python
from pathlib import Path

import diskcheck

def test_load_config(tmp_path: Path) -> None:
    cfg = tmp_path / "diskcheck.yaml"
    cfg.write_text("mounts:\n  /: 80\n  /var: 50\n")
    assert diskcheck.load_config(cfg) == {"/": 80, "/var": 50}
```

```bash
uv run pytest
# tests/test_diskcheck.py .                                    [100%]
# 1 passed in 0.03s
```

Now break the code on purpose (change `int(limit)` to `str(limit)` in `load_config`) and run it again:

```text
>       assert diskcheck.load_config(cfg) == {"/": 80, "/var": 50}
E       AssertionError: assert {'/': '80', '/var': '50'} == {'/': 80, '/var': 50}
E         Differing items:
E         {'/': '80'} != {'/': 80}
```

(If ruff reports `S101 Use of assert detected` in the tests, add the `per-file-ignores` entry from [[Python Projects with uv & ruff]]: the security rule is for production code, where `python -O` strips asserts.)

pytest rewrites `assert` so the failure shows both values and the difference. Put the code back. A test you have never seen fail might not be testing anything, so making it fail once on purpose is a good habit.

| Command | Use |
| :--- | :--- |
| `uv run pytest` | Run everything |
| `uv run pytest -q` | Short output |
| `uv run pytest -v` | One line per test |
| `uv run pytest -k config` | Only tests whose name contains `config` |
| `uv run pytest -x` | Stop at the first failure |
| `uv run pytest --lf` | Re-run only the tests that failed last time |
| `uv run pytest -s` | Show `print` output |
| `uv run pytest --pdb` | Open the debugger at the failure |

**Practice:**

- [ ] Write the first test, run it, break the code on purpose, read the failure, fix it

---

## 2. Fixtures, Expected Errors and Parametrize

A **fixture** is a function that prepares something a test needs. A test asks for it by naming it as a parameter. pytest has built-in fixtures (`tmp_path`, `monkeypatch`, `capsys`) and you can write your own:

```python
import pytest

@pytest.fixture
def config(tmp_path):
    path = tmp_path / "diskcheck.yaml"
    path.write_text("mounts:\n  /: 80\n  /var: 50\n")
    return path

def test_load_config(config):
    assert diskcheck.load_config(config) == {"/": 80, "/var": 50}

def test_load_config_rejects_bad_file(tmp_path):
    bad = tmp_path / "bad.yaml"
    bad.write_text("- just\n- a list\n")
    with pytest.raises(ValueError, match="mounts"):
        diskcheck.load_config(bad)
```

`tmp_path` is a fresh, empty directory for each test, removed later by pytest. Tests never touch real files in `/etc` or your home directory, and they cannot interfere with each other.

`pytest.raises` checks that the code fails the way it should. Testing the failure paths matters as much as the success path: that is where ops tools usually break.

**Parametrize** runs one test with several inputs. Edge cases (exactly at the limit, above it) are where bugs hide:

```python
@pytest.mark.parametrize(("used", "limit", "ok"), [
    (10, 80, True),
    (79, 80, True),
    (80, 80, False),     # exactly at the limit counts as a failure
    (95, 80, False),
])
def test_threshold(used, limit, ok):
    assert diskcheck.Result("/", used, limit).ok is ok
```

**Practice:**

- [ ] Add the `config` fixture and the `pytest.raises` test for a bad file
- [ ] Parametrize the threshold test with the edge case at exactly the limit

---

## 3. Replacing the Outside World: `monkeypatch`

`check()` calls `shutil.disk_usage`, which reads the real disk. A test that depends on how full your laptop is will pass today and fail next week. `monkeypatch` replaces the function for the duration of one test, then puts it back:

```python
from collections import namedtuple

Usage = namedtuple("Usage", "total used free")

def test_check_uses_disk_usage(monkeypatch):
    monkeypatch.setattr(diskcheck.shutil, "disk_usage", lambda mount: Usage(100, 91, 9))
    result = diskcheck.check("/var", 90)
    assert result.used_pct == 91.0
    assert not result.ok

def test_exit_codes(monkeypatch, config, capsys):
    monkeypatch.setattr(diskcheck.shutil, "disk_usage", lambda m: Usage(100, 60, 40))
    assert diskcheck.main(["-c", str(config)]) == 1          # /var at 60% > 50%
    assert "FAIL /var" in capsys.readouterr().out
    assert diskcheck.main(["-c", "nope.yaml"]) == 2          # missing config
```

| `monkeypatch` call | Replaces |
| :--- | :--- |
| `setattr(module, "name", fake)` | A function or value (the disk, `subprocess.run`, `time.time`) |
| `setenv("API_TOKEN", "test")` / `delenv("X", raising=False)` | Environment variables |
| `chdir(tmp_path)` | The current directory |

`capsys` captures what the code printed, so the test can check the output too. Because `main()` takes a list and **returns** the exit code (see [[Python Projects with uv & ruff]]), the test calls it directly; no subprocess, no `sys.exit` to catch.

> [!tip] Patch where it is used
> `monkeypatch.setattr(diskcheck.shutil, "disk_usage", ...)` patches the name `diskcheck` looks up. If a module did `from shutil import disk_usage`, you would patch `diskcheck.disk_usage` instead. The rule: patch the name in the module that calls it.

**Practice:**

- [ ] Patch `shutil.disk_usage` and test `main()` exit codes `0`, `1` and `2`

---

## 4. Testing HTTP Without a Network

Because `post()` receives its `httpx.Client` as a parameter, a test can give it a client whose **transport** is a Python function. No request leaves the machine, and the test can check exactly what would have been sent:

```python
import json

import httpx

def test_post_sends_only_failures(monkeypatch):
    monkeypatch.setattr(diskcheck, "kernel", lambda: "6.8.0-test")
    seen = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["url"] = str(request.url)
        seen["body"] = json.loads(request.content)
        return httpx.Response(204)

    client = httpx.Client(transport=httpx.MockTransport(handler))
    results = [diskcheck.Result("/", 10, 80), diskcheck.Result("/var", 90, 80)]
    diskcheck.post("https://hooks.example.com/x", results, client)

    assert seen["url"] == "https://hooks.example.com/x"
    assert seen["body"] == {
        "kernel": "6.8.0-test",
        "failed": [{"mount": "/var", "used_pct": 90, "limit": 80}],
    }

def test_post_raises_on_server_error(monkeypatch):
    monkeypatch.setattr(diskcheck, "kernel", lambda: "x")
    client = httpx.Client(transport=httpx.MockTransport(lambda req: httpx.Response(500)))
    with pytest.raises(httpx.HTTPStatusError):
        diskcheck.post("https://hooks.example.com/x", [diskcheck.Result("/", 99, 80)], client)
```

The same idea for other libraries: `responses` or `requests-mock` for `requests`, `botocore.stub.Stubber` or `moto` for boto3 (see [[REST APIs & CLI Tools in Python]]).

```bash
uv run pytest -q
# ..........                                                   [100%]
# 10 passed in 0.10s
```

**Practice:**

- [ ] Test `post()` with `httpx.MockTransport`, for both a `204` and a `500`

---

## 5. Coverage: What Did the Tests Run?

```bash
uv run pytest --cov=diskcheck --cov-report=term-missing
# Name                          Stmts   Miss  Cover   Missing
# src/diskcheck/__init__.py        64      9    86%   45, 74, 80-85, 90
```

The `Missing` column lists line numbers no test executed. Read it as a to-do list, not a score: 100% coverage does not mean the tests check the right things, but a branch that never ran has certainly never been tested. The error-handling branches (bad YAML, webhook failure) are usually what is missing, and they are worth a test each.

**Practice:**

- [ ] Run `pytest --cov=diskcheck --cov-report=term-missing` and add one test for a missing line

---

## 6. Type Hints and `mypy`

Type hints describe what a function takes and returns. Python ignores them at run time; `mypy` reads them and reports mismatches before the code runs:

```python
def load_config(path: Path) -> dict[str, int]: ...
def main(argv: list[str] | None = None) -> int: ...
```

| Hint | Means |
| :--- | :--- |
| `int`, `str`, `bool`, `Path` | That type |
| `list[str]`, `dict[str, int]`, `tuple[int, int]` | Containers and their contents |
| `str \| None` | A string or `None` (an optional value) |
| `-> None` | Returns nothing |
| `Any` | Switch checking off for this value (avoid) |

```bash
uv run mypy src
# Success: no issues found in 1 source file
```

What mypy catches that a quick test run may not: calling `.upper()` on something that can be `None`, passing a `str` where an `int` is expected, a typo in an attribute name on a branch no test reaches, a function that forgets to `return` on one path.

Third-party packages without built-in hints need a stub package: if mypy says `Library stubs not installed for "yaml"`, add `types-PyYAML` as a dev dependency (that is why it was in section 0). Start with hints on function signatures only; mypy infers the rest. For a stricter check, add to `pyproject.toml`:

```toml
[tool.mypy]
strict = true
```

**Practice:**

- [ ] Run `mypy src`, install `types-PyYAML`, then try `strict = true` and fix what it reports

---

## 7. One Command Before Every Commit

Put the whole check in one place, so you and CI run the same thing:

```bash
uv run ruff check . && uv run ruff format --check . && uv run mypy src && uv run pytest -q
```

Run it automatically before each commit with **pre-commit** (introduced in [[Signed Commits & Secret Scanning]]). A `.pre-commit-config.yaml` that runs the project's own tools:

```yaml
repos:
  - repo: local
    hooks:
      - id: ruff
        name: ruff check
        entry: uv run ruff check --fix
        language: system
        types: [python]
      - id: ruff-format
        name: ruff format
        entry: uv run ruff format
        language: system
        types: [python]
      - id: mypy
        name: mypy
        entry: uv run mypy src
        language: system
        pass_filenames: false
        types: [python]
```

Keep the slow test suite for CI if it takes more than a few seconds; fast hooks keep people from skipping them with `--no-verify`. In CI ([[D06 - CI-CD]]) the job is the same line, after `uv sync --locked`.

**Practice:**

- [ ] Add the pre-commit hooks and make a commit that fails ruff on purpose

---

## 8. When Should a Shell Script Become a Program?

Bash is the right tool more often than programmers think. A rewrite is a cost; do it for a reason. Signs that a script has outgrown Bash:

| Sign | Why it hurts in Bash |
| :--- | :--- |
| More than about 100 to 150 lines, or growing every month | No modules, no namespaces; every variable is global |
| Parsing JSON or YAML with `grep`, `sed` or `awk` | Breaks on the first nested value; use `jq` or a real parser |
| Data structures beyond a list of words (maps of lists, records) | Bash arrays and associative arrays get unreadable fast |
| Talking to an HTTP API with pagination, retries and auth | `curl` in a loop with error handling becomes the bulk of the script |
| Error handling for each step | `set -euo pipefail` stops on errors; it does not let you recover or report clearly |
| Several people change it, or it runs against production | You need tests; Bash tests (`bats`) exist but are rare and awkward |
| Floating-point math or dates across time zones | `bc` and `date -d` are fragile and differ between systems |

Signs that Bash is still right: it mostly runs other commands in sequence, it fits on a screen, it is a container entrypoint or a quick glue step in CI, and it must run on a minimal system with no Python.

> [!example] A middle path
> Keep the shell for gluing commands, and move the one hard part into a small Python script or a `jq` expression. And whatever the language: put the script in git, run `shellcheck` or `ruff` on it, and give it `--help`.

**Practice:**

- [ ] Pick one of your Bash scripts and decide, using the table in section 8, whether it should stay in Bash

---

## 9. What You Will Stumble Upon at Work

- **Tests that pass on the author's laptop and fail in CI** because they read real files, the real clock, the network or environment variables. Patch them out; use `tmp_path`.
- **A tool with no tests**, where you must fix a bug. Write a test that reproduces the bug first, watch it fail, then fix the code. The test stays and the bug never comes back.
- **`unittest` style** (`class TestX(unittest.TestCase)`, `self.assertEqual`) in older code. pytest runs those tests too, so you can add new pytest-style tests next to them.
- **Mocks that test the mock**: a test that patches so much that it only checks the fake. Patch the edges (disk, network, clock, commands), not your own logic.
- **`# type: ignore` everywhere** after someone switched mypy on. Remove them one at a time; each is usually a real `None` case.
- **Ansible modules and Salt states written in Python** follow the same rules: logic in functions, outside world passed in, tested with pytest.

---

## Self-Check Questions

> [!question]- 1. Why should a test never depend on the real disk, clock or network?
> Their state changes between runs and between machines, so the test would pass or fail for reasons unrelated to the code. Replacing them (`monkeypatch`, `tmp_path`, a mock transport) makes tests repeatable and fast.

> [!question]- 2. What does `tmp_path` give a test?
> A new, empty temporary directory unique to that test, as a `pathlib.Path`. Files written there cannot affect real files or other tests.

> [!question]- 3. What is the rule for where to apply `monkeypatch.setattr`?
> Patch the name in the module that uses it. If `diskcheck` calls `shutil.disk_usage`, patch `diskcheck.shutil.disk_usage`; if it imported `disk_usage` directly, patch `diskcheck.disk_usage`.

> [!question]- 4. How can `post()` be tested without any network access?
> It takes the `httpx.Client` as a parameter, so the test passes a client built with `httpx.MockTransport(handler)`. The handler receives each request, can inspect it, and returns a fake response.

> [!question]- 5. What does mypy find, and why does Python need a separate tool for it?
> Type mismatches such as using a possibly-`None` value, passing the wrong type, or misspelled attributes. Python does not check type hints at run time, so a separate checker reads them before the code runs.

> [!question]- 6. Name three signs that a Bash script should become a Python program.
> Any three of: it is long and growing; it parses JSON or YAML with text tools; it needs real data structures; it calls APIs with pagination, retries and auth; it needs per-step error handling and recovery; several people maintain it or it runs against production and needs tests.

---

## Quick Cheat Sheet

| Task | Command or code |
| :--- | :--- |
| Run tests | `uv run pytest` (`-q`, `-v`, `-x`, `-k NAME`, `--lf`) |
| Temporary directory | `def test_x(tmp_path):` |
| Own fixture | `@pytest.fixture` |
| Expect an exception | `with pytest.raises(ValueError, match="..."):` |
| Many inputs | `@pytest.mark.parametrize(("a", "b"), [(1, 2), ...])` |
| Replace a function | `monkeypatch.setattr(module, "name", fake)` |
| Set an env var | `monkeypatch.setenv("X", "1")` |
| Captured output | `capsys.readouterr().out` |
| Fake HTTP | `httpx.Client(transport=httpx.MockTransport(handler))` |
| Coverage | `uv run pytest --cov=PKG --cov-report=term-missing` |
| Type check | `uv run mypy src` |
| All checks | `ruff check . && ruff format --check . && mypy src && pytest -q` |

---

## Connections

- **Parent:** [[D02 - Programming for Ops]]
- **Before this:** [[REST APIs & CLI Tools in Python]], [[Python Projects with uv & ruff]]
- **Next:** [[Calling an LLM API from a Script]]
- **Related:** [[Debugging]] (shell side), [[Signed Commits & Secret Scanning]] (pre-commit), [[Writing Scripts]] (shellcheck for the Bash side)
- **Where this leads:** [[D06 - CI-CD]] (the test stage of every pipeline), [[D08 - Config Management at Scale]] (testing roles and modules)
