---
title: "Git for Sysadmins"
parent: "[[19 - Automation & Config Management]]"
status: sub-node
difficulty: medium
aliases:
  - "Git"
  - "Git for Sysadmins (Config Tracking, Safe Rollbacks & GitOps Basics)"
tags: [devops, linux, rhcsa, linux-plus, git, version-control, configuration-management, gitops, sysadmin]
category: Linux Roadmap
verified: 2026-12-17
---

# Git for Sysadmins (Config Tracking, Safe Rollbacks & GitOps Basics)

**Parent:** [[17 - Shell Programming]]

> [!info] Sub-Node Scope & Certification Focus (RHCSA EX200 + CompTIA Linux+ + Production Ops)
> Git isn't just for developers. The moment you have more than one server, or more than one person touching configuration, "who changed `sshd_config` and why?" becomes a daily question — and `/etc/` has no built-in answer. Putting configs, [[Ansible Basics|Ansible]] playbooks, and scripts under Git gives you **history, blame, safe rollback, and review** for free. This isn't an exam objective by name, but it underlies modern **"infrastructure as code"** / **GitOps** practice, and interviewers expect a sysadmin candidate to be comfortable with it.

> [!abstract] What you will be able to do after this note
> - Explain **why** `/etc` (or any config directory) belongs in version control
> - Track changes, inspect history, and find out **who changed what and when** (`log`, `diff`, `blame`)
> - Undo a bad change the **safe** way (`revert`) vs the **destructive** way (`reset --hard`), and know which to use when
> - Work with **branches** and resolve a real merge conflict
> - Push to and pull from a shared/central repository, and understand why a push can be **rejected**
> - Keep secrets out of a config repo with `.gitignore`, and catch mistakes with a **pre-commit hook**
> - Tag a known-good configuration state for fast, named rollback

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Not a named objective, but "manage system configuration" skills increasingly assume version control in real environments |
> | **CompTIA Linux+ (XK0-006)** | **4.4** Git. Topics: Git workflow: clone, commit, branches, merge and rebase, tags, stash/reset, `.gitignore` |
> | **LPIC-1 (v5.0)** | Not tested: version control is not in the 101/102 objectives |
> | **LFCS** | Essential Commands: Basic Git operations |
> | **DevOps/SRE roles (not a cert, near-universal expectation)** | "Config as code," GitOps, and code review of infrastructure changes are standard practice |

> [!warning] Exam tip
> No RHCSA/Linux+ exam task will ask you to use Git directly, but understanding `git diff`/`git log`/`git revert` is one of the fastest ways to **explain a change you made** during troubleshooting scenarios, and is exactly what real-world "show your work" expects. The one thing worth memorizing cold: **`revert` is safe for shared history, `reset --hard` is not** (Section 3).

---

## 0. Set Up a Practice Area

```bash
sudo dnf install -y git        # RHEL
sudo apt install -y git        # Ubuntu

git config --global user.name "Your Name"
git config --global user.email "you@example.com"
git config --global init.defaultBranch main

mkdir -p ~/gitlab/repo && cd ~/gitlab/repo
git init
mkdir -p etc/nginx etc/ssh
```

> [!note] What I tested
> Every example in this note is **real tested output**: committing config snapshots, a real `diff`/`blame`/`log -p` trail, a genuine `revert` vs `reset --hard` side-by-side comparison, a real merge **conflict** (with actual `<<<<<<<` markers) and its resolution, pushing to and cloning from a **bare** repository, a `.gitignore` pattern that didn't match what I expected (a real gotcha, kept in), a working **pre-commit hook** that blocked a bad commit, and a genuine **non-fast-forward push rejection** between two clones.

---

## 1. Why Put `/etc` (or Anything) in Git?

> [!model] Mental model: three places a change lives before others can see it
> A change moves through three places: your **working directory** (files as you edit them), the **staging area** (what will go into the next commit, chosen with `git add`), and the **history** (commits, permanent snapshots). `push` copies commits to a shared remote. Almost every Git question is "where is my change right now?", and `git status` answers it.

```flow
dir: right
title: Where a change lives
working directory | edited files
-> git add
staging area | the next commit
-> git commit
local history | permanent snapshot
-> git push
remote | shared with others
```

| Without version control | With Git |
| :--- | :--- |
| "I think someone changed the firewall rules last week" | `git log --oneline -- etc/firewalld/` shows exactly when, by whom, and the full diff |
| Rolling back means remembering what it used to say | `git revert` or `git checkout TAG -- file` restores it exactly |
| Change review means reading the live file and guessing | `git diff` shows precisely what changed, reviewable **before** applying |
| No link between "why" and "what changed" | The **commit message** carries the reasoning, permanently attached to the diff |
| Two admins' changes can silently overwrite each other | Git **detects and forces you to resolve** conflicting changes (Section 4) |

This is the whole idea behind **"infrastructure as code"**: configuration (and the scripts/playbooks that enforce it) lives in a repository, changes go through the same diff/review/commit discipline as application code, and the repository **is** the audit trail — see [[Ansible Basics]] for playbooks specifically, this note is the version-control layer underneath them (and under raw config files directly, where Ansible isn't in use yet).

**Practice:**

- [ ] Tag a commit, then `git checkout` that tag to confirm it reproduces the exact state

---

## 2. The Core Loop: `add`, `commit`, `diff`, `log`, `blame`

### 2.1 A tested example

```bash
cat > etc/nginx/nginx.conf <<'EOF'
worker_processes 2;
http {
    server {
        listen 80;
    }
}
EOF
cat > etc/ssh/sshd_config <<'EOF'
Port 22
PermitRootLogin yes
PasswordAuthentication yes
EOF

git add .
git commit -m "Initial config snapshot"
```
Then a real, security-relevant change:
```bash
sed -i 's/PermitRootLogin yes/PermitRootLogin no/; s/PasswordAuthentication yes/PasswordAuthentication no/' etc/ssh/sshd_config
git diff                      # SEE the change before committing it
```
Actual diff output:
```diff
--- a/etc/ssh/sshd_config
+++ b/etc/ssh/sshd_config
@@ -1,3 +1,3 @@
 Port 22
-PermitRootLogin yes
-PasswordAuthentication yes
+PermitRootLogin no
+PasswordAuthentication no
```
```bash
git add -A
git commit -m "Harden SSH: disable root login and password auth"
```
**This is the single most valuable habit**: `git diff` **before** every commit, reading exactly what you're about to record — catching a stray edit or an accidental extra change before it becomes permanent history.

### 2.2 `git log`: the audit trail

```bash
git log --oneline
```
```text
1ebca5e Harden SSH: disable root login and password auth
8aeb956 Initial config snapshot
```
```bash
git log -p -- etc/ssh/sshd_config      # full diff history of ONE file — a security review's best friend
```
I ran this on the SSH config and got the **complete history of every change to that one file**, each with its own diff — exactly what you'd hand an auditor who asks "prove nobody weakened SSH hardening since the last review."

### 2.3 `git blame`: who wrote this line, and when?

```bash
git blame etc/ssh/sshd_config
```
Tested output:
```text
^8aeb956 (Sysadmin 2026-12-07 11:23:21 +0200 1) Port 22
1ebca5ee (Sysadmin 2026-12-07 11:23:21 +0200 2) PermitRootLogin no
1ebca5ee (Sysadmin 2026-12-07 11:23:21 +0200 3) PasswordAuthentication no
```
Every **line** is annotated with the commit, author, and date that last touched it. This answers "who changed this specific setting?" directly, without manually walking through the whole log.

### 2.4 Tagging a known-good state

```bash
git tag -a v1.0-hardened -m "Baseline after SSH hardening"
git tag                                  # list tags
git show v1.0-hardened --stat            # what that tag points at
```
A tag is a **permanent, named bookmark** to a specific commit — invaluable for "this is the configuration state we validated and signed off on; here's exactly how to get back to it" (`git checkout v1.0-hardened`).

**Practice:**

- [ ] Initialize a repo, commit two tracked "config files," make a change, and read the `git diff` before committing it
- [ ] Run `git log --oneline` and `git log -p -- FILE` on that file's history
- [ ] Run `git blame` on a file with more than one commit touching it

---

## 3. Undoing Changes: `revert` (Safe) vs `reset --hard` (Destructive)

This is **the** distinction to internalize before touching Git on anything shared.

| | `git revert` | `git reset --hard` |
| :--- | :--- | :--- |
| What it does | Creates a **new commit** that undoes a previous one | **Erases** commits from history entirely, moving the branch pointer backward |
| History | Preserved — the mistake AND its correction are both visible forever | **Rewritten** — the "mistake" commit no longer exists at all |
| Safe on a branch others have already pulled? | **Yes** — everyone just gets one more commit | **No** — anyone who already has the old history is now out of sync, and re-pushing becomes a mess (force-pushes, confusion, potential data loss for others) |
| Working directory | Files updated to reflect the undo (as a normal commit) | Files **forcibly overwritten** to match the target commit — **uncommitted local changes are destroyed** |
| Use it for | Any mistake that's already been shared/pushed/deployed | Only on your **own, not-yet-shared** local commits (cleaning up before you push) |

### 3.1 `git revert` (tested)

```bash
echo "worker_processes 999999;" >> etc/nginx/nginx.conf
git add -A && git commit -m "Oops: bad worker_processes value"

git revert --no-edit HEAD
```
Real result:
```text
[main 4c7f840] Revert "Oops: bad worker_processes value"
 1 file changed, 1 deletion(-)
```
```bash
git log --oneline
```
```text
4c7f840 Revert "Oops: bad worker_processes value"
61ffd15 Oops: bad worker_processes value
1ebca5e Harden SSH: disable root login and password auth
8aeb956 Initial config snapshot
```
**All four commits still exist.** The mistake is right there in history, and so is its fix — exactly what you want for an auditable production system. The file content is back to correct, but nothing was erased.

### 3.2 `git reset --hard` (tested, on a throwaway copy)

Using a **copy** of the same repo (to show the contrast safely):
```bash
git log --oneline
# 4c7f840 Revert "Oops..."
# 61ffd15 Oops: bad worker_processes value
# 1ebca5e Harden SSH...
# 8aeb956 Initial config snapshot

git reset --hard HEAD~2
```
Real result:
```text
HEAD is now at 1ebca5e Harden SSH: disable root login and password auth
```
```bash
git log --oneline
```
```text
1ebca5e Harden SSH: disable root login and password auth
8aeb956 Initial config snapshot
```
**Two commits are simply gone** — not undone-and-recorded, **gone**, as if they never existed. `git status` afterward reported a perfectly clean working tree, because `reset --hard` doesn't leave any trace of what it discarded (no uncommitted changes, no conflict, nothing — the history just ends earlier now).

> [!failure] `reset --hard` on a shared branch is how teams lose each other's work
> If this repo had already been pushed and a colleague had pulled it, their local history still has the two "erased" commits. The next time *they* push, Git will refuse (Section 5) or, if someone force-pushes to "fix" it, **genuinely delete** whatever anyone else had built on top of those commits. `reset --hard` is a **local cleanup tool for commits nobody else has seen yet** — never a rollback tool for something already shared. For a shared/production config repo, `revert` is almost always the right answer.

**Practice:**

- [ ] Make a "bad" commit, then undo it with `git revert` and confirm both commits remain in `git log`
- [ ] On a throwaway copy, undo the same bad commit with `git reset --hard HEAD~1` and compare what `git log` looks like afterward

---

## 4. Branches and Merge Conflicts (Tested, Real Conflict)

A branch is a parallel line of commits — useful for trying a risky change without touching the main, trusted configuration until it's reviewed.

```bash
git checkout -b feature/open-port
# ... make a change, commit it ...
git checkout main
# ... someone else (or you) makes a DIFFERENT change to the SAME lines on main ...
git merge feature/open-port
```

### 4.1 A real conflict

I edited the **same line** (`listen 80;`) two different ways on two branches, then tried to merge:
```text
Auto-merging etc/nginx/nginx.conf
CONFLICT (content): Merge conflict in etc/nginx/nginx.conf
Automatic merge failed; fix conflicts and then commit the result.
```
```bash
git status
```
```text
Unmerged paths:
  (use "git add <file>..." to mark resolution)
	both modified:   etc/nginx/nginx.conf
```
Opening the file shows Git's actual conflict markers, inserted directly into the content:
```text
worker_processes 2;
http {
    server {
<<<<<<< HEAD
        listen 443 ssl;
=======
        listen 80;
        listen 8080;
>>>>>>> feature/open-port
    }
}
```
**`HEAD`** (above `=======`) is the current branch's version; **the label after `>>>>>>>`** is the branch being merged in. Resolve by hand-editing the file to the content you actually want, **removing all three marker lines**, then:
```bash
git add etc/nginx/nginx.conf
git commit                     # Git pre-fills a sensible "Merge ..." message
```
I resolved it by keeping both changes (TLS **and** the extra port), confirmed the markers were gone, and committed — a completely normal, expected part of collaborative config management, not an error state to panic over.

> [!tip] `git merge --abort` is always available
> If a conflict looks messier than expected, `git merge --abort` cleanly backs out of the merge attempt entirely, restoring the pre-merge state — no harm done, try again with more care (or ask the other author what they intended).

**Practice:**

- [ ] Create two branches that edit the same line differently, merge them, and resolve the resulting conflict by hand

---

## 5. Working With a Remote: Push, Clone, and Rejected Pushes (Tested)

A **bare repository** (no working directory, just the Git data) is the standard shape for a shared/central repo — this is what GitHub/GitLab host, and what you'd set up on an internal server for configs that multiple admins touch.

```bash
git init --bare /srv/git/configs.git          # on the shared server
git remote add origin /srv/git/configs.git    # or an ssh://.../https://... URL
git push -u origin main
git clone /srv/git/configs.git                # anyone else, elsewhere
```
I tested this exact flow locally (a bare repo standing in for a real server) — push, then a fresh `clone` elsewhere, and the clone had the full, correct history (`git log --oneline` matched exactly).

### 5.1 A genuine rejected push (tested)

Two independent clones each committed and tried to push:
```text
$ git push origin main          # second clone, AFTER the first clone already pushed
To /tmp/gl/central.git
 ! [rejected]        main -> main (fetch first)
error: failed to push some refs to '/tmp/gl/central.git'
hint: Updates were rejected because the remote contains work that you do not
hint: have locally. This is usually caused by another repository pushing to
hint: the same ref. If you want to integrate the remote changes, use
hint: 'git pull' before pushing again.
```
This is Git **protecting** you — it refuses to silently discard the first clone's already-pushed commit. The fix is exactly what the hint says:
```bash
git pull                 # fetch + merge (may create a merge commit, or conflict per Section 4)
git push origin main     # now succeeds
```
> [!failure] Never "fix" a rejected push with `--force` out of frustration
> `git push --force` **overwrites** the remote branch with your local history, discarding whatever commits existed there that you don't have — exactly the shared-history destruction described in Section 3.2. `git pull` (integrate, then push normally) is the correct response to a rejected push nearly every time. Reserve `--force` (or the safer `--force-with-lease`) for rare, deliberate history rewrites everyone involved has agreed to.

**Practice:**

- [ ] Create a bare repo, push to it, clone it fresh elsewhere, and confirm the history matches
- [ ] Reproduce a rejected push between two clones, then resolve it with `git pull`

---

## 6. Keeping Secrets Out: `.gitignore` and Pre-Commit Hooks

### 6.1 `.gitignore` (tested, including a real gotcha)

```bash
echo "*.key" > .gitignore
echo "secret" > etc/ssh/ssh_host_rsa_key     # a private key, named with a "_key" SUFFIX, not a ".key" extension
git status --short
```
Result:
```text
?? etc/ssh/ssh_host_rsa_key
```
> [!failure] `*.key` did NOT ignore `ssh_host_rsa_key` (tested gotcha)
> The pattern `*.key` matches files **ending in the literal extension `.key`** — `ssh_host_rsa_key` ends in `_key`, not `.key`, so it was **not** ignored and showed up as untracked (one accidental `git add -A` away from being committed). Real SSH host keys are named exactly this way (`ssh_host_rsa_key`, `ssh_host_ecdsa_key`, no `.key` suffix at all). The fix is to match what the files are **actually called**:
> ```text
> *.key
> ssh_host_*_key
> *.pem
> id_rsa
> id_ed25519
> *.env
> ```
> **Never assume a `.gitignore` pattern works — `git status --short` after writing one, every time**, exactly as I did here to catch the gap.

### 6.2 A pre-commit hook as a safety net (tested)

`.gitignore` only stops files from being **added by default** — an explicit `git add -f` (force) still works, and a teammate might not have the same `.gitignore` set up correctly. A **hook** enforces the rule at commit time, for everyone who runs it:
```bash
cat > .git/hooks/pre-commit <<'EOF'
#!/bin/bash
if git diff --cached --name-only | grep -q "_key$"; then
    echo "ERROR: refusing to commit a file that looks like a private key" >&2
    exit 1
fi
EOF
chmod +x .git/hooks/pre-commit
```
I force-added a key file and tried to commit anyway:
```text
$ git add -f etc/ssh/ssh_host_ecdsa_key
$ git commit -m "oops committing a key"
ERROR: refusing to commit a file that looks like a private key
```
The commit was **refused** (exit code 1) — exactly the "catch it before it's permanent" safety net a `.gitignore` alone can't fully provide. See [[Writing Scripts]] for more on writing robust Bash like this hook.

> [!note] Hooks are local and not cloned by default
> `.git/hooks/` lives outside the tracked content — cloning the repo does **not** bring your hooks with it. For a team-wide enforced hook, either commit the hook scripts elsewhere in the repo and have each person symlink/install them (a common lightweight convention), or use a dedicated tool (`pre-commit` framework, server-side hooks on the central Git server, or a CI pipeline check) so the rule applies even to someone who skipped the local setup step.

---

> [!lab] Lab `git-config`: Undo a bad config change with git
> The app in `/srv/app-config` stopped starting after a recent commit. Find the commit and its author (write the name in `/root/answers/git.txt`), undo it with `git revert` so the history keeps it, stop tracking the committed `secret.key` with a `.gitignore` (the file stays on disk), and push to the remote.
>
> ```bash
> lab setup git-config
> lab shell
> lab check git-config
> ```
>
> - [ ] Lab `git-config` passed

**Practice:**

- [ ] Write a `.gitignore`, deliberately pick a filename it does NOT match, and confirm with `git status --short`
- [ ] Write and test a pre-commit hook that blocks committing a file matching a pattern you choose

## 7. RHEL vs Ubuntu Differences

| Topic | RHEL / Rocky / Alma | Ubuntu / Debian |
| :--- | :--- | :--- |
| Package name | `git` | `git` |
| Typical config-as-code storage | Internal GitLab, or Red Hat's own tooling alongside Satellite/AAP | Internal GitLab/Gitea, or GitHub Enterprise |
| SELinux and repo files | A cloned repo's files need correct SELinux contexts if served by another process (e.g., a web server) — `restorecon` as usual ([[SELinux]]) | AppArmor rarely involved |
| Common pairing | `/etc` tracked in Git + **Ansible** playbooks referencing it, enforced via **AAP/Satellite** | Same pattern, often via self-hosted GitLab CI |

Git itself behaves identically on both — this is one of the few tools in this vault with **zero** distro-specific differences.

---

## 8. What You Will Stumble Upon at Work

- **`/etc` under Git via `etckeeper`.** A purpose-built tool (`etckeeper`) auto-commits `/etc` changes on every package install/upgrade, giving you the audit trail described in this note **without** remembering to `git add`/`commit` by hand after every edit. Common on both RHEL and Debian-family systems.
- **A "dotfiles" repo.** The same discipline applied to one's own shell config, Vim/tmux config, and aliases — personal infrastructure-as-code, usually a public GitHub repo admins reuse across every machine they touch.
- **Someone force-pushes over a colleague's work.** The single most common Git-related production incident in small teams — almost always from "fixing" a rejected push (Section 5.1) instead of pulling first.
- **Secrets end up in history even after being "removed."** Deleting a file in a new commit does **not** remove it from history — anyone can still `git log -p` or `git show` an old commit and find it. A real leak requires rewriting history (`git filter-repo`, BFG Repo-Cleaner) **and** rotating the actual credential; the rewrite alone is not sufficient once it's been pushed anywhere others could have pulled it.
- **Git as the backing store for GitOps deployment tools** (Flux, ArgoCD for Kubernetes; similar patterns for Ansible/Terraform elsewhere): the desired state lives in Git, a controller continuously reconciles the live system to match, and a config change is "deployed" by merging a pull request — no manual `ssh` + edit step at all.
- **Code review applied to infrastructure changes.** A pull/merge request for a firewall rule change, reviewed by a second engineer before merge, is now standard practice at any team past a handful of people — directly enabled by having configs in Git in the first place.
- **"Just `reset --hard` it" said about a shared branch.** Usually said by someone who hasn't yet lost a colleague's work this way. Section 3 is the fix for that conversation.

### Legacy vs Modern

| Legacy (you will still see this) | Modern (prefer for new work) |
| :--- | :--- |
| `cp sshd_config sshd_config.bak.2024` before every edit | `git commit` with a meaningful message |
| Emailing a diff or a whole config file for review | A merge/pull request, reviewed and commented on in Git tooling |
| "Who changed this?" answered by asking around | `git blame` / `git log -p` |
| Manual, remembered rollback ("I think it used to say...") | `git revert` to an exact, known-good prior state |
| Config changes applied directly, then documented (if at all) afterward | Change committed to Git first, then applied (often automatically, via GitOps/CI) |
| One golden, undocumented `/etc` on a bastion server | `etckeeper`-tracked `/etc`, or configs generated entirely from an Ansible/Git source of truth |

> [!failure] Common mistakes (summary)
> 1. Using `reset --hard` to "undo" a commit that's already been pushed/shared.
> 2. Force-pushing to resolve a rejected push instead of pulling first.
> 3. Assuming a `.gitignore` pattern works without checking `git status` afterward.
> 4. Believing a deleted file is actually gone from history (it isn't — it's in every earlier commit).
> 5. Committing without reading `git diff` first.
> 6. Not tagging known-good states, making "go back to what we know worked" harder than it needs to be.
> 7. Relying only on a local pre-commit hook for secret-scanning, with no server-side/CI backstop.
> 8. Panicking at merge conflict markers instead of simply editing them out and committing the resolution.

---

## 9. Self-Check Questions

> [!question]- What's the key difference between `git revert` and `git reset --hard`, and when would you use each?
> `revert` creates a **new commit** undoing a previous one, preserving all history — safe for anything already shared/pushed. `reset --hard` **erases** commits entirely and rewrites history — only safe for your own local, not-yet-shared commits.

> [!question]- Your `git push` is rejected with "Updates were rejected because the remote contains work that you do not have." What's the correct next step?
> `git pull` to integrate the remote's changes first (resolving any conflict that results), then push again. Force-pushing instead would discard the remote's commits.

> [!question]- Why doesn't deleting a secret in a new commit actually remove it from the repository?
> Git preserves every prior commit; the secret still exists in the history before the deletion and can be found with `git log -p` or `git show` on an earlier commit. True removal requires rewriting history and rotating the credential.

> [!question]- What do `<<<<<<<`, `=======`, and `>>>>>>>` mean in a file after a failed merge?
> They mark a conflict: content between `<<<<<<<` and `=======` is the current branch's version (labeled `HEAD`), and content between `=======` and `>>>>>>>` is the incoming branch's version. Resolve by editing to the desired final content and removing all three marker lines.

> [!question]- Why might a `.gitignore` pattern like `*.key` fail to ignore a real file like `ssh_host_rsa_key`?
> `*.key` only matches filenames ending in the literal `.key` extension. `ssh_host_rsa_key` ends in `_key` with no dot, so it doesn't match — always verify a new `.gitignore` entry with `git status --short`.

> [!question]- What's the purpose of a pre-commit hook, and what's its main limitation as a security control?
> It runs automatically before a commit is recorded and can block it (e.g., refusing to commit anything that looks like a private key). Its limitation: hooks live in `.git/hooks/` and are **not** cloned with the repository, so they only protect whoever has installed them locally — a server-side or CI check is needed to enforce the rule for everyone.

> [!question]- What does `git tag -a NAME -m "message"` give you that a commit message alone doesn't?
> A permanent, human-readable, named pointer to a specific commit, making it trivial to return to ("checkout") a known-good state later without hunting through `git log` for the right hash.

> [!question]- What does `git blame FILE` show you, line by line?
> The commit, author, and date that most recently changed each individual line of the file.

> [!question]- Why is `git diff` before `git commit` considered a critical habit, not just a nice-to-have?
> It's the last chance to catch an unintended change (a stray edit, an accidental extra modification) before it becomes a permanent part of the project's history.

> [!question]- What tool auto-commits `/etc` changes on package install/upgrade, giving you Git's audit trail without manual commits?
> `etckeeper`.

---

## Advanced Topics

> [!warning] Beyond the exam
> Not required for RHCSA/Linux+; useful once Git becomes the backbone of how a team manages infrastructure.

### A1. Removing a Secret From History Entirely

```bash
# Modern, recommended tool (not built into git itself, installed separately):
git filter-repo --path etc/ssh/ssh_host_rsa_key --invert-paths
```
This rewrites **every** commit that ever touched the file, changing every commit hash downstream of the earliest one affected. Anyone with a clone must re-clone or carefully rebase — this is a disruptive, coordinated operation, not a quick fix. **The leaked credential must still be rotated**; rewriting history only removes it from future clones, not from anyone who already pulled it, cached it, or forked it elsewhere.

### A2. Signed Commits and Tags

```bash
git config --global commit.gpgsign true
git commit -S -m "Signed config change"
git tag -s v2.0-hardened -m "Signed release tag"
git log --show-signature -1
```
Proves a commit/tag genuinely came from the holder of a specific GPG key — relevant where configuration-change provenance needs to be cryptographically verifiable (regulated environments, supply-chain-security-conscious teams).

### A3. `git worktree`: Multiple Checkouts, One Repository

```bash
git worktree add ../repo-hotfix hotfix-branch
```
Lets you have **two working directories** from the same repository checked out to different branches simultaneously — useful for testing an emergency hotfix against `main` while a long-running feature branch stays checked out elsewhere, without stashing/switching back and forth.

### A4. Server-Side Hooks and Branch Protection

A bare repository can run its own hooks (`pre-receive`, `update`) that run on the **server**, regardless of what any client has configured locally — this is how "no one may force-push to `main`" or "every commit must pass CI before merge" is actually enforced in practice (GitHub/GitLab branch protection rules are a hosted implementation of exactly this concept).

### A5. `git bisect`: Finding Which Commit Broke Something

```bash
git bisect start
git bisect bad                    # current state is broken
git bisect good v1.0-hardened     # this known tag was fine
# Git checks out commits via binary search; test each, tell it good/bad
git bisect good   # or: git bisect bad
# ... repeats until Git identifies the exact commit that introduced the problem
git bisect reset
```
Invaluable when "something in the last 50 commits to our config repo broke the service" and you don't want to manually check each one.

---

## Quick Cheat Sheet

```bash
# ---- setup ----
git config --global user.name "Name"    git config --global user.email "e@x.com"
git init          git init --bare /path/to/central.git

# ---- core loop ----
git add FILE / -A              git commit -m "message"
git diff                       # unstaged changes
git diff --cached              # staged changes, not yet committed
git status                     git status --short
git log --oneline              git log -p -- FILE       git blame FILE
git tag -a NAME -m "msg"        git show TAG --stat

# ---- undo ----
git revert --no-edit COMMIT       # SAFE: new commit that undoes one, history intact
git reset --hard COMMIT           # DESTRUCTIVE: erases history — local, unshared commits only
git reset FILE                    # unstage a file (keeps the working-tree change)
git merge --abort                 # back out of a conflicted merge cleanly

# ---- branching / merging ----
git checkout -b NAME            git checkout main          git merge BRANCH
#  conflict markers: <<<<<<< HEAD / ======= / >>>>>>> BRANCH
#  resolve by hand-editing, remove ALL markers, then: git add FILE && git commit

# ---- remotes ----
git remote add origin URL      git push -u origin main      git clone URL
git pull                        # fetch + merge — the fix for a rejected push
# NEVER `git push --force` to resolve a normal rejection

# ---- secrets ----
# .gitignore: match the file's REAL name, verify with: git status --short
# .git/hooks/pre-commit : executable script, non-zero exit BLOCKS the commit
```

---

## Connections

- **Parent Node:** [[17 - Shell Programming]]
- **Related:** [[Ansible Basics]] (playbooks live in Git too), [[Writing Scripts]] (hooks are shell scripts), [[Backups]] (Git history is itself a form of versioned backup for text config), [[SELinux]] (contexts on cloned/served repo files), [[Super User]] (who has push access to a central repo is a privilege decision)
