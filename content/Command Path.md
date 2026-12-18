---
title: "Command Path"
parent: "[[03 - Shell and Other Basics]]"
status: sub-node
difficulty: easy
aliases:
  - "Command Path ($PATH & Binary Resolution)"
tags: [devops, linux, path, shell, bash, sysadmin, security, binaries]
category: Linux Roadmap
verified: 2026-12-15
---

# Command Path (`$PATH` & Binary Resolution)

**Parent:** [[03 - Shell and Other Basics]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> Every time you run `terraform`, `python3`, or `nginx` without typing a full path like `/usr/bin/nginx`, your shell searches the directories listed in the **`$PATH`** variable, from left to right. Understanding that search order, the shell's lookup cache, how `sudo` replaces your PATH (`secure_path`), and the different PATHs used by `cron` and `systemd` prevents the classic *"works in my terminal, fails in cron/systemd/CI"* production bug.

> [!abstract] What you will be able to do after this note
> - Explain what `$PATH` is and how the shell uses it to find programs
> - Read and change `$PATH` safely (temporarily and permanently, on RHEL and Ubuntu)
> - Run your own scripts and tools (and understand why `myscript.sh` says "command not found" but `./myscript.sh` works)
> - Find out **which** copy of a program actually runs
> - Fix "command not found" under **`sudo`**, **`cron`**, and **`systemd`**
> - Avoid the security mistakes (`.` in PATH, writable PATH directories)

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | *Access a shell prompt and issue commands with correct syntax*; *create simple shell scripts*; *schedule tasks using cron* (PATH in cron jobs); configuring `sudo` access |
> | **CompTIA Linux+ (XK0-006)** | **1.5** Shell operations; **4.2** Shell scripting. Topics: System Management (environment variables, shell configuration) and Troubleshooting (command not found, permissions) |
> | **LPIC-1 (v5.0)** | **103.1** Work on the command line; **104.7** Find system files and place files in the correct location. Topics: `PATH`, `export`, `type`, `which`, `env`, `set` |
> | **LFCS** | Users and Groups: Manage personal and system-wide environment profiles |

---

## 0. Set Up a Practice Area

```bash
mkdir -p ~/lab/path && cd ~/lab/path
cat > hello <<'EOF'
#!/bin/bash
echo "Hello from $0"
EOF
chmod +x hello
ls -l hello
```
You'll use this tiny script throughout the note.

---

## 1. What Is `$PATH`?

`$PATH` is an **environment variable**: a named value your shell and its programs can read. It holds a **colon-separated list of directories** where the shell looks for programs.

```bash
echo "$PATH"
# /home/deploy/.local/bin:/home/deploy/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin

echo "$PATH" | tr ':' '\n'        # one directory per line, much easier to read
```

Typical output on each distro (yours may differ):

| RHEL (normal user) | Ubuntu (normal user) |
| :--- | :--- |
| `/home/deploy/.local/bin` | `/home/deploy/.local/bin` *(only if it existed at login)* |
| `/home/deploy/bin` | `/usr/local/sbin` |
| `/usr/local/bin` | `/usr/local/bin` |
| `/usr/bin` | `/usr/sbin` |
| `/usr/local/sbin` | `/usr/bin` |
| `/usr/sbin` | `/sbin`, `/bin` |
| | `/usr/games`, `/usr/local/games`, `/snap/bin` |

When you type `ssh`, the shell checks `/home/deploy/.local/bin/ssh`, then `/home/deploy/bin/ssh`, and so on. It runs the **first** match it finds and stops looking.

> [!note] Why `/bin` and `/usr/bin` both appear
> On modern systems `/bin` is a symlink to `/usr/bin` (UsrMerge, see [[Directory Hierarchy Overview]]), so they're the same directory. Some distros still list both for compatibility.

---

## 2. "Command not found" vs. Running Programs by Path

### The rule
- A command name **without a slash** (`hello`, `ls`) → the shell **searches `$PATH`**
- A command **with a slash** (`./hello`, `/usr/bin/ls`, `~/lab/path/hello`) → the shell runs **exactly that file** and does **no PATH search**

```bash
cd ~/lab/path
hello                 # bash: hello: command not found   ← the current dir is NOT in PATH
./hello               # Hello from ./hello                ← explicit path works
~/lab/path/hello      # also works (absolute path)
```

> [!important] Why isn't the current directory in `$PATH`?
> For **security**. If `.` were in PATH, someone could drop a malicious program named `ls` into `/tmp`, and you'd run it just by typing `ls` there. Windows searches the current folder; Linux deliberately doesn't. Typing `./` is the price of safety (see section 7).

### Two different errors, two different causes

| Error | Exit code | Meaning | Fix |
| :--- | :--- | :--- | :--- |
| `bash: hello: command not found` | **127** | Not found in any `$PATH` directory (or a typo / not installed) | Use `./hello`, add its directory to PATH, or install the package |
| `bash: ./hello: Permission denied` | **126** | Found, but **not executable** (or on a `noexec` mount) | `chmod +x hello` |
| `bash: ./hello: /bin/bash^M: bad interpreter` | 126 | The script has Windows line endings | `sed -i 's/\r$//' hello` (or `dos2unix hello`) |

Check the exit code of the last command with `echo $?`. Codes 126 and 127 in **cron mail or CI logs** almost always mean a PATH or permission problem.

> [!tip] Distro difference: Ubuntu suggests packages
> On Ubuntu, a missing command often prints `Command 'tree' not found, but can be installed with: sudo apt install tree` (the `command-not-found` helper). On **RHEL servers** you just get `command not found`. Find the package with `dnf provides '*/tree'`. This is very useful on the RHCSA.

**Practice:**

Do these on **both** VMs.

- [ ] In `~/lab/path`, run `hello` (fails), `./hello` (works), and `echo $?` after each (127 vs. 0)
- [ ] Run `chmod -x hello && ./hello; echo $?` (126), then restore with `chmod +x hello`
- [ ] Temporarily prepend `~/lab/path` to PATH and run `hello`. Open a new terminal and check it's gone
- [ ] Put `hello` only in `~/.local/bin` and run `sudo hello`. Read the error, then try `sudo "$(command -v hello)"`
- [ ] Run `export PATH="$PATH:"` (trailing colon), then `cd ~/lab/path && hello`. It now works without `./`, because of the empty entry. Close the shell afterwards

---

## 3. Which Program Actually Runs? (Exact Precedence Order)

> [!model] Mental model: the shell asks in a fixed order and stops at the first yes
> Typing a name without a `/` starts a search: the shell checks its own things first (aliases, keywords, functions, builtins) and only then goes looking for a file on disk. The first match wins, and nothing after it is even looked at. That is why an alias can hide a program, and why `type -a` (which shows *every* match) is the right tool to explain a surprise.

```flow
title: How bash finds what to run for a name like kubectl
alias | interactive only
-> no
keyword or function | if, for, nvm
-> no
builtin | cd, echo, export
-> no
hash table | cached path
-> no
$PATH scan | left to right, first file wins
```

When you type a command name without slashes (e.g. `kubectl`), Bash resolves it in this order:

1. **Aliases** (interactive shells only, unless a script enables `shopt -s expand_aliases`)
2. **Shell reserved words** (`if`, `for`, `while`, `[[`)
3. **Shell functions** (e.g. `nvm` is a function; `pyenv`, `rbenv`, and `sdkman` set up functions or wrappers)
4. **Shell builtins** (`cd`, `echo`, `pwd`, `export`, `printf`, `test`)
5. **The hash table** (the shell's cache of previously found programs; see section 5)
6. **`$PATH` scan, left to right**: the **first** executable file with that name wins, and its location is cached

```bash
type ls                  # what runs, in plain words
type -a python3          # ALL matches in priority order
# python3 is /home/deploy/.pyenv/shims/python3
# python3 is /usr/bin/python3
type -P python3          # only the PATH search result (ignores aliases/functions)
type -t cd               # just the kind: alias / keyword / function / builtin / file
command -v kubectl       # script-friendly: prints the path, or nothing (exit code 1) if missing
```

> [!warning] Don't rely on `which`
> `which` only searches `$PATH` and can't see aliases, functions, or builtins. On RHEL it's even aliased to a wrapper that behaves differently than on Ubuntu, and it's often not installed on minimal images. Use `type -a` interactively and `command -v` in scripts (see [[Basic Commands]]).

**Practice:**

- [ ] Run `type -a ls python3 cd echo` and `type -t` on each. Which are aliases, builtins, and files?

---

## 4. Changing `$PATH`

### 4.1 Temporarily (current shell only)

```bash
export PATH="$HOME/lab/path:$PATH"     # PREPEND: your directory is searched FIRST
hello                                  # now works without ./
echo "$PATH" | tr ':' '\n' | head -3

export PATH="$PATH:/opt/custom/bin"    # APPEND: searched LAST (fallback only)
```
Closing the terminal or logging out discards these changes.

- **Prepend** (`NEW:$PATH`): your binaries **win** over system ones with the same name. Standard for user tools installed via `pipx`, `uv tool`, `cargo install`, `go install`, or manual downloads.
- **Append** (`$PATH:NEW`): system binaries in `/usr/bin` win on name collisions; your directory is only a fallback.

> [!danger] Don't destroy your PATH
> `export PATH=/opt/custom/bin` (forgetting `:$PATH`) **replaces** the whole list. Suddenly `ls`, `vi`, and `sudo` are "not found". Fix: close the terminal, or restore it with `export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin`, or run commands by full path (`/usr/bin/vi ~/.bashrc`). **Always include `$PATH` and always use double quotes.**

### 4.2 Permanently, for your user

The easiest standard location for **your own tools** is **`~/.local/bin`**. Both distros already add it to PATH for you:

| | RHEL | Ubuntu |
| :--- | :--- | :--- |
| Who adds `~/.local/bin` and `~/bin` | `~/.bashrc` (every interactive shell) | `~/.profile` (**at login**, and **only if the directory already exists**) |
| Gotcha | None, it's always added | Create `~/.local/bin` **first**, then **log out and back in** (or `source ~/.profile`) |

```bash
mkdir -p ~/.local/bin
cp ~/lab/path/hello ~/.local/bin/
# Ubuntu: log out/in (or: source ~/.profile)
hello
```

To add a **different** directory permanently, append a line to your shell startup file:

```bash
echo 'export PATH="$HOME/tools/bin:$PATH"' >> ~/.bashrc
source ~/.bashrc
```

### 4.3 Where PATH comes from (overview)

| File | Scope | Notes |
| :--- | :--- | :--- |
| `/etc/environment` | All users, all sessions (read by PAM) | **Ubuntu** sets the default `PATH=` here. Plain `KEY=value` lines, not a script |
| `/etc/profile` + `/etc/profile.d/*.sh` | All users, **login** shells | **RHEL** builds the default PATH here (`pathmunge`). Drop a file in `/etc/profile.d/` to add a directory for everyone |
| `~/.bash_profile` (RHEL) / `~/.profile` (Ubuntu) | You, **login** shells | Runs once at login |
| `~/.bashrc` | You, every **interactive** shell | Most people put their PATH tweaks here |

Login vs. interactive shells and the full startup order are covered in [[Environment Variables]].

> [!example] Day-to-day: add a tool directory for all users
> ```bash
> echo 'export PATH="$PATH:/opt/acme/bin"' | sudo tee /etc/profile.d/acme.sh
> ```
> Users get it at their next login. This is cleaner than editing `/etc/profile` itself, and package upgrades won't overwrite it.

### 4.4 Avoiding duplicate entries

Sourcing `~/.bashrc` repeatedly (or nested shells) can duplicate entries (`/usr/local/bin:/usr/local/bin:...`). This is harmless, but messy. A guard function:

```bash
# Add to ~/.bashrc:
path_prepend() {
  case ":$PATH:" in
    *":$1:"*) ;;                                  # already in PATH, do nothing
    *) [ -d "$1" ] && export PATH="$1:$PATH" ;;   # add only if the directory exists
  esac
}

path_prepend "/usr/local/bin"
path_prepend "$HOME/.local/bin"
```
Wrapping both sides in colons (`":$PATH:"`) makes the match exact, so `/usr/bin` doesn't falsely match `/usr/bin2`.

---

> [!lab] Lab `path-own-bin`: Your own bin directory on the PATH
> As `student` (`su - student` from the lab shell), create `~/bin/hello-lab`: a script that prints `hello from my bin`. Make it run by name in every new login shell, without putting your directory ahead of the system ones. Then find out which startup file put `~/bin` on the PATH for you: on Ubuntu it may already be there.
>
> ```bash
> lab setup path-own-bin
> lab shell
> lab check path-own-bin
> ```
>
> - [ ] Lab `path-own-bin` passed

**Practice:**

- [ ] Copy `hello` into `~/.local/bin`. On Ubuntu, note whether you had to log out and back in

## 5. The Command Hash Table Trap (`hash -r`)

To avoid scanning every PATH directory each time, Bash **remembers** where it found each command (the hash table).

```bash
hash              # show cached commands and how often they were used
hash -r           # forget everything (clear the cache)
hash -d helm      # forget just one command
type helm         # "helm is hashed (/usr/bin/helm)" when cached
```

**Real-world scenario 1: the old version keeps running.** You ran `helm` earlier (found at `/usr/bin/helm`). Now you install a newer copy at `/usr/local/bin/helm`, which comes **earlier** in PATH. `helm version` **still runs `/usr/bin/helm`** because it's cached.

**Real-world scenario 2: "No such file or directory" for a command that exists.** You ran `kubectl` from `/usr/local/bin`, then moved it to `~/.local/bin`. Bash tries the cached path and fails:
```text
bash: /usr/local/bin/kubectl: No such file or directory
```

**Fix for both:** `hash -r` (or open a new shell).

**Practice:**

- [ ] Create `~/.local/bin/ls` containing `#!/bin/bash` and `echo "fake ls"`, make it executable, then run `hash -r` and `ls`. The **fake** runs, even through the `ls --color=auto` alias, because the alias still looks up `ls` in PATH, and `~/.local/bin` comes first. `\ls` and `command ls` run the fake too; only `/usr/bin/ls` gets the real one. Remove the fake afterwards: this is exactly how PATH hijacking works
- [ ] Run `hello`, check `type hello` ("hashed"), move it to `~/bin/` (`mkdir -p ~/bin`), run `hello` again, read the error, then run `hash -r`

---

## 6. Production Pitfalls You Will Run Into at Work

### 6.1 `sudo` uses its own PATH (`secure_path`)

You install `kubectl` into `~/.local/bin` or `/opt/bin`, it works as your user, then:
```text
$ sudo kubectl get pods
sudo: kubectl: command not found
```
**Why:** for security, `sudo` **ignores your PATH** and uses the `secure_path` set in `/etc/sudoers`. Check what it is on each system:

```bash
sudo grep -r secure_path /etc/sudoers /etc/sudoers.d/
sudo printenv PATH        # the PATH that commands under sudo really see
printenv PATH             # compare with yours
```

| | Typical `secure_path` |
| :--- | :--- |
| **Ubuntu** | `/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/snap/bin` |
| **RHEL** | Older releases: `/sbin:/bin:/usr/sbin:/usr/bin`, which **excludes `/usr/local/bin`**! Newer releases may include `/usr/local/*`. **Check yours** |

**Fixes, best first:**
1. **Install admin tools system-wide** into a directory that's in `secure_path` (usually `/usr/local/bin`, if your `secure_path` includes it; on RHEL, check first):
   `sudo install -m 0755 ./kubectl /usr/local/bin/kubectl`
2. **Use the full path:** `sudo /opt/bin/kubectl get pods`, or `sudo "$(command -v kubectl)" get pods`
3. **Debugging only:** `sudo env "PATH=$PATH" kubectl get pods` (sudo runs `env`, which sets your PATH and then runs `kubectl`)
4. **Change `secure_path`** with a drop-in file, edited with `sudo visudo -f /etc/sudoers.d/secure_path`. This is a policy change, so agree it with your team first.

> [!note] `sudo -E` doesn't help here
> `sudo -E` preserves your environment variables, **but not PATH** when `secure_path` is set. That surprises many people.

> [!warning] `su` vs. `su -` (RHEL)
> - `su` switches to root but **keeps most of your environment**, including your PATH. Admin commands in `/usr/sbin` may be missing on older systems, and your user's directories are searched as root, which is a security risk.
> - **`su -`** (or `sudo -i`) gives root a **clean login environment** with root's own PATH. **Always use `su -`.** On Ubuntu, root has no password by default, so use `sudo -i`.
>
> More in [[Super User]].

### 6.2 `cron` jobs use a minimal PATH

User crontabs (`crontab -e`) run with only **`PATH=/usr/bin:/bin`**. `/usr/local/bin`, `/usr/sbin`, and `~/.local/bin` are all missing. Your backup script calling `aws s3 sync` or `pg_dump` works in your terminal, then fails at 2:00 a.m. (exit code 127, often silently).

The system-wide `/etc/crontab` sets its own PATH at the top. RHEL: `PATH=/sbin:/bin:/usr/sbin:/usr/bin`. Ubuntu: `PATH=/usr/local/sbin:/usr/local/bin:/sbin:/bin:/usr/sbin:/usr/bin`. That setting applies **only** to jobs in that file, not to your personal crontab.

**Fixes:**
```bash
# Option A: set PATH at the top of the crontab (crontab -e)
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
MAILTO=ops@example.com
0 2 * * * /usr/local/bin/backup.sh >> /var/log/backup.log 2>&1

# Option B: set PATH at the top of the script itself (most robust: works from anywhere)
#!/bin/bash
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin

# Option C: use full paths for every command in the script
/usr/local/bin/aws s3 sync /backup s3://bucket/
```

> [!tip] Always capture cron output
> Redirect output to a log (`>> /var/log/job.log 2>&1`), or set `MAILTO`. Otherwise you'll never see the "command not found" error. On RHEL, cron's own activity is logged to `/var/log/cron`. On Ubuntu, it goes to `/var/log/syslog` (`grep CRON`). On both, you can use `journalctl -u crond` (RHEL) / `journalctl -u cron` (Ubuntu).

### 6.3 `systemd` services have their own fixed PATH

systemd services **don't read** `~/.bashrc`, `/etc/profile`, or `/etc/environment`. They get systemd's built-in default, typically `/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin`. So `/usr/local/bin` usually **works**, but `~/.local/bin`, `/opt/<app>/bin`, pyenv/nvm shims, and anything set in your profile **don't**.

```bash
systemctl show-environment          # the environment systemd's manager passes to services
```

**Fixes in the unit file** (use `sudo systemctl edit myapp` to create a drop-in):
```ini
[Service]
# Best: absolute path to the binary
ExecStart=/opt/myapp/bin/myapp --config /etc/myapp/config.yaml
# If the app itself calls other tools, give it a PATH:
Environment="PATH=/opt/myapp/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin"
```
Then run `sudo systemctl daemon-reload && sudo systemctl restart myapp`. See [[09 - Service Management (systemd)]].

### 6.4 CI pipelines, Docker, Ansible: same story

- **Dockerfiles**: each `RUN` uses the image's `ENV PATH`. Tools installed into a user's `~/.local/bin` won't be found unless you add `ENV PATH="/root/.local/bin:${PATH}"`. Minimal images (UBI-minimal, distroless, Alpine) may lack common tools entirely.
- **Ansible**: the `command`/`shell` modules run non-interactive shells that don't load `~/.bashrc`. Use full paths or `environment: { PATH: "..." }` on the task.
- **CI runners** (GitHub Actions, GitLab): every job starts fresh. Add tool directories explicitly (e.g. `$GITHUB_PATH`).

**Practice:**

- [ ] Compare `printenv PATH` with `sudo printenv PATH`, and read `secure_path` with `sudo grep -r secure_path /etc/sudoers /etc/sudoers.d/`
- [ ] Add a cron job `* * * * * echo "$PATH" > /tmp/cronpath.txt` via `crontab -e`. After a minute, compare it with your PATH. **Remove the job afterwards**
- [ ] Run `systemctl show-environment` and compare it with your shell PATH

---

## 7. Security: Keep Your PATH Clean

### 7.1 Never put `.` or empty entries in PATH

- An **empty segment** is treated as **`.` (the current directory)**. That includes a leading colon (`:/usr/bin`), a trailing colon (`/usr/bin:`), or a double colon (`/usr/bin::/bin`).
- If `root` has `.` in PATH and runs `ls` inside `/tmp`, where an attacker planted an executable named `ls`, that program runs **as root**.
- A trailing colon often sneaks in from a careless `export PATH="$PATH:$EXTRA"` when `$EXTRA` is empty.

```bash
# Audit: prints a warning if PATH contains '.', an empty entry, or a relative directory
case ":$PATH:" in
  *::*|*:.:*) echo "WARNING: PATH contains an empty or '.' entry" ;;
  *) echo "PATH looks OK" ;;
esac
```

### 7.2 PATH directories must not be writable by others

If any directory in root's PATH is **writable by a normal user**, that user can plant a fake `systemctl` there and wait for an admin to run it.
```bash
echo "$PATH" | tr ':' '\n' | xargs -I{} ls -ld {}
# Every line should be owned by root and NOT writable by group/others (no 'w' in positions 6 or 9)
```

### 7.3 Scripts that run as root should set their own PATH

Scripts run by root (cron, systemd, sudo) shouldn't trust an inherited PATH. Set a known-good one at the top:
```bash
#!/bin/bash
set -euo pipefail
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin
```
This is also a common finding in security audits (CIS benchmarks check root's PATH).

---

> [!lab] Lab `path-clean`: Clean up a dangerous PATH
> Someone added a tools directory to everyone's PATH. Log in again (`bash -l`) and look at root's PATH: it now has `.` in it, its first directory is writable by everyone, and `ls` is not the real `ls`. Fix all three, while keeping `deploy-tool` runnable by name.
>
> ```bash
> lab setup path-clean
> lab shell
> lab check path-clean
> ```
>
> - [ ] Lab `path-clean` passed

**Practice:**

- [ ] Run the audit snippets from section 7 against your PATH and root's PATH

## 8. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu |
| :--- | :--- | :--- |
| System default PATH defined in | `/etc/profile` (`pathmunge`), `/etc/profile.d/` | `/etc/environment` (+ `/etc/profile`) |
| `~/.local/bin` added by | `~/.bashrc`, always | `~/.profile`, at login, **only if it already exists** |
| Login startup file | `~/.bash_profile` | `~/.profile` |
| `sudo` `secure_path` | Check it: older releases **omit `/usr/local/bin`** | Includes `/usr/local/bin` and `/snap/bin` |
| Root via | `su -` (root has a password) or `sudo -i` | `sudo -i` (root locked by default) |
| "Command not found" helper | No; use `dnf provides '*/cmd'` | Yes; suggests `apt install ...` |
| `/etc/crontab` PATH | `/sbin:/bin:/usr/sbin:/usr/bin` | `/usr/local/sbin:/usr/local/bin:/sbin:/bin:/usr/sbin:/usr/bin` |
| Cron log | `/var/log/cron` | `/var/log/syslog` (grep `CRON`) |
| Extra PATH entries | none | `/usr/games`, `/usr/local/games`, `/snap/bin` |
| Switch default `python3`/`java` version | `alternatives --config java` | `update-alternatives --config java` |

**Practice:**

- [ ] Run `echo "$PATH" | tr ':' '\n'` as your user, then in `sudo -i`, then in `su -` (RHEL). Compare the three lists
- [ ] RHEL: `alternatives --list | head`; Ubuntu: `update-alternatives --get-selections | head`

---

## 9. Legacy vs. Modern Binary Locations & Practices

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| Tools dropped into `/usr/bin` by hand | **`/usr/local/bin`** for admin-installed single binaries (`terraform`, `kubectl`, `helm`, `yq`, `jq`) on Ubuntu/Debian and RHEL/Rocky/Alma | `/usr/bin` belongs to the package manager |
| Tools in `~/bin` | **`~/.local/bin`** (XDG user binary directory) | Already in PATH on both distros; used by `pipx`, `uv tool install`, Ansible's `pip install --user`, many installers |
| `if which jq >/dev/null; then` in scripts | **`command -v jq >/dev/null 2>&1`** | POSIX, built in, works on minimal RHEL 9/UBI/Docker images where `which` isn't installed |
| `export PATH=/opt/app/bin:$PATH` in `/etc/profile` | A small file in **`/etc/profile.d/`** | Survives upgrades, easy to remove, automation-friendly |
| Hard-coded `/usr/bin/python` | `/usr/bin/python3`, a **virtual environment**, or `#!/usr/bin/env python3` | RHEL 9 has no `python` command by default (`python-unversioned-command` adds it); Ubuntu needs `python-is-python3` |
| Relying on `~/.bashrc` PATH in services | Absolute paths or `Environment=PATH=...` in systemd units | Services and cron don't read shell startup files |
| Manually juggling versions in PATH | **Version managers** (`pyenv`, `nvm`, `mise`, `asdf`) or **virtualenvs** (`source venv/bin/activate` prepends `venv/bin`) | They work by putting "shims" or a venv `bin/` **first** in PATH, which is why `type -a python3` shows several entries |
| Multiple Java/Python versions fighting over PATH | **`alternatives`** (RHEL) / **`update-alternatives`** (Ubuntu): `/usr/bin/java` → `/etc/alternatives/java` → real binary | The system-supported way to choose a default version |

**Practice:**

- [ ] Create a Python venv (`python3 -m venv ~/lab/venv && source ~/lab/venv/bin/activate`) and check `type -a python3` and `echo $PATH`. Then `deactivate`

---

## 10. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **`export PATH=/new/dir`** without `:$PATH`, which wipes the whole PATH.
> 2. **Typing `script.sh` instead of `./script.sh`** and concluding the script is broken.
> 3. **Forgetting `chmod +x`**: "Permission denied" isn't a PATH problem.
> 4. **Adding PATH in `~/.bashrc` and expecting cron or systemd to see it.**
> 5. **Expecting `sudo` to use your PATH.**
> 6. **Using `su` instead of `su -`** and getting a confusing mixed environment.
> 7. **Not running `hash -r` after installing or moving a binary**, then debugging the "wrong version" for an hour.
> 8. **Wrong quotes when writing PATH into a file**: `echo "export PATH=$HOME/bin:$PATH" >> ~/.bashrc` expands the variables *now* and freezes today's PATH into the file. Use **single quotes** (`echo 'export PATH="$HOME/bin:$PATH"' >> ~/.bashrc`) so the line is expanded at each login.
> 9. **Adding `.` to PATH** "for convenience".

---

## 11. Self-Check Questions

> [!question]- 1. What is `$PATH`, and in what order is it searched?
> A colon-separated list of directories where the shell looks for commands. Left to right; the first match wins.

> [!question]- 2. Why does `myscript.sh` fail with "command not found" but `./myscript.sh` works?
> The current directory isn't in PATH (for security). `./` gives an explicit path, so no PATH search happens.

> [!question]- 3. What do exit codes 126 and 127 mean?
> 127: command not found. 126: found but not executable (missing `+x`, or a `noexec` mount).

> [!question]- 4. What's the difference between `export PATH="$HOME/bin:$PATH"` and `export PATH="$PATH:$HOME/bin"`?
> The first **prepends**: `~/bin` is searched first and its programs win. The second **appends**: system programs win, and `~/bin` is only a fallback.

> [!question]- 5. You installed a new `helm` in `/usr/local/bin`, but `helm version` still shows the old one. Why?
> Bash cached (hashed) the old location. Run `hash -r`.

> [!question]- 6. `kubectl` works for you but `sudo kubectl` says "command not found". Why, and what's the cleanest fix?
> `sudo` uses `secure_path` from sudoers, not your PATH. Install the tool into a directory that's in `secure_path` (check it; usually `/usr/local/bin`), or call it by full path.

> [!question]- 7. A backup script works manually but fails in cron. What's the most likely cause?
> Cron's minimal PATH (`/usr/bin:/bin`). Set PATH in the crontab or script, or use full paths.

> [!question]- 8. Why is a trailing colon in PATH dangerous?
> An empty PATH entry means "current directory", so you might run a malicious program planted in whatever directory you're in.

> [!question]- 9. Which is better in scripts, `which` or `command -v`? Why?
> `command -v`. It's a POSIX shell builtin, so it always exists and also sees builtins and functions. `which` may be missing or behave differently between distros.

> [!question]- 10. What's the difference between `su` and `su -`?
> `su -` starts a full login shell with root's clean environment and PATH. Plain `su` keeps most of your current environment.

> [!question]- 11. On Ubuntu, you created `~/.local/bin`, but it's not in your PATH. Why?
> Ubuntu's `~/.profile` adds it only at login, and only if it already exists. Log out and back in (or `source ~/.profile`).

> [!question]- 12. Does a systemd service see the PATH from your `~/.bashrc`?
> No. Services get systemd's default PATH. Use absolute paths in `ExecStart=`, or set `Environment=PATH=...`.

---

## 12. Advanced (Read After You're Comfortable With Sections 1–12)

> [!info] This section is optional for now
> These are the internals behind PATH resolution and the edge cases you'll hit in automation and security work.

### A1. How Bash really executes a command

1. Bash parses the line and performs expansions (see [[17 - Shell Programming]]).
2. If the first word contains a `/`, Bash calls `execve()` on that exact path.
3. Otherwise it checks aliases → keywords → functions → builtins → the hash table → the PATH scan.
4. If nothing is found and the function **`command_not_found_handle`** is defined, Bash calls it. That's how Ubuntu's package suggestions work (`type command_not_found_handle`).
5. For a file without a binary format (a script), the kernel reads the **shebang** (`#!/bin/bash`) and runs that interpreter. `#!/usr/bin/env python3` makes `env` search **PATH** for `python3`, so the result depends on the caller's PATH. That's convenient for virtualenvs, but less predictable under cron or systemd.

Since Bash 4, a hashed path that no longer exists triggers a fresh PATH search in some cases, but the "No such file or directory" error can still appear. `shopt -s checkhash` makes Bash verify hashed entries before using them.

### A2. POSIX `command` and friends

| Command | Use |
| :--- | :--- |
| `command -v name` | Print what would run (path, or name for builtins/functions); exit status tells existence |
| `command -V name` | Human-readable description (like `type`) |
| `command name args` | Run, **skipping functions and aliases** |
| `builtin name` | Force the builtin (e.g. inside a function that overrides `cd`) |
| `type -a`, `type -P`, `type -t` | Bash-specific, richer inspection |
| `hash -l`, `hash -t name` | Print hash table as reusable commands / path for one name |
| `enable -n echo` | Disable a builtin (then `/usr/bin/echo` is used); rarely needed, but explains odd behavior |

### A3. `sudo` environment handling in depth

- `Defaults env_reset` (the default): sudo starts commands with a **minimal environment**, `secure_path` becomes PATH, and only whitelisted variables (`env_keep`) survive.
- `sudo -E` keeps variables if policy allows (`setenv`), but **PATH is still replaced** while `secure_path` is set.
- `sudo -i` simulates a root **login**: it reads root's profile files, so PATH comes from root's startup files (and `secure_path` is not applied to the shell's own later commands).
- `sudo -s` starts root's shell **without** a login, keeping more of your environment.
- sudoers rules match commands by **absolute path** (`deploy ALL=(root) /usr/bin/systemctl restart nginx`). This is one more reason admin tools belong in predictable, root-owned locations.

### A4. Login vs. non-login shells and PATH

| Shell type | Example | Reads |
| :--- | :--- | :--- |
| Login, interactive | SSH session, `su -`, `sudo -i`, console login | `/etc/profile` → `~/.bash_profile` (RHEL) or `~/.profile` (Ubuntu) (which usually source `~/.bashrc`) |
| Non-login, interactive | New terminal tab on a desktop, typing `bash` | `/etc/bash.bashrc` (Ubuntu) or `/etc/bashrc` (RHEL, via `~/.bashrc`) → `~/.bashrc` |
| Non-interactive | Scripts, `ssh host 'cmd'`, cron, Ansible | Usually **nothing** (or `$BASH_ENV` if set). Bash has a special case where `ssh host cmd` may read `~/.bashrc`, which is distro-dependent |

This table is why "it works when I SSH in and type it, but not with `ssh host 'cmd'`". Details in [[Environment Variables]].

### A5. PATH-like variables you'll meet later

| Variable | Searched for |
| :--- | :--- |
| `MANPATH` | Man pages (usually auto-derived from PATH by `manpath`) |
| `LD_LIBRARY_PATH` | Shared libraries at runtime. Avoid it in production; use `/etc/ld.so.conf.d/` + `ldconfig` (see [[Shared Libraries]]). It's **ignored for setuid programs** for security |
| `PYTHONPATH` | Python modules |
| `CDPATH` | `cd` targets (see [[Basic Commands]]) |
| `XDG_DATA_DIRS` | `.desktop` files, icons, shared data |
| `PKG_CONFIG_PATH` | Build-time library metadata |

### A6. PATH hijacking as an attack (and audit) technique

- **Privilege escalation**: a root cron job or setuid wrapper calls `tar` (relative name) while PATH includes a user-writable directory → an attacker places a fake `tar` → it runs as root. Classic CTF and pentest material, and the reason for A3 and section 7.3.
- **Detection**: `auditd` rules on writes to PATH directories, file integrity monitoring (AIDE on RHEL: `aide --check`), and CIS benchmark checks for root's PATH (no `.`, no empty entries, no group/world-writable directories, all directories owned by root).
- Writable `/usr/local/bin`? On some systems `/usr/local` is group-writable by a `staff` group (historically on Debian). Check `ls -ld /usr/local/bin` on unfamiliar servers.

### A7. Restricted shells

`rbash` (restricted Bash) forbids changing PATH, `cd`, and running commands with `/`. Combined with a PATH that points to a directory of approved symlinks, it creates limited-access accounts (old-school kiosk or jump-host setups). It's easy to escape if any allowed program can spawn a shell (`vi`, `less`, `awk`), so modern setups prefer SSH `ForceCommand`, sudo rules, or containers.

### A8. Debugging PATH problems systematically

```bash
# 1. What does the failing context actually see?
#    In a cron job / systemd ExecStart / CI step, temporarily log it:
env > /tmp/debug-env.txt

# 2. Is the binary where you think, and executable?
ls -l "$(command -v mytool)"; file "$(command -v mytool)"

# 3. Trace exactly what the shell tries:
strace -f -e trace=execve bash -c 'mytool --version' 2>&1 | head

# 4. Is it a shebang interpreter problem?
head -1 /path/to/script        # does the interpreter path exist on THIS host?
```

**Practice:**

- [ ] Run `command -v tree; echo $?` before and after installing `tree`
- [ ] Simulate cron's environment: `env -i PATH=/usr/bin:/bin HOME="$HOME" /bin/sh -c 'command -v hello || echo "not found"'`

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Show PATH readably | `echo "$PATH" \| tr ':' '\n'` |
| What will run | `type -a cmd` · scripts: `command -v cmd` |
| Run a script in this dir | `./script.sh` |
| Make it executable | `chmod +x script.sh` |
| Add a dir for now (priority) | `export PATH="/dir:$PATH"` |
| Add a dir permanently (you) | `echo 'export PATH="$HOME/tools/bin:$PATH"' >> ~/.bashrc` |
| Add a dir for all users | file in `/etc/profile.d/*.sh` |
| Personal tools dir | `~/.local/bin` |
| System-wide admin tools | `/usr/local/bin` |
| Clear stale lookups | `hash -r` |
| PATH under sudo | `sudo printenv PATH` · see `secure_path` |
| Root with clean env | `su -` / `sudo -i` |
| Cron-safe script | `export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin` at the top |
| systemd PATH | `systemctl show-environment` · `Environment=PATH=...` |
| Which package has cmd | `dnf provides '*/cmd'` / `apt-file search cmd` |
| Last exit code | `echo $?` (127 = not found, 126 = not executable) |

---

## Connections
- **Parent:** [[03 - Shell and Other Basics]]
- **Sibling Sub-Nodes:** [[Environment Variables]], [[Command Help]], [[Redirects]], [[Super User]]
- **Related Spine Notes:** [[01 - Navigation Basics]], [[08 - User Management]], [[09 - Service Management (systemd)]], [[17 - Shell Programming]]
