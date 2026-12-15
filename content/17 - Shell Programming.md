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
