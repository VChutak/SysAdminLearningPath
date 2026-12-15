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
