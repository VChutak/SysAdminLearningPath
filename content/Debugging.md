---
title: "Debugging"
parent: "[[17 - Shell Programming]]"
status: sub-node
difficulty: medium
tags: [devops, linux, bash, scripting, shell, debugging, shellcheck, troubleshooting, sysadmin]
category: Linux Roadmap
verified: 2026-12-17
---

# Debugging

**Parent:** [[17 - Shell Programming]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> Every script you write will break: on a different distro, from `cron`, with a filename you didn't expect, or six months later when someone changes a config. Debugging shell scripts is mostly about **making the shell show you what it is doing** (`bash -x`), **catching mistakes before you run** (`bash -n`, **ShellCheck**), **failing loudly** instead of silently continuing (`set -euo pipefail`, `trap`), and **reproducing the real environment** (cron and systemd run your script with almost nothing set). This note gives you a repeatable method and a production-ready script skeleton.

> [!abstract] What you will be able to do after this note
> - Syntax-check a script without running it (`bash -n`) and **lint** it with **ShellCheck**
> - **Trace** execution with `bash -x`, `set -x`, and a useful `PS4` (file, line, function)
> - Use **strict mode** (`set -euo pipefail`) *and* know its blind spots
> - Add **`trap`** handlers for cleanup (`EXIT`) and error reporting (`ERR`)
> - Decode the common error messages (`127`, `126`, `bad interpreter`, `unbound variable`, `unexpected end of file`…)
> - Debug scripts that **work in your terminal but fail in cron, systemd, or `sudo`**
> - Log from scripts (`logger`, journald), do **dry-runs**, and use a clean script template

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | **Process shell command exit codes**; troubleshooting your own exam scripts (syntax errors, permissions, shebang) is half the battle |
> | **CompTIA Linux+ (XK0-006)** | **4.2** Shell scripting. Topics: Troubleshooting scripts and automation, exit codes, `bash -x`, log analysis, **cron/systemd** failures |
> | **LPIC-1 (v5.0)** | **105.2** Customize or write simple scripts. Topics: Test return values; the shebang selects the interpreter; script location, ownership, execute and SUID rights |
> | **LFCS** | Not a listed competency in the current curriculum; assumed background for its hands-on tasks |

> [!warning] Exam tip
> On an exam, a script that "does nothing" is usually one of five things: **not executable** (`chmod +x`), **wrong or missing shebang**, **typo in a command** (exit 127), **unquoted variable**, or **you tested it in the wrong directory**. Run it with `bash -x script.sh` and read the trace, then check `echo $?`.

---

## 0. Set Up a Practice Area

```bash
mkdir -p ~/lab-debug && cd ~/lab-debug
cat > buggy.sh <<'EOF'
#!/usr/bin/env bash
dir="my backups"
mkdir -p $dir                 # bug 1: unquoted (creates two directories)
count=$(ls | wc -l)
if [ $count -gt 3 ]; then     # bug 2: unquoted number test
  echo "many files"
fi
cd /nonexistent               # bug 3: unchecked cd
rm -rf *                      # bug 4: runs in the WRONG directory (do not run for real!)
EOF
chmod +x buggy.sh
# Never run it as-is. We will use it for bash -n, ShellCheck and bash -x in a safe copy (Section 2).
```

---

## 1. A Debugging Method That Works

> [!model] Mental model: make the script tell you what it is doing
> Most script bugs come from a gap between what you think a line does and what the shell actually runs. Close the gap before guessing: check the syntax (`bash -n`), let ShellCheck read it, then **trace** it (`bash -x`) to see every command after expansion, with values filled in. Reproduce the failure in the same environment it fails in (cron, systemd, another user), because that environment is usually the bug.

1. **Read the error message**: shell errors include the **script name and line number** (`script.sh: line 12: …`). Go to that line and the line *before* it.
2. **Get the exit code**: `echo $?` (127 = not found, 126 = not executable, 130 = Ctrl+C, 137 = killed).
3. **Check syntax without running**: `bash -n script.sh`.
4. **Lint**: `shellcheck script.sh` finds quoting, portability, and logic errors you would not see for weeks.
5. **Trace**: `bash -x script.sh`, and read what each line *actually became* after expansion.
6. **Narrow it down**: put `set -x` / `set +x` around the suspect part, or comment out halves of the script (bisect).
7. **Reproduce the real environment** when it fails from cron, systemd, or another user (Section 6).
8. **Fix the cause, not the symptom**, then add a check so it fails loudly next time.

---

## 2. The Three Everyday Tools

### 2.1 Syntax check: `bash -n`
```bash
bash -n script.sh        # parse only, never run; silent = no syntax errors
echo $?                  # 0 = parsed OK, 2 = syntax error
```
It catches missing `fi`/`done`/`esac`, unbalanced quotes, and bad `case` syntax. It does **not** catch unset variables or logic errors. For a POSIX-only script also run `dash -n script.sh`.

### 2.2 Linting: **ShellCheck**
```bash
sudo apt install shellcheck                                   # Ubuntu
sudo dnf install epel-release && sudo dnf install ShellCheck  # RHEL (EPEL; check: dnf search shellcheck)
shellcheck script.sh
shellcheck -x -S warning script.sh       # -x follow 'source'd files · -S minimum severity
shellcheck -s sh script.sh               # check against POSIX sh rules (catches bashisms)
```
Output looks like:
```text
In buggy.sh line 3:
mkdir -p $dir
         ^--^ SC2086 (info): Double quote to prevent globbing and word splitting.
```
- Look up any code at `https://www.shellcheck.net/wiki/SC2086`.
- **Use it in your editor** (Vim ALE, VS Code extension) and in **CI**. It is the cheapest quality gate for shell.
- **Suppress deliberately, with a reason:** `# shellcheck disable=SC2086  # word-splitting is intended here`.
- **Also useful:** `shfmt -d script.sh` (formatting), `checkbashisms` (from `devscripts`, finds bash-only syntax in `sh` scripts).

### 2.3 Tracing: `bash -x` and `set -x`
```bash
bash -x script.sh                     # trace the whole script (each command prefixed with +)
bash -x script.sh 2> trace.log        # trace goes to STDERR: save it separately
bash -xv script.sh                    # -v also prints each script line as it is read

set -x                                # inside a script: start tracing here
risky_section
set +x                                # stop tracing
```
A trace shows commands **after expansion**, which is exactly what exposes quoting bugs:
```text
$ bash -x ./buggy-copy.sh
+ dir='my backups'
+ mkdir -p my backups                 ← two arguments: "my" and "backups"
```
**Make the trace readable with `PS4`** (the prefix of each traced line):
```bash
export PS4='+ ${BASH_SOURCE##*/}:${LINENO}:${FUNCNAME[0]:+${FUNCNAME[0]}():} '
bash -x script.sh
# + script.sh:14:deploy(): cp -a build /srv/app
```
**Send the trace to a file, keep stdout clean (Bash 4.1+):**
```bash
exec {BASH_XTRACEFD}>/tmp/trace.$$.log ; set -x
```
> [!warning] Traces can leak secrets
> `set -x` prints every expanded command, **including passwords and tokens** in variables. Turn it off (`set +x`) around sensitive lines, and never leave trace logs in `/tmp` or CI output.

**Practice:**

- [ ] Trace with `bash -x`; find the line where `mkdir -p my backups` shows two arguments
- [ ] Set a `PS4` with file, line, and function name; trace a script with a function
- [ ] Redirect the trace to a file with `2> trace.log` and with `BASH_XTRACEFD`

---

## 3. Strict Mode, and What It Does *Not* Do

```bash
#!/usr/bin/env bash
set -Eeuo pipefail
```
| Option | Effect | Why |
| :--- | :--- | :--- |
| **`-e`** (`errexit`) | Exit when a simple command fails (non-zero status) | Stop instead of continuing after an error |
| **`-u`** (`nounset`) | Using an **unset** variable is an error | Catches typos and `rm -rf "$DIR/"*` with empty `DIR` |
| **`-o pipefail`** | A pipeline fails if **any** stage fails | `false \| true` would otherwise succeed |
| **`-E`** (`errtrace`) | The `ERR` trap is inherited by functions and subshells | Makes error reporting work everywhere |

> [!failure] `set -e` is a safety net, **not** a design
> It is **ignored** in many places, so don't rely on it for important steps:
> - in the condition of `if`, `while`, `until`, and after `!`
> - on the left of `&&` / `||` (all but the last command of the list)
> - in functions called from those contexts
> - for `local x=$(cmd)` (the exit status is `local`'s)
> - in command substitutions in some contexts (`inherit_errexit`, Bash 4.4+, helps)
>
> It also fires **unexpectedly**: `((i++))` when `i` is 0 returns status 1; `grep -q` finding nothing returns 1; `[ -f x ] && echo yes` as the last line of a function fails the function. Write `cmd || true` where a failure is acceptable, and **check critical commands explicitly**: `cp a b || die "copy failed"`.

**Using unset variables safely under `set -u`:** `${VAR:-}` (empty default), `${VAR:?message}` (required), `[[ -v VAR ]]` (is it set?). Arrays: `"${arr[@]}"` on an empty array errors in Bash < 4.4 (RHEL 7); fine in RHEL 8/9 and Ubuntu 20.04+.

---

## 4. `trap`: Cleanup and Error Reporting

```bash
#!/usr/bin/env bash
set -Eeuo pipefail

tmp=$(mktemp -d)                                   # safe temp dir, not /tmp/file.$$
cleanup() { rm -rf -- "$tmp"; }
on_error() {
  local rc=$? line=$1
  printf 'ERROR: command failed (exit %d) at line %d: %s\n' "$rc" "$line" "$BASH_COMMAND" >&2
}
trap cleanup EXIT                                  # runs on normal exit, error exit, and Ctrl+C
trap 'on_error $LINENO' ERR                        # runs when a command fails (with set -e)
trap 'echo "interrupted" >&2; exit 130' INT TERM

do_work "$tmp"
```
| Trap | Fires when | Typical use |
| :--- | :--- | :--- |
| **`EXIT`** | The shell exits, **for any reason** | Remove temp files, release locks |
| **`ERR`** | A command fails (same rules as `set -e`) | Print the failing line and command |
| `INT` / `TERM` / `HUP` | Ctrl+C / `kill` / terminal closed | Graceful shutdown |
| `DEBUG` | Before **every** command | Single-step debugger: `trap 'read -p "next> "' DEBUG` |
| `RETURN` | A function or sourced file returns | Function tracing |

**Handy variables:** `$LINENO` (current line), `$BASH_COMMAND` (the command running), `${FUNCNAME[@]}` (call stack), `${BASH_SOURCE[@]}`, **`caller`** (builtin: the line and file of the caller), `${PIPESTATUS[@]}`.
```bash
trap 'echo "line $LINENO: $BASH_COMMAND (exit $?)" >&2' ERR
false | true; echo "${PIPESTATUS[@]}"          # 1 0
```
`kill -9` cannot be trapped: the `EXIT` trap will not run. That is why leftover lock files need a staleness check.

**Practice:**

- [ ] Prove `set -e` doesn't fire in `if false; then`, in `false && true`, and does fire on `((i++))` with `i=0`
- [ ] Write the `trap … ERR` and `trap … EXIT` handlers and see them run on a failing command and on Ctrl+C
- [ ] Use `PIPESTATUS` and `pipefail` on `false | true`

---

## 5. Decoding Common Error Messages

| Message / symptom | Cause | Fix |
| :--- | :--- | :--- |
| `script.sh: line N: syntax error: unexpected end of file` | Missing `fi` / `done` / `esac` / `}` or an unclosed quote | `bash -n`; indent consistently; the real mistake is **above** line N |
| `syntax error near unexpected token 'then'` / `'fi'` | Missing `;` or newline before `then`/`do`, or a missing space (`if[`) | `if [ … ]; then` |
| `command not found` (exit **127**) | Typo, missing package, command not in `PATH` (cron/sudo), alias used in a script | `type cmd`, `command -v cmd`, use an absolute path |
| `Permission denied` (exit **126**) | No `+x` bit, or the file is on a **`noexec`** mount (`/tmp`, `/home` on hardened hosts), or SELinux | `chmod +x`, run with `bash script.sh`, `mount \| grep noexec`, `ls -Z` |
| `bad interpreter: No such file or directory` / `required file not found` / `^M` | **Windows line endings** (`\r`) in the shebang, or a wrong interpreter path | `dos2unix script.sh`; `file script.sh`; `head -1 script.sh \| cat -A` shows `^M$` |
| `$'\r': command not found` | Windows line endings inside the script | `dos2unix`, or `sed -i 's/\r$//'` |
| `unbound variable` | `set -u` and the variable isn't set (often a typo) | Fix the name, or `${var:-}` |
| `[: too many arguments` / `unary operator expected` / `binary operator expected` | Unquoted variable in `[ ]` | Quote: `[ "$x" = y ]`, or `[[ ]]` |
| `integer expression expected` | `-eq`/`-gt` on a non-number (empty or text) | Validate first: `[[ $n =~ ^[0-9]+$ ]]` |
| `ambiguous redirect` | Unquoted variable with spaces, or empty, in a redirect | `> "$file"` |
| `value too great for base (error token is "08")` | Leading zero treated as octal | `10#08` |
| `Bad substitution` / `[: unexpected operator` / `Syntax error: "(" unexpected` | Bash syntax run by **dash** (`sh script.sh`, cron, or `#!/bin/sh` on Ubuntu) | `#!/usr/bin/env bash`, run with `bash`, or remove the bashism (`checkbashisms`) |
| `Argument list too long` | A glob expanded to too many files (limit about 2 MB) | `find … -exec … {} +` or `xargs` |
| `No such file or directory` on a file that exists | A wrong path in the shebang, a broken symlink, or CRLF | `ls -l`, `file`, `head -1 \| cat -A` |
| `Text file busy` | Writing to a script/binary that is running | Write to a temp file and `mv` it into place |
| `readonly variable` | `readonly` or a special variable (`UID`, `EUID`) assigned | Use another name |
| The script **hangs** | Waiting on stdin (`read`, `ssh`, `sudo` password), a lock, or a network call | `ps`, `strace -p PID`, `ls -l /proc/PID/fd`, add timeouts |
| Works as root, fails as a user (or vice versa) | Permissions, `PATH`, `$HOME`, SELinux | `id`, `sudo -u user script`, `ls -Z`, `ausearch -m avc` |

---

> [!lab] Lab `debug-script`: Fix a broken script
> `/usr/local/bin/archive-reports` should copy the CSV files from `/srv/reports/Q3 data/` to `/srv/archive/<today>/` and compress them. It fails in several ways, one after another. Use `bash -n`, `bash -x`, the error messages and `shellcheck` to fix it in place until it runs and shellcheck is silent.
>
> ```bash
> lab setup debug-script
> lab shell
> lab check debug-script
> ```
>
> - [ ] Lab `debug-script` passed

**Practice:**

- [ ] Break a script on purpose in six ways: missing `fi`, unclosed quote, unquoted variable, typo'd command, `chmod 644`, CRLF line endings; match each error to Section 5
- [ ] Add `set -u` and trigger `unbound variable`; fix with `${var:-}`
- [ ] On RHEL, trigger an SELinux denial (script in `/home` run by a service), find it with `ausearch -m avc -ts recent`, and fix the label

## 6. "It Works in My Terminal but Not in cron / systemd / sudo"

Your interactive shell has a rich environment: your `PATH`, `~/.bashrc` aliases, a terminal, an SSH agent, your locale, your current directory. **Automation has almost none of that.**

| What differs | cron | systemd service | `sudo` |
| :--- | :--- | :--- | :--- |
| `PATH` | Minimal (`/usr/bin:/bin`) | Minimal | `secure_path` |
| Shell | **`/bin/sh`** (dash on Ubuntu!) unless `SHELL=` is set | None: `ExecStart` runs the program **directly, no shell** (pipes and `$VAR` need `bash -c`) | Your shell |
| `~/.bashrc`, aliases | Not read | Not read | Not read for scripts |
| Working directory | `$HOME` | `/` (or `WorkingDirectory=`) | Current |
| Terminal / `$TERM` | None | None | Yes |
| Environment variables | Almost none | Only `Environment=`/`EnvironmentFile=` | Reset (`env_reset`) |
| `%` character | **Special in crontab**: must be written `\%` (e.g. `date +\%F`) | `%` is a unit specifier (write `%%`) | n/a |
| Output | Emailed to the user, or lost | **journald** | Terminal |

### Reproduce it
```bash
env -i HOME="$HOME" PATH=/usr/bin:/bin SHELL=/bin/sh /bin/sh -c '/path/to/script.sh'    # cron-like
sudo systemd-run --pty --wait -p User=svc /path/to/script.sh                              # service-like
sudo -u svc -H bash -c '/path/to/script.sh'                                               # as the service user
```

### Make the script debuggable from cron
```cron
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
MAILTO=admin@example.com
*/5 * * * * /opt/scripts/check.sh >> /var/log/check.log 2>&1
0 2 * * *   /opt/scripts/backup.sh 2>&1 | logger -t backup
```
Inside the script, set `PATH` explicitly, use **absolute paths**, `cd` to a known directory, and log everything to a file or to the journal.

### Where to look
| Evidence | RHEL / Alma / Rocky | Ubuntu / Debian |
| :--- | :--- | :--- |
| Was cron started and did it run the job? | `journalctl -u crond`, `/var/log/cron` | `journalctl -u cron`, `grep CRON /var/log/syslog` |
| Script output | the log or mail you configured; `journalctl -t backup` (from `logger -t`) | same |
| Service script output | `journalctl -u myapp -e` | same |
| Denied by security policy | **SELinux:** `sudo ausearch -m avc -ts recent`, `sealert -a /var/log/audit/audit.log`, `ls -Z`, `getenforce` | **AppArmor:** `journalctl -k \| grep DENIED`, `aa-status` |
| Mail sent by cron | `/var/spool/mail/USER` (needs a local MTA) | `/var/mail/USER` |

> [!note] SELinux makes "permission denied" confusing on RHEL
> A script with `rwx` permissions can still be blocked by **SELinux** (for example a service reading a file labeled for another type). Symptoms: *Permission denied* with correct modes, and `AVC` lines in the audit log. **Temporarily** test with `sudo setenforce 0` (never leave it off), and fix the label with `restorecon -Rv /path` or `semanage fcontext`. See [[File Permissions]].

**Practice:**

- [ ] Create a cron job that fails (uses `date +%F` unescaped, and a command not in cron's `PATH`); debug it using `journalctl`/`/var/log/cron`/`syslog`
- [ ] Reproduce the cron environment with `env -i … /bin/sh -c`; run the same script with `sh` on Ubuntu to see a bashism fail
- [ ] Write a systemd service that runs a script; read its output with `journalctl -u`; use `systemd-run --pty` to test it

---

## 7. Logging and Dry-Runs

```bash
log()  { printf '%s [%s] %s\n' "$(date '+%F %T')" "${0##*/}" "$*" >&2; }      # to stderr, with timestamp
logger -t myscript -p user.notice "backup finished"                          # to syslog/journald
logger -t myscript -p user.err    "backup FAILED"
journalctl -t myscript --since "1 hour ago"                                   # read it back

DRY_RUN=${DRY_RUN:-0}
run() {                                                                       # wrap every state-changing command
  if (( DRY_RUN )); then printf 'DRY-RUN:'; printf ' %q' "$@"; echo
  else "$@"; fi
}
run cp -a /etc/app.conf /etc/app.conf.bak
run systemctl restart app
# usage:  DRY_RUN=1 ./deploy.sh
```
- **Messages for humans go to stderr** (`>&2`); **data goes to stdout**, so pipes and `$(…)` stay clean.
- **Log what you are about to do, then the result.** The first `ERROR` line you see should say *what* failed and *with which value*.
- **Never log secrets.** Mask them or omit them.
- **Run twice** to test idempotency ([[Conditionals]]).

---

## 8. A Production-Ready Script Skeleton

```bash
#!/usr/bin/env bash
#
# backup.sh - archive a directory and keep the last N copies.
# Usage: backup.sh [-n] [-k KEEP] SOURCE DEST
set -Eeuo pipefail

readonly PROG=${0##*/}
DRY_RUN=0
KEEP=7

usage() { printf 'Usage: %s [-n] [-k KEEP] SOURCE DEST\n  -n  dry run\n  -k  copies to keep (default %d)\n' "$PROG" "$KEEP" >&2; exit 2; }
log()   { printf '%s %s: %s\n' "$(date '+%F %T')" "$PROG" "$*" >&2; }
die()   { log "ERROR: $*"; exit 1; }
run()   { if (( DRY_RUN )); then printf 'DRY-RUN:'; printf ' %q' "$@"; echo; else "$@"; fi; }

tmp=
cleanup() { [[ -z $tmp ]] || rm -rf -- "$tmp"; }     # ('[[ -n … ]] && rm' would return 1 when tmp is empty and trip the ERR trap)
trap cleanup EXIT
trap 'die "failed at line $LINENO: $BASH_COMMAND"' ERR

main() {
  while getopts ':nk:h' opt; do
    case $opt in
      n) DRY_RUN=1 ;;
      k) KEEP=$OPTARG ;;
      h) usage ;;
      *) usage ;;
    esac
  done
  shift $(( OPTIND - 1 ))
  (( $# == 2 )) || usage

  local src=$1 dest=$2
  [[ $KEEP =~ ^[0-9]+$ ]] || die "KEEP must be a number"
  [[ -d $src  ]] || die "source is not a directory: $src"
  [[ -d $dest ]] || die "destination is not a directory: $dest"

  tmp=$(mktemp -d)
  local name; name="$(basename "$src")-$(date +%F_%H%M%S).tar.gz"
  log "archiving $src -> $dest/$name"
  run tar -czf "$tmp/$name" -C "$(dirname "$src")" "$(basename "$src")"
  run mv -- "$tmp/$name" "$dest/$name"

  log "pruning old backups (keep $KEEP)"
  # shellcheck disable=SC2012   # names are generated by this script: no odd characters
  (( DRY_RUN )) || ls -1t "$dest"/"$(basename "$src")"-*.tar.gz | tail -n +$(( KEEP + 1 )) | xargs -r rm -f --
  log "done"
}
main "$@"
```
**What the skeleton gives you:** a strict mode; usage and option parsing; `log`/`die`; a dry-run; a temp dir that is always cleaned up; validation of inputs before doing anything; a clear failure line with line number and command. Run `shellcheck` and `bash -n` on it, then **test the failure paths** (missing arguments, bad directory, read-only destination).

**Practice:**

- [ ] `cp buggy.sh buggy-safe.sh` and **replace `rm -rf *` with `echo rm -rf *`** in the copy; `bash -n buggy-safe.sh`
- [ ] Type in the skeleton from Section 8; run it with `-n`, with bad arguments, and on a read-only destination; run `shellcheck` on it

---

## 9. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu / Debian |
| :--- | :--- | :--- |
| `/bin/sh` | bash (POSIX mode) | **dash**: `bash -x` and `sh -x` can show different failures |
| ShellCheck | EPEL: `ShellCheck` | `apt install shellcheck` |
| cron service / log | `crond` · `/var/log/cron` | `cron` · `/var/log/syslog` (or `journalctl -u cron`) |
| Journal persistent after reboot? | Often **volatile by default**: `mkdir -p /var/log/journal` or `Storage=persistent` in `journald.conf` | Persistent on most server images |
| Security denials | SELinux (`ausearch`, `sealert`, `ls -Z`) | AppArmor (`aa-status`, `journalctl -k`) |
| `rsyslog` file logs | `/var/log/messages`, `/var/log/secure` | `/var/log/syslog`, `/var/log/auth.log` |
| Default shell for scripts started by `systemd` | None (direct exec) | None (direct exec) |
| Bash version | 5.2 (RHEL 10) / 5.1 (RHEL 9) | 5.2 (24.04) |
| Core dumps from crashing helpers | `coredumpctl` | `coredumpctl` (if `systemd-coredump` installed) |

**Practice:**

- [ ] Install ShellCheck on both Ubuntu and RHEL (EPEL); run it on the copy and fix each finding

---

## 10. What You Will Stumble Upon at Work (Real-World Traps)

1. **Works interactively, fails in cron**: `PATH`, `%`, shell (`sh`), no TTY, no `$HOME` assumptions (Section 6).
2. **Script edited on Windows** (CRLF, or a BOM before the `#!`): `bad interpreter`, `^M`. Check with `file script.sh` and `cat -A`.
3. **`#!/bin/sh` script with Bash syntax** that works on RHEL (bash) but breaks on Ubuntu (dash). Test with `dash -n` / `shellcheck -s sh`.
4. **`set -e` aborts at a harmless `grep` returning 1**, or doesn't abort where you expected (conditions, `&&` lists, functions).
5. **`set -x` output with secrets** left in logs or CI output.
6. **Temp files in `/tmp` with predictable names**, and not cleaned up when the script dies. Use `mktemp` + `trap … EXIT`.
7. **Debugging on production by editing in place**: copy to a test location, or use a VM/container (`podman run --rm -it -v "$PWD":/w:Z ubi9 bash`; `docker run --rm -it -v "$PWD":/w ubuntu:24.04 bash`) to test on each distro.
8. **A cron job with no logging**, which fails silently for weeks. Always redirect output (`>> log 2>&1`) or pipe to `logger`.
9. **Overlapping runs** (a job that takes longer than its interval). Use `flock -n` ([[Loops]] Advanced A2).
10. **Locale- and timezone-dependent behavior** (`sort`, `date`, decimal separators) differs under cron/systemd. Set `LC_ALL=C` and `TZ` explicitly where it matters.
11. **The error is *before* the reported line**: an unclosed quote or a missing `fi` is reported at the end of the file.
12. **A "fixed" script that nobody can test**: keep a way to run safely (`--dry-run`, a test directory, a VM snapshot).
13. **Trusting `set -e` instead of checking**: the script printed "done" after silently failing 3 steps.

---

## 11. Legacy vs. Modern Patterns You Will Encounter at Work

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| `echo "DEBUG: x=$x"` sprinkled everywhere | `set -x` with a good `PS4`, or a `log`/`debug` function gated by `DEBUG=1` | Removable, consistent |
| No error handling | `set -Eeuo pipefail` + `trap` + explicit checks on critical steps | Fail early and loudly |
| Hand-checking quoting | **ShellCheck** in the editor and CI | Finds bugs before you run |
| Cron job output mailed to a local mailbox nobody reads | `\| logger -t job`, then `journalctl -t job`, or a monitoring check | Findable and alertable |
| `/var/log/myscript.log` handled manually | journald (`logger`, systemd service `StandardOutput=journal`) | Rotation, filtering, timestamps |
| Debugging via `echo` and re-running on production | Containers/VMs per distro, `--dry-run`, snapshots | Safe and reproducible |
| "Run it and see" | Tests with **bats-core** for functions; CI pipeline for lint | Repeatable |
| Long shell scripts for complex logic | Python/Ansible for anything with data structures or many hosts | Shell is for glue |

---

## 12. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Running a broken script "to see what happens"** with `rm`, `mv`, or `dd` in it. Dry-run, or put `echo` in front.
> 2. **Reading only the last error line** and ignoring the first one.
> 3. **Not checking `$?`/exit codes**, or checking it after another command ran.
> 4. **Using `set -e` and assuming everything is covered.**
> 5. **Forgetting `chmod +x`**, or running `./script` from a `noexec` filesystem.
> 6. **Wrong or missing shebang**; Windows line endings.
> 7. **Testing only the happy path.**
> 8. **Debugging as root** and missing permission problems that appear for the service user.
> 9. **Leaving `set -x` on** in a script that handles passwords.
> 10. **Assuming cron has your environment.**
> 11. **Editing the script while it runs** (Bash reads scripts incrementally, so the running instance can break): write to a new file and `mv` it.
> 12. **Ignoring ShellCheck warnings** because "it works".

---

## 13. Self-Check Questions

> [!question]- 1. How do you check a script's syntax without running it?
> `bash -n script.sh` (exit 0 if it parses).

> [!question]- 2. How do you see what a script is doing, line by line?
> `bash -x script.sh` (or `set -x` / `set +x` around a section). Set `PS4` to show file and line number.

> [!question]- 3. What does `set -euo pipefail` do?
> Exit on a failed command, error on unset variables, and fail a pipeline if any stage fails.

> [!question]- 4. Name three situations where `set -e` does not stop the script.
> In `if`/`while` conditions, on the left of `&&`/`||`, after `!`, and in functions called from those contexts.

> [!question]- 5. What is the exit status of `false | true` with and without `pipefail`?
> Without: 0 (only the last command counts). With `pipefail`: 1. `${PIPESTATUS[@]}` shows each stage.

> [!question]- 6. What does `trap cleanup EXIT` do and what can it not catch?
> It runs `cleanup` whenever the shell exits (normally, on error, or on Ctrl+C/TERM). It cannot catch `kill -9`.

> [!question]- 7. A script says `bad interpreter: No such file or directory`, but the file exists. Why?
> Usually Windows line endings (`^M` after `#!/bin/bash`), or a wrong interpreter path. Run `dos2unix`; check `head -1 script.sh | cat -A`.

> [!question]- 8. What do exit codes 126 and 127 mean?
> 126: found but not executable (permission, `noexec`). 127: command not found.

> [!question]- 9. Why can a script that works in your terminal fail in cron?
> Minimal `PATH`, no aliases, `/bin/sh` (dash on Ubuntu), no TTY, different working directory, and `%` is special in crontab.

> [!question]- 10. A script has correct `rwx` permissions but a service gets "Permission denied" on RHEL. What do you check?
> SELinux: `ls -Z`, `ausearch -m avc -ts recent`, `getenforce`; fix with `restorecon` / `semanage fcontext`.

> [!question]- 11. What does ShellCheck do, and how do you install it on RHEL?
> It statically analyzes scripts for quoting, portability, and logic bugs. Install from EPEL (`ShellCheck`).

> [!question]- 12. Why shouldn't you leave `set -x` on in a script that uses a password?
> The trace prints expanded commands, including the secret, to stderr and logs.

> [!question]- 13. How do you let a script run in "dry-run" mode?
> Wrap state-changing commands in a `run()` function that only prints them when `DRY_RUN=1`.

---

## 14. Advanced (Read After You're Comfortable With Sections 1–14)

> [!info] This section is optional for now
> System-call tracing, interactive debugging, testing frameworks, and CI.

### A1. `strace`: see what the script (and the tools it calls) do to the system
```bash
strace -f -e trace=execve,openat,connect -o /tmp/trace.txt bash script.sh    # which programs and files?
strace -f -s 200 -p "$PID"                                                    # attach to a hung script
grep -E 'ENOENT|EACCES' /tmp/trace.txt                                        # missing files, denied access
```
Install with `dnf install strace` / `apt install strace`. Use on a test box: it slows the process and can expose secrets. Combine with `ls -l /proc/$PID/fd` and `cat /proc/$PID/wchan` to see what a hung process is waiting for.

### A2. Single-stepping and call stacks
```bash
set -o functrace                                  # DEBUG/RETURN traps apply inside functions too
trap 'read -rp "[$LINENO] $BASH_COMMAND > " _' DEBUG    # pause before every command
die() { echo "ERROR: $*" >&2; local i; for i in "${!FUNCNAME[@]}"; do echo "  at ${BASH_SOURCE[i]}:${BASH_LINENO[i-1]} ${FUNCNAME[i]}" >&2; done; exit 1; }
```
`bashdb` is a gdb-style debugger for Bash scripts (rarely installed; tracing and `DEBUG` traps cover most needs).

### A3. Testing shell code with **bats-core**
```bash
# test/backup.bats
@test "fails without arguments" {
  run ./backup.sh
  [ "$status" -eq 2 ]
}
@test "refuses a missing source" {
  run ./backup.sh /no/such /tmp
  [ "$status" -eq 1 ]
  [[ $output == *"not a directory"* ]]
}
```
Install: `apt install bats` (Ubuntu) or from EPEL/GitHub. Source a script's functions in a test (guard `main` with `[[ ${BASH_SOURCE[0]} == "$0" ]] && main "$@"`) so you can unit-test them.

### A4. CI and pre-commit
Run `shellcheck`, `shfmt -d`, and `bats` automatically in Git hooks or a CI pipeline (GitHub Actions, GitLab CI) on every change to scripts. Combine with a container matrix to run the same tests on **RHEL-compatible** (UBI, Rocky) and **Ubuntu** images.

### A5. Debugging `sudo`, SSH, and remote execution
- `sudo -l` shows what you may run; `sudo -E`/`--preserve-env` and `env_keep` control variables; `sudo -i` simulates a login.
- `ssh -v host 'bash -x script'`, and `ssh host 'bash -s' < script.sh` to run a local script remotely; remember **`ssh host cmd` is a non-login, non-interactive shell** (no `~/.bash_profile`, minimal `PATH`).
- `ssh -tt` forces a TTY (for `sudo` prompts), but changes buffering and output.

### A6. Debugging performance
`time script.sh`, `bash -x` with timestamps (`PS4='+ $(date +%T.%N) '`, which itself is slow: use `EPOCHREALTIME` in Bash 5), and `strace -c -f` for a syscall summary. The usual culprits are external commands in tight loops: replace them with built-ins or `awk` ([[Loops]] A6).

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Syntax check | `bash -n script.sh` · `dash -n script.sh` |
| Lint | `shellcheck script.sh` · `shellcheck -s sh script.sh` · `shfmt -d script.sh` |
| Trace | `bash -x script.sh` · `bash -xv` · `set -x` / `set +x` |
| Nice trace prefix | `PS4='+ ${BASH_SOURCE##*/}:${LINENO}: '` |
| Trace to a file | `bash -x s.sh 2> trace.log` · `exec {BASH_XTRACEFD}>file` |
| Strict mode | `set -Eeuo pipefail` |
| Exit status | `echo $?` · `${PIPESTATUS[@]}` |
| Cleanup | `trap 'rm -rf "$tmp"' EXIT` |
| Report errors | `trap 'echo "line $LINENO: $BASH_COMMAND" >&2' ERR` |
| Step through | `trap 'read -p "> "' DEBUG` |
| Where am I? | `$LINENO` · `$BASH_COMMAND` · `${FUNCNAME[@]}` · `caller` |
| Which command runs? | `type -a cmd` · `command -v cmd` · `declare -f fn` |
| Line endings / BOM | `file s.sh` · `head -1 s.sh \| cat -A` · `dos2unix s.sh` |
| Cron-like environment | `env -i PATH=/usr/bin:/bin /bin/sh -c ./s.sh` |
| Service-like run | `sudo systemd-run --pty --wait -p User=svc ./s.sh` |
| Read logs | `journalctl -u unit -e` · `journalctl -t tag` · `/var/log/cron` (RHEL) · `/var/log/syslog` (Ubuntu) |
| Security denials | `ausearch -m avc -ts recent` (SELinux) · `journalctl -k \| grep DENIED` (AppArmor) |
| System-call trace | `strace -f -e trace=execve,openat -o t.txt bash s.sh` |
| Dry-run | `DRY_RUN=1 ./s.sh` with a `run()` wrapper |
| Log to the journal | `logger -t name "msg"` |

---

## Connections
- **Parent:** [[17 - Shell Programming]]
- **Sibling Sub-Nodes:** [[Literals]], [[Variables]], [[Loops]], [[Conditionals]]
- **Related Spine Notes:** [[03 - Shell and Other Basics]], [[Checking Service Logs]], [[Logs Location]], [[Creating New Services]]
