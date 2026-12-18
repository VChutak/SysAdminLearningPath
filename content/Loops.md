---
title: "Loops"
parent: "[[17 - Shell Programming]]"
status: sub-node
difficulty: medium
tags: [devops, linux, bash, scripting, shell, loops, automation, sysadmin]
category: Linux Roadmap
verified: 2026-12-17
---

# Loops

**Parent:** [[17 - Shell Programming]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> Loops are how a script does the same job for many things: every file in a directory, every host in a list, every line of a CSV of new users, or "try again until the service is up". They are the backbone of sysadmin automation. They are also where **quoting mistakes become expensive**, because a bad loop multiplies a bug across hundreds of files or servers. The rule of this note: **loop over arrays, globs, and `read -r` lines, never over the output of `ls` or an unquoted `$(cat file)`**, and when the job is big, let a purpose-built tool (`find`, `xargs`, `awk`, **Ansible**) do the looping.

> [!abstract] What you will be able to do after this note
> - Write `for`, C-style `for ((;;))`, `while`, and `until` loops, with `break` and `continue`
> - Loop over **files, arguments, arrays, ranges, and command output** the safe way
> - **Read a file line by line** (and know the pitfalls: last line, `ssh` eating stdin, pipe subshells)
> - Build **retry and wait-until** loops with timeouts
> - Run work **in parallel** with `&`/`wait` and `xargs -P`
> - Recognize when to replace a loop with `find -exec`, `xargs`, or `awk`
> - Avoid the classics: `for f in $(ls)`, unmatched globs, `{1..$n}`, infinite loops

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | **Use looping constructs (`for`, etc.) to process file and command-line input**: explicit objective |
> | **CompTIA Linux+ (XK0-006)** | **1.5** Shell operations; **4.2** Shell scripting. Topics: Shell script elements: loops (`while`, `for`), comparisons, conditionals |
> | **LPIC-1 (v5.0)** | **105.2** Customize or write simple scripts. Topics: `for`, `while`, `seq`, tests and return values, chained commands |
> | **LFCS** | Not a listed competency in the current curriculum; assumed background for its hands-on tasks |

> [!warning] Exam tip
> The classic RHCSA-style loop: *"for each user in this list create the account; for each file in a directory do X"*. Write it with `for u in alice bob carol; do …; done`, use `"$1"`/`"$@"` for inputs, **quote variables**, and test with `echo` in front of destructive commands first (`echo useradd "$u"`), then remove the `echo`.

---

## 0. Set Up a Practice Area

```bash
mkdir -p ~/lab-loops/data && cd ~/lab-loops
touch data/{a,b,c}.log data/"my file.log" data/notes.txt
printf 'alice\nbob\ncarol' > users.txt           # NOTE: no trailing newline on purpose (Section 4)
printf '%s\n' web01 web02 db01 > hosts.txt
printf 'dave,Dave Jones,sales\nerin,Erin Park,ops\n' > people.csv
```

---

## 1. The `for` Loop

> [!model] Mental model: for walks a list; while repeats as long as a command succeeds
> `for x in …` runs once per **word** of a list that the shell builds first (after expansion), so unquoted command output gets split on spaces. `while cmd; do …` keeps going as long as `cmd` exits 0, which makes it the right loop for reading lines (`while IFS= read -r line`), retrying, and waiting until something is ready. Many loops are better written as one command (`find -exec`, `xargs`) that does the iteration for you.

### Over a list of words
```bash
for fruit in apple banana cherry; do
  echo "I like $fruit"
done
```
The shape is always: `for VAR in LIST; do COMMANDS; done`. The `;` (or a newline) before `do` is required.

### Over **files**: use a glob, not `ls`
```bash
for f in data/*.log; do                       # ✓ handles spaces in "my file.log"
  echo "Processing: $f"
done

for f in $(ls data/*.log); do …; done         # ✗ splits "my file.log" into two items
```
- **A glob with no match stays literal**: if there are no `.log` files, the loop runs once with `f=data/*.log`. Guard it: `[ -e "$f" ] || continue`, or `shopt -s nullglob` before the loop.
- Include hidden files with `shopt -s dotglob`; recurse with `shopt -s globstar` and `**/*.log` (Bash 4+).

### Over **arguments** and **arrays**
```bash
for arg in "$@"; do echo "arg: $arg"; done   # all script arguments, spaces preserved
for arg; do echo "arg: $arg"; done           # same: 'in "$@"' is the default

servers=(web01 web02 "db 01")
for s in "${servers[@]}"; do ping -c1 -W1 "$s" >/dev/null && echo "$s up"; done
```

### Over **ranges**
```bash
for i in {1..5}; do echo "$i"; done          # brace expansion: literals only
for i in {0..20..5}; do echo "$i"; done      # 0 5 10 15 20 (step)
for i in $(seq 1 "$n"); do …; done           # when the end is a variable
for ((i = 1; i <= n; i++)); do …; done       # C-style: Bash only, no subprocess, can use variables
```
`{1..$n}` does **not** work (braces expand before variables). Use `seq` or the C-style form.

### Over **command output** (only when each item has no spaces)
```bash
for u in $(cut -d: -f1 /etc/passwd); do echo "$u"; done     # OK: user names have no spaces
for pkg in $(rpm -qa); do …; done                           # OK: package names have no spaces
```
Anything involving **file names or free text**: use a `while read` loop or `find -print0` (Sections 3 and 4).

**Practice:**

- [ ] Loop over three words with `for`; then over `data/*.log` and confirm `my file.log` is handled as one item
- [ ] Break it on purpose with `for f in $(ls data/*.log)` and read the result
- [ ] `for f in data/*.nomatch; do echo "[$f]"; done`; fix with `nullglob` and with `[ -e "$f" ] || continue`
- [ ] Count with `{1..5}`, `{0..20..5}`, `seq`, and `for ((i=0;i<5;i++))`; show that `{1..$n}` fails

---

## 2. `while` and `until`

| Loop | Runs **while** … | Typical use |
| :--- | :--- | :--- |
| `while CONDITION; do … done` | the condition **succeeds** (exit 0) | Read lines, count, wait for a condition |
| `until CONDITION; do … done` | the condition **fails** (until it succeeds) | "Retry until the service is up" |

```bash
i=1
while [ "$i" -le 5 ]; do                      # also: while (( i <= 5 ))
  echo "tick $i"
  i=$(( i + 1 ))                              # don't forget the update, or it never ends
done

until systemctl is-active --quiet sshd; do    # wait for a service
  echo "waiting for sshd…"; sleep 2
done

while true; do                                # infinite loop (daemon-style); `while :` is equivalent
  check_something
  sleep 60
done                                          # for real daemons use a systemd service or timer
```

### `break`, `continue`, and loop exit status
```bash
for f in data/*.log; do
  [ -s "$f" ] || continue                     # skip empty files
  grep -q ERROR "$f" && { echo "ERROR in $f"; break; }    # stop at the first hit
done
# break 2 / continue 2 act on the OUTER loop of nested loops
```
A loop's own exit status is that of the **last command executed** (or 0 if it ran nothing). Don't use it as a "did everything succeed?" signal: track failures yourself (`fail=1`).

**Practice:**

- [ ] `while` counter to 5; `until systemctl is-active --quiet sshd` (test it on a stopped service, then start it from another terminal)

---

## 3. Reading Files and Output Line by Line

```bash
while IFS= read -r line; do
  echo "Line: $line"
done < users.txt
```
- **`IFS=`** keeps leading and trailing whitespace. **`-r`** keeps backslashes. **Always use both.**
- The `< file` after `done` redirects stdin for the whole loop.
- **Split fields** (CSV, `/etc/passwd`): `IFS=, read -r user name dept`
```bash
while IFS=, read -r user fullname dept; do
  printf 'Would create %s (%s) in %s\n' "$user" "$fullname" "$dept"
done < people.csv
# real use:  sudo useradd -m -c "$fullname" -G "$dept" "$user"   (test with echo first!)
```
- **Read command output** with process substitution (keeps variables, see below):
```bash
while IFS= read -r unit; do echo "failed: $unit"; done < <(systemctl --failed --no-legend --plain | awk '{print $1}')
```
- **Read into an array** at once: `mapfile -t hosts < hosts.txt` (Bash 4+), then `for h in "${hosts[@]}"`.

### File names with spaces or newlines: `find -print0`
```bash
find data -type f -name '*.log' -print0 |
while IFS= read -r -d '' f; do                # -d '' = NUL-delimited
  echo "found: $f"
done
```
Or skip the loop: `find data -name '*.log' -mtime +30 -delete`, `find … -exec gzip {} +`, `find … -print0 | xargs -0 …`.

### The three `while read` traps
| Trap | Symptom | Fix |
| :--- | :--- | :--- |
| **Last line has no trailing newline** (`users.txt` above) | The last line (`carol`) is silently skipped | `while IFS= read -r l \|\| [ -n "$l" ]; do` |
| **Pipe creates a subshell** (`cmd \| while read …`) | Variables set in the loop vanish afterwards | `done < <(cmd)` or `shopt -s lastpipe` (see [[Variables]]) |
| **A command inside the loop reads stdin** (`ssh`, `ffmpeg`, `mysql`, `ansible`…) | The loop runs **once**, because `ssh` swallowed the remaining lines | `ssh -n host cmd`, or `cmd < /dev/null`, or feed the loop via another descriptor: `while read -r h <&3; do ssh host…; done 3< hosts.txt` |

```bash
while read -r host; do
  ssh -n "$host" 'uptime'                     # -n = stdin from /dev/null: the loop survives
done < hosts.txt
```

---

> [!lab] Lab `loop-users`: Create users from a CSV file
> Write `/usr/local/bin/mkusers FILE` that reads a CSV like `/root/people.csv` (`user,full name,group`, with a header) and creates each user with the full name as the comment and the group as a supplementary group, creating the group if needed. Running it twice must be safe. Watch the last line of the file.
>
> ```bash
> lab setup loop-users
> lab shell
> lab check loop-users
> ```
>
> - [ ] Lab `loop-users` passed

**Practice:**

- [ ] Read `users.txt` with `while IFS= read -r`; notice `carol` is missing; fix with `|| [ -n "$line" ]`
- [ ] Parse `people.csv` with `IFS=, read -r`; print the `useradd` commands with `echo`, then create the users for real on a lab VM and delete them
- [ ] Reproduce the pipe-subshell bug and fix it with `< <(…)`
- [ ] Reproduce the `ssh` stdin bug with `while read h; do ssh $h date; done < hosts.txt` (use `localhost` twice) and fix it with `-n`
- [ ] `find data -print0 | while IFS= read -r -d ''`; then do the same job with `find -exec`
- [ ] Confirm `((i++))` at `i=0` kills a script with `set -e`

## 4. Real Sysadmin Loops

### Check a list of hosts or services
```bash
for h in $(<hosts.txt); do                    # fine: host names have no spaces
  if ping -c1 -W1 "$h" &>/dev/null; then echo "UP   $h"; else echo "DOWN $h"; fi
done

for svc in sshd chronyd firewalld; do
  systemctl is-active --quiet "$svc" || echo "WARN: $svc is not active"
done
```

### Retry with a limit, and a wait-until with a timeout
```bash
retry() {                                      # retry N times with a delay between tries
  local tries=$1 delay=$2; shift 2
  local n
  for ((n = 1; n <= tries; n++)); do
    "$@" && return 0
    echo "attempt $n/$tries failed: $*" >&2
    sleep "$delay"
  done
  return 1
}
retry 5 3 curl -fsS http://localhost:8080/health || { echo "service never came up" >&2; exit 1; }

# wait up to 60 seconds for a port
for i in {1..60}; do
  (: < /dev/tcp/127.0.0.1/5432) 2>/dev/null && break      # Bash's built-in TCP check
  sleep 1
done
```
For exponential back-off, double the delay each time: `delay=$(( delay * 2 ))`.

### Process files safely, with a dry-run
```bash
for f in /var/log/app/*.log; do
  [ -f "$f" ] || continue
  echo gzip -- "$f"                            # DRY RUN: prints what it WOULD do; remove 'echo' when happy
done
```

### Disk usage report with a threshold
```bash
threshold=80
df -h --output=pcent,target | tail -n +2 | while read -r pct mount; do
  use=${pct%\%}                                # strip the % sign
  (( use >= threshold )) && printf 'WARNING: %s is at %s%%\n' "$mount" "$use"
done
```

### Menus
```bash
PS3="Choose a host: "
select h in web01 web02 db01 quit; do
  [ "$h" = quit ] && break
  echo "You picked: $h"
done
```

**Practice:**

- [ ] Write `retry()` and test it against a command that fails twice then succeeds (use a counter file)
- [ ] Write a disk-usage-threshold loop and trigger it by lowering the threshold

---

## 5. Parallelism: `&`, `wait`, and `xargs -P`

```bash
for h in "${servers[@]}"; do
  ssh -n "$h" 'sudo dnf -y update' &>"/tmp/update.$h.log" &      # run in the background
done
wait                                                             # block until ALL background jobs finish
echo "all done"
```
- **Limit concurrency**, or 200 hosts means 200 simultaneous SSH sessions: use `xargs -P`:
```bash
printf '%s\n' "${servers[@]}" | xargs -P 8 -I{} ssh -n {} 'uptime'     # at most 8 at a time
find . -name '*.png' -print0 | xargs -0 -P "$(nproc)" -n 20 optipng    # one worker per CPU core
```
- `wait $pid` returns that job's exit status; `wait -n` (Bash 4.3+) waits for *any* job to finish.
- **GNU `parallel`** (`dnf install parallel` from EPEL, `apt install parallel`) is more powerful and safer with output ordering.
- Past a few dozen hosts, stop writing SSH loops: use **Ansible** (it handles parallelism, retries, and reporting).

**Practice:**

- [ ] Run 20 `sleep 2` jobs: sequentially, with `& wait`, and with `xargs -P 5`; time each (`time`)

---

## 6. When a Loop Is the Wrong Tool

| Task | Instead of a shell loop | Why |
| :--- | :--- | :--- |
| Delete/compress/rename many files by age or name | `find … -delete` / `-exec cmd {} +` | One process for many files, handles odd names |
| Run one command per input item | `xargs` (`-0`, `-P`, `-n`) | Batches and parallelizes |
| Process columns or fields in text | `awk '{ … }' file` | A shell loop is **hundreds of times slower** on large files |
| Replace text in many files | `sed -i` + `find`, or `grep -rl … \| xargs sed -i …` | Simple and fast |
| Same change on many servers | **Ansible** | Idempotent, inventory, parallel, reports |
| Run something every N minutes | **systemd timer** / cron, not `while true; sleep` | Restarts, logging, and no stray process |
| Repeat a command and watch the output | `watch -n 2 cmd` | Built-in |

---

## 7. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu / Debian |
| :--- | :--- | :--- |
| `for ((…))`, `{1..10}`, `mapfile`, `select`, `<(…)`, `[[ ]]` | Work in `bash`; also usually in `sh` (bash POSIX mode) | Work in `bash` **only**; fail under `sh` (dash) |
| Portable sequence | `seq` (coreutils) | `seq` (coreutils) |
| `xargs -P`, `-0`, `find -print0` | GNU versions | GNU versions |
| `parallel` | EPEL | `apt install parallel` |
| `wait -n` | Bash 4.3+ (RHEL 9 and 10: yes) | yes |
| Loop and cron scripts | `/bin/sh` (bash) | `/bin/sh` (**dash**): a script with `#!/bin/sh` and `for ((…))` breaks on Ubuntu |
| Services instead of daemon loops | systemd units and **timers** | systemd units and **timers** |

---

## 8. What You Will Stumble Upon at Work (Real-World Traps)

1. **`for f in $(ls …)` or `for f in $(find …)`** splits on spaces and glob-expands. Use a glob, `find -print0`, or `find -exec`.
2. **`ssh` inside `while read` runs the loop only once** (it eats stdin). Add `-n`, or `< /dev/null`.
3. **Unmatched glob runs the loop once with the pattern text**, and then `rm "*.tmp"` errors, or worse, a command acts on a literal `*`. Use `nullglob` or `[ -e "$f" ] || continue`.
4. **`rm -rf "$dir"/$sub`** inside a loop where a variable is empty. Use `${var:?}`, `set -u`, and a dry-run `echo` pass.
5. **A script run from `cron` loops forever** (no exit condition) and processes pile up, since each cron start spawns another. Use `flock -n /var/lock/job.lock cmd` or a systemd timer.
6. **Modifying the thing you loop over**: moving files out of the directory while iterating the glob is fine (the list was already expanded), but appending to the file you are reading with `while read … < file` is not.
7. **Output interleaving** with background jobs: write each job's output to its own file and `cat` them after `wait`.
8. **No error handling per iteration**: the script reports "done" though 40 of 200 hosts failed. Count failures: `fail=0; … || fail=$((fail+1)); … [ "$fail" -eq 0 ]`, or use `set -e` carefully ([[Debugging]]).
9. **`((i++))` returns exit status 1 when `i` was 0**, so under `set -e` it kills the script. Use `i=$((i+1))` or `((++i))`.
10. **Locale and sort order** in loops that depend on `sort`/glob ordering: set `LC_ALL=C` for determinism.
11. **Pipelines to `while read` are slow** for big files because each iteration forks external commands. Use `awk`/`sed`, or Bash built-ins (`${var%…}`) inside the loop.
12. **Parallel jobs on production without a limit** can overwhelm a host or hit SSH `MaxStartups`/rate limits. Cap with `xargs -P`.
13. **Infinite `while true` with no `sleep`** burns 100% of a CPU core.

---

## 9. Legacy vs. Modern Patterns You Will Encounter at Work

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| ``for f in `ls *.log` `` | `for f in *.log` | Safe with spaces |
| ``for i in `seq 1 10` `` | `for i in {1..10}` or `for ((i=1;i<=10;i++))` | No subprocess |
| `cat file \| while read line` | `while IFS= read -r line; do …; done < file` | No subshell, no useless `cat`, keeps variables |
| `while read line` | `while IFS= read -r line` | Preserves whitespace and backslashes |
| ``i=`expr $i + 1` `` | `i=$((i+1))` or `((i++))` | Built-in |
| `find … \| xargs rm` | `find … -print0 \| xargs -0 rm` or `find … -delete` | Names with spaces/newlines |
| `while true; do …; sleep 300; done &` | **systemd timer** or **cron** with `flock` | Supervision, logging, restart policy |
| SSH loop over servers | **Ansible** / `pssh` / `parallel-ssh` | Parallel, idempotent, auditable |

---

## 10. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Forgetting `do` or `done`** (error: `syntax error: unexpected end of file`).
> 2. **Parsing `ls`** in a `for` loop.
> 3. **Unquoted `$f`** inside the body (`rm $f`).
> 4. **Forgetting to update the loop variable** in a `while` (infinite loop). Press `Ctrl+C`.
> 5. **`{1..$n}`**: doesn't expand variables.
> 6. **`for i in 1..10`**: that's one literal string.
> 7. **Assuming the glob matched anything.**
> 8. **`while read line` without `IFS=` and `-r`.**
> 9. **Expecting variables to survive `cmd | while read`.**
> 10. **Running destructive commands for real on the first attempt**: always dry-run with `echo`.
> 11. **Using `==`/`>` to compare numbers** in the condition (use `-lt`/`-le`, or `(( ))`; see [[Conditionals]]).
> 12. **Spawning unlimited background jobs** in a loop.
> 13. **`break` when you meant `continue`**, and vice versa.

**Practice:**

- [ ] Run `./args.sh` style loops over `"$@"` with and without quotes ([[Variables]])

---

## 11. Self-Check Questions

> [!question]- 1. Why is `for f in $(ls *.log)` wrong and what do you write instead?
> `ls` output is split on whitespace, so names with spaces break. Use `for f in *.log` (and quote `"$f"`).

> [!question]- 2. What happens in `for f in *.txt` if there are no `.txt` files?
> The loop runs once with `f` set to the literal `*.txt`. Use `shopt -s nullglob` or test `[ -e "$f" ]`.

> [!question]- 3. How do you loop from 1 to `$n`?
> `for ((i=1; i<=n; i++))` or `for i in $(seq 1 "$n")`. `{1..$n}` doesn't work.

> [!question]- 4. What's the difference between `while` and `until`?
> `while` repeats while the command succeeds; `until` repeats until it succeeds.

> [!question]- 5. How do you read a file line by line safely?
> `while IFS= read -r line; do …; done < file`.

> [!question]- 6. The last line of the file is skipped. Why and how do you fix it?
> It has no trailing newline, so `read` returns non-zero. Use `while IFS= read -r l || [ -n "$l" ]`.

> [!question]- 7. Why does a `while read` loop that calls `ssh` stop after the first host?
> `ssh` reads the rest of the loop's stdin. Use `ssh -n`, or redirect from `/dev/null`.

> [!question]- 8. Why is a variable empty after `cmd | while read x; do v=$x; done`?
> The loop runs in a subshell. Use `done < <(cmd)` or `shopt -s lastpipe`.

> [!question]- 9. How do you safely loop over file names that can contain newlines?
> `find … -print0 | while IFS= read -r -d '' f`, or `find … -exec`.

> [!question]- 10. How do you run at most 8 jobs at a time?
> `xargs -P 8` (or GNU `parallel -j 8`); with plain Bash use `wait -n` to throttle.

> [!question]- 11. When should you not use a Bash loop?
> Large text processing (`awk`), many files by age/name (`find`), and many servers (Ansible).

> [!question]- 12. Why can `((i++))` kill a script with `set -e`?
> When `i` is 0, the expression evaluates to 0, so the command's exit status is 1. Use `i=$((i+1))`.

---

## 12. Advanced (Read After You're Comfortable With Sections 1–12)

> [!info] This section is optional for now
> Coprocesses, file descriptors, safe locking, and signal-aware loops.

### A1. Extra file descriptors for loops
```bash
exec 3< hosts.txt                               # open fd 3 for reading
while IFS= read -r h <&3; do ssh "$h" uptime; done    # ssh now reads the real stdin, not the list
exec 3<&-                                       # close it
```

### A2. Run exactly one copy: `flock`
```bash
exec 9>/var/lock/myjob.lock
flock -n 9 || { echo "already running" >&2; exit 0; }
# …long work…  (the lock is released when the script exits)
```
Command form for cron: `*/5 * * * * flock -n /var/lock/myjob.lock /usr/local/bin/myjob.sh`.

### A3. Loops that respond to signals
```bash
stop=0; trap 'stop=1' TERM INT
while (( !stop )); do
  do_work
  sleep 5 & wait $!                             # 'sleep & wait' lets the trap run immediately
done
echo "shutting down cleanly"
```
`sleep 60` in the foreground delays signal handling until it finishes; `sleep 60 & wait $!` does not.

### A4. Looping over structured data
```bash
curl -s https://api.example/v1/hosts | jq -r '.[] | "\(.name) \(.ip)"' |
while read -r name ip; do echo "$name -> $ip"; done

aws ec2 describe-instances --query 'Reservations[].Instances[].InstanceId' --output text | tr '\t' '\n'
```
Use `jq` (JSON), `yq` (YAML), `awk -F,` or `csvkit` for CSV with quoted fields: **plain `IFS=,` can't handle commas inside quotes.**

### A5. Coprocesses and process substitution
`coproc` (Bash 4+) starts a background process with two-way pipes: handy for a long-lived helper such as a `bc -l` calculator or an `ssh` multiplexed session. `paste <(cmd1) <(cmd2)` and `diff <(…) <(…)` avoid temp files. Both are Bash-only.

### A6. Performance
- Each external command in a loop body is a **fork + exec**. For 100,000 iterations, replace `$(basename "$f")`, `echo | sed`, and `expr` with parameter expansion (`${f##*/}`) and built-ins.
- `read` from a file is slow per line; for numeric or text aggregation use `awk` (often 50–100× faster).
- `mapfile` reads a whole file into an array in one step.

**Practice:**

- [ ] Use `flock -n /tmp/x.lock sleep 30` in two terminals to see the second refuse to run

---

## Quick Cheat Sheet

| Goal | Syntax |
| :--- | :--- |
| Over words / files | `for x in a b c; do …; done` · `for f in *.log; do …; done` |
| Over arguments | `for a in "$@"` |
| Over an array | `for s in "${arr[@]}"` |
| Range | `{1..5}` · `{0..20..5}` · `seq 1 "$n"` · `for ((i=0;i<n;i++))` |
| While / until | `while cond; do …; done` · `until cond; do …; done` |
| Infinite | `while true; do …; sleep 5; done` |
| Skip / stop | `continue` · `break` · `break 2` |
| Read lines | `while IFS= read -r l; do …; done < file` |
| Last line fix | `… read -r l \|\| [ -n "$l" ]` |
| Split fields | `while IFS=, read -r a b c; do …; done < file.csv` |
| Safe file names | `find … -print0 \| while IFS= read -r -d '' f` |
| Lines into array | `mapfile -t a < file` |
| No match = nothing | `shopt -s nullglob` |
| `ssh` in a loop | `ssh -n host cmd` |
| Parallel | `cmd & … wait` · `xargs -P N` · `parallel` |
| One copy only | `flock -n lockfile cmd` |
| Menu | `select x in a b c; do …; done` |
| Dry-run | `echo cmd args` first |

---

## Connections
- **Parent:** [[17 - Shell Programming]]
- **Sibling Sub-Nodes:** [[Literals]], [[Variables]], [[Conditionals]], [[Debugging]]
- **Related Spine Notes:** [[03 - Shell and Other Basics]], [[Redirects]], [[SSH & Tunneling|SSH]], [[Creating New Services]]
