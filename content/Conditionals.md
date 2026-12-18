---
title: "Conditionals"
parent: "[[17 - Shell Programming]]"
status: sub-node
difficulty: medium
tags: [devops, linux, bash, scripting, shell, conditionals, exit-codes, sysadmin]
category: Linux Roadmap
verified: 2026-12-17
---

# Conditionals

**Parent:** [[17 - Shell Programming]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> A conditional lets a script **decide**: does the file exist, is this service running, am I root, did the last command succeed? The surprising thing about the shell is that **`if` does not test a "true/false value": it runs a command and looks at its exit status**. `0` means success (true), anything else means failure (false). Once you see that, everything fits together: `[ ... ]` is just a command, `grep -q` is a perfect test, `&&` and `||` chain on exit status, and `$?` is the number behind it all. Good sysadmin scripts are built from small checks like these. They look before they act (**idempotency**), so that running them twice is safe.

> [!abstract] What you will be able to do after this note
> - Write `if / elif / else`, `case`, and short-circuit `&&` / `||` conditions
> - Use **exit statuses** (`$?`, `0` = success) and know the common codes (126, 127, 130, 137)
> - Use `test` / `[ ]` and the safer **`[[ ]]`**, plus `(( ))` for numbers
> - Test **files, strings, numbers, and regex matches** correctly
> - Write **idempotent** checks ("create the user only if it doesn't exist") and detect **RHEL vs Ubuntu**
> - Avoid the traps: missing spaces, unquoted variables, `=` vs `-eq`, `A && B || C`, `set -e` blind spots

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | **Conditionally execute code (`if`, `test`, `[ ]`, etc.)** and **process shell command exit codes**: both explicit objectives |
> | **CompTIA Linux+ (XK0-006)** | **1.5** Shell operations; **4.2** Shell scripting. Topics: Conditionals (`if`, `case`), comparisons, shell script elements |
> | **LPIC-1 (v5.0)** | **105.2** Customize or write simple scripts. Topics: Test return values; `test`/`[ ]`, `if`, `case`; chain commands with `&&`, `\|\|`, `;` |
> | **LFCS** | Not a listed competency in the current curriculum; assumed background for its hands-on tasks |

> [!warning] Exam tip
> Memorize the **spaces**: `[ "$a" = "$b" ]` needs a space after `[`, around `=`, and before `]`. Numbers use **`-eq -ne -lt -le -gt -ge`**; strings use **`=` `!=`**. File tests: **`-e -f -d -r -w -x -s`**. After every script test the **success path and the failure path**, and check `echo $?`.

---

## 0. Set Up a Practice Area

```bash
mkdir -p ~/lab-cond && cd ~/lab-cond
touch report.txt; : > empty.txt; echo data > full.txt; mkdir logs; ln -s full.txt link.txt
chmod 000 secret.txt 2>/dev/null || { touch secret.txt; chmod 000 secret.txt; }
true;  echo "true  -> $?"          # 0
false; echo "false -> $?"          # 1
ls /nonexistent 2>/dev/null; echo "ls    -> $?"      # 2 (GNU ls: serious trouble)
nosuchcmd 2>/dev/null; echo "nosuch -> $?"            # 127
```

---

## 1. Exit Status: The Truth Behind Every Condition

> [!model] Mental model: if runs a command and branches on its exit status
> In Bash, `if` does not evaluate an expression: it **runs a command** and takes the `then` branch when that command exits with 0. `[` and `[[` are just commands that exit 0 or 1, `grep -q` exits 0 when it finds something, and `&&`/`||` chain on the same rule. Once you see every condition as "did this command succeed?", the syntax stops being mysterious.

Every command ends with a number from 0 to 255, available in **`$?`** (until the next command runs).

| Code | Meaning | Where you see it |
| :--- | :--- | :--- |
| **0** | **Success** (= "true") | Everything went fine |
| **1** | General failure | `false`, `grep` found nothing, a failed test |
| **2** | Misuse / bad arguments (Bash builtins; many tools) | `ls /nonexistent`, wrong options |
| **126** | Found but **cannot execute** | Missing `+x`, or a `noexec` mount |
| **127** | **Command not found** | Typo, missing package, wrong `PATH` (also a bad shebang path) |
| **128 + N** | Killed by **signal N** | `130` = Ctrl+C (SIGINT 2) · `137` = SIGKILL (9; often the **OOM killer**) · `143` = SIGTERM (15) |
| 255 | Out of range / `ssh` connection error | `ssh` returns 255 when it cannot connect |

```bash
grep -q root /etc/passwd; echo $?            # 0 (found)
grep -q zzzz /etc/passwd; echo $?            # 1 (not found)
grep -q root /nonexistent; echo $?           # 2 (error: grep distinguishes "no match" from "error")
cmd; rc=$?; echo "cmd returned $rc"          # SAVE $? immediately; the next command overwrites it
```
- **Your scripts should do the same:** `exit 0` on success, a **non-zero code on failure** (`exit 1`, or `2` for usage errors). `cron`, `systemd`, CI, and Ansible all rely on it. A script that ends with a successful `echo` after a failed step hides the failure.
- A script's exit status is that of the **last command** unless you `exit` explicitly. In a function use `return N`.
- **Pipelines** return the status of the **last** command only (`false | true` → 0). Use `set -o pipefail` or `${PIPESTATUS[@]}` ([[Debugging]]).

---

## 2. `if / elif / else`

```bash
if COMMAND; then
  …                        # runs when COMMAND exits 0
elif OTHER_COMMAND; then
  …
else
  …
fi
```
`COMMAND` is **any command**. The most common one is `[ … ]` (a test), but it's not special.

```bash
if grep -q '^alice:' /etc/passwd; then echo "alice exists"; fi
if ping -c1 -W1 db01 &>/dev/null; then echo "db01 up"; else echo "db01 DOWN"; fi
if systemctl is-active --quiet sshd; then echo "sshd running"; fi
if ! command -v nginx >/dev/null; then echo "nginx not installed"; fi      # ! negates
if cp -a config config.bak && sudo systemctl reload app; then …; fi         # both must succeed
if out=$(some_cmd 2>&1); then echo "ok: $out"; else echo "failed: $out"; fi # capture and test at once
```
**One-line and short-circuit forms**
```bash
[ -d "$dir" ] || mkdir -p "$dir"                       # "make it if it isn't there"
[ "$EUID" -eq 0 ] || { echo "run as root" >&2; exit 1; }
command -v curl >/dev/null || { echo "curl missing" >&2; exit 1; }
cmd1 && cmd2          # run cmd2 only if cmd1 succeeded
cmd1 || cmd2          # run cmd2 only if cmd1 failed
cmd1 ; cmd2           # run both regardless
```
> [!failure] `A && B || C` is **not** if/then/else
> `true && false || echo "C ran"` prints `C ran`, because **C runs if A fails *or* B fails**. Use a real `if` when B can fail.

**Practice:**

- [ ] Write `if grep -q …; then …; else …; fi` for a user in `/etc/passwd`
- [ ] Show `true && false || echo C`, then rewrite it as a proper `if`
- [ ] Make a script exit 1 with an error on stderr when it isn't run as root; check with `sudo` and without, and `echo $?`

---

## 3. `test`, `[ ]`, and `[[ ]]`

`[` is an ordinary command (a synonym for `test`; the closing `]` is just its last argument). That is why **spaces are mandatory**: `[$x=1]` and `[ $x=1 ]` do not mean what you think.

| | `[ … ]` / `test` | **`[[ … ]]`** |
| :--- | :--- | :--- |
| What it is | A command (POSIX; works in any shell) | A Bash/ksh/zsh **keyword** (not in dash) |
| Unquoted variables | Dangerous: split and globbed | **Safe**: no splitting or globbing |
| `&&`, `\|\|` inside | Not allowed (`-a`, `-o` are deprecated) | **Allowed**: `[[ -f $f && -r $f ]]` |
| Pattern match | No | `[[ $x == *.log ]]` (right side unquoted = glob) |
| Regex | No | `[[ $x =~ ^[0-9]+$ ]]` |
| `<` `>` | Need escaping (`\<`), or they become redirects | Work as **string** comparison |
| `==` | Not POSIX (`=` is); fails in dash | Works |
| Use when | The script must run under `sh`/dash | You're in Bash (most sysadmin scripts) |

### File tests
| Test | True if… | Test | True if… |
| :--- | :--- | :--- | :--- |
| `-e f` | exists (any type) | `-s f` | exists and **size > 0** |
| `-f f` | **regular file** | `-L f` / `-h f` | symbolic link |
| `-d f` | **directory** | `-r f` `-w f` `-x f` | readable / writable / executable **by you** (root always passes `-r`/`-w`) |
| `-b` `-c` `-p` `-S` | block / char device / pipe / socket | `f1 -nt f2` · `-ot` · `-ef` | newer than · older than · same file |
| `-u` `-g` `-k` | setuid / setgid / sticky bit | `-t 0` | file descriptor 0 is a **terminal** (interactive?) |

```bash
[ -f /etc/ssh/sshd_config ]           && echo "regular file"
[ -s app.log ]                        || echo "empty or missing"
[ -x /usr/local/bin/tool ]            || echo "not executable"
[[ report.txt -nt backup.tar ]]       && echo "report changed since backup"
[ -t 0 ] && read -r -p "Continue? " a  # prompt only when a human is there (not cron)
```

### String tests
```bash
[ -z "$v" ]          # empty (length 0)         [ -n "$v" ]   # non-empty
[ "$a" = "$b" ]      # equal  (POSIX)           [ "$a" != "$b" ]
[[ $a == "$b" ]]     # equal; the RIGHT side is a PATTERN unless quoted
[[ $a == y* ]]       # starts with y             [[ $f == *.log ]]  # ends with .log
[[ $a =~ ^[0-9]+$ ]] # regex (ERE); captures in ${BASH_REMATCH[1]}
[[ -v NAME ]]        # variable is SET (even if empty), Bash 4.2+
[[ $a < $b ]]        # alphabetical order (string)
```
> [!failure] The unquoted-variable trap in `[ ]`
> If `x` is empty, `[ $x = yes ]` becomes `[ = yes ]` → **`unary operator expected`**; if it contains spaces → **`too many arguments`**. And **`[ -n $x ]` is TRUE when `x` is empty** (it becomes `[ -n ]`, a one-argument test). Always quote: `[ -n "$x" ]`, or use `[[ ]]`.

**Regex rule:** put the pattern in a variable or leave it unquoted; a **quoted** right-hand side in `=~` is matched literally.
```bash
re='^([a-z]+)-([0-9]+)$'
if [[ $host =~ $re ]]; then echo "role=${BASH_REMATCH[1]} number=${BASH_REMATCH[2]}"; fi   # web-01 → web 01
```

### Number tests
| Meaning | `[ ]` form | `(( ))` form |
| :--- | :--- | :--- |
| equal / not equal | `-eq` / `-ne` | `==` / `!=` |
| less / less-or-equal | `-lt` / `-le` | `<` / `<=` |
| greater / greater-or-equal | `-gt` / `-ge` | `>` / `>=` |

```bash
[ "$count" -gt 10 ] && echo "many"
(( count > 10 )) && echo "many"              # arithmetic context: reads like normal math, no $ needed
(( free_mb < 500 )) && echo "low memory"
```
> [!warning] Strings vs numbers
> `[[ 10 < 9 ]]` is **true** (as text, "1" sorts before "9"). Use `-lt` or `(( 10 < 9 ))` for numbers. `[ "$x" -gt 5 ]` with a non-numeric `x` gives `integer expression expected`. `(( ))` treats a leading `0` as **octal** (`08` is an error: use `10#08`).

**Practice:**

- [ ] Test every file test on `report.txt`, `empty.txt`, `full.txt`, `logs`, `link.txt`, `secret.txt` (as you and as root)
- [ ] Break `[ ]` on purpose: `x=""; [ $x = a ]`, `x="a b"; [ $x = a ]`, `[ -n $x ]`; fix each with quotes or `[[ ]]`
- [ ] Compare `[[ 10 < 9 ]]` with `(( 10 < 9 ))` and `[ 10 -lt 9 ]`
- [ ] Match `web-01` with `=~` and print `BASH_REMATCH`
- [ ] Under `set -e`, demonstrate that a failure inside `if cmd; then` doesn't stop the script

---

## 4. `case`: Many Branches, One Value

```bash
case "$1" in
  start)            echo "starting" ;;
  stop|halt)        echo "stopping" ;;             # | = OR
  restart)          "$0" stop; "$0" start ;;
  [0-9]*)           echo "starts with a digit" ;;
  *.log|*.txt)      echo "a text file" ;;
  "")               echo "no argument" ;;
  *)                echo "Usage: $0 {start|stop|restart}" >&2; exit 2 ;;   # * = default
esac
```
- Patterns are **globs** (not regex), tested top to bottom; the first match wins. Each branch ends with **`;;`**.
- `case` needs **no quoting** of the word (no splitting), is POSIX, and is the standard way to handle `start/stop/restart` and option parsing.
- Bash extras: `;&` (fall through into the next branch) and `;;&` (keep testing the following patterns). `shopt -s nocasematch` ignores case.

### Detect the distribution (RHEL vs Ubuntu)
```bash
. /etc/os-release                          # defines ID, ID_LIKE, VERSION_ID, PRETTY_NAME…
case "$ID" in
  rhel|rocky|almalinux|centos|fedora)  pkg=dnf ;;
  ubuntu|debian)                        pkg=apt-get ;;
  *) case " $ID_LIKE " in
       *" rhel "*|*" fedora "*) pkg=dnf ;;
       *" debian "*)            pkg=apt-get ;;
       *) echo "unsupported: $PRETTY_NAME" >&2; exit 1 ;;
     esac ;;
esac
echo "using $pkg on $PRETTY_NAME (version $VERSION_ID)"
```
Prefer checking for the **tool or feature** you need (`command -v dnf`) over the distro name when you can.

---

> [!lab] Lab `case-svc`: A service helper with case and exit codes
> Write `/usr/local/bin/svcctl ACTION UNIT` with a `case` for `start`, `stop`, `restart` and `status`. `status` prints `UNIT is running` (exit 0) or `UNIT is stopped` (exit 3). A unit that does not exist exits 4; an unknown action or missing arguments print usage on stderr and exit 2. The check uses `labdummy.service`.
>
> ```bash
> lab setup case-svc
> lab shell
> lab check case-svc
> ```
>
> - [ ] Lab `case-svc` passed

**Practice:**

- [ ] Write a `case` for `start|stop|restart|status` with a default usage message and exit 2
- [ ] Detect the distribution with `/etc/os-release` on both an RHEL and an Ubuntu VM

## 5. Sysadmin Patterns: Check First, Then Act (Idempotency)

An **idempotent** script can be run twice with the same result and no errors. Do that with a check before every change.

```bash
#!/usr/bin/env bash
user=deploy

# 1. must be root
[ "$EUID" -eq 0 ] || { echo "Run with sudo" >&2; exit 1; }

# 2. create the user only if it doesn't exist
id "$user" &>/dev/null || useradd -m -s /bin/bash "$user"

# 3. add a line to a file only if it's not already there
line='deploy ALL=(ALL) NOPASSWD: /usr/bin/systemctl restart app'
grep -qxF "$line" /etc/sudoers.d/deploy 2>/dev/null || echo "$line" > /etc/sudoers.d/deploy
chmod 0440 /etc/sudoers.d/deploy                      # sudoers.d files must be mode 0440
visudo -cf /etc/sudoers.d/deploy || { rm -f /etc/sudoers.d/deploy; echo "bad sudoers" >&2; exit 1; }

# 4. install a package only if missing
rpm -q nginx &>/dev/null || dnf -y install nginx           # Ubuntu: dpkg -s nginx &>/dev/null || apt-get -y install nginx

# 5. enable a service only if needed
systemctl is-enabled --quiet nginx || systemctl enable nginx
systemctl is-active  --quiet nginx || systemctl start nginx

# 6. act on a condition of the system
if getenforce 2>/dev/null | grep -q Enforcing; then echo "SELinux enforcing: remember restorecon"; fi
free_mb=$(awk '/MemAvailable/ {print int($2/1024)}' /proc/meminfo)
(( free_mb >= 500 )) || { echo "Only ${free_mb} MB free" >&2; exit 1; }
```
**Handy tests for the checks above:** `id user`, `getent passwd user`, `getent group g`, `rpm -q pkg` / `dpkg -s pkg`, `systemctl is-active|is-enabled|is-failed --quiet unit`, `grep -q`, `diff -q a b`, `cmp -s a b`, `mountpoint -q /data`, `ss -ltn | grep -q ':80 '`, `ping -c1 -W1`, `curl -fsS url >/dev/null`, `findmnt -n /mnt`, `nc -z host 22`.

**Fail early with a helper**
```bash
die() { printf 'ERROR: %s\n' "$*" >&2; exit "${2:-1}"; }
[ -r "$cfg" ] || die "cannot read $cfg"
```

**A ternary-like value**
```bash
status=$( [ -f /run/reboot-required ] && echo "reboot needed" || echo "ok" )    # safe here: echo never fails
(( n = big ? 100 : 10 ))                                                         # arithmetic ternary
```

**Practice:**

- [ ] Make a command fail with 126 (`touch x.sh; ./x.sh`) and with 137 (`sleep 100 & kill -9 $!; wait $!; echo $?`)
- [ ] Write the idempotent script in Section 5 and **run it twice**; the second run must change nothing

---

## 6. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu / Debian |
| :--- | :--- | :--- |
| `[[ ]]`, `=~`, `==`, `(( ))` in a `#!/bin/sh` script | Works (bash) | **Fails** (dash): use `#!/bin/bash` or POSIX-only syntax |
| Is a package installed? | `rpm -q pkg` · `dnf list --installed pkg` | `dpkg -s pkg` · `dpkg -l pkg` |
| Which distro / version? | `/etc/os-release` (`ID=rhel`, `rocky`, `almalinux`), also `/etc/redhat-release` | `/etc/os-release` (`ID=ubuntu`), `lsb_release -rs` |
| Reboot needed? | `needs-restarting -r` (`dnf-utils`/`yum-utils`) | `[ -f /var/run/reboot-required ]` |
| Mandatory access control state | `getenforce` (SELinux) | `aa-status` (AppArmor) |
| Firewall active? | `firewall-cmd --state` | `ufw status` |
| Version comparison | `rpmdev-vercmp A B`, or `sort -V` | `dpkg --compare-versions A lt B`, or `sort -V` |
| Package manager exit codes | `dnf check-update` returns **100** when updates exist, 0 when none | `apt-get -s upgrade`, `apt list --upgradable` |

**Practice:**

- [ ] Put `[[ ]]` in a `#!/bin/sh` script and run it on Ubuntu (dash) and RHEL
- [ ] Use `dnf check-update; echo $?` and explain the 100

---

## 7. What You Will Stumble Upon at Work (Real-World Traps)

1. **`set -e` does not trigger inside conditions.** A failure in an `if` test, on the left of `&&`/`||`, after `!`, or in a function called from such a context is **ignored**. `set -e` is a safety net, not a substitute for checking the important commands ([[Debugging]]).
2. **`grep` returns 1 for "no match"**, which under `set -e` or `pipefail` aborts the script. Handle it: `grep -q pat file || true` or `count=$(grep -c pat file || true)`.
3. **A function's exit status is its last command's**, so a `log` call at the end silently turns a failure into success. Capture `rc=$?` first, or `return "$rc"`.
4. **`dnf check-update` exits 100 when updates are available**: not an error. `grep` exits 1 for "no lines": not an error. `diff` exits 1 for "files differ". Always read the tool's exit-code section (`man grep`, `man diff`).
5. **`test -w`/`-r` are checked against *your* effective user.** For a service running as another user, use `sudo -u svc test -r file`. Root always passes `-r`/`-w`, which hides permission bugs; on RHEL **SELinux** can still deny access that `-r` says is fine ([[File Permissions]]).
6. **Race conditions: "check then act" can fail** (TOCTOU): `[ -e f ] || touch f` is fine for a lock-free script, but not as a lock. Use `mkdir lockdir`, `flock`, or `set -o noclobber`.
7. **`[ -f "$file" ]` on a broken symlink is false**, `[ -e ]` too; `[ -L ]` is true.
8. **Comparing versions as strings or numbers**: `[[ 1.10 > 1.9 ]]` is false. Use `sort -V`, `dpkg --compare-versions`, or `rpmdev-vercmp`.
9. **A `[ ]` with `<`** silently redirects to a file called `5`, and the test "works" (always true). Use `-lt` or `[[ ]]`.
10. **Root can do nearly everything, so tests like `-w` pass:** test as the real user or look at the mode with `stat -c %A`.
11. **Hidden failures in `$(…)`:** `local x=$(false)` is always 0; `if [ "$(cmd)" ]` ignores `cmd`'s status. Assign first, then test `$?`.
12. **Unchecked `cd`:** `cd "$dir"; rm -rf *` deletes the *current* directory's contents if `cd` failed. Write `cd "$dir" || exit 1` (or `die`).

---

## 8. Legacy vs. Modern Patterns You Will Encounter at Work

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| `[ $x = y ]` | `[[ $x == y ]]` or `[ "$x" = y ]` | Quoting |
| `[ "$a" = "$b" -a -f "$f" ]` | `[ "$a" = "$b" ] && [ -f "$f" ]`, or `[[ … && … ]]` | `-a` / `-o` are ambiguous and deprecated |
| `if [ $? -eq 0 ]` after a command | `if command; then` | Shorter and no stale `$?` |
| `test -z "\`cmd\`"` | `[[ -z $(cmd) ]]` | Readability |
| `if [ "x$a" = "x$b" ]` (old safety trick) | `[[ $a == "$b" ]]` | Not needed with quoting/`[[ ]]` |
| `expr` / `let` for comparisons | `(( a > b ))` | Built-in |
| Long `if/elif` chains on one value | `case` | Clearer |
| Distro checks by `/etc/redhat-release` or `lsb_release` | `/etc/os-release` | Present on every modern distro |
| "check and hope" scripts | Idempotent checks, or Ansible modules (`user`, `package`, `lineinfile`) that do this for you | Repeatable |

---

## 9. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Missing spaces**: `[$a=$b]`, `[ $a=$b ]`, `[ "$a" = "$b"]`.
> 2. **Unquoted variables in `[ ]`.**
> 3. **`=` vs `-eq`**: using `=` for numbers (`[ 5 = 05 ]` is false) or `-eq` for strings.
> 4. **`>` and `<` in `[ ]`** (redirects!).
> 5. **`if [ $? -eq 0 ]` long after the command** (stale `$?`).
> 6. **`A && B || C` as if/else.**
> 7. **Forgetting `then`, `fi`, `;;`, or `esac`.**
> 8. **Using `[[ ]]` in a `#!/bin/sh` script** and then running it on Ubuntu.
> 9. **Exiting with 0 after an error**, or printing errors to stdout. Use `>&2` and a non-zero exit.
> 10. **Testing strings like `"false"`** as if they were booleans: `[ "$flag" ]` is true for any non-empty text.
> 11. **Not testing the failure path.**
> 12. **Quoting the regex in `=~`**, so it is matched literally.
> 13. **Unchecked `cd`/`mkdir`/`cp`** before a destructive command.

---

## 10. Self-Check Questions

> [!question]- 1. What does `if` actually test?
> The **exit status** of a command: 0 means true, anything else false.

> [!question]- 2. Why does `[ $x = a ]` break when `x` is empty?
> It becomes `[ = a ]`, a malformed test. Quote the variable: `[ "$x" = a ]`, or use `[[ ]]`.

> [!question]- 3. What's the difference between `-eq` and `=`?
> `-eq` compares integers; `=` compares strings (`[ 5 = 05 ]` is false but `[ 5 -eq 05 ]` is true).

> [!question]- 4. What do exit codes 126, 127, and 137 mean?
> Not executable; command not found; killed by SIGKILL (128+9), often the OOM killer.

> [!question]- 5. What's the difference between `[ ]` and `[[ ]]`?
> `[ ]` is a POSIX command (needs quoting, no `&&` inside, no regex). `[[ ]]` is a Bash keyword: safe with unquoted variables, supports `&&`, `||`, patterns, and `=~`.

> [!question]- 6. What does `cmd1 && cmd2 || cmd3` do when `cmd2` fails?
> `cmd3` also runs, so it isn't if/then/else. Use a real `if`.

> [!question]- 7. How do you check for root in a script?
> `[ "$EUID" -eq 0 ]` (Bash), or `[ "$(id -u)" -eq 0 ]` (POSIX).

> [!question]- 8. How do you create a user only if it doesn't exist?
> `id alice &>/dev/null || useradd alice`.

> [!question]- 9. How does `case` differ from `if/elif`, and what do `|`, `*`, and `;;` mean?
> `case` matches one value against glob patterns. `|` is OR, `*` is the default branch, `;;` ends a branch.

> [!question]- 10. `grep -q pattern file` returns 1. Is that an error?
> No, it means "no match". An actual error (such as a missing file) returns 2.

> [!question]- 11. Why might `set -e` not stop your script when a command in an `if` condition fails?
> `set -e` is deliberately suspended for commands in conditions, in `&&`/`||` lists (except the last), and after `!`.

> [!question]- 12. Why is `[[ 1.10 > 1.9 ]]` false and how do you compare versions properly?
> It compares strings, so `1.1…` sorts before `1.9`. Use `sort -V`, `dpkg --compare-versions`, or `rpmdev-vercmp`.

---

## 11. Advanced (Read After You're Comfortable With Sections 1–11)

> [!info] This section is optional for now
> Subshell and brace grouping, extended globs, `trap`, atomic operations, and function return values.

### A1. Grouping: `{ …; }` and `( … )`
```bash
cmd || { echo "failed" >&2; exit 1; }       # braces: run in THIS shell (needs a space after { and ; before })
( cd /tmp && do_work )                       # parentheses: a SUBSHELL: the cd doesn't affect the caller
```

### A2. Extended pattern matching (`shopt -s extglob`)
`!(*.log)` anything except `.log` · `+(a|b)` one or more · `@(x|y)` exactly one · `?(x)` zero or one · `*(x)` zero or more. They work in `[[ == ]]`, `case`, and globs.
```bash
shopt -s extglob
case "$f" in *.@(jpg|png|gif)) echo image ;; esac
```

### A3. Functions as conditions
```bash
is_root()       { [ "$EUID" -eq 0 ]; }
has_command()   { command -v "$1" >/dev/null 2>&1; }
service_up()    { systemctl is-active --quiet "$1"; }
is_root || die "need root"
has_command jq   && echo "jq available"
```
A function's **return value is its exit status** (0–255). Return **data** by printing it (`x=$(fn)`) or by setting a variable.

### A4. Atomic checks and locks
```bash
if ( set -o noclobber; echo $$ > /var/lock/job.pid ) 2>/dev/null; then
  trap 'rm -f /var/lock/job.pid' EXIT
else
  echo "already running (pid $(cat /var/lock/job.pid))" >&2; exit 1
fi
```
`mkdir` is also atomic. In practice, prefer `flock` ([[Loops]] Advanced A2).

### A5. Ranges and fall-through logic in `case` with `;;&`
```bash
case "$ID" in
  rhel|rocky|almalinux) fam=redhat ;;&           # keep testing the next patterns
  rhel)                 licensed=yes ;;
esac
```

### A6. `trap` on exit status
```bash
trap 'rc=$?; [ $rc -ne 0 ] && echo "FAILED (exit $rc) at line $LINENO" >&2' EXIT
```
Used with `set -Eeuo pipefail`, this reports where an unexpected failure happened ([[Debugging]]).

**Practice:**

- [ ] Run Section 0 and read each `$?`; explain 0, 1, 2, 127

---

## Quick Cheat Sheet

| Goal | Syntax |
| :--- | :--- |
| Last exit status | `$?` · `${PIPESTATUS[@]}` |
| Exit codes | `0` ok · `1` fail · `2` misuse · `126` not executable · `127` not found · `130` Ctrl+C · `137` SIGKILL |
| If | `if cmd; then …; elif cmd; then …; else …; fi` |
| Negate | `if ! cmd; then` |
| And / or | `cmd1 && cmd2` · `cmd1 \|\| cmd2` · `[[ a && b ]]` |
| File | `-e -f -d -L -r -w -x -s` · `-nt -ot -ef` · `-t 0` |
| String | `-z -n` · `= !=` · `[[ == pattern ]]` · `[[ =~ regex ]]` · `-v VAR` |
| Number | `-eq -ne -lt -le -gt -ge` · `(( a > b ))` |
| Case | `case "$x" in a\|b) …;; *) …;; esac` |
| Root check | `[ "$EUID" -eq 0 ]` |
| Command exists | `command -v tool >/dev/null` |
| Create if missing | `[ -d d ] \|\| mkdir -p d` · `id u &>/dev/null \|\| useradd u` |
| Line in file | `grep -qxF "$l" f \|\| echo "$l" >> f` |
| Fail with message | `die() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }` |
| Distro | `. /etc/os-release; echo "$ID"` |
| Version compare | `sort -V` · `dpkg --compare-versions` · `rpmdev-vercmp` |

---

## Connections
- **Parent:** [[17 - Shell Programming]]
- **Sibling Sub-Nodes:** [[Literals]], [[Variables]], [[Loops]], [[Debugging]]
- **Related Spine Notes:** [[03 - Shell and Other Basics]], [[File Permissions]], [[Starting / Stopping Services]], [[Checking Service Status]]
