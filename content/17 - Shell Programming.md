---
title: "17 - Shell Programming"
parent: "[[Linux Roadmap]]"
order: 17
status: core-concept
aliases:
  - "14 - Shell Programming"
  - "17 - Bash Scripting"
  - "Bash"
  - "Bash Scripting"
  - "Shell Programming"
tags: [linux, bash, scripting, cron, rhcsa, linux-plus]
category: Linux Roadmap
verified: 2026-12-14
outcome: "Write safe, readable Bash scripts with arguments, error handling and tests, and automate repetitive tasks."
---

# 17 - Shell Programming

**Master Index:** [[Linux Roadmap]] | **Canvas:** [[Linux-Roadmap.canvas|Roadmap]]

> [!abstract] Spine node
> Turning commands you already know into repeatable scripts: variables, quoting, tests, loops, arguments, error handling, and running them on a schedule. The sub-nodes are listed below; this page gives the map and the RHCSA tasks.

## Where each topic lives

| Question | Note |
| :--- | :--- |
| How do variables, arrays and expansions work? | [[Variables]] |
| When do quotes matter? | [[Literals]] |
| `if`, `test`, `[ ]`, `[[ ]]`, `case` | [[Conditionals]] |
| `for`, `while read`, processing arguments and files | [[Loops]] |
| Shebang, arguments, exit codes, `getopts`, `trap`, strict mode | [[Writing Scripts]] |
| Why does my script fail, and where? | [[Debugging]] |
| Run it every night (cron, `at`, systemd timers) | [[Cron Jobs]] |
| The job outgrew Bash: JSON, APIs, real data structures | [[Python for Sysadmins]] |

> [!example] RHCSA (RHEL 10) scripting task, in exam form
> *Write `/usr/local/bin/mkusers.sh` that takes one file name as an argument. Without exactly one argument, print a usage message and exit 1. If the file is unreadable, exit 2. Otherwise create every user named in the file, skipping empty lines and users that already exist.*
> ```bash
> #!/bin/bash
> if [ $# -ne 1 ]; then
>   echo "Usage: $0 FILE" >&2
>   exit 1
> fi
> if [ ! -r "$1" ]; then
>   echo "Cannot read $1" >&2
>   exit 2
> fi
> while read -r name; do
>   [ -z "$name" ] && continue
>   if id "$name" &>/dev/null; then
>     echo "$name exists"
>   else
>     useradd "$name" && echo "$name created"
>   fi
> done < "$1"
> ```
> `chmod +x` it, then test all three paths. Tested: no argument gives exit 1, a missing file exit 2, and a list containing a blank line, `root` and two new names creates the two users and reports `root exists`; ShellCheck reports nothing. The three objectives it covers: conditionals (`if`, `[ ]`), loops over file and command-line input, and script inputs (`$1`, `$#`, `$0`).

Scheduling it (at, cron and systemd timers, the other RHEL 10 objective) is in [[Cron Jobs]], section 8.8.

## Sub-notes in reading order

Every note under this spine, in roadmap order. Work through them top to bottom; indented notes go deeper into the one above.

1. [[Literals]]: Choose between **single quotes, double quotes, `$'...'` and backslash** and predict what each does
1. [[Variables]]: Assign, read, and unset variables correctly (and know why `x = 5` fails)
1. [[Loops]]: Write `for`, C-style `for ((;;))`, `while`, and `until` loops, with `break` and `continue`
1. [[Conditionals]]: Write `if / elif / else`, `case`, and short-circuit `&&` / `||` conditions
1. [[Debugging]]: Syntax-check a script without running it (`bash -n`) and **lint** it with **ShellCheck**
1. [[Writing Scripts]]: Create a script with the right shebang, permissions and location, and explain why it fails with `Permission denied`, `command not found` or `bad…
1. [[Cron Jobs]]: Read and write the **five time fields** of a crontab line, including `*/5`, ranges, lists and `@daily`-style shortcuts
1. [[Python for Sysadmins]]: Run Python scripts correctly on RHEL and Ubuntu (`python3`, shebang, executable bit)

## Capstone task

> [!example] Scenario
> Write a disk-space check that runs every 15 minutes and logs a warning when a file system passes a threshold.

Write `~/bin/diskwatch.sh` and test it on a test VM.

- [ ] Start with `#!/usr/bin/env bash` and `set -euo pipefail`; take the threshold as an optional argument (default 85) and reject anything that is not a number from 1 to 99
- [ ] Read `df --output=target,pcent -x tmpfs -x devtmpfs` in a `while read` loop and strip the `%` with parameter expansion
- [ ] For each file system over the threshold, log a warning with `logger -t diskwatch` and remember that something failed
- [ ] Exit 0 when all file systems are fine and 1 when any is over; print a usage message and exit 2 on a bad argument
- [ ] Pass `shellcheck` with no warnings
- [ ] Schedule it every 15 minutes with cron or a systemd timer, then check the result with `journalctl -t diskwatch`

Done when a test with a low threshold (for example `diskwatch.sh 1`) logs a warning and exits 1, and the scheduled run appears in the log. [[Python for Sysadmins]] has the same check written in Python, for comparison.
