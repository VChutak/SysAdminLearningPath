---
title: "Python for Sysadmins"
parent: "[[17 - Shell Programming]]"
status: sub-node
difficulty: medium
priority: later
aliases:
  - "Python"
  - "Python Basics"
  - "Python Basics for Linux Administration"
tags: [linux, python, scripting, automation, linux-plus]
category: Linux Roadmap
verified: 2026-12-15
---

# Python for Sysadmins

**Parent:** [[17 - Shell Programming]]

> [!info] Sub-Node Scope
> Bash is the right tool for gluing commands together. Once a script needs real data structures, error handling, JSON, an HTTP API or more than a page of logic, Python is usually easier to get right. This note covers the Python a Linux administrator needs to read and write small tools: running scripts, data types, control flow, files, running commands, arguments and exit codes, modules, `pip` and virtual environments, and the PEP 8 style guide. It is not a full Python course.

> [!abstract] What you will be able to do after this note
> - Run Python scripts correctly on RHEL and Ubuntu (`python3`, shebang, executable bit)
> - Use the basic data types: strings, numbers, booleans, `None`, lists, tuples, dictionaries and sets
> - Write `if`, `for`, `while`, functions and `try`/`except`
> - Read and write files, run commands with `subprocess`, take arguments with `argparse` and return exit codes
> - Install packages into a virtual environment with `pip`, and explain the "externally-managed-environment" error
> - Follow PEP 8 and check code with a linter

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Not tested: RHCSA scripting is Bash only |
> | **CompTIA Linux+ (XK0-006)** | **4.3** Python basics. Topics: running scripts, data types, modules and packages, `pip`, virtual environments, PEP 8 |
> | **LPIC-1 (v5.0)** | Not tested: LPIC-1 scripting is Bash (**105.2**) |
> | **LFCS** | Not a listed competency |

---

## 1. Running Python on Linux

> [!model] Mental model: Bash glues programs together; Python works with data
> Bash is excellent at running programs and connecting them with pipes, and clumsy with data structures, error handling and anything over a hundred lines. Python is the opposite: real lists and dictionaries, exceptions, libraries for JSON, HTTP and YAML, and tests. A good rule: when a script starts parsing output, keeping state or needing error handling, it has become a Python program.

Python 3 is the only Python that matters; Python 2 reached end of life in 2020.

| Distribution | Default `python3` | Notes |
| :--- | :--- | :--- |
| RHEL 9 | 3.9 (newer versions as extra packages, e.g. `python3.12`) | Plain `python` does not exist unless you install `python-unversioned-command` |
| RHEL 10 | 3.12 | Same |
| Ubuntu 24.04 | 3.12 | `python` exists only with the `python-is-python3` package |

```bash
python3 --version
python3                      # interactive prompt (REPL); leave with exit() or Ctrl+D
python3 script.py            # run a file
python3 -c 'print(2**10)'    # run one line
python3 -m http.server 8000  # run a module as a program (here: a quick web server)
```

A script you run directly needs a shebang and the execute bit, exactly like a Bash script:

```python
#!/usr/bin/env python3
print("hello")
```

```bash
chmod +x hello.py
./hello.py
```

`#!/usr/bin/env python3` finds `python3` in `PATH`, which also picks up an active virtual environment (section 7). System tools on RHEL use `#!/usr/bin/python3` so they always get the system interpreter.

**Practice:**

- [ ] Check `python3 --version` on a RHEL and an Ubuntu machine and note whether a plain `python` command exists
- [ ] Write `hello.py` with a shebang, make it executable and run it as `./hello.py`
- [ ] Rewrite a short Bash script of yours in Python and decide which version is easier to read

## 2. Data Types

Python decides the type from the value; you do not declare it. `type(x)` shows it.

| Type | Example | Notes |
| :--- | :--- | :--- |
| `str` | `"web01"`, `'disk'` | Text; immutable. f-strings format: `f"{host} is {pct}% full"` |
| `int` | `42`, `-1`, `0o755` | Whole numbers of any size; `0o` is octal (handy for file modes) |
| `float` | `3.5`, `1e6` | Decimal numbers |
| `bool` | `True`, `False` | Capitalised |
| `None` | `None` | "No value", like an empty variable |
| `list` | `["web01", "web02"]` | Ordered, changeable: `hosts.append("web03")`, `hosts[0]`, `len(hosts)` |
| `tuple` | `("10.0.0.1", 22)` | Ordered, fixed |
| `dict` | `{"web01": "10.0.0.11"}` | Key to value: `ips["web01"]`, `ips.get("x", "unknown")`, `for name, ip in ips.items()` |
| `set` | `{"root", "admin"}` | Unique values, fast membership test: `"root" in admins` |

Conversions are explicit: `int("42")`, `str(42)`, `float("1.5")`. Text read from a file or a command is always `str`, so `"10" > "9"` is `False` (text comparison) until you convert with `int()`.

```python
>>> pct = 91.456
>>> host = "web01"
>>> f"{host}: {pct:.1f}% used"
'web01: 91.5% used'
>>> "error" in "disk error on sda".lower()
True
>>> "a,b,c".split(",")
['a', 'b', 'c']
>>> " ".join(["ls", "-l"])
'ls -l'
```

**Practice:**

- [ ] In the REPL, build a dict of three host names to IPs and loop over it with `.items()`

## 3. Control Flow and Functions

Indentation is the syntax: a block is everything indented under a line ending in `:`. Use 4 spaces.

```python
users = ["alice", "bob", "root"]

for user in users:
    if user == "root":
        continue                 # skip to the next one
    elif user.startswith("a"):
        print(f"{user} starts with a")
    else:
        print(user)

count = 0
while count < 3:
    count += 1

def percent(part, whole):
    """Return part as a percentage of whole."""
    return round(part / whole * 100, 1)

print(percent(45, 60))           # 75.0
```

Errors raise **exceptions**. Catch the ones you expect; let the others stop the script with a traceback, which shows the line that failed.

```python
try:
    with open("/etc/shadow") as f:
        data = f.read()
except PermissionError:
    print("run me as root")
except FileNotFoundError as e:
    print(f"missing: {e.filename}")
```

## 4. Files

`with open(...)` closes the file for you, even on errors.

```python
# read line by line
with open("/etc/passwd") as f:
    for line in f:
        name, _, uid, *_ = line.rstrip("\n").split(":")
        if int(uid) >= 1000:
            print(name)

# write (mode "w" truncates, "a" appends)
with open("/tmp/report.txt", "w") as f:
    f.write("all good\n")
```

`pathlib` is the modern way to work with paths:

```python
from pathlib import Path

for p in Path("/var/log").glob("*.log"):
    print(p.name, p.stat().st_size)

Path("/tmp/demo").mkdir(parents=True, exist_ok=True)   # like mkdir -p
text = Path("/etc/hostname").read_text().strip()
```

JSON, which most APIs and many tools speak, maps straight onto dicts and lists:

```python
import json

with open("config.json") as f:
    cfg = json.load(f)               # dict
print(json.dumps(cfg, indent=2))     # back to text
```

**Practice:**

- [ ] Read `/etc/passwd` in Python and print the users with a UID of 1000 or more

## 5. Running Commands: `subprocess`

```python
import subprocess

result = subprocess.run(
    ["systemctl", "is-active", "sshd"],
    capture_output=True, text=True,
)
print(result.returncode)             # 0 if active
print(result.stdout.strip())         # "active"

# check=True raises CalledProcessError on a non-zero exit, like set -e
try:
    subprocess.run(["ls", "/nonexistent"], check=True, capture_output=True, text=True)
except subprocess.CalledProcessError as e:
    print("failed with", e.returncode, e.stderr.strip())
```

Pass the command as a **list**. `shell=True` with a string runs it through `/bin/sh`, so a value such as a file name containing `; rm -rf ~` would be executed. Only use `shell=True` for a fixed string you wrote yourself.

Before calling a command, check whether the standard library already does it: `shutil.copy2`, `shutil.disk_usage`, `os.chmod`, `os.chown`, `pathlib` and `socket` avoid a process and give you real errors instead of text to parse.

**Practice:**

- [ ] Use `subprocess.run([...], capture_output=True, text=True)` to get `uname -r` and print it

## 6. Arguments and Exit Codes

`sys.argv` is the raw list (`sys.argv[0]` is the script name). `argparse` gives you `--help`, types and error messages for free. `sys.exit(n)` sets the exit code that cron, systemd and your Bash scripts see.

A complete tool, tested on Ubuntu 24.04 with Python 3.12:

```python
#!/usr/bin/env python3
"""Warn when a file system is fuller than a limit."""
import argparse
import shutil
import sys

def percent_used(path):
    usage = shutil.disk_usage(path)
    return round(usage.used / usage.total * 100, 1)

def main():
    parser = argparse.ArgumentParser(description="Check file system usage.")
    parser.add_argument("paths", nargs="+", help="mount points to check")
    parser.add_argument("-l", "--limit", type=int, default=90, help="warning level in percent")
    args = parser.parse_args()

    status = 0
    for path in args.paths:
        try:
            used = percent_used(path)
        except FileNotFoundError:
            print(f"{path}: does not exist", file=sys.stderr)
            status = 2
            continue
        if used >= args.limit:
            print(f"WARNING {path} is {used}% full")
            status = max(status, 1)
        else:
            print(f"OK      {path} is {used}% full")
    sys.exit(status)

if __name__ == "__main__":
    main()
```

```text
$ ./diskcheck.py / /tmp            -> OK lines, exit 0
$ ./diskcheck.py -l 1 /            -> WARNING line, exit 1
$ ./diskcheck.py /nope             -> "/nope: does not exist" on stderr, exit 2
$ ./diskcheck.py --help            -> usage text generated by argparse
```

`if __name__ == "__main__":` runs `main()` only when the file is executed, not when another script imports it, so its functions can be reused.

> [!lab] Lab `py-users`: A small Python admin tool
> Write `/usr/local/bin/realusers` in Python (shebang, executable) with `argparse`. It prints the accounts in `/etc/passwd` with a UID of at least `--min` (default 1000), never `nobody`, as `name uid`, sorted by UID. A non-numeric `--min` must be refused with exit 2.
>
> ```bash
> lab setup py-users
> lab shell
> lab check py-users
> ```
>
> - [ ] Lab `py-users` passed

**Practice:**

- [ ] Copy the `diskcheck.py` tool, run it with and without `--limit`, and check `$?` after each run

## 7. Modules, Packages, `pip` and Virtual Environments

- A **module** is a `.py` file; `import shutil` loads one. The **standard library** ships with Python: `os`, `sys`, `pathlib`, `shutil`, `subprocess`, `json`, `re`, `logging`, `argparse`, `datetime`, `socket`, `csv`.
- A **package** is a directory of modules. Third-party packages (for example `requests`, `pyyaml`, `paramiko`) come from **PyPI** and are installed with **`pip`**.

Where to install them:

| Way | When |
| :--- | :--- |
| Distribution package: `dnf install python3-requests` / `apt install python3-requests` | Tools that run as system services; updated with the OS |
| **Virtual environment** + `pip` | Your own projects and scripts; the normal choice |
| `pipx install <tool>` | Command-line tools written in Python (each gets its own venv) |

A virtual environment is a directory with its own `python` and its own packages, so projects do not fight over versions and nothing touches the system Python:

```bash
python3 -m venv ~/venvs/ops          # create (RHEL: works out of the box; Ubuntu: apt install python3-venv)
source ~/venvs/ops/bin/activate      # prompt shows (ops); python and pip now point inside it
pip install requests                 # installs into ~/venvs/ops only
pip freeze > requirements.txt        # record exact versions
pip install -r requirements.txt      # recreate elsewhere
deactivate
```

A script can use the venv without activating it by pointing its shebang at the venv's interpreter: `#!/home/ops/venvs/ops/bin/python`.

> [!warning] `error: externally-managed-environment`
> On Ubuntu 23.04+ and Debian 12+, `pip install` outside a virtual environment is refused (PEP 668), because it would mix PyPI packages into the Python that `apt` manages. Tested on Ubuntu 24.04: `python3 -m pip install cowsay` prints exactly this error. Use a venv, `pipx`, or the `python3-<name>` apt package. `--break-system-packages` exists, and the name tells you what it does.
>
> RHEL does not refuse, but `sudo pip install` still writes into the system Python's search path and can break tools such as `dnf` that depend on specific library versions. Use a venv or `pip install --user`.

**Practice:**

- [ ] Create a virtual environment, install `requests`, run `pip freeze`, then `deactivate` and confirm `python3 -c 'import requests'` behaves differently outside it
- [ ] On Ubuntu, try `python3 -m pip install cowsay` outside a venv and read the externally-managed message

## 8. Style: PEP 8

PEP 8 is the official style guide. The parts you will meet in every review:

- 4 spaces per indent level, never tabs
- `snake_case` for variables and functions, `CamelCase` for classes, `UPPER_CASE` for constants
- Lines up to 79 characters (many teams allow 99 or 120)
- Imports at the top, one per line, standard library first, then third-party, then your own
- Two blank lines between top-level functions, spaces around operators (`x = a + b`)
- A docstring (`"""..."""`) under each function that is not obvious

Tools check and fix it for you: `ruff check script.py` or `flake8 script.py` (lint), `ruff format` or `black` (reformat). Install them in your venv with `pip`.

**Practice:**

- [ ] Run `ruff check` or `flake8` on one of your scripts and fix what it reports

## 9. Bash or Python?

| Reach for Bash when | Reach for Python when |
| :--- | :--- |
| It is mostly running commands in order | You need lists, dicts, JSON, YAML or CSV |
| Pipes and text filters do the job | You call an HTTP API or parse structured output |
| It fits on a screen | The logic grows past a page, or needs tests |
| It must run on a minimal system with no Python | Error handling has to be precise |

Ansible modules, cloud SDKs and most automation tools are Python, so reading Python is useful even if you write Bash day to day (see [[Ansible Basics]]).

---

## Self-Check Questions

> [!question]- 1. Why might `python script.py` fail on RHEL 10 when `python3 script.py` works?
> RHEL installs only `python3`; an unversioned `python` command exists only if you install `python-unversioned-command`.

> [!question]- 2. Which shebang finds the interpreter in your `PATH`, including an active venv?
> `#!/usr/bin/env python3`.

> [!question]- 3. What is the difference between a list and a dict?
> A list is an ordered sequence accessed by position (`hosts[0]`); a dict maps keys to values (`ips["web01"]`).

> [!question]- 4. `int(line)` fails with `ValueError`. Why, and how do you handle it?
> The text is not a whole number (empty, or contains other characters). Wrap it in `try:` / `except ValueError:`, or check the text first.

> [!question]- 5. How do you run `systemctl is-active sshd` from Python and get its exit code and output?
> `r = subprocess.run(["systemctl", "is-active", "sshd"], capture_output=True, text=True)`; then `r.returncode` and `r.stdout`.

> [!question]- 6. Why avoid `subprocess.run(cmd, shell=True)` with values that come from users or files?
> The string goes through `/bin/sh`, so shell metacharacters in the value are executed (command injection). Pass a list instead.

> [!question]- 7. How does a Python script give cron or systemd a non-zero exit code?
> `sys.exit(1)` (or any number). An uncaught exception also exits with 1.

> [!question]- 8. What does a virtual environment give you, and how do you create and enter one?
> Its own interpreter and package set, separate from the system Python. `python3 -m venv DIR`, then `source DIR/bin/activate`.

> [!question]- 9. `pip install requests` on Ubuntu 24.04 prints `externally-managed-environment`. What are the correct fixes?
> Install into a venv, use `pipx` for command-line tools, or install the `python3-requests` apt package.

> [!question]- 10. Name four PEP 8 rules.
> 4-space indentation; `snake_case` names for functions and variables; lines of at most 79 characters; imports at the top, grouped standard library / third-party / local.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Version and REPL | `python3 --version`; `python3` |
| Run one line | `python3 -c 'print(1+1)'` |
| Quick web server in the current directory | `python3 -m http.server 8000` |
| Pretty-print JSON | `python3 -m json.tool file.json` |
| Create and enter a venv | `python3 -m venv .venv && source .venv/bin/activate` |
| Install, record, reinstall packages | `pip install requests`; `pip freeze > requirements.txt`; `pip install -r requirements.txt` |
| Install a Python CLI tool | `pipx install ruff` |
| System package instead of pip | `dnf install python3-requests` / `apt install python3-requests` |
| Check style | `ruff check script.py`; `flake8 script.py` |
| Syntax check without running | `python3 -m py_compile script.py` |

---

## Connections
- **Parent:** [[17 - Shell Programming]]
- **Sibling Sub-Nodes:** [[Writing Scripts]], [[Variables]], [[Conditionals]], [[Loops]], [[Debugging]], [[Cron Jobs]]
- **Related Notes:** [[AI-Assisted Administration]], [[Ansible Basics]], [[Git for Sysadmins]], [[HTTP Clients & File Transfers]]
