---
title: "05 - Text Processing"
parent: "[[Linux Roadmap]]"
order: 5
status: core-concept
aliases:
  - "05 Text Manipulation"
  - "Text Manipulation"
  - "Text Processing"
tags: [linux, text-processing, grep, awk, rhcsa, linux-plus]
category: Linux Roadmap
verified: 2026-12-14
outcome: "Search, filter and transform text and logs with grep, sed, awk, sort and friends, turning raw output into the answer you need."
---

# 05 - Text Processing

**Master Index:** [[Linux Roadmap]] | **Canvas:** [[Linux-Roadmap.canvas|Roadmap]]

> [!abstract] Spine node
> Small tools that each do one thing to a stream of lines, chained with pipes: search, cut, sort, count, transform. The sub-nodes are listed below; this page gives the map and the RHCSA tasks.

## Where each topic lives

| Question | Note |
| :--- | :--- |
| Where does output go, and how do I redirect it? | [[Standard Streams, Pipes & tee]], [[stdout - stdin - stderr]], [[pipe]], [[tee]] |
| Find lines that match a pattern | [[grep]], [[Line Filtering & Searching]] |
| Pick columns, split or join files | [[cut]], [[Column & Field Manipulation]], [[paste]], [[join]], [[split]] |
| Sort, deduplicate, count | [[sort]], [[uniq]], [[wc]], [[Sorting, Deduplication & awk Processing]] |
| Program-like field processing | [[awk]] |
| First or last lines, numbering, tabs | [[head]], [[tail]], [[nl]], [[tr]], [[expand]], [[unexpand]] |

> [!example] RHCSA (RHEL 10): "Use grep and regular expressions to analyze text"
> ```bash
> grep -E '^(root|daemon):' /etc/passwd > /root/found.txt     # anchored alternation, saved
> grep -v '^\s*$' /etc/hosts | grep -v '^#'                   # drop blank and comment lines
> grep -rn 'PermitRootLogin' /etc/ssh/                        # recursive, with line numbers
> grep -i -c 'error' /var/log/messages                         # count, case-insensitive
> awk -F: '$3 >= 1000 {print $1}' /etc/passwd                  # regular users
> ```
> Tested on a test system (`/var/log/messages` is RHEL; Ubuntu uses `/var/log/syslog`). `egrep` still works but prints a deprecation warning on RHEL 10; write `grep -E`.

## Sub-notes in reading order

Every note under this spine, in roadmap order. Work through them top to bottom; indented notes go deeper into the one above.

1. [[stdout / stdin / stderr]]: Name the three streams and their **file descriptor numbers** (0, 1, 2)
1. [[tee]]: Save output to a file while still seeing it, and **append** instead of overwrite
1. [[sort]]: Sort alphabetically, numerically (`-n`), by human sizes (`-h`), by version (`-V`), and in reverse (`-r`)
1. [[tr]]: Translate, delete, squeeze and complement character sets (`tr a b`, `-d`, `-s`, `-c`)
1. [[nl]]: Number lines (`nl file`) and understand the default (`-b t`: non-empty lines only)
1. [[uniq]]: Remove duplicates, count occurrences, and list only repeated or only unique lines
1. [[awk]]: Read and write `awk 'PATTERN { ACTION }'` programs, with `BEGIN` and `END`
1. [[pipe]]: Build pipelines of 3–6 commands to answer questions about logs, processes, and files
1. [[wc]]: Count lines, words, bytes, characters, and the longest line (`-l -w -c -m -L`)
1. [[grep]]: Search files, directories (`-r`), and command output; show line numbers, counts, file names, context, and only the matching part
1. [[join]]: Join two files on a key (default: first field) and choose other key fields (`-1`, `-2`)
1. [[tail]]: Show the last N lines or bytes, or everything **from line N** (`-n`, `-n +N`, `-c`)
1. [[split]]: Split by lines (`-l`), by size (`-b`, `-C`), and into N parts (`-n`)
1. [[expand]]: Convert tabs to spaces with the right **tab stops** (`-t 4`, `-t 8`, custom lists)
1. [[cut]]: Extract fields (`-d -f`), characters (`-c`), and bytes (`-b`) from files and pipelines
1. [[head]]: Show the first N lines or bytes of one or many files (`-n`, `-c`, `-q`, `-v`)
1. [[paste]]: Merge files side by side (`paste a b`) with a chosen delimiter (`-d`)
1. [[unexpand]]: Convert leading spaces to tabs (default) and **all** runs of spaces (`-a`)
1. [[Standard Streams, Pipes & tee]]: Name the three **standard streams** and **redirect** each one (`>`, `>>`, `<`, `2>`, `2>&1`, `&>`, `<<`, `<<<`)
1. [[Column & Field Manipulation]]: System configuration files (/etc/passwd, /etc/group, CSV exports, whitespace-padded CLI tables) are structured by delimiters, fixed character
1. [[Line Filtering & Searching]]: During an incident, production servers hold gigabytes of /var/log/ files and nested /etc/ configuration trees
1. [[Sorting, Deduplication & awk Processing]]: Combining sort, uniq, and awk turns any Linux terminal into an instant streaming analytics engine—capable of aggregating top offending IP addresses

## Capstone task

> [!example] Scenario
> Your manager asks: which 5 IP addresses failed SSH logins most often in the current log, and which user names did they try?

On a test VM, make some failures first: `ssh nosuchuser@localhost` a few times with wrong passwords. Read the log from `journalctl -u sshd` (RHEL) or `journalctl -u ssh` (Ubuntu), or from `/var/log/secure` or `/var/log/auth.log`.

- [ ] With `grep` alone, print only the `Failed password` lines and count them (`-c`)
- [ ] Extract the source IP addresses with `grep -oE` or `awk`, then `sort | uniq -c | sort -rn | head -5`
- [ ] Do the same count in one `awk` program, with an array and an `END` block
- [ ] List each IP with the distinct user names it tried, separated by commas (`sort -u`, then `awk` or `paste -sd,`)
- [ ] Save the report to `~/ssh-report.txt` with `tee` while still printing it, and send errors to `/dev/null`
- [ ] Turn the pipeline into a one-line alias or function that takes the log file as an argument

Done when the counts from the `uniq -c` pipeline and the `awk` version agree, and you can explain each stage of the pipe.
