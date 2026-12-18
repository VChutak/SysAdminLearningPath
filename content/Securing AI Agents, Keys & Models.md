---
title: "Securing AI Agents, Keys & Models"
parent: "[[S11 - AI-Enabled Attacks]]"
order: 5
status: sub-node
difficulty: medium
aliases:
  - "AI supply chain"
  - "Leaked API keys"
  - "Pickle model files"
  - "Shadow AI"
  - "MCP security"
tags: [security, ai, secrets, supply-chain, governance]
category: Security Roadmap
verified: 2026-12-18
---

# Securing AI Agents, Keys & Models

**Parent:** [[S11 - AI-Enabled Attacks]] | **Track:** [[Security Roadmap]]

> [!info] Sub-Node
> AI brings ordinary security problems in new packaging. API keys for model providers leak into Git and get abused within minutes. Model files downloaded from the internet can run code when loaded. Agents and their tool servers run with whatever permissions someone gave them. And staff paste company data into whatever AI tool is convenient. Each has a familiar fix: secret scanning, a safe file format, least privilege and a clear policy with an approved alternative.

> [!abstract] What you will be able to do after this note
> - Show why deleting a secret in a later commit does not remove it, and find it with `gitleaks`
> - Respond to a leaked AI API key: revoke, rotate, check usage, then clean history
> - Explain why pickle-based model files can run code, and prefer `safetensors`
> - Apply least privilege to AI agents and their tool servers (MCP)
> - Handle shadow AI with a policy and an approved tool, and know the EU AI Act's basic shape

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA Security+ (SY0-701)** | 2.3 Supply-chain vulnerabilities; 4.6 Identity and access management (service accounts, secrets); 5.1 Security governance |
> | **CompTIA Linux+ (XK0-006)** | AI responsible use; secrets handling |

---

## 1. Leaked Keys: History Never Forgets

> [!model] Mental model: a commit is forever, a push is public
> Git keeps every version. Deleting a line in a new commit hides it from the current files, not from history, clones, forks or the bots that scan public repositories within minutes of a push. Once a secret has been pushed, assume it is known: **revoke it first**, clean up second.

AI API keys are a favourite target: a stolen key lets someone run the provider's models on your bill, or read whatever data the key can reach. Recreate the classic mistake in a throwaway repository:

```bash
git init -q demo && cd demo
git config user.name alice && git config user.email alice@example.com
# a fake key in the right format (not a real one)
KEY="sk-ant-api03-$(head -c 400 /dev/urandom | tr -dc 'A-Za-z0-9' | head -c 93)AA"
printf 'import anthropic\nclient = anthropic.Anthropic(api_key="%s")\n' "$KEY" > triage.py
git add triage.py && git commit -qm "add triage script"
# "fix" it by deleting the line
printf 'import anthropic\nclient = anthropic.Anthropic()  # reads the key from the environment\n' > triage.py
git commit -qam "remove key"
```

Now scan the working files, then the history, with [gitleaks](https://github.com/gitleaks/gitleaks):

```bash
gitleaks dir .                 # the current files only
gitleaks git . --redact -v     # every commit; --redact hides the secret in the output
```

The first finds nothing, the second finds the key in the first commit and exits with 1, which is what makes it useful in CI and pre-commit hooks.

**When a key has leaked:**

1. **Revoke** the key in the provider's console. Now, before anything else.
2. **Issue a new key** and store it in a secret manager or environment variable, never in code.
3. **Check usage** in the provider's console and logs for the time it was exposed.
4. **Clean history** if the repository matters (`git filter-repo`), and ask the hosting service to purge cached views. This is tidying, not the fix: step 1 was the fix.
5. **Prevent**: a pre-commit hook and CI step with `gitleaks`, and GitHub push protection or your platform's equivalent.

**Practice:**

- [ ] Run the lab and both scans; note the exit codes
- [ ] Add `gitleaks git . --redact` as a pre-commit hook in one of your own repositories (see [[D13 - Secrets and Supply-Chain Security]])

---

## 2. Model Files That Run Code

Many machine-learning formats are built on Python's `pickle`, and loading a pickle can call any Python function the file names. A model downloaded from a public hub is therefore a program, not just data.

```python
# pk.py: build a "model" that runs a command when loaded
import pickle, os
class Model:
    def __reduce__(self):
        return (os.system, ("echo 'code ran while loading the model: id ->' $(id -un)",))
pickle.dump(Model(), open("model.pkl", "wb"))
```

```bash
python3 pk.py
python3 -c "import pickle; pickle.load(open('model.pkl','rb')); print('model loaded')"
python3 -m pickletools model.pkl | head -8     # look inside without loading it
```

The defences:

- Prefer **safetensors** files: they hold only numbers and cannot carry code.
- With PyTorch, load with `weights_only=True` (the default since PyTorch 2.6).
- Download models only from sources you trust, pin exact versions or hashes, and scan files before use (hubs run scanners, and there are open-source ones).
- Load untrusted models in an isolated container with no secrets and no network.

The same supply-chain thinking applies to AI libraries, plugins, datasets and container images: see [[D13 - Secrets and Supply-Chain Security]].

---

## 3. Least Privilege for Agents and Tool Servers

AI agents act through tools, increasingly through **MCP** (Model Context Protocol) servers that expose a system (files, a database, a ticket tool, a cloud account) to a model. Treat each one like a new service account:

- **Its own identity** with only the permissions the agent's tasks need; read-only by default.
- **No long-lived admin tokens**: short-lived, scoped credentials from a secret manager.
- **Install only trusted servers**, pinned to a version; a tool server is code that runs with your permissions, and a malicious tool description is a prompt injection.
- **Human approval** for actions that write, delete, send or spend.
- **Logs** of every tool call with its arguments, sent to the SIEM.
- **Sandboxing** for agents that run commands: a container or VM, limited network, no access to the host's secrets.

---

## 4. Shadow AI and Policy

Staff use AI tools whether or not IT approves them, and paste in customer data, code and contracts. Banning everything drives usage underground. What works:

1. **Provide an approved tool** with a business agreement: data not used for training, retention limits, single sign-on, and audit logs.
2. **A short policy**: what data may go into which tools (public, internal, confidential, personal data), and that AI output is checked by a person before it is used.
3. **Visibility**: DNS, proxy or CASB logs show which AI services are used; use them to find the need, then offer the approved option.
4. **Data loss prevention** for the most sensitive categories.

**EU rules you should know by name:** GDPR applies to personal data in prompts like anywhere else. The **EU AI Act** sorts AI systems by risk: some uses are banned, high-risk uses (for example in hiring or critical infrastructure) need risk management, logging and human oversight, and general-purpose model providers have transparency duties. Its obligations phase in between 2025 and 2027. NIS2 and DORA treat AI services like any other supplier in your risk management.

---

## 5. What You Will Stumble Upon at Work

- **Keys in notebooks and scripts**: Jupyter notebooks and quick test scripts are where AI keys leak most. Scan them too.
- **"We rotated it" without revoking**: a new key was issued, the old one still works. Confirm the old key is disabled.
- **Models pulled straight from a hub in production code**: ask for pinned versions and safetensors.
- **An MCP server with the developer's own admin token**: replace it with a scoped service identity.
- **No AI policy at all**: one page and an approved tool already beats most companies.

---

## Read the Output

Real output from the labs above. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] The key was deleted in the second commit. Is the repository clean?
> ```text
> RuleID:      anthropic-api-key
> File:        triage.py
> Line:        2
> 2 commits scanned.
> WRN leaks found: 1
> ```
> No. `gitleaks git` scanned history and found the key in the first commit. `gitleaks dir .` on the same repository says "no leaks found", because the current file is clean. Anyone with a clone has the key: revoke it.

> [!output] What happened when the model was loaded?
> ```text
> code ran while loading the model: id -> root
> model loaded
> ```
> Loading the pickle ran a shell command, as the user running Python (root here). A real malicious file would install a backdoor or steal credentials instead of printing. Use safetensors, and load untrusted files only in an isolated sandbox.

> [!output] Inspecting the file without loading it. Which lines give it away?
> ```text
>    11: \x8c SHORT_BINUNICODE 'posix'
>    19: \x8c SHORT_BINUNICODE 'system'
>    28: \x93 STACK_GLOBAL
> ```
> `posix` + `system` + `STACK_GLOBAL` means the pickle imports `os.system` and will call it. A file of model weights has no reason to import a function that runs shell commands. `pickletools` reads the file safely; scanners look for exactly these imports.

---

## Self-Check Questions

> [!question]- 1. A key was committed and removed in the next commit. Is it still exposed?
> Yes. It stays in history and in every clone, and public repositories are scanned by bots within minutes.

> [!question]- 2. What is the first step when an API key has leaked?
> Revoke it at the provider. Rotation, usage review and history cleaning come after.

> [!question]- 3. What is the difference between `gitleaks dir` and `gitleaks git`?
> `dir` scans the current files; `git` scans every commit in history.

> [!question]- 4. Why does `gitleaks` exiting with 1 on a finding matter?
> It fails the pre-commit hook or CI job, which stops the secret from being committed or merged.

> [!question]- 5. Why can loading a model file run code?
> Pickle-based formats can name any Python function to call while loading, such as `os.system`.

> [!question]- 6. What is the safer format, and what does it hold?
> safetensors: only tensor data and metadata, no code.

> [!question]- 7. How do you treat an MCP server you connect to an agent?
> Like a new service account and new code: trusted source, pinned version, its own least-privilege identity, approval for writes, logged tool calls.

> [!question]- 8. Why does banning all AI tools usually fail?
> People use them anyway, out of sight. An approved tool with a clear policy gives visibility and control.

> [!question]- 9. Under the EU AI Act, what does a high-risk system need?
> Risk management, logging, human oversight and documentation, among other duties.

> [!question]- 10. A team "rotated" a leaked key by issuing a new one. What do you check?
> That the old key is actually revoked and no longer works, and what it was used for while exposed.

---

## Quick Cheat Sheet

| Goal | How |
| :--- | :--- |
| Scan current files | `gitleaks dir .` |
| Scan all history | `gitleaks git . --redact -v` |
| Block at commit time | pre-commit hook or CI job running gitleaks; platform push protection |
| Leaked key | revoke, new key in a secret manager, check usage, then `git filter-repo` |
| Inspect a pickle safely | `python3 -m pickletools FILE` |
| Safe model format | safetensors; PyTorch `weights_only=True` |
| Agent or MCP server | own identity, least privilege, pinned version, approval for writes, logs |
| Shadow AI | approved tool + one-page policy + DNS/proxy visibility |

---

## Connections

- **Parent:** [[S11 - AI-Enabled Attacks]]
- **Related:** [[Prompt Injection & Attacks on AI Applications]], [[D13 - Secrets and Supply-Chain Security]], [[Calling an LLM API from a Script]], [[AI-Assisted Administration]]
