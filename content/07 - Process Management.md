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
outcome: "See what is running, why it is slow, and stop or reprioritise processes safely with signals, nice and job control."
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

## Sub-notes in reading order

Every note under this spine, in roadmap order. Work through them top to bottom; indented notes go deeper into the one above.

1. [[Listing / Finding Processes]]: Read `ps aux` and `ps -ef` output, and build your own sorted views with `ps -eo … --sort`
1. [[Background / Foreground Processes]]: Run, suspend, resume, and list jobs (`&`, `Ctrl+Z`, `jobs`, `bg`, `fg`, `kill %N`, `wait`)
1. [[Process Signals & Killing Processes]]: Name the common signals by **name and number**, and say what each does and whether it can be caught
1. [[Process Priorities & Process Forking]]: Explain **nice values** (`-20`…`19`), who may change them, and how to read `NI`/`PR` in `ps` and `top`

## Capstone task

> [!example] Scenario
> A server is slow. Something is using all the CPU, a backup job must keep running at low priority, and one runaway process ignores a normal stop.

On a test VM, start the load yourself: `sha256sum /dev/zero &` twice, and `sleep 600 &` as the stand-in for a backup.

- [ ] Find the top CPU users with `ps -eo pid,ppid,ni,%cpu,cmd --sort=-%cpu | head` and in `top`, then compare the two
- [ ] Lower the priority of one `sha256sum` to nice 19 with `renice`, and check the `NI` column changed
- [ ] Start a new job at nice 10 with `nice -n 10`, as a normal user; then try `renice -n -5` on it and explain the error
- [ ] Stop the other `sha256sum` with SIGTERM; then start one that traps TERM (`bash -c 'trap "" TERM; sha256sum /dev/zero'`) and stop it with SIGKILL
- [ ] Move a job to the background with Ctrl+Z and `bg`, list it with `jobs`, bring it back with `fg`
- [ ] Find the process holding a deleted log file open with `lsof +L1`, and the one listening on port 22 with `ss -tlnp`

Done when no load is left (`uptime` load average falling) and you can say which signal you used for each process and why.
