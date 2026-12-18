---
title: "Files, Data Formats & Subprocess in Python"
parent: "[[D02 - Programming for Ops]]"
order: 2
status: sub-node
difficulty: medium
aliases:
  - "pathlib"
  - "Python JSON and YAML"
  - "Python subprocess"
tags: [devops, python, json, yaml, csv, subprocess, logging, pathlib]
category: DevOps Roadmap
verified: 2026-12-15
---

# Files, Data Formats & Subprocess in Python

**Parent:** [[D02 - Programming for Ops]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> Most ops code reads a config file, runs some commands, and writes a result somewhere. This note covers the parts of the standard library that do that safely: `pathlib` for paths and files, `json`, `yaml` and `csv` for data, `subprocess` for commands, `logging` for messages, and exceptions for failures. The `diskcheck` tool from [[Python Projects with uv & ruff]] gets a YAML config file and JSON output.

> [!abstract] What you will be able to do after this note
> - Work with paths and files using `pathlib` instead of string joining and `os.path`
> - Read and write JSON, YAML (only with `safe_load`) and CSV
> - Write a file atomically so a crash never leaves half a config behind
> - Run commands with `subprocess.run` without a shell, with a timeout, and handle every way it can fail
> - Use `logging` for diagnostics (stderr) and `print` only for the result (stdout)
> - Catch the exceptions you expect, and let the rest crash with a traceback

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA Linux+ (XK0-006)** | **4.3** Python basics (files, modules); **4.2** shell scripting ideas (exit codes, streams) carried into Python |
> | **PCEP (Python Institute)** | Section 4: exceptions (`try`/`except`/`else`/`finally`, the exception hierarchy) |
> | **RHCSA, LPIC-1, LFCS** | Not tested |
> | **DevOps and platform roles** | Parsing YAML and JSON, and running commands safely, is daily work in tools, pipelines and Ansible modules |

---

## 0. Set Up a Practice Area

Continue in the project from the previous note, or make a new one:

```bash
cd ~/lab-python/diskcheck 2>/dev/null || { mkdir -p ~/lab-python && cd ~/lab-python && uv init --package diskcheck && cd diskcheck; }
uv add pyyaml
uv run python            # an interactive prompt with the project's packages
```

---

## 1. Paths and Files: `pathlib`

`Path` objects replace string joining, `os.path` and most of `glob`:

```python
from pathlib import Path

etc = Path("/etc")
conf = etc / "ssh" / "sshd_config"       # / joins paths
print(conf.name, conf.suffix, conf.parent)  # sshd_config  /etc/ssh
print(conf.exists(), conf.is_file())

home = Path.home()                       # /home/you
for p in sorted(Path("/etc").glob("*.conf"))[:3]:   # rglob() searches subfolders too
    print(p, p.stat().st_size)

work = Path("/tmp/lab-py")
work.mkdir(parents=True, exist_ok=True)  # mkdir -p
note = work / "hello.txt"
note.write_text("first line\n")          # whole file at once
print(note.read_text())
```

For big files, read line by line so memory stays small:

```python
from pathlib import Path

errors = 0
with Path("/etc/passwd").open() as f:    # `with` closes the file even on errors
    for line in f:
        if line.rstrip().endswith("/bin/false"):
            errors += 1
print(errors, "accounts with /bin/false")
```

> [!note] Text, bytes and encodings
> `read_text()` decodes bytes with your locale's encoding, which is UTF-8 on any modern Linux. Pass `encoding="utf-8"` when the file must be read the same way everywhere, and `errors="replace"` for logs that may contain broken bytes. `read_bytes()` gives raw bytes (for binaries and hashes).

### Writing a file safely

`write_text()` truncates the file first. If the program dies halfway, the file is left empty or cut off, and a service that reads it next will fail. Write to a temporary file in the **same directory** and rename it: on Linux a rename within one filesystem is atomic, so readers see the old file or the new one, never half of one.

```python
import os
import tempfile
from pathlib import Path

def write_atomic(path: Path, text: str) -> None:
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}.")
    try:
        with os.fdopen(fd, "w") as f:
            f.write(text)
            f.flush()
            os.fsync(f.fileno())        # data on disk before the rename
        os.replace(tmp, path)           # atomic swap
    except BaseException:
        os.unlink(tmp)
        raise

write_atomic(Path("/tmp/lab-py/app.conf"), "port = 8080\n")
print(Path("/tmp/lab-py/app.conf").read_text())
```

This is the same technique package managers and configuration tools use. (A new file made by `mkstemp` has mode `0600`; set the mode with `os.chmod` before the rename if others must read it.)

**Practice:**

- [ ] Write `write_atomic` and use it to write a config file; check the result with `ls -l` and `cat`

---

## 2. JSON

```python
import json

raw = '{"host": "web1", "ports": [80, 443], "tls": true, "owner": null}'
data = json.loads(raw)          # str  -> dict / list / str / int / float / bool / None
print(data["ports"][1], data["tls"], data["owner"])   # 443 True None

data["ports"].append(8080)
print(json.dumps(data, indent=2, sort_keys=True))     # dict -> str

with open("/tmp/lab-py/host.json", "w") as f:
    json.dump(data, f, indent=2)                      # straight to a file
with open("/tmp/lab-py/host.json") as f:
    print(json.load(f)["host"])
```

| JSON | Python |
| :--- | :--- |
| object `{}` | `dict` |
| array `[]` | `list` |
| `true` / `false` / `null` | `True` / `False` / `None` |
| number | `int` or `float` |

Things that are **not** JSON-serialisable out of the box: `datetime`, `Path`, `set`, `bytes`, your own classes. Convert them first (`str(path)`, `dt.isoformat()`, `list(s)`, `dataclasses.asdict(obj)`), or pass `default=str` to `json.dumps` as a quick fix.

> [!tip] JSON Lines for logs and streams
> One JSON object per line (`.jsonl`) is how most tools ship logs: `journalctl -o json`, `docker logs` drivers, cloud log exports. Read it with `for line in f: rec = json.loads(line)`. Compare with `jq` in [[HTTP Clients & File Transfers]].

**Practice:**

- [ ] Parse `ip -j addr` with `json.loads` and print each interface with its IPv4 addresses

---

## 3. YAML

YAML is the format of Kubernetes, Ansible, CI pipelines and docker compose. Python needs the `pyyaml` package.

```python
import yaml

text = """
mounts:
  /: 90
  /var: 80      # a comment
notify:
  - ops@example.com
"""
cfg = yaml.safe_load(text)
print(cfg)  # {'mounts': {'/': 90, '/var': 80}, 'notify': ['ops@example.com']}
print(yaml.safe_dump(cfg, sort_keys=False))

# several documents in one file, as in Kubernetes manifests
docs = list(yaml.safe_load_all("a: 1\n---\na: 2\n"))
print(docs)
```

> [!danger] `yaml.load` without a safe loader runs code
> The full YAML loader can build arbitrary Python objects from tags like `!!python/object/apply:os.system`. Loading an untrusted file with it means running whatever the file says. Always use **`yaml.safe_load`** (or `yaml.load(f, Loader=yaml.SafeLoader)`). `ruff` with the `S` rules flags the unsafe call (rule S506).

YAML has traps that JSON does not:

| You write | YAML 1.1 (pyyaml) reads | Fix |
| :--- | :--- | :--- |
| `country: NO` | `False` | Quote it: `"NO"` |
| `version: 1.10` | `1.1` (a float) | `"1.10"` |
| `mode: 0644` | `420` (octal) | `"0644"` |
| `time: 12:30` | `750` (sexagesimal) | `"12:30"` |

Rule of thumb: quote every string value that could look like a number, boolean or time.

### Validate what you loaded

`safe_load` returns whatever the file contains: a dict, a list, a string, or `None` for an empty file. Check the shape before using it, and fail with a message that names the file:

```python
from pathlib import Path

import yaml

def load_config(path: Path) -> dict[str, int]:
    """Read {mount: limit_percent} from a YAML file."""
    data = yaml.safe_load(path.read_text())
    if not isinstance(data, dict) or "mounts" not in data:
        raise ValueError(f"{path}: expected a 'mounts' mapping")
    return {str(m): int(limit) for m, limit in data["mounts"].items()}
```

For larger configs, a schema library (`pydantic`, `jsonschema`) does this checking for you and reports every problem at once.

**Practice:**

- [ ] Load a YAML file containing `country: NO` and `version: 1.10`; see what you get, then fix it with quotes
- [ ] Try `yaml.load` without a loader and read the error

---

## 4. CSV

```python
import csv

rows = [
    {"host": "web1", "cpu": 12, "disk": 81},
    {"host": "db1", "cpu": 64, "disk": 47},
]
with open("/tmp/lab-py/report.csv", "w", newline="") as f:
    w = csv.DictWriter(f, fieldnames=["host", "cpu", "disk"])
    w.writeheader()
    w.writerows(rows)

with open("/tmp/lab-py/report.csv", newline="") as f:
    for row in csv.DictReader(f):            # every value comes back as a str
        if int(row["disk"]) > 80:
            print(row["host"], "disk", row["disk"])
```

Use the `csv` module instead of `line.split(",")`: it handles quoted fields that contain commas and newlines. Pass `newline=""` when opening, as the documentation says, so line endings inside fields survive.

---

## 5. Running Commands: `subprocess.run`

> [!model] Mental model: a list goes straight to the program; a string goes through a shell
> With a **list**, Python starts the program directly and hands it each item as one argument: nothing is interpreted, so a value like `; rm -rf ~` is just an odd file name. With `shell=True` and a **string**, `/bin/sh` reads the whole line first and acts on every `;`, `$()` and `*` in it. Then each way the call can end (not found, timed out, non-zero exit, success) arrives as a different exception or result, so your tool can say exactly what went wrong.

```flow
title: subprocess.run(["systemctl", "is-active", "sshd"], timeout=10)
your list of arguments | no shell, no quoting
-> execve()
systemctl runs | receives exactly 3 arguments
-> ends
CompletedProcess | returncode, stdout, stderr
```

[[Python for Sysadmins]] introduced `subprocess.run`. In tools that others rely on, use it like this:

```python
import subprocess

proc = subprocess.run(
    ["systemctl", "is-active", "sshd"],  # a list: no shell, no quoting problems
    capture_output=True,                 # collect stdout and stderr
    text=True,                           # str instead of bytes
    timeout=10,                          # never hang forever
    check=False,                         # this command uses its exit code as an answer
)
print(proc.returncode, proc.stdout.strip())
```

| Argument | Why it matters |
| :--- | :--- |
| A **list** of arguments | Each item is passed as-is; spaces, `;` and `$()` in a value are harmless |
| `check=True` | Raises `CalledProcessError` on a non-zero exit (like `set -e`). Leave it off when the exit code is an answer, as with `grep`, `systemctl is-active`, `diff` |
| `timeout=` | Raises `TimeoutExpired` and kills the child. Without it a stuck NFS mount or a prompt hangs your tool forever |
| `capture_output=True, text=True` | Gives you `.stdout` and `.stderr` as strings |
| `input="..."` | Sends text to the command's stdin |
| `env={**os.environ, "LC_ALL": "C"}` | Run with a changed environment; `LC_ALL=C` makes output parseable regardless of language |
| `cwd=` | Working directory for the command |

Every way it can fail, and how to tell them apart:

```python
import subprocess
import sys

def run(cmd: list[str]) -> str:
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=5, check=True)
    except FileNotFoundError:
        sys.exit(f"{cmd[0]}: command not found")
    except subprocess.TimeoutExpired:
        sys.exit(f"{cmd[0]}: no answer after 5 s")
    except subprocess.CalledProcessError as e:
        sys.exit(f"{cmd[0]} failed with exit {e.returncode}: {e.stderr.strip()}")
    return proc.stdout

print(run(["uname", "-r"]))
```

> [!danger] `shell=True` with any outside value is command injection
> `subprocess.run(f"ls {user_input}", shell=True)` passes the string to `/bin/sh`. If `user_input` is `"; rm -rf ~"`, the shell runs that too. Pass a list and leave `shell` off. If you truly need a pipeline, either build it in Python (read the output and filter it) or quote every value with `shlex.quote()`. ruff's `S602`/`S604` rules flag `shell=True`.

### Prefer Python over parsing command output

Many commands you would call from Bash have a direct equivalent in the standard library, which is faster and gives structured data instead of text to parse:

| Instead of running | Use |
| :--- | :--- |
| `df` | `shutil.disk_usage(path)` |
| `hostname` | `socket.gethostname()` |
| `uname -r` | `platform.release()` |
| `cp`, `mv`, `rm -r` | `shutil.copy2`, `shutil.move`, `shutil.rmtree` |
| `which` | `shutil.which("cmd")` |
| `sha256sum` | `hashlib.sha256(path.read_bytes()).hexdigest()` |
| `tar` | `tarfile` |
| `ip -j addr` and similar | Many tools have a `-j`/`--json` or `-o json` flag: parse that with `json.loads`, never the human output |

**Practice:**

- [ ] Run `["sleep", "10"]` with `timeout=2` and catch `TimeoutExpired`

---

## 6. Logging: stderr for People, stdout for Data

A tool's **stdout** is its result, which another program may pipe into `jq` or a file. Messages about what the tool is doing go to **stderr**, and that is where `logging` writes by default (the same split as in [[Standard Streams, Pipes & tee]]).

```python
import logging

log = logging.getLogger("diskcheck")       # one named logger per module

logging.basicConfig(
    level=logging.INFO,                    # DEBUG < INFO < WARNING < ERROR < CRITICAL
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
)
log.debug("not shown at INFO")
log.info("checking %d mounts", 3)          # arguments, not an f-string: formatted only if shown
log.warning("/var at %s%%", 91)
try:
    1 / 0
except ZeroDivisionError:
    log.exception("calculation failed")    # ERROR plus the full traceback
```

| Do | Because |
| :--- | :--- |
| `basicConfig` once, in `main` only | A library module that configures logging overrides the program that imports it |
| `-v` flag sets `DEBUG` | Quiet by default, detailed when asked |
| Leave out `asctime` when running under systemd | journald adds the time and unit itself ([[Reading & Filtering Logs]]) |
| Never log secrets | Tokens in logs end up in log shippers, tickets and screenshots |

---

## 7. Exceptions: Catch What You Expect

```python
from pathlib import Path

import yaml

path = Path("/tmp/lab-py/missing.yaml")
try:
    cfg = yaml.safe_load(path.read_text())
except FileNotFoundError:
    cfg = {}                                  # expected: no config means defaults
except yaml.YAMLError as e:
    raise SystemExit(f"{path}: invalid YAML: {e}") from None
else:
    print("loaded", path)                     # runs only if nothing was raised
finally:
    print("done")                             # runs always
print(cfg)
```

| Pattern | Use it when |
| :--- | :--- |
| `except SpecificError:` | You know the failure and what to do about it |
| `except (OSError, ValueError) as e:` | Several known failures, one handling |
| `raise ValueError("...")` | Your own function got input it cannot work with |
| `raise ... from e` | Wrapping a low-level error in a clearer one, keeping the original |
| `except Exception:` | Only at the very top of a long-running loop, with `log.exception`, so one bad item does not stop the rest |
| bare `except:` | Never: it also catches Ctrl+C (`KeyboardInterrupt`) and `sys.exit` |

An unexpected exception that crashes the program with a traceback is not a failure of your code: it is the most useful report you can get. Catch errors to **add information or recover**, not to hide them.

**Practice:**

- [ ] Run a command that does not exist and catch `FileNotFoundError`

---

## 8. Put It Together: `diskcheck` Reads YAML and Prints JSON

Update `src/diskcheck/__init__.py`. The new parts are `load_config` (section 3), `--json` output and logging; the command line still uses `sys.argv` until [[REST APIs & CLI Tools in Python]] replaces it with `argparse`:

```python
"""Check disk usage against thresholds from a YAML file."""

import json
import logging
import shutil
import sys
from dataclasses import asdict, dataclass
from pathlib import Path

import yaml

log = logging.getLogger("diskcheck")

@dataclass
class Result:
    mount: str
    used_pct: float
    limit: int

    @property
    def ok(self) -> bool:
        return self.used_pct < self.limit

def load_config(path: Path) -> dict[str, int]:
    """Read {mount: limit_percent} from a YAML file."""
    data = yaml.safe_load(path.read_text())
    if not isinstance(data, dict) or "mounts" not in data:
        raise ValueError(f"{path}: expected a 'mounts' mapping")
    return {str(m): int(limit) for m, limit in data["mounts"].items()}

def check(mount: str, limit: int) -> Result:
    usage = shutil.disk_usage(mount)
    return Result(mount, round(usage.used / usage.total * 100, 1), limit)

def main(argv: list[str] | None = None) -> int:
    args = sys.argv[1:] if argv is None else argv
    logging.basicConfig(level=logging.WARNING, format="%(levelname)s %(name)s: %(message)s")
    as_json = "--json" in args
    path = Path(next((a for a in args if a != "--json"), "diskcheck.yaml"))
    try:
        limits = load_config(path)
    except (OSError, ValueError, yaml.YAMLError) as e:
        log.error("%s", e)
        return 2
    results = [check(m, limit) for m, limit in limits.items()]
    if as_json:
        print(json.dumps([asdict(r) | {"ok": r.ok} for r in results], indent=2))
    else:
        for r in results:
            status = "OK  " if r.ok else "FAIL"
            print(f"{status} {r.mount:<10} {r.used_pct:5.1f}% (limit {r.limit}%)")
    return 0 if all(r.ok for r in results) else 1

if __name__ == "__main__":
    sys.exit(main())
```

```bash
printf 'mounts:\n  /: 90\n  /tmp: 1\n' > diskcheck.yaml
uv run diskcheck; echo "exit=$?"                  # exit=1: /tmp is over its 1% limit
uv run diskcheck --json | jq -r '.[] | select(.ok | not) | .mount'    # /tmp
uv run diskcheck missing.yaml; echo "exit=$?"
# ERROR diskcheck: [Errno 2] No such file or directory: 'missing.yaml'
# exit=2
```

Three exit codes, like many Unix tools: `0` all good, `1` a check failed, `2` the tool itself could not run. A monitoring system or a CI job can tell "the disk is full" apart from "the config is broken".

**Practice:**

- [ ] List the 3 biggest files in `/var/log` with `Path.rglob` and `stat().st_size` (as root or with `sudo uv run`)
- [ ] Add `--json` and a YAML config to `diskcheck`, then pipe the JSON into `jq`
- [ ] Make `diskcheck` exit `2` for a broken YAML file

---

## 9. What You Will Stumble Upon at Work

- **`yaml.load(f)` in old code.** Recent pyyaml refuses it without a `Loader`; older code may pass `Loader=yaml.Loader`, the unsafe one. Change it to `safe_load`.
- **Scripts that parse `ifconfig`, `df -h` or `ls -l` output with `split()`.** They break when the output format or the language changes. Use the library function or the command's JSON output.
- **`subprocess.run(..., shell=True)` with a hostname or file name from a config.** A command injection waiting for an odd value.
- **A tool that hangs in cron or CI** because a command waited for input or a network share. Add `timeout=` to every `subprocess.run` and to every network call.
- **Config files truncated after a disk filled up or a deploy was killed.** Write configs atomically (section 1).
- **`except Exception: pass`** that hides every error. Remove it and see what was actually failing.

---

## Self-Check Questions

> [!question]- 1. Why write a file to a temporary name and rename it, instead of writing it in place?
> Writing in place truncates the file first. A crash or full disk halfway through leaves it empty or partial. `os.replace` of a temporary file in the same directory is atomic on Linux, so readers always see either the complete old file or the complete new one.

> [!question]- 2. What is the difference between `yaml.load` and `yaml.safe_load`?
> `safe_load` builds only plain data (dicts, lists, strings, numbers, booleans, null). The full loader can construct arbitrary Python objects, including calls such as `os.system`, so loading an untrusted file with it can run code.

> [!question]- 3. When should you leave `check=True` off `subprocess.run`?
> When the exit code is the answer rather than an error, for example `grep` (1 = no match), `systemctl is-active` (non-zero = inactive) or `diff` (1 = files differ). Then read `proc.returncode` yourself.

> [!question]- 4. Why is passing a list to `subprocess.run` safer than a string with `shell=True`?
> With a list, each item becomes one argument to the program and no shell interprets it, so characters like `;`, `|` and `$()` in a value are passed literally. With `shell=True`, the string goes to `/bin/sh`, which runs anything injected into it.

> [!question]- 5. Why should progress messages go to stderr and the result to stdout?
> So the result can be piped or redirected (`| jq`, `> out.json`) without messages mixed into it, while the messages still reach the person at the terminal.

> [!question]- 6. What three exit codes does `diskcheck` use, and why separate them?
> `0` all checks passed, `1` at least one check failed, `2` the tool could not run (bad config, missing file). A caller can react differently to "the disk is full" and "the monitoring is broken".

---

## Quick Cheat Sheet

| Task | Code |
| :--- | :--- |
| Join paths | `Path("/etc") / "ssh" / "sshd_config"` |
| Read / write whole file | `p.read_text()` / `p.write_text(s)` |
| Read line by line | `with p.open() as f: for line in f:` |
| `mkdir -p` | `p.mkdir(parents=True, exist_ok=True)` |
| Find files | `Path("/etc").glob("*.conf")`, `.rglob(...)` |
| Atomic replace | write temp in same dir, then `os.replace(tmp, path)` |
| JSON text / file | `json.loads(s)`, `json.dumps(d, indent=2)` / `json.load(f)`, `json.dump(d, f)` |
| YAML | `yaml.safe_load(s)`, `yaml.safe_dump(d)`, `yaml.safe_load_all(s)` |
| CSV | `csv.DictReader(f)`, `csv.DictWriter(f, fieldnames=[...])` |
| Run a command | `subprocess.run([...], capture_output=True, text=True, timeout=10, check=True)` |
| Command exists? | `shutil.which("cmd")` |
| Log to stderr | `logging.basicConfig(level=logging.INFO)`; `log.info("x=%s", x)` |
| Log with traceback | `log.exception("msg")` inside `except` |

---

## Connections

- **Parent:** [[D02 - Programming for Ops]]
- **Before this:** [[Python Projects with uv & ruff]], [[Python for Sysadmins]]
- **Next:** [[REST APIs & CLI Tools in Python]]
- **Related:** [[Standard Streams, Pipes & tee]] (stdout vs stderr), [[05 - Text Processing]], [[Environment Variables]], [[Debugging]]
- **Where this leads:** [[D08 - Config Management at Scale]] (YAML everywhere, Ansible modules written in Python), [[D09 - Kubernetes]] (manifests are YAML)
