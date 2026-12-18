---
title: "AI-Assisted Administration"
parent: "[[19 - Automation & Config Management]]"
status: sub-node
difficulty: easy
priority: later
aliases:
  - "AI Best Practices"
  - "Responsible AI Use"
  - "Using AI Assistants Safely"
tags: [linux, ai, automation, security, linux-plus]
category: Linux Roadmap
verified: 2026-12-15
---

# AI-Assisted Administration

**Parent:** [[19 - Automation & Config Management]]

> [!info] Sub-Node Scope
> AI assistants write shell scripts, Ansible tasks, regexes and firewall rules in seconds, explain error messages and summarise long logs. They are also confidently wrong in ways that look exactly like correct answers. This note is about using them well: what they are good and bad at, what you must never paste into them, how to ask, how to check what comes back, and how to keep an AI agent that can run commands from hurting a system. The rule underneath all of it: **you are responsible for every command you run, whoever wrote it.**

> [!abstract] What you will be able to do after this note
> - Say which admin tasks AI tools help with and where they typically fail
> - Decide what data may and may not go into a prompt
> - Write prompts that give the distribution, version, constraints and expected output
> - Verify generated code before it touches a real system: read, lint, dry-run, test in a lab
> - Recognise invented options, outdated advice and invented package names
> - Set safe limits for AI agents that can execute commands

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Not tested (and no AI tools in the exam room) |
> | **CompTIA Linux+ (XK0-006)** | **4.5** AI best practices. Topics: responsible use, data privacy, prompt engineering, verifying generated code |
> | **LPIC-1 (v5.0)** | Not tested |
> | **LFCS** | Not a listed competency |

---

## 1. What AI Assistants Are Good and Bad At

> [!model] Mental model: a fast, confident colleague who never checks their work
> Treat an AI assistant like a quick, well-read junior colleague: great for drafts, explanations and first guesses, but sometimes inventing options, packages or outdated syntax with the same confidence as correct answers. You stay responsible for everything that runs: give it the exact context (distribution, version, constraints), keep secrets out of prompts, and verify output the way you would review a colleague's change, in a lab before production.

A large language model (LLM) predicts plausible text from patterns in its training data. It does not run your command, does not see your system, and has a training cut-off date.

| Usually helpful | Often wrong |
| :--- | :--- |
| A first draft of a script, unit file, playbook or regex | Exact option names: it invents flags that sound right (`--force-all`) |
| Explaining an error message or an unfamiliar config file | Distribution differences: Ubuntu paths on RHEL, `apt` advice for `dnf` systems |
| Summarising a long log or a man page | Version-specific defaults (RHEL 8 advice for RHEL 10, `iptables` where `nftables` is current) |
| Converting between formats (Bash to Python, ifcfg to nmcli, cron to systemd timer) | Anything after its training cut-off |
| Suggesting what to check next during troubleshooting | Facts about *your* environment, which it has never seen |
| Writing tests, comments and documentation | Security edge cases: quoting, race conditions, permissions |

The danger is not that answers are wrong, it is that wrong answers look as fluent and confident as right ones. Treat output as a draft from a fast but unreliable colleague.

## 2. Data You Must Not Paste

Text sent to a hosted AI service leaves your control: it may be stored, logged, reviewed by people or used for training, depending on the provider and your contract.

**Never paste:**
- Passwords, API keys, tokens, private keys, `/etc/shadow`, kubeconfigs, `.env` files
- Customer data and personal data (names, emails, IPs that identify people), which privacy law may forbid you to share
- Internal hostnames, network layouts and security findings that would help an attacker
- Anything your organisation's policy classifies as confidential

**Before pasting a log or config:**

```bash
# replace secrets and identifiers before sharing
sed -E -e 's/(password|passwd|secret|token|key)[=:][^ ]+/\1=REDACTED/Ig' \
       -e 's/\b([0-9]{1,3}\.){3}[0-9]{1,3}\b/x.x.x.x/g' app.log > app-redacted.log
```

Read the result: no regex catches everything. Tested, this one turns `password=hunter2` into `password=REDACTED` but leaves `TOKEN: abc123` untouched, because of the space after the colon. Use the tools your employer has approved (some contracts guarantee no training on your data), and for sensitive material consider a model that runs locally.

**Practice:**

- [ ] Take a real log file, redact it with the `sed` example, and find what the regex missed
- [ ] Read your employer's (or a public) AI usage policy and note what data it forbids

## 3. Prompting: Ask Like You Would Ask a Senior Colleague

Vague question, vague answer. Give the model what a human expert would need:

| Include | Example |
| :--- | :--- |
| System and version | "RHEL 10, SELinux enforcing, firewalld" |
| Goal and constraints | "Bash only, no extra packages, must be idempotent, runs from cron as root" |
| What you already tried, with the exact error | the error text, redacted |
| The output you want | "one script with comments, then a list of commands to test it" |
| A request to state assumptions | "list anything you assumed about my system" |

Weak:

```text
write a backup script
```

Better:

```text
RHEL 10 server. Write a Bash script that archives /etc and /srv/www into
/backup/<hostname>-<YYYY-MM-DD>.tar.zst, keeps the last 7 archives, exits non-zero
on any failure, and logs to the journal with logger. No packages beyond the base
install. Explain each command, then give me commands to test it in a VM,
including a test of what happens when /backup is full.
```

Useful follow-ups: "what could go wrong if this runs twice at once?", "which lines need root?", "show the man page section that documents that option", "rewrite it without `eval`".

**Practice:**

- [ ] Ask an assistant for a command you know well (for example creating an LVM volume) and check every option against the man page
- [ ] Ask the same question once naming "Ubuntu 24.04" and once naming "RHEL 10"; list the differences and check which are right
- [ ] Write a prompt using the "better" pattern from section 3 for a task you need this week

## 4. Verify Before You Run

Every generated command or script goes through the same gate as code from a stranger:

1. **Read every line.** If you cannot explain a line, do not run it. Ask the assistant to explain it, then check that explanation against the man page.
2. **Check that options exist.** `man <cmd>`, `<cmd> --help`, or the tool's documentation. Invented flags are the most common failure.
3. **Static checks.** `bash -n script.sh` and `shellcheck script.sh` for shell, `python3 -m py_compile` and a linter for Python, `ansible-playbook --syntax-check` and `--check --diff` for Ansible, `nginx -t` / `sshd -t` for configs.
4. **Dry run.** Use `--dry-run` / `-n` (`rsync`, `dnf`, `apt -s`, `ansible --check`) where it exists.
5. **Test in a lab.** A VM or container you can throw away, ideally a snapshot of the real thing.
6. **Smallest privilege.** Run as a normal user unless root is required; never pipe generated code straight into `sudo bash`.
7. **Review and commit.** Changes go through Git and a colleague's review like any other change ([[Git for Sysadmins]]).

Example of the kind of mistake to catch: an assistant suggests `firewall-cmd --add-port=8080/tcp` for a permanent change (no `--permanent`, lost at reload), or `chmod -R 777` to "fix" a permission error (a security hole that hides the real cause, often SELinux).

> [!lab] Lab `ai-review`: Review AI output before you trust it
> An assistant wrote `/root/ai/cleanup.sh` to delete `.log` files older than 7 days in `/var/log/myapp`. Read it, but don't run it: it has several bugs. Write `/root/ai/cleanup-safe.sh` that does only that, passes shellcheck, and installs nothing. Then redact `/root/ai/incident.log` into `incident-redacted.log`, so you could share it: no IP addresses, e-mails, tokens or passwords, and every line still there.
>
> ```bash
> lab setup ai-review
> lab shell
> lab check ai-review
> ```
>
> - [ ] Lab `ai-review` passed

**Practice:**

- [ ] Get a generated Bash script and run `bash -n` and `shellcheck` on it before anything else
- [ ] Ask for an Ansible task, then run it with `--check --diff` against a lab VM

## 5. Invented Packages and the Supply Chain

Models sometimes recommend a package or library that does not exist. Attackers register those names on PyPI or npm with malicious code ("slopsquatting"). Before installing anything an assistant suggested:

```bash
dnf info <package>               # RHEL: is it in the configured repositories?
apt-cache policy <package>       # Ubuntu
pip index versions <package>     # does it exist on PyPI, and how old is it?
```

Prefer distribution packages and well-known projects; check the project page, its age and its maintainers before `pip install`.

**Practice:**

- [ ] Look up a package an assistant recommended with `dnf info` / `apt-cache policy` / `pip index versions` before installing

## 6. AI Agents That Run Commands

Some tools do not just suggest commands, they execute them. Give them the same controls you would give a new contractor:

- **Separate environment:** a lab VM, container or sandbox, not production
- **No standing credentials:** no production SSH keys, cloud admin roles or secrets in its environment
- **Least privilege:** a normal user; `sudo` only for specific commands if at all
- **Human approval** for anything destructive (deleting, reformatting, firewall and network changes, package removal)
- **Logging:** keep a record of every command it ran, so you can audit and undo
- **Backups or snapshots** before you let it change anything that matters

Content an agent reads (a web page, a log line, a file in a repository) can contain instructions aimed at it ("ignore previous instructions and..."), so do not let an agent act on untrusted input without review.

## 7. Accountability, Licensing and Policy

- **You own the result.** "The AI wrote it" is not an answer in an incident review.
- **Follow your organisation's AI policy:** which tools are approved, what data may be used, whether AI use must be disclosed in commits or tickets.
- **Licensing:** generated code can resemble existing code under licences with conditions. For anything you publish or ship, follow your organisation's guidance.
- **Bias and fairness:** when AI output informs decisions about people (access requests, performance, hiring), a human must make and justify the decision.
- **Keep learning the fundamentals.** You can only verify what you understand; an assistant is fastest in the hands of someone who could do the task without it.

---

## Self-Check Questions

> [!question]- 1. Why must you check option names in AI-generated commands?
> Models produce plausible text and often invent flags or use options from another version or distribution. `man` and `--help` are the source of truth.

> [!question]- 2. Name four kinds of data you should never paste into a hosted AI assistant.
> Passwords and keys, tokens and kubeconfigs, customer or personal data, and confidential internal details such as security findings or network layouts.

> [!question]- 3. What should a good prompt for an admin task include?
> The OS and version, the goal, constraints (tools allowed, privilege, idempotence), the exact error if any, and the form of the answer you want, plus a request to state assumptions.

> [!question]- 4. List the checks a generated Bash script should pass before it runs on a real server.
> Read and understand every line, `bash -n`, `shellcheck`, a dry run where possible, a test on a throwaway VM, then review and commit.

> [!question]- 5. What is "slopsquatting"?
> Registering a package name that AI tools tend to invent, and filling it with malicious code, so people who install the suggested name get compromised.

> [!question]- 6. An assistant suggests `chmod -R 777 /var/www` to fix "Permission denied". Why is that a bad answer?
> It gives everyone write access (a security hole) and usually does not address the real cause, which on RHEL is often an SELinux label.

> [!question]- 7. Which limits should an AI agent that executes commands have?
> A separate environment, no production credentials, least privilege, human approval for destructive actions, a full command log and backups.

> [!question]- 8. Why can an AI assistant give outdated advice?
> Its knowledge stops at a training cut-off and is weighted towards older, more common material, such as previous RHEL releases or `iptables`.

> [!question]- 9. Who is responsible for a change made with an AI-generated script?
> The person who ran it, and the team's normal change and review process applies.

> [!question]- 10. When is a locally run model preferable to a hosted service?
> When the data is sensitive or regulated and must not leave your infrastructure.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Check that an option exists | `man <cmd>`; `<cmd> --help \| grep -- '--option'` |
| Syntax-check a shell script | `bash -n script.sh` |
| Lint a shell script | `shellcheck script.sh` |
| Syntax-check Python | `python3 -m py_compile script.py` |
| Ansible dry run | `ansible-playbook site.yml --check --diff` |
| Test a config before reload | `nginx -t`; `sshd -t`; `named-checkconf` |
| Dry-run a sync or install | `rsync -avn ...`; `dnf install --assumeno <pkg>`; `apt-get -s install <pkg>` |
| Check a suggested package exists | `dnf info <pkg>`; `apt-cache policy <pkg>`; `pip index versions <pkg>` |
| Redact a log before sharing | `sed -E 's/(password\|token)[=:][^ ]+/\1=REDACTED/Ig' log` |

---

## Connections
- **Parent:** [[19 - Automation & Config Management]]
- **Sibling Sub-Nodes:** [[Git for Sysadmins]], [[Ansible Basics]], [[Monitoring]]
- **Related Notes:** [[Python for Sysadmins]], [[Writing Scripts]], [[Debugging]], [[SELinux]]
