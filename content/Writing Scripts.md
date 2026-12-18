---
title: "Writing Scripts"
parent: "[[17 - Shell Programming]]"
status: sub-node
difficulty: hard
aliases:
  - "Writing Scripts (Production Bash Architecture, Strict Modes, Parameter Expansion, Traps & Debugging)"
tags: [devops, linux, rhcsa, linux-plus, bash, scripting, automation, shell, sysadmin]
category: Linux Roadmap
verified: 2026-12-14
---

# Writing Scripts (Production Bash Architecture, Strict Modes, Parameter Expansion, Traps & Debugging)

**Parent:** [[17 - Shell Programming]]

> [!info] Sub-Node Scope & Certification Focus (RHCSA EX200 + CompTIA Linux+ + Production Automation)
> Quick interactive one-liners are great for exploration, while **production Bash scripts** automate patching, backups, health checks, deployment hooks, and exam tasks reliably without silent failures or destructive side effects. Writing rock-solid scripts means mastering **strict error handling (`set -euo pipefail`)**, **safe quoting**, **parameter expansion & default values**, **exit codes & cleanup `trap` handlers**, **argument parsing (`getopts`)**, and **step-by-step debugging (`bash -n`, `bash -x`)**.
>
> **Novice reading path:** sections 0-5 are everything the exams ask for. Sections 6-12 are what separates a script that works on your laptop from one you can safely leave running on a server at 03:00. Anything harder is in the **Advanced** section at the end.

> [!abstract] What you will be able to do after this note
> - Create a script with the right shebang, permissions and location, and explain why it fails with `Permission denied`, `command not found` or `bad interpreter`
> - Use variables, quoting, `if` / `case` / `for` / `while`, positional parameters and exit codes correctly (the whole RHCSA scripting objective)
> - Use parameter expansion to set defaults, require inputs, and cut up strings without external tools
> - Apply strict mode **and know where it silently does not work**
> - Parse options with `getopts`, clean up with a correct `trap`, and use `mktemp` safely
> - Lint with ShellCheck, trace with `bash -x`, and test with a dry-run switch
> - Run a script safely from cron or a systemd timer, with locking so two copies never run at once

> [!tip] Certification mapping
> | Exam | Where this note applies |
> | :--- | :--- |
> | **RHCSA (EX200)** | *Create simple shell scripts*: conditionally execute code (`if`, `test`, `[ ]`), use loops (`for`) to process files and command-line input, process script inputs (`$1`, `$2`…), process the output and **exit codes** of commands inside a script |
> | **CompTIA Linux+ (XK0-006)** | **4.2** Shell scripting. Topics: shell script elements such as variables, conditionals, loops, comparisons, shell built-ins, redirection, exit codes, plus running scripts from cron/systemd |
> | **LPIC-1 (v5.0)** | **105.2** Customize or write simple scripts. Topics: Shebang, `test`/`[ ]`, loops, `$?`, positional parameters, `read`, `mail` to root |
> | **LFCS** | Not a listed competency in the current curriculum; assumed background for its hands-on tasks |

> [!warning] Exam tip
> RHCSA scripts are **small**: a shebang, `chmod +x`, an `if`/`for`/`case`, `$1`/`$#`, and an exit code. The grader runs your script and compares behaviour, so the **path, the permissions and the exact output text** matter more than elegance. `set -euo pipefail` is optional there and can hurt you: one `grep` that finds nothing returns `1` and ends a `set -e` script early. Learn strict mode for the job; keep exam scripts plain.

---

## 0. Practice Area (5 minutes)

Do every example below in a throwaway folder so a typo cannot hurt anything real. Use a VM or a container, not production.

```bash
mkdir -p ~/lab-scripts && cd ~/lab-scripts
bash --version | head -1                      # which Bash do I have?
mkdir -p "lab dir" && touch "lab dir/report 2026.pdf" "lab dir/notes.txt"   # names WITH spaces, on purpose
```

Install the linter you will use all the time, **ShellCheck**:

```bash
sudo apt install shellcheck                   # Ubuntu
sudo dnf install ShellCheck                   # RHEL family: package comes from EPEL (name capitalised; check: dnf search shellcheck)
pip install --user shellcheck-py              # works on any distro (this is the route I tested)
shellcheck --version
```

> [!note] Bash versions you will meet
> RHEL 8 ships Bash **4.4**, RHEL 9 ships **5.1**; Ubuntu 22.04 ships **5.1**, Ubuntu 24.04 ships **5.2**. Older boxes (RHEL 7 = Bash 4.2) still exist. Features newer than your Bash silently misbehave, so check with `bash --version` when something works on one server and not another. This note marks features that need a newer Bash.

---

## 1. Shebangs, Executable Permissions & `PATH` Resolution

> [!model] Mental model: the first line tells the kernel who reads the rest
> A script is just a text file. When you run it as `./backup.sh`, the kernel looks at the first two bytes; seeing `#!`, it starts the program named on that line and passes it the script's path. Running `bash backup.sh` skips all of that: you picked the interpreter yourself, and the execute bit and shebang are ignored.

```flow
dir: right
title: What happens when you run ./backup.sh
./backup.sh | needs the x bit
-> execve()
kernel reads line 1 | #!/usr/bin/env bash
-> starts the interpreter
env bash ./backup.sh | env finds bash in PATH
->
bash runs the file | top to bottom
```

Every script begins with a **shebang (`#!`)** on line 1, telling the kernel's `execve` loader which interpreter binary executes the file:

```bash
#!/usr/bin/env bash
```
- **`#!/usr/bin/env bash` vs. `#!/bin/bash`:** `#!/usr/bin/env bash` locates `bash` dynamically via `PATH` (helpful across varying Linux/BSD/macOS layouts), whereas `#!/bin/bash` is guaranteed to exist on standard Linux distributions and avoids `env` edge cases inside restricted environments. **Never** write `#!/bin/sh` if you use Bash-specific features like arrays (`arr=(...)`), `[[ ... ]]`, or `local`—on Debian/Ubuntu, `/bin/sh` is linked to **`dash`**, not `bash`!
- **Make the script executable and place it in a clean directory:**
  ```bash
  chmod 0755 /usr/local/bin/healthcheck.sh
  ```

> [!warning] Watch out
> - **You cannot put options in an `env` shebang the way you might expect.** `#!/usr/bin/env bash -eu` fails: `env` looks for a program literally named `bash -eu` (tested: `No such file or directory`). Put `set -eu` inside the script, or use `#!/usr/bin/env -S bash -eu` (GNU `env -S`, tested).
> - **On RHEL `/bin/sh` is Bash in POSIX mode, on Ubuntu it is dash.** A script that says `#!/bin/sh` and uses `[[ ]]` **appears to work on RHEL and breaks on Ubuntu** (tested on dash: `[[: not found`, arrays give `Syntax error: "(" unexpected`).

### Three ways to run a script (they are not the same)

| Command | What happens | Needs `x` bit? | Uses shebang? |
| :--- | :--- | :---: | :---: |
| `./script.sh` | New process, runs under the interpreter named in the shebang | Yes | Yes |
| `bash script.sh` | New process, forced to use `bash` | No | No (ignored) |
| `source script.sh` or `. script.sh` | Runs **inside your current shell**: variables, `cd` and `set` options stay afterwards | No | No |

Why `./`? Your current directory is deliberately **not** in `PATH`, so `script.sh` alone gives `command not found`. Either write `./script.sh`, or put the script in a directory listed in `echo "$PATH"`. For admin scripts the convention is **`/usr/local/bin`** (or `/usr/local/sbin` for root-only tools). Check what the shell will run with `command -v script.sh` (or `type -a`).

### Exit codes when it will not start

```bash
./noexec.sh            # no x bit           -> "Permission denied"      exit 126
./nosuchcmd            # not in PATH        -> "command not found"      exit 127
```

### Problems that look like "the script is broken" but are not

- **Windows line endings (CRLF).** A file saved on Windows has `\r` at the end of every line, so the shebang becomes `bash\r`. Tested symptoms: `/usr/bin/env: 'bash\r': No such file or directory` or `cannot execute: required file not found` (older shells say `bad interpreter`). Fix: `sed -i 's/\r$//' script.sh` (or `dos2unix`). Prevent it in Git with a `.gitattributes` line `*.sh text eol=lf`.
- **`noexec` mounts.** Hardened servers often mount `/tmp`, `/var/tmp` or `/home` with `noexec`, so `chmod +x` is not enough and `./script.sh` says `Permission denied`. `bash script.sh` still works; the real fix is to keep scripts in `/usr/local/bin`. Check with `findmnt -no OPTIONS /tmp`.
- **SELinux (RHEL).** A script in a home directory carries the label `user_home_t`; systemd services are not allowed to execute it, giving `status=203/EXEC` even though `./script.sh` works from your shell. Keep production scripts in `/usr/local/bin` (label `bin_t`), then `restorecon -v /usr/local/bin/script.sh`. *(Not testable in my sandbox; this is the standard RHEL behaviour.)*

---

## 2. Variables, Quoting & Positional Parameters

```bash
name="web01"                  # NO spaces around =
echo "Host: $name"            # expand inside double quotes
echo 'Literal: $name'         # single quotes: nothing expands
today=$(date +%F)             # command substitution (modern form of `backticks`)
count=$(( 3 + 4 ))            # arithmetic
readonly CONF=/etc/app.conf   # constant: later assignment is an error
export APP_ENV=prod           # visible to child processes
```

| Special parameter | Meaning |
| :--- | :--- |
| `$0` | Name used to run the script |
| `$1` … `$9`, `${10}` | Positional arguments (braces needed from 10 up) |
| `$#` | Number of arguments |
| `"$@"` | **All arguments, each kept as one separate word.** Use this by default |
| `"$*"` | All arguments joined into **one** string with the first character of `IFS` between them |
| `$?` | Exit code of the last command |
| `$$` | PID of the script |
| `$!` | PID of the last background job |

### Always Double-Quote Variable Expansions (`"$var"`)
Unquoted variables undergo **word splitting** and **pathname globbing (`*`, `?`, `[...]`)**. Always quote variables unless you explicitly intend word splitting:
```bash
target_dir="/var/log/my app"
mkdir -p -- "$target_dir"
```

Quoting is easiest to learn by breaking it, using the files you created in section 0:

```bash
cd ~/lab-scripts
for f in $(ls "lab dir"); do echo "[$f]"; done   # WRONG: splits "report 2026.pdf" into 3 words
for f in "lab dir"/*;     do echo "[$f]"; done   # RIGHT: glob, quoted directory, one word per file
```

The **`--`** in `mkdir -p -- "$dir"` means "options end here", so a value that starts with `-` cannot be mistaken for an option. Use it with `rm`, `mv`, `cp`, `mkdir` when the value comes from outside.

### Arrays in one minute

```bash
files=("a b.txt" "c.txt")            # two elements (one contains a space)
echo "${#files[@]}"                  # 2 = element count
for f in "${files[@]}"; do echo "[$f]"; done   # quoted [@]: one word per element
files+=("d.txt")                     # append
```

---

## 3. Test Constructs (`[[ ]]` vs. `[ ]`), `case` & Exit Codes

### Prefer `[[ ... ]]` Over Legacy `[ ... ]` (`test`) in Bash
```bash
# String comparisons, regex (=~), and logical operators (&&, ||) are much safer inside [[ ... ]]:
if [[ -z "${ENV_NAME:-}" ]]; then
  echo "ERROR: ENV_NAME must be set" >&2
  exit 1
fi

if [[ "$SERVICE_STATE" == "active" && -r "$CONFIG_FILE" ]]; then
  echo "Service is active and config is readable"
fi

if [[ "$VERSION" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "Valid semver tag: $VERSION"
fi
```
*(Notice: Inside `[[ ... ]]`, a right-hand regex pattern should **not** be quoted if you want regex matching—e.g., `[[ "$s" =~ ^[0-9]+$ ]]`. For anything longer than a one-liner, keep the regex in a variable: `re='^v[0-9]+\.[0-9]+$'; [[ $v =~ $re ]]`, and read the captured groups from `${BASH_REMATCH[1]}`.)*

> [!warning] `[[ ]]` is Bash-only
> In plain `sh` scripts use `[ ... ]` with quoted variables and `&&` *between* brackets (`[ -n "$a" ] && [ -r "$f" ]`), because `-a`/`-o` inside `[ ]` are obsolete and ambiguous.

### Test operators you will use daily

| Test | True when | Test | True when |
| :--- | :--- | :--- | :--- |
| `-e f` | path exists | `-z s` / `-n s` | string is empty / non-empty |
| `-f f` | regular file | `a == b` | strings equal (right side is a **glob** unless quoted) |
| `-d f` | directory | `a =~ re` | regex match |
| `-r` / `-w` / `-x f` | readable / writable / executable | `n -eq` / `-ne` / `-lt` / `-le` / `-gt` / `-ge` | **numeric** comparisons |
| `-s f` | exists and is not empty | `(( n > 5 ))` | arithmetic test (no `$` needed on variables) |

`[[ $a < $b ]]` compares **strings** alphabetically, so `[[ 10 < 9 ]]` is true. For numbers use `-lt` or `(( ))`.

### Branch on a command's exit status directly

```bash
if grep -q '^PermitRootLogin yes' /etc/ssh/sshd_config; then   # -q: no output, only the exit code
  echo "root login is enabled"
fi

case "${1:-}" in
  start|restart) echo "starting" ;;
  stop)          echo "stopping" ;;
  *)             echo "usage: $0 {start|stop|restart}" >&2; exit 2 ;;
esac
```

### Standard Exit Codes (`0` vs. Non-Zero)
- **`0`:** Success.
- **`1`:** General / application error.
- **`2`:** Misuse of shell builtins or invalid CLI arguments (`getopts` / usage error).
- **`126`:** Command found, but not executable (permission denied).
- **`127`:** Command not found in `PATH`.
- **`128 + N`:** Terminated by signal `N` (e.g., **`130`** = `128 + 2` `SIGINT` via `Ctrl+C`; **`137`** = `128 + 9` `SIGKILL` / OOM kill; **`143`** = `128 + 15` `SIGTERM`).

Read them with `echo $?` straight after the command; the next command overwrites it. Your script's exit code is the code of the **last command it ran**, unless you say `exit N`. Cron, systemd, Ansible and CI all decide "did it work?" from this number, so make it honest.

---

## 4. Loops and Reading Input

```bash
for host in web01 web02 db01; do echo "checking $host"; done      # fixed list
for f in /etc/*.conf; do [[ -f $f ]] && echo "$f"; done           # files (glob)
for ((i = 1; i <= 3; i++)); do echo "try $i"; done                # counting

# Read a file line by line. IFS= and -r keep leading spaces and backslashes intact:
while IFS= read -r line; do echo "got: $line"; done < /etc/hostname

# Names that may contain spaces OR newlines: NUL-delimited (tested)
while IFS= read -r -d '' f; do printf '[%s]\n' "$f"; done < <(find . -maxdepth 1 -name '*.txt' -print0)

# Process every argument, then the next
while (( $# )); do echo "arg: $1"; shift; done
```

- **`for f in $(ls)` is always wrong** (it splits on spaces). Use a glob (`for f in *`) or `find -print0`.
- **A pipe into `while` runs the loop in a subshell**, so variables set inside vanish afterwards. Redirect instead (`done < file` or `done < <(command)`); details and `lastpipe` in [[Standard Streams, Pipes & tee]].
- Load a whole file into an array with `mapfile -t lines < file` (Bash 4+).
- `break` leaves the loop, `continue` skips to the next item.

---

## 5. Essential Parameter Expansion Patterns

Bash parameter expansion lets you handle defaults, required variables, and string slicing cleanly without spawning external subshells:

```bash
# 1. Default value if unset or empty (:-):
PORT="${PORT:-8080}"

# 2. Fail loudly with custom message if unset or empty (:?):
DB_HOST="${DB_HOST:?ERROR: DB_HOST environment variable is required}"

# 3. Assign default AND persist into the variable if unset or empty (:=):
: "${LOG_DIR:=/var/log/app}"

# 4. Strip shortest/longest prefix (# / ##) or suffix (% / %%):
archive="orders-api-2026.11.19.tar.zst"
echo "${archive%%.*}"     # orders-api-2026 (LONGEST suffix match for .*, i.e. from the FIRST dot)
echo "${archive%.tar.zst}" # orders-api-2026.11.19 (exact suffix removed)
echo "${archive##*-}"     # 2026.11.19.tar.zst (longest prefix match up to last '-')
```

> [!tip] `%` vs `%%`
> **`%%` is the longest suffix match**; the shortest is the single-`%` form. Tested: `${archive%%.*}` gives `orders-api-2026`, while `${archive%.*}` gives `orders-api-2026.11.19.tar`. Mnemonic: `#` sits on the keyboard to the **left** of `$` (prefix), `%` to the **right** (suffix); doubled means greedy.

### Cheat table (outputs verified)

| Form | Result | Note |
| :--- | :--- | :--- |
| `${v:-def}` | `def` when `v` is unset **or empty** | does not change `v` |
| `${v-def}` | `def` only when `v` is **unset** | empty string is kept |
| `${v:=def}` | same as `:-` but also assigns `v` | does not work on `$1`, `$2`… |
| `${v:?msg}` | prints `msg` and **exits** a non-interactive shell | the "required argument" idiom |
| `${v:+alt}` | `alt` when `v` is set and non-empty, else nothing | e.g. `${verbose:+-v}` |
| `${#v}` | length of the string | `${#arr[@]}` is the array count |
| `${v#pat}` / `${v##pat}` | remove shortest / longest **prefix** | `${path##*/}` = basename |
| `${v%pat}` / `${v%%pat}` | remove shortest / longest **suffix** | `${path%/*}` = dirname |
| `${v/a/b}` / `${v//a/b}` | replace first / all matches | `${s//./_}` |
| `${v:0:5}` / `${v: -3}` | substring / last 3 characters | the **space** before `-3` is required |
| `${v^^}` / `${v,,}` | upper / lower case | Bash 4+ |

Example run: `s="hello.world.txt"` gives `${s/./_}` = `hello_world.txt`, `${s//./_}` = `hello_world_txt`, `${s:0:5}` = `hello`, `${s: -3}` = `txt`.

---

## 6. Production Strict Mode (`set -euo pipefail`) & `IFS`

By default, Bash ignores failed commands inside pipelines, allows unset variables to expand to empty strings (`rm -rf "$APP_DIR/"*` becomes `rm -rf /*` if `APP_DIR` is unset!), and continues running after errors. Start production scripts with strict guardrails:

```bash
#!/usr/bin/env bash
set -euo pipefail
IFS=$'\n\t'
```

| Guardrail | What It Enforces | Real-World Bug It Prevents |
| :--- | :--- | :--- |
| **`set -e` (`errexit`)** | Exits immediately if any simple command returns a non-zero exit code | Prevents continuing a deployment or backup after a prerequisite step (like `mkdir` or `pg_dump`) fails |
| **`set -u` (`nounset`)** | Treats referencing an unset variable as an immediate fatal error | Catches typos in variable names (`$BACKUP_DI` instead of `$BACKUP_DIR`) and prevents catastrophic empty-path deletions |
| **`set -o pipefail`** | Makes a pipeline return non-zero if **any** command in the pipe fails (not just the last command!) | Without `pipefail`, `pg_dump mydb \| gzip > dump.sql.gz` exits `0` even if `pg_dump` crashed halfway through! |
| **`IFS=$'\n\t'`** | Restricts word splitting to newlines and tabs (omitting space `' '`) | Prevents filenames containing spaces (like `report 2026.pdf`) from splitting into separate broken arguments |

> [!warning] Watch out
> - **Inside table cells every `|` must be written `\|`**, or Obsidian splits the row into extra columns.
> - **`IFS=$'\n\t'` is a safety net, not a replacement for quoting.** Side effects (tested): `"$*"` is joined with **newlines** instead of spaces, and `read a b <<< "x y"` no longer splits (`a="x y"`, `b=""`). A logging helper that uses `"$*"` would print each word on its own line, which is why the template below sets `local IFS=' '` inside the logging functions. Many teams leave the `IFS` line out and simply **quote everything**.
> - **`local val=$(cmd)` masks the failure of `cmd` in every Bash version** (tested; see the pitfalls table).

> [!example]- Prove pipefail to yourself
> ```bash
> false | gzip > /dev/null; echo "without pipefail: $?"     # 0  (the failure is hidden)
> set -o pipefail
> false | gzip > /dev/null; echo "with pipefail: $?"        # 1
> ```
> This is the same idea as in [[Standard Streams, Pipes & tee]], where `PIPESTATUS` shows each stage.

### Where `set -e` does NOT save you (all tested on Bash 5.2)

| Situation | What happens | Safe pattern |
| :--- | :--- | :--- |
| `local v=$(false)` (also `export`, `declare`, `readonly`) | Exit status of the **assignment builtin** (0) replaces the failure; script continues | Two lines: `local v` then `v=$(cmd)` |
| `((i++))` when `i` is `0` | The expression's value is 0, so the **exit status is 1** and the script dies | `i=$((i+1))` or `((++i))` |
| `cmd && other` or `cmd \|\| other` | A failing `cmd` on the left of `&&`/`\|\|` is ignored by design | Use `if cmd; then …` or `cmd \|\| die "msg"` |
| `[[ -n "$x" ]] && echo yes` as the **last line of a function** | Returns 1 when the test is false, so the function "fails" and `set -e` ends the script | Write a real `if`, or end the function with `return 0` |
| Function called inside `if f; then` or `f \|\| …` | `set -e` is **disabled inside the whole function** (tested: it printed "f continued") | Do not rely on `-e` inside functions used as conditions; check explicitly |
| `x=$(false; echo hi)` | The failure **inside** the command substitution is ignored; `x=hi` | `shopt -s inherit_errexit` (Bash 4.4+) |
| A file you `source`, or a function/subshell, run inside `if` or `\|\|` | Errexit is off for everything in that context | Keep a script as its own process, and check results explicitly |
| `set -e` inside a file that other shells **source** (for example `/etc/profile.d/x.sh`) | Turns errexit on in the **caller's** shell: your next typo in the terminal closes it | Never put `set -e` in sourced files |

> [!note] A script run as its own process keeps its own `-e`
> I checked: `bash script.sh || echo handler` still stops the script at its first failing command, because the script is a separate process. The "ignored in `||` context" rule applies to code that runs **inside the same shell** (functions, subshells, sourced files).

Because the rules above are subtle, many experienced admins treat `set -e` as a **backstop** and add explicit checks on the commands that matter: `cd "$dir" || exit 1`, `cp a b || die "copy failed"`.

---

## 7. Functions, Local Variables & `main`

```bash
greet() {
  local name=${1:-world}        # local = invisible outside the function
  echo "hello, $name"
}
greet "Alice"
result=$(greet)                 # capture what a function PRINTS
```

- **`return N`** (0-255) leaves a function with a status; **`exit N`** ends the whole script. Functions pass *data* back by printing it (`$(func)`), not through `return`.
- Define functions **before** the line that calls them. A common layout is: settings, helper functions, `main()`, then the single line `main "$@"` at the bottom.
- Always mark function variables **`local`**, or they leak into the global scope and cause hard-to-find bugs.
- Send diagnostics to **stderr** (`>&2`), results to stdout; that way `result=$(./script.sh)` captures only the data.

---

## 8. Arguments: Positional Parameters & `getopts`

Plain positional arguments are enough for small scripts, and for RHCSA:

```bash
#!/usr/bin/env bash
if [[ $# -ne 2 ]]; then
  echo "Usage: $0 <source> <dest>" >&2
  exit 2
fi
src=$1; dest=$2
```

For real options use **`getopts`**. Explanations follow the script; every case was tested:

```bash
usage() { echo "Usage: ${0##*/} [-e env] [-d] [-h] file..." >&2; }

env_name=staging dry_run=0
while getopts ':e:dh' opt; do          # leading ':' = silent mode: YOU print the errors
  case $opt in
    e) env_name=$OPTARG ;;             # "e:" = option -e takes a value
    d) dry_run=1 ;;                    # "d"  = plain switch
    h) usage; exit 0 ;;                # asking for help is not an error
    :) echo "option -$OPTARG needs an argument" >&2; usage; exit 2 ;;
    *) echo "unknown option -$OPTARG" >&2; usage; exit 2 ;;
  esac
done
shift $((OPTIND - 1))                  # what is left in "$@" are the operands (files...)
```

| Call | Result (tested) |
| :--- | :--- |
| `-e prod -d file1 file2` | `env=prod dry=1`, operands `file1 file2` |
| `-e` | `option -e needs an argument`, exit 2 |
| `-x` | `unknown option -x`, exit 2 |
| `file1 -d` | `getopts` **stops at the first non-option**: `-d` is *not* parsed and lands in the operands |
| `-e -d` | `-d` is swallowed as the **value** of `-e` (`env=-d`): validate values |

> [!note] Option parsing details
> - **`-h` should exit 0.** Help requested by the user is success; only genuine misuse is `2`.
> - A switch such as `-d` (dry run) takes no value, so write it as `[-d]` in the usage text, not `[-d dry-run]`.
> - Keep "missing value" (`:`) and "unknown option" (`*`) as separate `case` branches, so the user learns which mistake they made.
> - `getopts` handles only **short** options (`-e`). For `--env=prod` style, loop over `"$@"` with `case`, or use GNU `getopt` (see Advanced).

---

> [!lab] Lab `getopts-backup`: A backup script with options
> Write `/usr/local/bin/backup-dir -s SOURCE -d DEST [-n]` with `getopts`. It creates `DEST/<source name>-YYYY-MM-DD.tar.gz` holding the source directory, and `-n` only says what it would do. Missing options or an unknown one print usage on stderr and exit 2; a source that is not a directory exits 1.
>
> ```bash
> lab setup getopts-backup
> lab shell
> lab check getopts-backup
> ```
>
> - [ ] Lab `getopts-backup` passed

## 9. Cleanup with `trap` & Temporary Files

A `trap` runs a command when the script receives a signal or exits. The usual job is deleting temporary files, even when the script fails.

| Trap name | Fires when | Notes |
| :--- | :--- | :--- |
| `EXIT` | The script ends for **any** reason (normal end, `exit`, error under `set -e`) | Put cleanup here, once |
| `INT` | `Ctrl+C` | Exit status should be 130 |
| `TERM` | `kill PID`, `systemctl stop`, shutdown | Exit status should be 143 |
| `ERR` | A command fails (same cases as `set -e`) | Needs `set -E` to also fire inside functions |
| `KILL` (`kill -9`) | **Cannot be trapped** | Nothing runs; see "Locks" in section 12 |

The common pattern, shown first so you can recognise it in older scripts:

```bash
cleanup() {
  local exit_code=$?
  if [[ -n "$TMP_DIR" && -d "$TMP_DIR" ]]; then
    rm -rf -- "$TMP_DIR"
  fi
  exit "$exit_code"
}
# Run cleanup on normal exit, script error, Ctrl+C (INT), or SIGTERM:
trap cleanup EXIT INT TERM
```

> [!warning] Two traps in the usual `trap` pattern (tested)
> 1. **Cleanup runs twice.** On `Ctrl+C` or `SIGTERM`, the signal handler calls `exit`, which fires the `EXIT` trap again (output: `cleanup #1` then `cleanup #2`). Harmless only when cleanup is idempotent.
> 2. **The exit code can be wrong.** Inside the signal trap `$?` is simply the status of the last command. When the signal arrives *between* builtins (I tested `while :; do :; done` + `kill -TERM`), `$?` is `0`, so **the script exits 0 after being killed**; systemd or CI records a success.
>
> **Fix:** trap `EXIT` only for cleanup, and give each signal its own explicit exit code. Tested pattern (exit 130 on INT, 143 on TERM, temp dir removed in both cases):
> ```bash
> TMP_DIR=$(mktemp -d)
> cleanup() {
>   local rc=$?
>   trap - EXIT                       # make sure it runs only once
>   rm -rf -- "$TMP_DIR"
>   exit "$rc"
> }
> trap cleanup EXIT
> trap 'exit 130' INT
> trap 'exit 143' TERM
> ```

Rules of thumb:
- Create temp files with **`mktemp`** / **`mktemp -d`**, never a guessable name like `/tmp/myscript.tmp`: another user could pre-create it as a symlink and make your root script overwrite `/etc/shadow`. `mktemp -d` creates the directory with mode `700` (tested).
- Bash waits for the foreground command to finish before running a trap, so a long `sleep` or `tar` delays it. `Ctrl+C` in a terminal signals the child too, so this is rarely visible interactively.
- To see **where** a failure happened, add an `ERR` trap (tested):
  ```bash
  set -Eeuo pipefail
  trap 'echo "ERR at line $LINENO: $BASH_COMMAND" >&2' ERR
  ```
  Output for a failing `false` inside a function: `ERR at line 4: false`.

---

## 10. Output, Logging & Exit Status for Automation

- Use **`printf`** instead of `echo` for anything with variables or escapes: `echo` behaves differently between shells (`-e`, `-n`), `printf` does not.
- **Errors to stderr**, data to stdout, and give a **meaningful exit code**. Automation only reads the number.
- Log with a UTC timestamp so logs from different servers line up:
  ```bash
  log() { local IFS=' '; printf '%s [%s] %s\n' "$(date -u +%FT%TZ)" "${0##*/}" "$*"; }
  ```
- Under **systemd**, anything your script writes to stdout/stderr is already captured by the journal: `journalctl -u backup-dir.service`. No log file code is needed. Outside systemd (cron, manual runs) send important events to syslog/journald with `logger -t backup -p user.err "message"`; see [[System Logging|System Logging (rsyslog & journald)]].

---

## 11. Debugging & Testing Bash Scripts Safely

```bash
# 1. Syntax check ONLY (parses script without executing a single line!):
bash -n ./deploy.sh

# 2. Execution trace (-x): Prints each command after variable expansion before running it!
#    Tip: Prefixing PS4 with line numbers & timestamps makes long traces much easier to read:
PS4='+ [${EPOCHREALTIME}] line ${LINENO}: ' bash -x ./deploy.sh -e staging

# 3. Enable trace inside ONLY a specific block of a running script:
set -x
systemctl status nginx
set +x
```

> [!warning] Watch out
> - **`PS4=… bash -x script` on the command line may be ignored.** On Bash 5.2 (Ubuntu 24.04) the timestamp prefix was ignored both with the variable in front of the command and exported. **Setting `PS4` inside the script, before `set -x`, worked** (`+ [1796316334.636713] ps4b.sh:4: x=1`). Do that.
> - **`EPOCHREALTIME` needs Bash 5.0+.** It does not exist on RHEL 8 (Bash 4.4); there use `$(date +%s.%N)` or omit it.
> - **`bash -n` only finds syntax errors.** It reports `unexpected end of file` for an unclosed `if` but says nothing about a misspelt command: `nosuchcmd_xyz` passes `bash -n` with exit 0 (tested).
> - **`set -x` prints secrets.** A variable such as `TOKEN=s3cret` or a header `Authorization: s3cret` appears in clear text in the trace (tested). Wrap secret-handling lines in `set +x … set -x`, and never leave traces in shared CI logs.

```bash
# Trace with file name + line number, set inside the script:
PS4='+ ${BASH_SOURCE##*/}:${LINENO}: '
set -x

# Send the trace to its own file so it does not mix with normal output (tested):
exec 5>trace.log
BASH_XTRACEFD=5
set -x
```

### ShellCheck: your best teacher

`shellcheck script.sh` finds mistakes before they run. I ran it on a deliberately bad script:

```bash
dir=$1
cd $dir
rm -rf $dir/*
for f in $(ls *.log); do echo $f; done
[ $x == 1 ] && echo y
```

| ShellCheck code | Meaning |
| :--- | :--- |
| `SC2086` | Quote the variable to stop word splitting and globbing |
| `SC2164` | `cd` can fail; write `cd "$dir" \|\| exit` |
| `SC2115` | Use `"${dir:?}/"*` so an empty `dir` can never expand to `/*` |
| `SC2045` | Do not loop over `ls` output; use a glob |
| `SC2154` | Variable referenced but never assigned |

It even flagged the exact `rm -rf "$VAR/"*` danger described in section 6. Run it in your editor or on every commit. Click-through explanations live at `shellcheck.net/wiki/SCxxxx`.

### Test before you trust: the dry-run habit

```bash
run() {                                   # use for every command that changes something
  if (( dry_run )); then
    printf 'DRY-RUN:'; printf ' %q' "$@"; printf '\n'
  else
    "$@"
  fi
}
run rm -rf -- "$old_dir"
run systemctl restart nginx
```

Test destructive scripts in a VM, a container, or a scratch directory first, and always with `-n` before the first real run.

---

## 12. Running Scripts in Production

### A complete, tested template

This script passed `shellcheck` with no findings. I ran it for: a normal backup, a dry run, missing and unknown options, `-h`, a bad source directory, a second instance while the first held the lock, and `SIGTERM` during a 200 MB backup (exit 143, no leftover temp directory). It gathers every habit from this note.

```bash
#!/usr/bin/env bash
# backup-dir.sh - archive a directory into a dated .tar.gz (production template)
set -Eeuo pipefail
shopt -s inherit_errexit 2>/dev/null || true     # Bash 4.4+: command substitutions honour set -e

readonly PROG=${0##*/}
readonly LOCK_FILE="/var/lock/${PROG}.lock"
TMP_DIR=""
dry_run=0

log() { local IFS=' '; printf '%s [%s] %s\n' "$(date -u +%FT%TZ)" "$PROG" "$*"; }
err() { local IFS=' '; printf '%s [%s] ERROR: %s\n' "$(date -u +%FT%TZ)" "$PROG" "$*" >&2; }
die() { err "$*"; exit 1; }

usage() {
  cat <<EOT
Usage: $PROG [-n] [-v] -s SOURCE_DIR -d DEST_DIR
  -s DIR   directory to back up (required)
  -d DIR   directory that will hold the archive (required)
  -n       dry run: report what would happen, change nothing
  -v       verbose: trace every command (set -x)
  -h       show this help
EOT
}

cleanup() {
  local rc=$?
  trap - EXIT                       # run only once
  if [[ -n $TMP_DIR && -d $TMP_DIR ]]; then
    rm -rf -- "$TMP_DIR"
  fi
  exit "$rc"
}
trap cleanup EXIT
trap 'exit 130' INT                 # 128 + SIGINT(2)
trap 'exit 143' TERM                # 128 + SIGTERM(15)
trap 'err "line $LINENO: $BASH_COMMAND"' ERR

src="" dest=""
while getopts ':s:d:nvh' opt; do
  case $opt in
    s) src=$OPTARG ;;
    d) dest=$OPTARG ;;
    n) dry_run=1 ;;
    v) set -x ;;
    h) usage; exit 0 ;;
    :) err "option -$OPTARG needs an argument"; usage >&2; exit 2 ;;
    *) err "unknown option -$OPTARG"; usage >&2; exit 2 ;;
  esac
done
shift $((OPTIND - 1))

[[ -n $src && -n $dest ]]       || { err "-s and -d are required"; usage >&2; exit 2; }
[[ -d $src ]]                   || die "source '$src' is not a directory"
[[ -d $dest && -w $dest ]]      || die "destination '$dest' is not a writable directory"

exec 9>"$LOCK_FILE"
flock -n 9 || die "another instance is already running"

main() {
  local stamp archive
  stamp=$(date -u +%Y%m%d-%H%M%SZ)
  archive="$dest/$(basename -- "$src")-$stamp.tar.gz"

  if (( dry_run )); then
    log "DRY-RUN: would write $archive"
    return 0
  fi

  TMP_DIR=$(mktemp -d "$dest/.${PROG}.XXXXXX")        # same filesystem => mv is atomic
  tar -czf "$TMP_DIR/part.tar.gz" -C "$src" .
  mv -- "$TMP_DIR/part.tar.gz" "$archive"
  log "wrote $archive ($(du -h "$archive" | cut -f1))"
}

main "$@"
```

Why it is built this way:
- **Validate inputs first**, fail with a clear message and the right exit code (`2` misuse, `1` runtime error).
- **Write to a temp file, then `mv`** into place. A rename on the same filesystem is atomic, so a reader (or a crash) never sees a half-written archive.
- **`flock` on a file descriptor** prevents two copies running at once. The lock belongs to the process, so the kernel releases it even after `kill -9`; there is no stale lock file to clean up (tested: the second copy printed `another instance is already running`, exit 1).
- **`/var/lock`** (a link to `/run/lock`) is usually writable only by root, though permissions differ between distros (check with `ls -ld /var/lock`). For a non-root script keep the lock in a directory the service user owns, such as `"${XDG_RUNTIME_DIR:-$HOME}"` or a `RuntimeDirectory=` in the unit.

### Run it on a schedule

A **systemd timer** is the modern choice (journal logging, `Persistent=true` catches up after downtime, no mail surprises). `systemd-analyze verify` accepted both files below (tested):

```ini
# /etc/systemd/system/backup-dir.service
[Unit]
Description=Back up /srv/app to /var/backups/app

[Service]
Type=oneshot
ExecStart=/usr/local/bin/backup-dir.sh -s /srv/app -d /var/backups/app
User=root
Nice=10
```

```ini
# /etc/systemd/system/backup-dir.timer
[Unit]
Description=Nightly app backup

[Timer]
OnCalendar=*-*-* 02:30:00
Persistent=true
RandomizedDelaySec=5min

[Install]
WantedBy=timers.target
```

```bash
sudo install -m 0755 -o root -g root backup-dir.sh /usr/local/bin/backup-dir.sh
sudo systemctl daemon-reload && sudo systemctl enable --now backup-dir.timer
systemctl list-timers backup-dir.timer
sudo systemctl start backup-dir.service && journalctl -u backup-dir.service -n 20   # test it right now
```

`cron` still runs most legacy servers; see [[Cron Jobs]]. Remember its environment is tiny (`PATH=/usr/bin:/bin`, no aliases, your profile is **not** read), so use **absolute paths** and set `PATH` yourself at the top of the script.

---

## RHEL vs Ubuntu Quick Reference

| Topic | RHEL / Rocky / Alma | Ubuntu / Debian |
| :--- | :--- | :--- |
| `/bin/sh` is | Bash (POSIX mode) | **dash**: no `[[ ]]`, arrays, `pipefail` (use `#!/usr/bin/env bash`) |
| Default Bash | 4.4 (RHEL 8), 5.1 (RHEL 9) | 5.1 (22.04), 5.2 (24.04) |
| Install ShellCheck | EPEL: `dnf install ShellCheck` | `apt install shellcheck` |
| Mandatory access control | **SELinux**: script label matters for services (`restorecon`, `bin_t`) | AppArmor: rarely blocks admin scripts |
| `flock`, `mktemp`, `logger` | `util-linux`, `coreutils`, `util-linux` (preinstalled) | Same packages, preinstalled |
| Cron output | Mailed to the user if a local MTA exists (often silently discarded) | Same, but mail is often not installed at all |
| Temp-file cleanup | `systemd-tmpfiles` removes old files in `/tmp`, `/var/tmp` (ages differ by distro) | Same mechanism; `/tmp` also cleared at boot on many releases |
| Typical script home | `/usr/local/bin`, `/usr/local/sbin` | Same |
| Language/locale in minimal images | Usually `en_US.UTF-8` | Cloud images often `C.UTF-8`; set `LC_ALL=C` when parsing text |

---

## What You Will Stumble Upon at Work

1. **"It works in my terminal but not in cron."** Different `PATH`, no aliases, no profile, different working directory, different locale. Use absolute paths, `cd` explicitly, set `PATH`.
2. **`bad interpreter` / `required file not found`.** CRLF line endings from a Windows editor: `sed -i 's/\r$//'`.
3. **`status=203/EXEC` from systemd.** Script not executable, on a `noexec` mount, or (RHEL) wrong SELinux label. Move it to `/usr/local/bin`.
4. **A script that "works" on RHEL fails on Ubuntu.** `#!/bin/sh` plus Bash-isms. Use `#!/usr/bin/env bash`.
5. **`set -e` plus `grep` or `diff`.** They return `1` for "nothing found", which is not an error. Use `grep ... || true` or test in an `if`.
6. **`((i++))` kills the script at the first iteration** under `set -e`.
7. **`local x=$(cmd)` hides the failure of `cmd`.**
8. **`cd "$dir"` fails and the script carries on in the wrong place**, then runs `rm -rf *`. Always `cd "$dir" || exit 1`.
9. **Variables vanish after a `while` loop** fed by a pipe. The loop was a subshell.
10. **Unquoted variables and filenames with spaces**: the classic cause of "deleted the wrong thing".
11. **Two cron runs overlap** because the first took longer than the interval. Use `flock`.
12. **`sudo echo x > /root/file` fails** because the redirection is done by *your* shell, not by `sudo`. Use `echo x | sudo tee /root/file`.
13. **Editing a script while it is running.** Bash reads the file as it goes. I overwrote a running script in place and it executed **my new text mid-run** (`XXXX NEW CODE`). Replace scripts by writing a new file and `mv` it over the old one.
14. **Secrets on the command line** (`mysql -pSECRET`) are visible to every user in `ps`. Read secrets from a `0600` file or environment file instead.
15. **Time zones and DST.** A `02:30` job may skip or run twice on the DST change day. Keep servers and logs in UTC.
16. **A script that was fine becomes dangerous when `$VAR` is empty.** `rm -rf "$DIR/"*` with `DIR` unset expands to `/*` (I confirmed the glob lists `/bin /boot /etc …`). Use `"${DIR:?}/"*`.

---

## Legacy vs Modern

| Legacy habit you will see | Modern replacement |
| :--- | :--- |
| `` `command` `` (backticks) | `$(command)` (nests cleanly) |
| `[ $a = $b ]` | `[[ $a == "$b" ]]` in Bash, or `[ "$a" = "$b" ]` in `sh` |
| `expr 1 + 2`, `let` | `$(( 1 + 2 ))`, `(( ))` |
| `echo -e "a\tb"` | `printf 'a\tb\n'` |
| `for f in $(ls)` / `ls \| while` | Globs or `find -print0` |
| `which prog` | `command -v prog` |
| `egrep`, `fgrep` | `grep -E`, `grep -F` |
| `/tmp/script.$$` | `mktemp` / `mktemp -d` |
| "lock file exists?" test | `flock` |
| `function name { }` | `name() { }` (portable) |
| `read x` | `read -r x` |
| `set -e` alone | `set -Eeuo pipefail` + explicit checks + an `ERR`/`EXIT` trap |
| SysV init scripts (`/etc/init.d`, RHEL 6 `functions`) | systemd units |
| `cron` + `>> logfile 2>&1` | systemd timer + the journal (cron is still everywhere) |
| `nohup script &` | `systemd-run` or a real unit |

---

> [!failure] Common beginner mistakes
> - Spaces around `=` in assignments (`name = "x"` runs a command called `name`)
> - Forgetting quotes: `rm -rf $dir/*`
> - Using `[ ]` with an unquoted empty variable: `[ $x = y ]` becomes a syntax error
> - Comparing numbers with `<` / `>` inside `[[ ]]` (string comparison)
> - Forgetting `chmod +x`, or running `script.sh` instead of `./script.sh`
> - `#!/bin/sh` plus arrays or `[[ ]]`
> - Reading `$?` after another command already overwrote it
> - Writing results to stderr and errors to stdout (or the reverse)
> - Hard-coding `/tmp/file` instead of `mktemp`
> - No `-n` dry-run on a script that deletes things
> - Putting secrets in the script or on the command line
> - Pasting `set -x` traces into tickets with passwords in them

---

## Hands-On Certification Checklist
- [ ] Write a script starting with `set -euo pipefail`, parse `-n` (dry-run) and `-s <source>` / `-d <dest>` flags with `getopts`, and use a `trap ... EXIT` handler to remove a `mktemp -d` directory even when a command fails or you press `Ctrl+C`
- [ ] Practice default (`:-`), required (`:?`), and prefix/suffix (`#`, `##`, `%`, `%%`) parameter expansions on `orders-api-2026.11.19.tar.zst` and explain why `%%.*` and `%.*` differ
- [ ] Validate a script with `bash -n script.sh`, lint it with `shellcheck`, and trace execution by setting `PS4='+ ${BASH_SOURCE##*/}:${LINENO}: '` **inside** the script before `set -x`
- [ ] Reproduce three `set -e` traps from the table in section 6 (`local v=$(false)`, `((i++))`, function inside `if`) and fix each one
- [ ] (RHCSA style) Write `/usr/local/bin/chk.sh` that takes a username as `$1`, prints an error and exits `2` if `$#` is not 1, and otherwise prints whether the account exists using `id "$1" &>/dev/null` and an exit code
- [ ] (RHCSA style) Write a `for` loop that reads usernames from a file and prints which ones are missing
- [ ] Run your script twice at the same time and confirm `flock` stops the second copy
- [ ] Run a script from a systemd oneshot unit and read its output with `journalctl -u`
- [ ] Break a script with a CRLF line ending, read the error, and repair it with `sed`

---

## Self-Check Questions

> [!question]- Why does `#!/bin/sh` plus `[[ -n $x ]]` work on RHEL but fail on Ubuntu?
> On RHEL `/bin/sh` is Bash running in POSIX mode, which still accepts `[[ ]]`. On Ubuntu it is **dash**, which has no `[[ ]]`, arrays or `pipefail`. Use `#!/usr/bin/env bash` when the script uses Bash features.

> [!question]- What is the difference between `./script.sh`, `bash script.sh` and `source script.sh`?
> `./script.sh` needs the execute bit and uses the shebang; `bash script.sh` forces Bash and needs no execute bit; `source` runs the commands in your **current shell**, so variables, `cd` and `set` options persist.

> [!question]- What does `echo $?` print after `nosuchcmd`, and after running a file without the execute bit?
> `127` (command not found) and `126` (found but not executable).

> [!question]- What do `${v:-x}`, `${v-x}` and `${v:?msg}` do when `v` is empty?
> `${v:-x}` gives `x`; `${v-x}` gives an empty string (it is set, just empty); `${v:?msg}` prints `msg` and exits a non-interactive shell.

> [!question]- Which is longer: `${f%.*}` or `${f%%.*}` on `a.b.c`?
> `${f%.*}` removes the shortest `.c` and leaves `a.b`; `${f%%.*}` removes the longest `.b.c` and leaves `a`.

> [!question]- Why can `local v=$(cmd)` hide a failure under `set -e`?
> The exit status of the line is that of the `local` builtin (0), not of `cmd`. Declare first, assign on the next line.

> [!question]- Why does `((i++))` stop a `set -e` script when `i` is 0?
> The expression evaluates to the old value `0`, and an arithmetic command returns status 1 when its value is 0. Use `i=$((i+1))`.

> [!question]- What is wrong with `trap cleanup EXIT INT TERM`, and what is the better pattern?
> Cleanup runs twice (signal, then exit), and `$?` inside a signal handler can be `0`, so the script may exit 0 after being killed. Trap `EXIT` for cleanup (with `trap - EXIT` inside it), and add `trap 'exit 130' INT` and `trap 'exit 143' TERM`.

> [!question]- Why does `getopts` ignore `-d` in `./s.sh file1 -d`?
> It stops at the first non-option argument. Options must come before operands.

> [!question]- Does `bash -n` find a misspelt command?
> No. It checks syntax only. Use `shellcheck` and real test runs (`-n` dry run, `bash -x`).

> [!question]- How do you stop a cron job from overlapping with its previous run?
> Hold an exclusive non-blocking lock: `exec 9>/var/lock/job.lock; flock -n 9 || exit 1`. The kernel releases it when the process dies, even on `kill -9`.

> [!question]- Why does `sudo echo hi > /root/f` fail?
> The shell that opens `/root/f` is yours, not root's. Use `echo hi | sudo tee /root/f`.

---

## Advanced

### A1. Why experienced admins distrust `set -e`
The rules in section 6 depend on context, and they have changed between Bash versions. Treat `-e` as a net, not as your error handling. Reliable scripts also use **explicit checks** (`cmd || die "…"`), an `ERR` trap for diagnostics, and tests that run every failure path. Add `shopt -s inherit_errexit` (Bash 4.4+) so command substitutions behave like the rest of the script. Two more options worth knowing: `shopt -s nullglob` (an unmatched glob expands to nothing instead of the literal `*.log`, tested) and `set -o noclobber`.

### A2. Atomic and idempotent scripts
A script that can be run twice with the same result is far safer to schedule.
- **Write to a temp file in the same directory, then `mv`.** A rename is atomic on one filesystem; readers never see half a file.
- **Check before you change**: `id "$user" &>/dev/null || useradd "$user"`, `mkdir -p`, `ln -sfn`, `grep -qxF "$line" file || echo "$line" >> file`.
- Locking variants: `flock -w 30 9` waits up to 30 s; `flock -n file -c 'command'` wraps a single command without touching your script.
- For fleet-wide idempotency, stop scripting and use **Ansible** (it exists to do exactly this).

### A3. Building commands safely with arrays
Never build a command in a string and run it with `eval`. Use an array (tested: spaces survive):

```bash
files=("a b.txt" "c.txt")
cmd=(tar -czf "$out" "${files[@]}")
"${cmd[@]}"                          # runs tar with exactly the right words
```

Associative arrays (Bash 4+) store key/value pairs: `declare -A port=([ssh]=22 [http]=80); echo "${port[ssh]}"`. RHEL 7's Bash 4.2 treats an empty `"${arr[@]}"` as unbound under `set -u`; Bash 4.4+ does not.

### A4. Stack traces with `ERR` and `caller`
```bash
set -Eeuo pipefail
trap 'echo "failed: ${BASH_SOURCE[0]}:$LINENO in ${FUNCNAME[0]:-main}: $BASH_COMMAND" >&2' ERR
```
`FUNCNAME` and `BASH_LINENO` hold the whole call stack for deeper reports.

### A5. Library files and a "source guard"
Make a script both runnable and importable (for tests) with a guard; I verified both uses:

```bash
add() { echo $(( $1 + $2 )); }
main() { add "$@"; }
[[ ${BASH_SOURCE[0]} == "$0" ]] && main "$@"     # run only when executed, not when sourced
```
`bash lib.sh 2 3` prints `5`; `. ./lib.sh` loads the functions without running anything. Never put `set -e` in a file meant to be sourced into someone else's shell (section 6).

### A6. Unit tests with Bats
**bats-core** runs shell tests (`@test "dry run writes nothing" { run ./backup-dir.sh -n …; [ "$status" -eq 0 ]; }`). Packages exist as `bats` on Ubuntu and in EPEL for RHEL. *(Not run in my sandbox.)* Pair it with ShellCheck in CI.

### A7. Secure-scripting checklist
- Set `PATH` explicitly at the top of root scripts (`PATH=/usr/sbin:/usr/bin:/sbin:/bin`) so a writable directory in the caller's `PATH` cannot hijack `tar` or `rm`.
- Set `umask 077` before creating files that hold secrets; `install -m 0600` for configs.
- Never `eval` untrusted input; never `curl … | sudo bash` without reading the script first.
- Pass secrets via a `0600` file, `systemd` `LoadCredential=` or `EnvironmentFile=`, never as arguments.
- Run with the least privilege that works (`User=` in the unit, `sudo -u`); allow specific commands via `visudo`, not whole shells.
- Validate every input (`[[ $id =~ ^[0-9]+$ ]]`), and use `--` before user-supplied file names.

### A8. Portability (POSIX `sh`)
Containers (Alpine, Debian-slim) and `/bin/sh` on Ubuntu are **dash/BusyBox**: no `[[ ]]`, no arrays, no `local` outside functions, no `pipefail`, no `${v^^}`. If a script must run there, write POSIX `sh`, test it with `dash script.sh`, and lint with `shellcheck -s sh` (and `checkbashisms` from `devscripts` on Debian-family systems).

### A9. When to stop writing Bash
Switch to Python (or another language) when the script passes ~200 lines, needs real data structures, parses JSON/YAML/HTTP, needs unit tests, or the quoting rules start to dominate your day. Bash is excellent glue for commands and files; it is a poor general-purpose language. See [[17 - Shell Programming]] for the interactive side of the shell.

---

## Quick Cheat Sheet

```bash
# shebang on line 1, nothing after it (a trailing comment becomes part of the interpreter name):
#!/usr/bin/env bash
set -Eeuo pipefail                       # strict mode (plus explicit checks!)
shopt -s inherit_errexit 2>/dev/null || true
"$var"   "$@"   "${arr[@]}"              # always quote
[[ -f $f && -r $f ]]    (( n > 5 ))      # tests: files/strings   numbers
${v:-def}  ${v:?msg}  ${v%%.*}  ${v##*/} # defaults, required, cut
x=$(cmd)   local v; v=$(cmd)             # capture; never `local v=$(cmd)`
while getopts ':e:dh' o; do case $o in … esac; done; shift $((OPTIND-1))
tmp=$(mktemp -d); trap cleanup EXIT; trap 'exit 130' INT; trap 'exit 143' TERM
exec 9>/var/lock/x.lock; flock -n 9 || exit 1       # single instance
bash -n s.sh     shellcheck s.sh     bash -x s.sh   # check, lint, trace
set -x … set +x                          # trace one block (watch for secrets)
exit 0 ok · 1 error · 2 usage · 126 not exec · 127 not found · 130 INT · 143 TERM
```

---

## Connections
- **Parent:** [[17 - Shell Programming]]
- **Sibling Sub-Node:** [[Cron Jobs]]
- **Related Spine Notes:** [[17 - Shell Programming]], [[Standard Streams, Pipes & tee]], [[05 - Text Processing]], [[09 - Service Management (systemd)]]
