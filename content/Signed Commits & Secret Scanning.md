---
title: "Signed Commits & Secret Scanning"
parent: "[[D01 - Git and Version Control]]"
order: 4
status: sub-node
difficulty: medium
aliases:
  - "Signed Commits"
  - "SSH Commit Signing"
  - "gitleaks"
  - "pre-commit"
tags: [devops, git, security, commit-signing, ssh, secret-scanning, gitleaks, pre-commit, supply-chain]
category: DevOps Roadmap
verified: 2026-12-15
---

# Signed Commits & Secret Scanning

**Parent:** [[D01 - Git and Version Control]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> Two ways a repository gets you into trouble: a commit that claims to be from someone it is not from, and a password or token that ends up in history. Anyone can set `user.name` and `user.email` to anything, so authorship needs a signature. And a secret pushed once is in every clone forever, so it must be caught **before** the commit, again in CI, and rotated when it slips through anyway.

> [!abstract] What you will be able to do after this note
> - Sign commits and tags with your **SSH key**, and verify signatures with an **allowed signers** file
> - Read the signature status letters (`G`, `U`, `N`, `B`) and get "Verified" on GitHub or GitLab
> - Set up the **pre-commit** framework with standard hooks and **gitleaks**
> - Scan staged changes, a directory and the **full history** with gitleaks, and understand why a local hook is not enough
> - Respond to a **leaked secret** in the right order: rotate first, then clean history

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA, Linux+, LPIC-1, LFCS** | Not tested |
> | **Security and DevSecOps roles** | Secret scanning and signed commits are standard controls in supply-chain security frameworks (SLSA, OpenSSF Scorecard) |

---

## 1. Why Sign Commits

> [!model] Mental model: names are claims, signatures are proof; a pushed secret is a leaked secret
> Anyone can set `user.name` to your name; only a **signature** made with your key proves a commit is yours, and `allowed_signers` (or the hosting platform) says which keys belong to whom. Secret scanning works in layers: a pre-commit hook catches most mistakes on your machine, CI catches what slipped past, and a full-history scan finds old ones. Once a secret is pushed, assume it is compromised: rotate it first, clean history second.

```bash
git -c user.name="Head of Security" -c user.email="security-lead@example.com" commit -m "Approved, ship it"
```

That works: Git records whatever name and email you configure. A **signature** ties a commit to a key only its owner holds. GitHub and GitLab show such commits as **Verified**, and branch protection can **require signed commits** ([[Branching Workflows & Pull Requests]]). Signing proves who made a commit; it says nothing about whether the code is good. Review still does that.

Git can sign with GPG, X.509 or **SSH keys**. SSH signing (Git 2.34 and later; current RHEL 9 and 10 releases and Ubuntu 24.04 ship newer versions) is the simplest: you already have an SSH key ([[SSH & Tunneling]]), and there is no web of trust to manage.

---

## 2. Set Up SSH Signing (Tested)

```bash
ssh-keygen -t ed25519 -C "you@example.com" -f ~/.ssh/id_ed25519_signing      # or reuse your existing key
git config --global gpg.format ssh
git config --global user.signingkey ~/.ssh/id_ed25519_signing.pub
git config --global commit.gpgsign true      # sign every commit
git config --global tag.gpgSign true         # sign every annotated tag
```

A hardware key works too: `ssh-keygen -t ed25519-sk` keeps the private key on a FIDO2 token, so signing needs a touch.

**Verifying needs an allowed signers file**: a list of which email may sign with which public key. Without it, Git does not just say "unverified"; it reports a properly signed commit as **No signature** (tested):

```bash
git log --show-signature -1
# error: gpg.ssh.allowedSignersFile needs to be configured and exist for ssh signature verification
# No signature
```

Create it and point Git at it:

```bash
echo "you@example.com namespaces=\"git\" $(cat ~/.ssh/id_ed25519_signing.pub)" >> ~/.config/git/allowed_signers
git config --global gpg.ssh.allowedSignersFile ~/.config/git/allowed_signers

git log --show-signature -1
# Good "git" signature for you@example.com with ED25519 key SHA256:fOkAKsujrR9o...
git verify-commit HEAD
git tag -v v1.0.0                       # the same for a signed tag
```

For a team, commit an `allowed_signers` file to the repository (or generate it from your directory of public keys) so everyone verifies everyone.

**Signature status in one column** with `%G?` (tested):

```bash
git log --format='%h %G? %s' -4
# fe9c7de U other key       <- good signature, key not in allowed signers
# a4af207 N unsigned        <- no signature
# 9605a96 G fix: b          <- good signature, known key
# 587eb5d G feat: add a
```

| `%G?` | Meaning |
| :--- | :--- |
| `G` | good signature from a known key |
| `U` | good signature, but the key is not in your allowed signers |
| `N` | no signature (or no allowed signers file configured) |
| `B` | bad signature: the commit was changed after signing |
| `E` | the signature cannot be checked (for example a missing GPG key) |

**On GitHub**, add the public key again under *Settings, SSH and GPG keys*, as a key of type **Signing Key** (an authentication key does not count). On **GitLab**, add it under *SSH Keys* with usage type "Signing" or "Authentication and signing". The commit email must be a verified email of your account.

> [!note] Signing in CI and for releases
> Pipelines that commit (version bumps, changelogs) sign with a bot's key or use the platform's own signing. Release artifacts and container images are signed separately, with tools like Sigstore `cosign`: see [[D13 - Secrets and Supply-Chain Security]].

**Practice:**

- [ ] Configure SSH signing, make a signed commit, and see `N` before and `G` after setting up allowed signers
- [ ] Sign a commit with a second key and see `U`
- [ ] Sign and verify an annotated tag with `git tag -v`

---

## 3. The pre-commit Framework

A hook in `.git/hooks/` is not committed, so every clone would need it set up by hand ([[Git for Sysadmins]] wrote one in shell). The **pre-commit** framework fixes that: the hooks are declared in `.pre-commit-config.yaml` in the repository, pinned to versions, and installed with one command.

```bash
# RHEL: python3 -m venv ~/.venvs/pre-commit && ~/.venvs/pre-commit/bin/pip install pre-commit
# Ubuntu: sudo apt install pre-commit    (or pipx install pre-commit)
pre-commit --version
```

`.pre-commit-config.yaml` (tested with pre-commit 4.7 and gitleaks 8.30.1):

```yaml
repos:
  - repo: https://github.com/pre-commit/pre-commit-hooks
    rev: v5.0.0
    hooks:
      - id: trailing-whitespace
      - id: end-of-file-fixer
      - id: check-yaml
      - id: check-added-large-files
      - id: detect-private-key
  - repo: https://github.com/gitleaks/gitleaks
    rev: v8.30.1
    hooks:
      - id: gitleaks
```

```bash
pre-commit install            # writes .git/hooks/pre-commit; each clone runs this once
pre-commit run --all-files    # run every hook on every file now
pre-commit autoupdate         # bump the pinned revs (review the diff like any change)
```

A commit with trailing spaces and a GitHub token in it, tested:

```text
trim trailing whitespace.................................................Failed
- hook id: trailing-whitespace
- files were modified by this hook
fix end of files.........................................................Passed
detect private key.......................................................Passed
Detect hardcoded secrets.................................................Failed
- hook id: gitleaks
```

The commit is not made. The whitespace hook fixed the file for you (stage it again); the secret you have to remove yourself. Hooks for other jobs plug in the same way: `shellcheck`, `yamllint`, `terraform fmt`, `ansible-lint`, `hadolint`.

**Practice:**

- [ ] Add the pre-commit configuration above to a repository and run `pre-commit run --all-files`

---

## 4. gitleaks: Scanning Changes, Files and History

gitleaks matches hundreds of known secret formats (cloud keys, tokens, private keys) plus high-entropy strings. It exits **1 when it finds something**, so it can block a hook or fail a pipeline. Tested with version 8.30.1:

```bash
gitleaks git --staged .         # what you are about to commit (what the hook runs)
gitleaks git .                  # every commit in the history
gitleaks dir .                  # files on disk, Git or not
gitleaks git -v --redact .      # details, with the secret masked
```

```text
Finding:     REDACTED
RuleID:      github-pat
File:        settings.py
Line:        1
Commit:      39ee020377219633f0216b5d29b3db1a96f73734
...
WRN leaks found: 1
```

**False positives**: a test fixture or an example key. Mark the line with a `gitleaks:allow` comment (tested: the staged scan then reports no leaks), or list the finding's **fingerprint** in a `.gitleaksignore` file. Do not turn rules off wholesale.

> [!warning] A local hook is not a control
> Tested: `git commit --no-verify` skips every hook and the commit with the secret is made. Afterwards, `pre-commit run --all-files` still **passed** the gitleaks hook, because that hook only scans staged changes, not history. Hooks catch honest mistakes early; the guarantee comes from:
> - **CI**: run `gitleaks git` on every pull request, as a required check
> - **The platform**: GitHub secret scanning with push protection and GitLab secret push protection (where your plan includes them) reject a push that contains a known secret format, and alert the issuer of many token types
> - **Not having long-lived secrets** to leak at all: short-lived credentials through OIDC, covered in [[D13 - Secrets and Supply-Chain Security]]

**Practice:**

- [ ] Try to commit a fake token and watch the hook block it; then mark a test value with `gitleaks:allow`
- [ ] Commit a fake token with `--no-verify` and find it with `gitleaks git .`

---

## 5. A Secret Was Pushed: What to Do, in Order

1. **Rotate it now.** Revoke the token or key at the issuer and create a new one. Assume it is already copied: public repositories are scanned by bots within minutes, and every clone and fork has it. **This step is the fix; everything after it is cleanup.**
2. **Check whether it was used**: the issuer's audit logs (cloud trail, token usage) for the time it was exposed.
3. **Remove it from the code going forward**: read it from the environment or a secret manager ([[Environment Variables]]); add the file to `.gitignore`.
4. **Decide whether to rewrite history.** Untracking the file is not enough: tested, after `git rm --cached settings.py` the token is still found in history. On a private repository with a rotated secret, many teams leave history alone. To remove it anyway, use `git filter-repo` on a **fresh clone** (it refuses to run on a working repository):

```bash
pip install git-filter-repo                 # or: sudo apt install git-filter-repo (Ubuntu)
git clone --no-local repo repo-clean && cd repo-clean
echo 'ghp_the_leaked_token==>REMOVED' > ../replacements.txt
git filter-repo --replace-text ../replacements.txt
git log -p | grep -c 'ghp_the_leaked_token'      # 0
gitleaks git .                                    # no leaks found
```

Tested: every commit from the one that added the secret onward gets a **new hash**, and filter-repo **removes the `origin` remote** so you cannot push the rewrite by accident. Pushing it means a force push of every branch and tag, everyone re-cloning, and on GitHub or GitLab a support request to purge cached views of old commits. That cost is why rotation, not rewriting, is the real fix.

**Practice:**

- [ ] Remove a fake token from history with `git filter-repo --replace-text` on a fresh clone

---

## 6. What You Will Stumble Upon at Work

- **"Unverified" on GitHub although you signed.** The key is uploaded as an authentication key only, or the commit email is not a verified email on your account.
- **Every commit shows `N` locally.** `gpg.ssh.allowedSignersFile` is not set; Git cannot verify SSH signatures without it.
- **`.env` committed "just for a minute".** Add `.env` to `.gitignore` in the first commit of every project, and commit an `.env.example` with placeholder values instead.
- **A secret in a container image or CI log**, not in Git. gitleaks scans files and Git; image scanners and log masking cover the rest ([[D13 - Secrets and Supply-Chain Security]]).
- **An AI assistant pasted a key into a file.** Assistants copy whatever is in their context. Keep secrets out of files they read, and let the hook and the CI scan catch the rest.

---

## Self-Check Questions

> [!question]- 1. Why is a commit's author name not proof of who wrote it?
> Anyone can set `user.name` and `user.email` to anything. Only a signature made with a key the author holds ties the commit to them.

> [!question]- 2. Which settings turn on SSH signing for all commits?
> `gpg.format ssh`, `user.signingkey <path to public key>` and `commit.gpgsign true` (plus `tag.gpgSign true` for tags).

> [!question]- 3. A correctly signed commit shows "No signature" locally. Why?
> `gpg.ssh.allowedSignersFile` is not configured; Git needs it to verify SSH signatures.

> [!question]- 4. What do `G`, `U` and `B` mean in `%G?`?
> `G`: good signature from a known key. `U`: good signature from a key that is not in allowed signers. `B`: bad signature, the commit was changed after signing.

> [!question]- 5. Why use the pre-commit framework instead of a script in `.git/hooks`?
> `.git/hooks` is not committed. The framework's configuration lives in the repository, pins hook versions, and installs the same hooks in every clone with `pre-commit install`.

> [!question]- 6. Why is a gitleaks pre-commit hook not enough?
> `git commit --no-verify` skips it, and it only scans staged changes, so `pre-commit run --all-files` does not find a secret already in history. CI scanning and platform push protection are the controls.

> [!question]- 7. A token was pushed to a public repository. What is the first thing you do?
> Revoke and rotate it at the issuer, immediately. Cleaning history comes later, if at all.

> [!question]- 8. Why is `git rm --cached` not enough to remove a leaked secret?
> It only stops tracking the file from now on. Every earlier commit still contains the secret, and every clone has those commits.

> [!question]- 9. What does `git filter-repo` change, and what does it require?
> It rewrites every commit from the one that introduced the secret onward, giving them new hashes. It must run on a fresh clone and removes the `origin` remote; publishing the result needs a force push and re-clones everywhere.

---

## Quick Cheat Sheet

| Task | Command |
| :--- | :--- |
| Sign with SSH | `git config --global gpg.format ssh` and `user.signingkey ~/.ssh/key.pub` |
| Sign everything | `git config --global commit.gpgsign true` and `tag.gpgSign true` |
| Allowed signers | `git config --global gpg.ssh.allowedSignersFile ~/.config/git/allowed_signers` |
| Verify | `git log --show-signature -1`, `git verify-commit HEAD`, `git tag -v v1.0.0` |
| Signature status | `git log --format='%h %G? %GS %s'` |
| Install hooks in a clone | `pre-commit install` |
| Run all hooks now | `pre-commit run --all-files` |
| Scan staged, history, files | `gitleaks git --staged .`, `gitleaks git .`, `gitleaks dir .` |
| Accept one finding | `# gitleaks:allow` on the line, or its fingerprint in `.gitleaksignore` |
| Remove a secret from history | `git filter-repo --replace-text replacements.txt` (fresh clone) |

---

## Connections

- **Parent:** [[D01 - Git and Version Control]]
- **Before this:** [[Git for Sysadmins]] (`.gitignore` and a hand-written pre-commit hook), [[SSH & Tunneling]] (SSH keys)
- **Related:** [[Commit Conventions, Tags & Releases]] (signed tags), [[Rewriting History & Recovering Work]]
- **Where this leads:** [[D06 - CI-CD]] (secret scanning as a required check), [[D13 - Secrets and Supply-Chain Security]] (secret managers, OIDC, signed artifacts)
