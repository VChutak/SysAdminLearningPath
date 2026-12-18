---
title: "Variables"
parent: "[[17 - Shell Programming]]"
status: sub-node
difficulty: medium
tags: [devops, linux, bash, scripting, shell, variables, sysadmin]
category: Linux Roadmap
verified: 2026-12-17
---

# Variables

**Parent:** [[17 - Shell Programming]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> A variable is a **named piece of text** the shell remembers. Scripts use variables for paths, hostnames, thresholds, command results, and arguments passed in by the user. The difference between a quick one-liner and a reliable production script is mostly *how carefully variables are handled*: **defaults for missing values, quoting, scope, and failing early** when something required is empty. This note also separates **shell variables** (live in one shell) from **environment variables** (inherited by child programs, see [[Environment Variables]]) and shows the special variables (`$1`, `$?`, `$@`…) every script uses.

> [!abstract] What you will be able to do after this note
> - Assign, read, and unset variables correctly (and know why `x = 5` fails)
> - Use **defaults and required-value checks**: `${v:-d}`, `${v:=d}`, `${v:?msg}`
> - Slice and edit strings with **parameter expansion** (`${v#…}`, `${v%…}`, `${v//a/b}`, `${#v}`)
> - Read **script arguments** (`$1`, `$#`, `"$@"`, `shift`) and **exit codes** (`$?`)
> - Use **arrays** and **associative arrays** and loop over them safely
> - Capture command output, read user input, and understand **scope**: `export`, `local`, subshells
> - Avoid the classic traps: unquoted values, pipe-subshell variable loss, `local x=$(cmd)`, empty-variable `rm -rf`

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | **Process script inputs (`$1`, `$2`, …)**, process output of commands in a script, process exit codes: all explicit |
> | **CompTIA Linux+ (XK0-006)** | **1.5** Shell operations; **4.2** Shell scripting. Topics: Variables, shell parameter expansion, environment variables, `read`, `export`, `source` |
> | **LPIC-1 (v5.0)** | **105.1** Customize and use the shell environment; **105.2** Customize or write simple scripts. Topics: Set and export variables; command substitution; test return values |
> | **LFCS** | Users and Groups: Manage personal and system-wide environment profiles |

> [!warning] Exam tip
> Know by heart: `name=value` (no spaces), `export`, `"$1"` `"$#"` `"$@"`, `$?`, `$(command)`, `read -r`, `${var:-default}`, and `shift`. A common exam script is "take a filename argument, exit with a message if none is given, otherwise process it": that's `$#`, `$1`, `exit 1` and `-f` all together.

---

## 0. Set Up a Practice Area

```bash
mkdir -p ~/lab-shell && cd ~/lab-shell
cat > args.sh <<'EOF'
#!/usr/bin/env bash
echo "script: $0"
echo "count : $#"
echo "first : ${1:-<none>}"
for a in "$@"; do printf '  arg: [%s]\n' "$a"; done
EOF
chmod +x args.sh
./args.sh one "two words" three        # the quoting from [[Literals]] matters here
```

---

## 1. Assigning and Reading Variables

> [!model] Mental model: everything is a string, and expansion happens before the command runs
> A shell variable holds text; "numbers" and "booleans" are just text that some commands interpret. When you write `$name`, the shell substitutes the text **before** the command runs, and then splits it on spaces and expands globs unless it is in double quotes. That one fact explains most variable bugs, and why the rule is: always write `"$var"`.

```bash
name="Alice"                    # NO spaces around =
count=5
echo "$name has $count items"   # read with $ (or ${name})
echo "${name}_backup"           # braces when text follows the name
name=                           # set to empty
unset name                      # remove it entirely
```
**Rules and conventions**
- Names: letters, digits, underscore; **cannot start with a digit**; **case-sensitive**.
- **`UPPER_CASE`** for environment/exported and constants; **`lower_case`** for your script's local variables (avoids clobbering `PATH`, `HOME`, `USER`).
- **No spaces:** `x = 5` is "run command `x` with arguments `=` and `5`" → `command not found`.
- **Assignments are not commands:** `FOO=bar cmd` sets `FOO` for that one command only.
- **Constants:** `readonly TIMEOUT=30` (or `declare -r`); `unset` then fails.
- **Integers:** `declare -i n=5; n=n+1` does arithmetic on assignment (use sparingly: `(( n++ ))` is clearer).
- **Append:** `path+=":/opt/bin"`, `s+="more"`.

### Inspect variables
```bash
declare -p name                 # show a variable with its attributes:  declare -- name="Alice"
set                             # ALL shell variables and functions (long)
env | sort    or    printenv    # only the EXPORTED (environment) variables
printenv HOME                   # one variable
```

**Practice:**

- [ ] Assign `name=Alice`; read it with `$name` and `${name}_x`; try `name = Alice` and read the error
- [ ] Run `declare -p`, `env | sort`, and `printenv HOME`; find the difference between `set` and `env`
- [ ] `${v:-x}`, `${v:=x}`, `${v:?msg}`, `${v:+x}`: run each with `v` unset, empty, and set

---

## 2. Shell Variables vs. Environment Variables

| | Shell variable | **Environment variable** |
| :--- | :--- | :--- |
| Created by | `x=1` | `export x=1` or `export x` after assigning |
| Visible to the current shell | Yes | Yes |
| Visible to **child processes** (scripts, programs you start) | **No** | **Yes** (copied to them) |
| Visible to the **parent** | No | **No**: children can never change their parent's variables |

```bash
x=1
bash -c 'echo "[$x]"'          # []   (not exported)
export x
bash -c 'echo "[$x]"'          # [1]
bash -c 'x=99'; echo "$x"      # still 1: a child can't modify the parent
x=2 bash -c 'echo "$x"'        # 2   (set for that one command only, nothing exported)
```
- **Make it persistent** with a startup file (see [[Environment Variables]]): `~/.bashrc` (interactive shells), `~/.bash_profile`/`~/.profile` (login shells), `/etc/profile.d/*.sh` (all users). For **services**, use `Environment=` or `EnvironmentFile=` in the systemd unit, not a shell profile.
- **`source file` (or `. file`)** runs a script **in the current shell**, so its variables and functions remain. `./file` runs it in a **child**, so everything is lost when it ends.
- **Arrays cannot be exported** to children.

**Practice:**

- [ ] `export` a variable and prove a child (`bash -c 'echo $x'`) sees it; prove a child can't change yours
- [ ] Put `DB_HOST` into a systemd unit with `Environment=` and read it from `/proc/<pid>/environ`; explain why that's a secrecy concern

---

## 3. Special Variables Every Script Uses

| Variable | Meaning | Example |
| :--- | :--- | :--- |
| **`$0`** | Name/path of the script | `echo "Usage: $0 file"` |
| **`$1 … $9`, `${10}`** | Positional arguments (braces needed from 10) | `cp "$1" "$2"` |
| **`$#`** | Number of arguments | `[ "$#" -ge 1 ]` |
| **`"$@"`** | **All** arguments, each preserved as a separate word. **The one you usually want** | `for f in "$@"` |
| `$*` | All arguments as one string (`"$*"` joins with the first `IFS` char) | Rarely: logging a whole command line |
| **`$?`** | **Exit status** of the last command (`0` = success) | `cmd; rc=$?` |
| **`$$`** | PID of the current shell/script | `/tmp/app.$$` (predictable, so prefer `mktemp`) |
| `$!` | PID of the last background job | `cmd & echo $!` |
| `$_` | Last argument of the previous command | `mkdir /srv/x && cd $_` |
| `$-` | Current shell option flags | `case $- in *i*) ... esac` (is it interactive?) |
| `$LINENO` · `$FUNCNAME` · `$BASH_SOURCE` | Debugging helpers | See [[Debugging]] |
| `$PIPESTATUS` | Array of exit codes of the last pipeline | `false \| true; echo ${PIPESTATUS[@]}` → `1 0` |
| `$RANDOM` · `$SECONDS` · `$EPOCHSECONDS` (5.0+) | Random 0–32767 · seconds since the shell started · Unix time | Timers, jitter |
| `$HOME` `$USER` `$HOSTNAME` `$PWD` `$OLDPWD` `$PATH` `$SHELL` `$EUID` `$UID` | Standard environment | `[ "$EUID" -eq 0 ]` = root check |
| `$IFS` | Characters used for word splitting (default: space, tab, newline) | `IFS=, read -ra f <<< "$line"` |

```bash
#!/usr/bin/env bash
# usage: backup.sh SOURCE [DEST]
src=$1                                   # (when you check $# first, quoting is optional here but harmless)
dest=${2:-/var/backups}                  # second argument is optional, with a default
[ "$#" -ge 1 ] || { echo "Usage: $0 SOURCE [DEST]" >&2; exit 2; }
cp -a -- "$src" "$dest"/
```
**`shift`** discards `$1` and moves the others down: `while [ "$#" -gt 0 ]; do … shift; done` processes any number of arguments. **`set -- a b c`** replaces the positional parameters. For real option parsing (`-v`, `-f file`) use **`getopts`** (Advanced A1).

**Practice:**

- [ ] Write `backup.sh` (Section 3): require one argument, default the second, copy with `cp -a`, test with and without arguments, and check `echo $?`
- [ ] Prove `local x=$(false)` returns 0, then fix it
- [ ] `source` a script that sets a variable vs. running it with `./`

---

## 4. Parameter Expansion: Defaults, Checks, and String Editing

This is Bash's built-in text toolkit; it is **faster and safer than calling `sed`/`cut`** in loops.

### Defaults and required values
| Syntax | Meaning |
| :--- | :--- |
| `${v:-default}` | Use `default` if `v` is **unset or empty** (v unchanged) |
| `${v:=default}` | Same, but also **assigns** it to `v` |
| **`${v:?message}`** | **Abort with an error** if unset/empty: perfect for required settings |
| `${v:+alt}` | Use `alt` only if `v` **is set and non-empty** (otherwise nothing) |
| `${v-default}` / `${v+alt}` (no colon) | Test only "unset", so an *empty* value counts as set |

```bash
: "${DB_HOST:?DB_HOST must be set}"      # script stops here with a clear message if missing
LOG_DIR=${LOG_DIR:-/var/log/app}
rm -rf -- "${BUILD_DIR:?}"/*             # never becomes rm -rf /*
```

### String editing
```bash
f="/var/log/archive.tar.gz"
echo "${#f}"             # 23                 length
echo "${f:5:3}"          # log                substring (offset 5, length 3)
echo "${f##*/}"          # archive.tar.gz     remove longest prefix matching */   (like basename)
echo "${f%/*}"           # /var/log           remove shortest suffix matching /*  (like dirname)
echo "${f%.gz}"          # /var/log/archive.tar    remove shortest suffix
echo "${f%%.*}"          # /var/log/archive        remove longest suffix matching .*
echo "${f#*.}"           # tar.gz  (after first dot...)  ← relative to the whole string
echo "${f/log/LOG}"      # replace first match       ${f//log/LOG} replaces all
echo "${f/#\/var/\/srv}" # replace at the start      ${f/%gz/zip} at the end
s="Hello"; echo "${s^^} ${s,,} ${s^}"      # HELLO hello Hello    (case, Bash 4+)
```
**Memory trick:** `#` is on the left of `$` on a keyboard → trims from the **front**; `%` is on the right → trims from the **end**. Doubled = **longest** match.

---

> [!lab] Lab `var-expand`: Take a path apart with parameter expansion
> Write `/usr/local/bin/pathparts PATH` that prints four lines: the directory, the file name, the name without its last extension, and the extension (an empty line if none). Use only `${...}`: no `basename`, `dirname`, `cut`, `sed` or `awk`. With no argument it must fail with a message on stderr. The check tries paths you have not seen.
>
> ```bash
> lab setup var-expand
> lab shell
> lab check var-expand
> ```
>
> - [ ] Lab `var-expand` passed

**Practice:**

- [ ] With `f=/var/log/archive.tar.gz`, get the file name, the directory, the name without `.gz`, and the extension using only `${…}`

## 5. Command Substitution and Reading Input

```bash
today=$(date +%F)                         # capture output; trailing newlines are removed
kernel=$(uname -r)
count=$(wc -l < /etc/passwd)              # '<' avoids the filename in wc's output
lines=$(grep -c bash /etc/passwd)         # note: grep returns exit 1 when the count is 0
if out=$(systemctl is-active sshd); then echo "ssh is $out"; fi    # capture AND test success
```
**Capture exit code and output separately:**
```bash
output=$(some_command 2>&1); rc=$?        # rc is the command's status (works when it is a separate line)
local out=$(cmd)                          # ✗ rc is now local's (0): see Section 9
local out; out=$(cmd)                     # ✓ declare, then assign
```

### `read`: interactive input and parsing lines
```bash
read -r -p "Hostname: " host              # -r = don't mangle backslashes (ALWAYS use it)
read -r -s -p "Password: " pw; echo       # -s = silent
read -r -t 10 -p "Continue? [y/N] " ans   # -t = timeout (non-zero exit on timeout)
IFS=: read -r user _ uid gid _ home shell < <(grep '^alice:' /etc/passwd)   # split on ':'
read -ra parts <<< "a b c"                # split a string into an ARRAY: ${parts[1]} = b
```
Most scripts that run from `cron` or CI have **no terminal**: never block on `read` there.

**Practice:**

- [ ] Capture `date +%F`, `uname -r`, and the number of users in `/etc/passwd` into variables and print them in a sentence
- [ ] Use `read -r -p`, `read -s`, and `read -t 5`; split `a:b:c` into variables with `IFS=: read -r`

---

## 6. Arrays and Associative Arrays

### Indexed arrays
```bash
servers=(web01 web02 "db 01")             # quote elements that contain spaces
servers+=(web03)                          # append
echo "${servers[0]}"                      # first element
echo "${servers[@]}"                      # all elements (quote it in use!)
echo "${#servers[@]}"                     # number of elements
echo "${!servers[@]}"                     # the indices
echo "${servers[@]:1:2}"                  # slice (offset 1, length 2)
unset 'servers[1]'                        # remove one element
for s in "${servers[@]}"; do echo "[$s]"; done        # ✓ preserves "db 01" as one item
for s in ${servers[@]}; do echo "[$s]"; done          # ✗ splits "db 01" into two
files=(*.log)                             # glob into an array: the correct way to hold filenames
mapfile -t lines < /etc/hosts             # read a file, one line per element (Bash 4+)
```

### Associative arrays (Bash 4+)
```bash
declare -A port=([http]=80 [https]=443 [ssh]=22)       # MUST be declared with -A
port[smtp]=25
echo "${port[ssh]}"
for k in "${!port[@]}"; do printf '%s=%s\n' "$k" "${port[$k]}"; done
[[ -v port[ftp] ]] || echo "no ftp entry"
```
Order of associative-array keys is **not** guaranteed. macOS ships Bash 3.2, which has **no** associative arrays (relevant if you write scripts on a Mac for Linux servers).

**Practice:**

- [ ] Run `./args.sh one "two words" three` and explain each output line; then change `"$@"` to `$@` and compare
- [ ] Build an array with a spaced element and loop with and without quotes; build an associative array of service → port

---

## 7. Scope: Functions, Subshells, and Where Variables Disappear

```bash
counter=0
inc() { local step=1; counter=$(( counter + step )); }   # 'local' keeps step inside; counter is global
inc; echo "$counter"                  # 1
```
- **Variables are global by default**, even those set inside functions. Use **`local`** for function variables.
- **Subshells get a copy** and can't change the parent: `( x=5 )`, `$(...)`, each side of a pipe, background `&` jobs.
```bash
total=0
printf '1\n2\n3\n' | while read -r n; do total=$(( total + n )); done
echo "$total"                         # 0 !   the loop ran in a pipeline subshell
# fixes:
while read -r n; do total=$(( total + n )); done < <(printf '1\n2\n3\n')    # process substitution
shopt -s lastpipe                     # Bash 4.2+, scripts only (job control off): last pipeline stage runs in this shell
```
- **Dynamic scope:** a function sees the **caller's** `local` variables too. Avoid depending on it.

**Practice:**

- [ ] Reproduce the pipe-subshell bug (`total` stays 0) and fix it two ways

---

## 8. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu / Debian |
| :--- | :--- | :--- |
| Per-user interactive config | `~/.bashrc` (sourced by `~/.bash_profile`) | `~/.bashrc`; login shells read `~/.profile` |
| System-wide variables | `/etc/profile.d/*.sh` (the usual place); `/etc/environment` is also read by PAM | `/etc/profile.d/*.sh`; `/etc/environment` (read by PAM: `KEY=value` lines **only**, no `$` expansion or commands) |
| Bash version | 5.2 (RHEL 10) / 5.1 (RHEL 9): associative arrays, `${v^^}` OK | 5.2 (24.04) |
| `/bin/sh` | bash | **dash**: no arrays, no `${v^^}`, no `[[ ]]` |
| Variables for services | `Environment=` / `EnvironmentFile=/etc/sysconfig/app` (convention) | `Environment=` / `EnvironmentFile=/etc/default/app` (convention) |
| `sudo` environment | `env_reset`; `secure_path` | `env_reset`; `secure_path` |

> [!note] `sudo` resets most of your environment
> `sudo cmd` runs with a **clean environment** (`env_reset`) plus a few allowed variables. `VAR=x sudo cmd` and `export VAR` do **not** reach `cmd`. Use `sudo VAR=x cmd` (if the policy allows), `sudo --preserve-env=VAR cmd`, or put the value in a file. `sudo -E` works only if `setenv` is permitted. See [[Super User]].

**Practice:**

- [ ] Run `sudo env | grep MYVAR` after `export MYVAR=1` and explain why it's missing

---

## 9. What You Will Stumble Upon at Work (Real-World Traps)

1. **Variable lost after a `while read` fed by a pipe** (Section 7). Use `< <(cmd)` or `lastpipe`.
2. **`local var=$(cmd)` hides failure**: `$?` becomes the status of `local`, so it is always 0. Split into `local var; var=$(cmd)`.
3. **`rm -rf "$DIR/"*` with an empty `$DIR`** deletes from the root. Use `${DIR:?}` and `set -u`.
4. **Unquoted values** break on spaces, empty values, and `*`: `[ $x = y ]` → `[: too many arguments` or `unary operator expected`.
5. **`cron`, `systemd`, and `sudo` run with a minimal environment**: your `PATH`, `HOME`, and aliases from `.bashrc` aren't there. Set `PATH=` at the top of a cron script and use absolute paths. Debug with `env -i bash script.sh` (see [[Debugging]]).
6. **Aliases and shell functions are not inherited by scripts.** Scripts are non-interactive and don't read `~/.bashrc`.
7. **Secrets in variables leak.** Environment variables are readable in `/proc/<pid>/environ` (by the same user and root), and **command-line arguments appear in `ps`**. Pass secrets via a mode-600 file, stdin, or `systemd` `LoadCredential=`; `set +x` before handling them.
8. **Predictable temp files** (`/tmp/app.$$`) allow symlink attacks. Use `tmp=$(mktemp)` or `mktemp -d` and a `trap` to clean up.
9. **Numeric strings and leading zeros**: `08` in arithmetic is an octal error ([[Literals]]).
10. **`$@` vs `$*`**: an unquoted or `$*` loop splits arguments containing spaces. Always `"$@"`.
11. **Name collisions** with environment variables: a script variable called `PATH`, `USER`, or `HOSTNAME` changes behavior. Lowercase your own names.
12. **`export` in the wrong place**: exporting in a script doesn't affect the shell that launched it; `source` the script if that's the goal.
13. **`set -u` and arrays**: `"${arr[@]}"` on an empty array errors in Bash < 4.4 (RHEL 7). Use `${arr[@]+"${arr[@]}"}` on old systems.

---

## 10. Legacy vs. Modern Patterns You Will Encounter at Work

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| `` x=`cmd` `` | `x=$(cmd)` | Nesting and readability |
| `$(basename "$f")` / `$(dirname "$f")` | `${f##*/}` / `${f%/*}` | No extra process (but `basename`/`dirname` handle edge cases: fine in non-hot paths) |
| `echo $x \| sed 's/a/b/'` | `${x//a/b}` | Built-in, no fork |
| `expr $a + $b`, `let` | `$(( a + b ))` | Built-in |
| Space-separated strings as lists | **Arrays** | Safe with spaces |
| `for i in $(seq 1 10)` | `for ((i=1; i<=10; i++))` or `{1..10}` | No subprocess |
| `[ -z $x ]` | `[[ -z $x ]]` or `[ -z "$x" ]` | Quoting |
| Global variables everywhere | `local` in every function | Predictable scope |
| Config via hand-edited variables at the top of a script | `EnvironmentFile=`, `/etc/default/*`, `/etc/sysconfig/*`, or a config-management template | Separation of code and configuration |
| Passwords in scripts | Vault, `systemd-creds`, protected files | Leakage |

---

## 11. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **`x = 5`** (spaces) → `command not found`.
> 2. **`$x=5`**: you assign to the *value* of `x`, not to `x`.
> 3. **Forgetting `export`**, then wondering why the child script doesn't see the variable.
> 4. **Forgetting that a child can't change the parent's variables.** Use `source`, or capture output with `$(…)`.
> 5. **Unquoted `$@`, `$1`, `$var`.**
> 6. **`$10`** is `${1}` followed by `0`. Write `${10}`.
> 7. **Using a variable that was never set** (a typo like `$fiel`) and having it silently expand to nothing. Use `set -u`.
> 8. **`local x=$(cmd)`** hiding the exit status.
> 9. **Reading a file with `for line in $(cat file)`**: splits on every space. Use `while read -r line` ([[Loops]]).
> 10. **`read` without `-r`**: backslashes are eaten.
> 11. **Passwords as command-line arguments.**
> 12. **Declaring an associative array without `declare -A`**: Bash treats the keys as arithmetic and everything lands in index 0.

---

## 12. Self-Check Questions

> [!question]- 1. Why does `x = 5` fail?
> The shell treats `x` as a command with arguments `=` and `5`. Assignments take no spaces: `x=5`.

> [!question]- 2. What's the difference between a shell variable and an environment variable?
> An environment variable is exported, so child processes inherit a copy. A shell variable stays in the current shell.

> [!question]- 3. Can a script change the caller's variables?
> No, unless it is `source`d (run in the same shell). Otherwise return data via output (`$(script)`) or a file.

> [!question]- 4. What do `$#`, `$@`, `$?`, `$$`, and `$0` mean?
> Argument count; all arguments (each separate when quoted); last exit status; the shell's PID; script name.

> [!question]- 5. What's the difference between `${v:-d}`, `${v:=d}`, and `${v:?m}`?
> Use the default; use and assign the default; abort with message `m`. All trigger when `v` is unset or empty.

> [!question]- 6. How do you get the file name and the directory from `/var/log/app.log` without external commands?
> `${p##*/}` → `app.log`; `${p%/*}` → `/var/log`.

> [!question]- 7. Why is `for s in "${servers[@]}"` correct and `for s in ${servers[@]}` wrong?
> The unquoted form re-splits elements that contain spaces; quoting keeps each element as one word.

> [!question]- 8. The total stays `0` after `cmd | while read n; do total=$((total+n)); done`. Why?
> The loop runs in a subshell created by the pipe. Use `done < <(cmd)` or `shopt -s lastpipe`.

> [!question]- 9. Why is `local x=$(cmd)` risky?
> `$?` becomes the result of `local` (always 0), hiding failure of `cmd`. Declare first, assign second.

> [!question]- 10. How do you stop `rm -rf "$DIR"/*` from deleting `/*` when `DIR` is empty?
> `"${DIR:?}"` (abort if empty) and `set -u`.

> [!question]- 11. Why might your variable not reach a command run with `sudo`?
> `sudo` resets the environment (`env_reset`). Pass it as `sudo VAR=x cmd`, or `--preserve-env=VAR` if allowed.

> [!question]- 12. Why don't aliases from `~/.bashrc` work in scripts?
> Scripts are non-interactive and don't read `.bashrc`, and aliases aren't expanded in non-interactive shells by default.

---

## 13. Advanced (Read After You're Comfortable With Sections 1–13)

> [!info] This section is optional for now
> Option parsing, namerefs, indirect expansion, and safer handling of secrets and temp files.

### A1. Parsing options with `getopts`
```bash
#!/usr/bin/env bash
verbose=0; out=/dev/stdout
usage() { echo "Usage: ${0##*/} [-v] [-o file] input..." >&2; exit 2; }
while getopts ':vo:h' opt; do
  case $opt in
    v) verbose=1 ;;
    o) out=$OPTARG ;;
    h) usage ;;
    :) echo "option -$OPTARG needs an argument" >&2; usage ;;
    \?) echo "unknown option -$OPTARG" >&2; usage ;;
  esac
done
shift $(( OPTIND - 1 ))                  # what remains are the non-option arguments
[ "$#" -ge 1 ] || usage
```
`getopts` handles short options only; long options (`--verbose`) need a manual `case`/`shift` loop (or the external `getopt`).

### A2. Namerefs, indirect expansion, and `printf -v`
```bash
declare -n ref=target                     # ref is now an alias for the variable 'target' (Bash 4.3+)
ref="x"; echo "$target"                   # x
var=HOME; echo "${!var}"                  # indirect: value of the variable whose NAME is in $var
printf -v padded '%05d' 42                # assign formatted output to a variable without a subshell
```

### A3. Attributes with `declare`
`declare -r` read-only · `-i` integer · `-l`/`-u` force lower/upper case · `-x` export · `-a`/`-A` arrays · `-n` nameref · `-g` global from inside a function · `declare -f name` shows a function's body.

### A4. Temp files, cleanup, and secrets
```bash
tmp=$(mktemp -d) || exit 1
trap 'rm -rf -- "$tmp"' EXIT              # always cleaned up, even on error or Ctrl+C
umask 077                                 # files created next are private (mode 600/700)
read -rs -p "Token: " token; export token   # exported = visible to children and /proc: prefer passing via stdin or a file
curl -s -H @<(printf 'Authorization: Bearer %s\n' "$token") https://api.example/v1   # keeps the token off the command line
```

### A5. Strict mode and variables
`set -u` (error on unset variable) is the single most useful safety net for variable handling. Combine it with defaults for optional values: `${OPTIONAL:-}`. Details and caveats in [[Debugging]].

### A6. Where Bash keeps its environment
- `BASH_ENV` (a file sourced by **non-interactive** Bash: a way to inject variables; also a way to be attacked, so keep it unset).
- `env -i VAR=x cmd` runs with an **empty environment plus VAR**: the best way to test what a cron job or service will see.
- `systemctl show -p Environment servicename` and `systemd-analyze cat-config` show what a service receives.

---

## Quick Cheat Sheet

| Goal | Syntax |
| :--- | :--- |
| Assign / read | `x=5` · `"$x"` · `"${x}_y"` |
| Constant / unset | `readonly x=5` · `unset x` |
| Export | `export x=5` · `export x` |
| One-command env | `VAR=x cmd` |
| Inspect | `declare -p x` · `env` · `printenv X` · `set` |
| Arguments | `$0 $1 ${10} $# "$@" $?` · `shift` · `set --` |
| Default / required | `${x:-d}` · `${x:=d}` · `${x:?msg}` · `${x:+alt}` |
| Length / slice | `${#x}` · `${x:2:3}` |
| Trim front / end | `${x#pat}` `${x##pat}` · `${x%pat}` `${x%%pat}` |
| Replace | `${x/a/b}` · `${x//a/b}` |
| Case | `${x^^}` · `${x,,}` · `${x^}` |
| Command output | `x=$(cmd)` |
| Exit status | `$?` · `${PIPESTATUS[@]}` |
| Input | `read -r -p "Q: " x` · `read -rs` · `read -ra arr <<< "$s"` |
| Array | `a=(x y); a+=(z)` · `"${a[@]}"` · `${#a[@]}` · `mapfile -t a < file` |
| Assoc. array | `declare -A m=([k]=v)` · `"${!m[@]}"` · `"${m[k]}"` |
| Local in function | `local x` then `x=$(cmd)` |
| Temp file | `tmp=$(mktemp)` + `trap 'rm -f "$tmp"' EXIT` |
| Same shell | `source file` |

---

## Connections
- **Parent:** [[17 - Shell Programming]]
- **Sibling Sub-Nodes:** [[Literals]], [[Loops]], [[Conditionals]], [[Debugging]]
- **Related Spine Notes:** [[03 - Shell and Other Basics]], [[Environment Variables]], [[Super User]], [[Creating New Services]]
