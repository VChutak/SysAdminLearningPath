---
title: "07 - Process Management"
parent: "[[Linux Roadmap]]"
order: 7
status: core-concept
aliases:
  - "Process - Performance Monitoring"
  - "Process Management"
tags: [linux, processes, signals, scheduling, tuned, rhcsa, linux-plus]
category: Linux Roadmap
verified: 2026-12-14
---

# 07 - Process Management

**Master Index:** [[Linux Roadmap]] | **Canvas:** [[Linux-Roadmap.canvas|Roadmap]]

> [!abstract] Spine node
> Every running program is a process with a PID, an owner, a state and a priority. This spine covers finding the expensive ones, stopping them safely, changing their priority, and keeping long jobs alive. The sub-nodes are listed below; this page gives the map and the RHCSA tasks.

## Where each topic lives

| Question | Note |
| :--- | :--- |
| Which process is using the CPU or memory? | [[Listing - Finding Processes]], [[Using top & htop]] |
| How do I stop it, politely or not? | [[Process Signals & Killing Processes]] |
| How do I change its priority? | [[Process Priorities & Process Forking]] |
| How do I keep a job running after I log out? | [[Background - Foreground Processes]] |
| How do I tune the whole system for a workload? | [[sar, sysstat & tuned]] |

> [!example] RHCSA (RHEL 10) process tasks, in exam form
> ```bash
> # Identify CPU/memory intensive processes
> ps -eo pid,user,%cpu,%mem,comm --sort=-%cpu | head
> ps -eo pid,user,%mem,rss,comm --sort=-%mem | head
> top            # then P (CPU), M (memory), k (kill), r (renice), q
> # Kill them
> kill PID ; kill -9 PID                # SIGTERM first, SIGKILL only if it ignores that
> pkill -u alice -x stress-ng           # by user and exact name (preview with pgrep -a first)
> # Adjust process scheduling
> nice -n 10 ./batch.sh &               # start with niceness 10
> renice -n 5 -p PID                    # set a running process to niceness 5 (absolute)
> ps -o pid,ni,comm -p PID              # verify the NI column
> # Manage tuning profiles
> tuned-adm recommend ; tuned-adm profile "$(tuned-adm recommend)" ; tuned-adm active
> ```
> Only root may lower niceness (raise priority). The `ps`, `renice`, `pkill` and `top -o` forms were run on a test system; `tuned-adm` is covered in [[sar, sysstat & tuned]].
