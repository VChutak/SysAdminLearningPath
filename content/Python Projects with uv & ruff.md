---
title: "Python Projects with uv & ruff"
parent: "[[D02 - Programming for Ops]]"
order: 1
status: sub-node
difficulty: medium
aliases:
  - "uv"
  - "ruff"
  - "pyproject.toml"
tags: [devops, python, uv, ruff, packaging, linting]
category: DevOps Roadmap
verified: 2026-12-15
---

# Python Projects with uv & ruff

**Parent:** [[D02 - Programming for Ops]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> [[Python for Sysadmins]] taught the language: one script, `pip` and a virtual environment made by hand. This note turns a script into a **project**: a folder with `pyproject.toml`, a lock file, a command you can install, a linter and a formatter. The tool for the project is `uv`, and the tool for style is `ruff`. Both are single fast binaries, and both have become the default in new Python projects. The rest of D02 builds one small tool, `diskcheck`, inside the project you create here.

> [!abstract] What you will be able to do after this note
> - Create a project with `uv init --package` and explain each file it makes
> - Add runtime and development dependencies, and explain what `uv.lock` is for
> - Run code and tools inside the project's environment with `uv run`, without activating anything
> - Install a Python command-line tool for yourself with `uv tool install`
> - Lint and format code with `ruff`, and use the import layout that keeps a project testable
> - Use `if __name__ == "__main__":`, `dataclass` and type hints in your own modules

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA Linux+ (XK0-006)** | **4.3** Python basics: modules and packages, virtual environments, PEP 8 |
> | **PCEP (Python Institute)** | Section 1 (modules, the interpreter); `uv` and `ruff` themselves are not tested |
> | **RHCSA, LPIC-1, LFCS** | Not tested |
> | **DevOps and platform roles** | Every repository with Python in it has a `pyproject.toml`, a lock file and a lint step in CI |

---

## 0. Set Up a Practice Area

`uv` is one binary. Install it for your user (it does not need root and does not touch the system Python):

```bash
curl -LsSf https://astral.sh/uv/install.sh | sh     # installs to ~/.local/bin
uv --version
```

> [!warning] Piping a script into `sh`
> The line above is the official installer. As with every `curl | sh`, you are running code from the internet: read it first (`curl -LsSf https://astral.sh/uv/install.sh | less`) if your organisation requires it. Ubuntu 24.04 and Fedora also package uv (`sudo snap install astral-uv --classic`, `sudo dnf install uv`); RHEL 9 does not, so use the installer there or `pipx install uv`.

```bash
mkdir -p ~/lab-python && cd ~/lab-python
uv init --package diskcheck
cd diskcheck
```

---

## 1. What `uv init --package` Makes

> [!model] Mental model: declare, lock, realise
> A project's `pyproject.toml` **declares** what it needs in loose terms ("httpx 0.28 or newer"). `uv.lock` **pins** the exact versions of everything, including dependencies of dependencies, so every machine gets the same set. The `.venv` folder is the lock **realised** on this machine, and can be thrown away and rebuilt at any time. `ruff` keeps the code itself consistent.

```flow
dir: right
title: How uv turns intent into an environment
pyproject.toml | what you need, loosely
-> uv lock
uv.lock | exact versions, committed
-> uv sync
.venv | installed here, disposable
```

```text
diskcheck/
├── .gitignore
├── .python-version          # the Python version this project uses (3.13 here)
├── README.md
├── pyproject.toml           # name, version, dependencies, entry points
└── src/
    └── diskcheck/
        └── __init__.py      # the package; main() lives here for now
```

`pyproject.toml` is the one file that describes the project. It replaced `setup.py`, `setup.cfg` and `requirements.txt`:

```toml
[project]
name = "diskcheck"
version = "0.1.0"
description = "Add your description here"
readme = "README.md"
requires-python = ">=3.13"
dependencies = []

[project.scripts]
diskcheck = "diskcheck:main"       # a `diskcheck` command that calls diskcheck.main()

[build-system]
requires = ["uv_build>=0.11.32,<0.12.0"]
build-backend = "uv_build"
```

| Section | Meaning |
| :--- | :--- |
| `[project]` | Standard metadata (PEP 621), read by every modern tool, not only uv |
| `dependencies` | What the code needs at run time, with version ranges |
| `[project.scripts]` | Commands created when the package is installed |
| `[build-system]` | What builds the wheel; you rarely edit it |

### Why a `src/` folder

With `src/diskcheck/`, Python can only import the package after it has been installed into the environment. That sounds like a nuisance but it is the point: your tests then run against the installed package, exactly as users will get it, and not against whatever file happens to sit in the current directory. `uv run` installs the project for you (as an editable install), so you never notice the extra step.

**Practice:**

- [ ] `uv init --package diskcheck` and read every file it made
- [ ] Write the `diskcheck` code from section 4 and run it with two thresholds, then check `$?`

---

## 2. Dependencies and the Lock File

```bash
uv add httpx pyyaml                  # runtime dependencies
uv add --dev pytest ruff mypy        # only for developing: tests, lint, types
uv run diskcheck                     # prints "Hello from diskcheck!"
```

The first `uv` command that needs an environment does three things:

1. Downloads the Python version from `.python-version` if the system does not have it
2. Creates `.venv/` in the project
3. Resolves every dependency (and theirs) to exact versions and writes **`uv.lock`**

| File | Who writes it | Commit it? |
| :--- | :--- | :--- |
| `pyproject.toml` | You (or `uv add`) | Yes |
| `uv.lock` | uv | **Yes**: it is what makes every install identical |
| `.python-version` | `uv init` / `uv python pin` | Yes |
| `.venv/` | uv | No (already in `.gitignore`) |

`pyproject.toml` says "httpx, any version from 0.28 up". `uv.lock` says "httpx 0.28.1, with this hash, and these 6 packages under it at these versions". A teammate or a CI job that runs `uv sync` gets exactly the lock file, so "works on my machine" stops being a version problem.

```bash
uv sync                    # make .venv match uv.lock exactly (adds and removes)
uv sync --locked           # in CI: fail if uv.lock is out of date with pyproject.toml
uv lock --upgrade-package httpx   # move one dependency to its newest allowed version
uv tree                    # show the dependency tree
uv remove pyyaml           # remove a dependency
```

> [!note] `uv` and `pip`
> uv replaces `pip`, `pip-tools`, `virtualenv`, `pipx` and `pyenv` in one binary, and is much faster. Plain `pip` still works and is what you will find in older projects and in [[Python for Sysadmins]]. If a project has only a `requirements.txt`, `uv pip install -r requirements.txt` inside a `uv venv` is a drop-in replacement.

### `uv run`: no activation needed

`uv run <command>` runs inside the project's `.venv`, syncing it first if `uv.lock` changed. You do not need `source .venv/bin/activate`, and you cannot forget to activate it:

```bash
uv run python -c "import yaml; print(yaml.__version__)"
uv run pytest
uv run ruff check .
```

### Tools for yourself: `uv tool`

For a Python command-line tool you want on your `PATH` (not inside one project), `uv tool install` gives it its own isolated environment, like `pipx`:

```bash
uv tool install ruff          # now `ruff` works anywhere
uv tool list
uvx ruff --version            # run a tool once without installing it (uvx = uv tool run)
```

### One-file scripts with dependencies

A single script can declare its own dependencies in a comment block (PEP 723), and `uv run` creates a throwaway environment for it:

```python
#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.12"
# dependencies = ["httpx"]
# ///
import httpx

print(httpx.get("https://example.com", timeout=10).status_code)
```

`chmod +x fetch.py && ./fetch.py` then works on any machine that has uv, with no setup. This is a good middle ground between a Bash script and a full project.

**Practice:**

- [ ] Install uv for your user and run `uv --version`
- [ ] `uv add httpx pyyaml` and `uv add --dev pytest ruff mypy`; open `uv.lock` and find httpx in it
- [ ] Delete `.venv`, run `uv sync`, and see it come back identical
- [ ] Write a PEP 723 single-file script and run it with `./script.py`

---

## 3. Lint and Format with `ruff`

`ruff` is two tools in one binary:

| Command | What it does | Replaces |
| :--- | :--- | :--- |
| `ruff check .` | Finds bugs and style problems (unused imports, undefined names, bare `except`) | flake8, pylint (mostly), isort |
| `ruff check --fix .` | Fixes the ones that are safe to fix automatically | |
| `ruff format .` | Rewrites layout: quotes, spacing, line breaks | black |
| `ruff format --check .` | Only reports, changes nothing (use in CI) | |

Write a long line on purpose and see what the formatter does:

```bash
uv run ruff format --check .
# shows a diff of what it would change, then: 1 file would be reformatted
uv run ruff format .
# 1 file reformatted
```

Choose rules and line length in `pyproject.toml`:

```toml
[tool.ruff]
line-length = 100

[tool.ruff.lint]
# E/F: pycodestyle and pyflakes (the defaults), I: import sorting,
# B: likely bugs, UP: newer syntax, S: security (bandit rules)
select = ["E", "F", "I", "B", "UP", "S"]

[tool.ruff.lint.per-file-ignores]
"tests/*" = ["S101"]     # S101 forbids assert, but assert is how pytest checks
```

> [!tip] Format, then never argue about format again
> The value of a formatter is that nobody discusses layout in code review. Run `ruff format` on save in your editor and `ruff format --check` in CI. The style it produces follows PEP 8.

**Practice:**

- [ ] Break the formatting on purpose, run `ruff format --check`, then `ruff format`
- [ ] Add `select = ["E", "F", "I", "B", "UP", "S"]` and fix what `ruff check` reports

---

## 4. Code Layout for a Small Tool

Replace the generated `src/diskcheck/__init__.py` with the first real version. It reads mount points and limits from the command line and checks them:

```python
"""Check disk usage against thresholds."""

import shutil
import sys
from dataclasses import dataclass

@dataclass
class Result:
    mount: str
    used_pct: float
    limit: int

    @property
    def ok(self) -> bool:
        return self.used_pct < self.limit

def check(mount: str, limit: int) -> Result:
    usage = shutil.disk_usage(mount)
    return Result(mount, round(usage.used / usage.total * 100, 1), limit)

def main(argv: list[str] | None = None) -> int:
    args = sys.argv[1:] if argv is None else argv
    results = [check(m, int(limit)) for m, limit in (a.split("=") for a in args)]
    for r in results:
        print(f"{'OK  ' if r.ok else 'FAIL'} {r.mount:<10} {r.used_pct:5.1f}% (limit {r.limit}%)")
    return 0 if all(r.ok for r in results) else 1

if __name__ == "__main__":
    sys.exit(main())
```

```bash
uv run diskcheck /=90 /tmp=1; echo "exit=$?"
# OK   /            4.8% (limit 90%)
# FAIL /tmp         4.8% (limit 1%)
# exit=1
```

What each piece is for:

| Piece | Why |
| :--- | :--- |
| Module docstring | Shows up in `help()` and becomes the `--help` description in the next note |
| `@dataclass` | A class that holds data, with `__init__`, `__repr__` and `==` written for you |
| `@property ok` | A computed attribute: `r.ok`, not `r.ok()` |
| Type hints (`-> Result`, `list[str] \| None`) | Documentation that `mypy` can check ([[Testing Python with pytest & Type Hints]]) |
| `main(argv=None) -> int` | Takes arguments as a list and **returns** an exit code, so a test can call `main(["/=90"])` |
| `if __name__ == "__main__":` | Runs `main` only when the file is executed, not when it is imported |
| `sys.exit(main())` | Turns the returned number into the process exit code |

> [!important] Functions return, `main` exits
> Only `main` should decide the exit code, and only the `__main__` block should call `sys.exit`. A function deep inside that calls `sys.exit()` or `print()` cannot be reused or tested. Return values (or raise exceptions) and let `main` decide what the user sees.

---

## 5. Build and Install It Elsewhere

```bash
uv build                         # dist/diskcheck-0.1.0-py3-none-any.whl and .tar.gz
uv tool install dist/diskcheck-0.1.0-py3-none-any.whl
diskcheck /=90                   # now on PATH like any other command
uv tool uninstall diskcheck
```

The `.whl` (wheel) is what you would upload to a package index, or copy to a server. Internal tools are often published to a private index (Artifactory, Nexus, GitLab's package registry) instead of PyPI.

**Practice:**

- [ ] `uv build` and install the wheel with `uv tool install`

---

## 6. What You Will Stumble Upon at Work

- **`error: externally-managed-environment`** from `pip install` on Ubuntu 24.04 or Fedora: the system Python belongs to the package manager (PEP 668). Use a project (`uv add`), `uv tool install`, or a virtual environment. Do not add `--break-system-packages`.
- **A repository with `requirements.txt`, `setup.py` and no lock file.** It works, but installs drift. `uv init --bare` adds a `pyproject.toml` to an existing folder, and `uv add -r requirements.txt` imports the list.
- **Other project tools**: Poetry, PDM, Hatch and pip-tools solve the same problem. They all read `[project]` in `pyproject.toml` now, so the concepts carry over; only the commands differ.
- **CI that runs `pip install -r requirements.txt` without pins** and breaks one morning because a dependency released a new major version. A committed lock file plus `uv sync --locked` prevents that.
- **`ModuleNotFoundError` in a `src/` project when running `python src/diskcheck/__init__.py` directly.** Use `uv run diskcheck` or `uv run python -m diskcheck`.

---

## Self-Check Questions

> [!question]- 1. What is the difference between `pyproject.toml` and `uv.lock`, and which do you commit?
> `pyproject.toml` lists direct dependencies with allowed version ranges and is written by you. `uv.lock` records the exact resolved version and hash of every package, including indirect ones, and is written by uv. Commit both: the lock file is what makes installs identical on every machine.

> [!question]- 2. Why does `uv run pytest` not need an activated virtual environment?
> `uv run` finds the project, syncs `.venv` with `uv.lock` if needed, and runs the command with that environment's `bin/` first on `PATH`. Activation only changes your shell's `PATH`; `uv run` does the same thing for one command.

> [!question]- 3. When would you use `uv tool install` instead of `uv add`?
> `uv add` adds a dependency to the current project. `uv tool install` installs a command-line tool for you, in its own isolated environment, available everywhere on your `PATH` (like `pipx`).

> [!question]- 4. Why should `main()` return an exit code instead of calling `sys.exit()` itself?
> A function that returns can be called from a test (`assert main(["/=1"]) == 1`) without ending the test run. Only the `if __name__ == "__main__":` block turns the value into the process exit status.

> [!question]- 5. What is the difference between `ruff check` and `ruff format`?
> `ruff check` is a linter: it finds probable bugs and style problems (unused imports, undefined names) and can fix some. `ruff format` is a formatter: it only rewrites the layout of the code, never its meaning.

> [!question]- 6. What does the `src/` layout protect you from?
> Accidentally importing the package from the working directory instead of from the installed copy. With `src/`, tests only pass if the package installs correctly, which is what users get.

---

## Quick Cheat Sheet

| Task | Command |
| :--- | :--- |
| New project with a command | `uv init --package NAME` |
| Add a dependency / dev dependency | `uv add PKG` / `uv add --dev PKG` |
| Remove a dependency | `uv remove PKG` |
| Make `.venv` match the lock file | `uv sync` (`--locked` in CI) |
| Run anything in the project | `uv run CMD` |
| Upgrade one package | `uv lock --upgrade-package PKG` |
| Pin the Python version | `uv python pin 3.13` |
| Install a CLI tool for yourself | `uv tool install PKG` |
| Run a tool once | `uvx PKG` |
| Lint / fix | `ruff check .` / `ruff check --fix .` |
| Format / check format | `ruff format .` / `ruff format --check .` |
| Build a wheel | `uv build` |

---

## Connections

- **Parent:** [[D02 - Programming for Ops]]
- **Before this:** [[Python for Sysadmins]] (the language, `pip` and venv by hand), [[Writing Scripts]]
- **Next:** [[Files, Data Formats & Subprocess in Python]]
- **Related:** [[Testing Python with pytest & Type Hints]] (the dev dependencies added here), [[Branching Workflows & Pull Requests]] (the lint step reviewers expect)
- **Where this leads:** [[D06 - CI-CD]] (`uv sync --locked`, `ruff format --check` as pipeline steps), [[D05 - Containers in Depth]] (installing a locked project into an image)
