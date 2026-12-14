---
title: "D02 - Programming for Ops"
parent: "[[DevOps Roadmap]]"
order: 102
status: core-concept
track: devops
planned: true
requires:
  - "[[17 - Shell Programming]]"
tags: [devops, roadmap, planned]
category: DevOps Roadmap
---

# D02 - Programming for Ops

**Parent:** [[DevOps Roadmap]] | **Previous:** [[D01 - Git and Version Control]] | **Next:** [[D03 - Networking for DevOps]] | **Canvas:** [[DevOps-Roadmap.canvas|DevOps Roadmap]]

> [!info] Planned spine
> Shell gets you far, but automation that has to be tested, reused and maintained needs a real language. Python first, because most ops tooling and SDKs speak it; Go later, because most cloud-native tools are written in it.
>
> No notes yet. This page is the outline to fill in once the Linux prerequisites below are learned.

## Before you start

Builds on (learn these first):

- [[17 - Shell Programming]]

Already in your notes (each of these links back here under *Where this leads*):

- [[Writing Scripts]]
- [[Variables]]
- [[Conditionals]]
- [[Loops]]
- [[Debugging]]
- [[Environment Variables]]
- [[Standard Streams, Pipes & tee]]
- [[HTTP Clients & File Transfers]]

## What this spine will cover

- Python: data types, functions, modules
- Project tooling: `uv` for environments and dependencies, `ruff` for linting and formatting
- Files, JSON and YAML; calling commands with `subprocess`
- REST APIs (`requests`/`httpx`), cloud SDKs, CLI tools with `argparse`
- Testing with `pytest`, type hints
- When a shell script should become a program
- Calling an LLM API from a script: structured (JSON) output, retries, cost
- Go basics: a static binary, reading cloud-native source code

## Using AI here

Where it helps:

- Pair programming with an AI coding assistant (Claude Code, GitHub Copilot): you describe the change, it drafts, you review
- Write the tests first, then let the assistant implement until they pass
- Explaining unfamiliar code and library APIs line by line
- Small ops tools that call an LLM: summarise logs, classify alerts, draft tickets

Keep it safe:

- Run and test everything it writes; generated code that only looks right is the common failure
- Check that every package it imports really exists before installing it (made-up names get registered by attackers)
- Never paste credentials, customer data or internal hostnames into a prompt
- Learn the language yourself first: you cannot review code you could not have written

## Certifications

- PCEP (Python), optional

## Topics

Add the topic notes of this spine here as you write them (they become its sub-pages).
