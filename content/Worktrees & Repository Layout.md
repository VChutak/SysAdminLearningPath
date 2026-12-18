---
title: "Worktrees & Repository Layout"
parent: "[[D01 - Git and Version Control]]"
order: 5
status: sub-node
difficulty: easy
aliases:
  - "Git Worktrees"
  - "Monorepo vs Polyrepo"
  - "Git Submodules"
  - "Git LFS"
tags: [devops, git, version-control, worktree, monorepo, submodules, sparse-checkout, git-lfs, ai-agents]
category: DevOps Roadmap
verified: 2026-12-15
---

# Worktrees & Repository Layout

**Parent:** [[D01 - Git and Version Control]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> Two questions about the shape of your Git setup. On your machine: how do you work on several branches at once without stashing and switching all day? (Worktrees, which is also how AI coding agents work in parallel.) Across the organisation: one big repository or many small ones, and how do you share code, large files and huge trees between them?

> [!abstract] What you will be able to do after this note
> - Check out several branches at once with **`git worktree`**, and clean worktrees up
> - Give each AI agent or long-running task its **own worktree and branch**
> - Weigh **monorepo vs polyrepo** for a team, and know what each one demands from CI
> - Add, clone and update a **submodule**, and know its traps
> - Check out only part of a large repository with **sparse checkout** and a **partial clone**
> - Keep large binaries out of history with **Git LFS**

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA, Linux+, LPIC-1, LFCS** | Not tested |
> | **DevOps and platform roles** | Repository layout decides how CI, ownership and releases work; worktrees are everyday tooling |

---

## 0. Set Up a Practice Area

```bash
mkdir -p ~/lab-layout && cd ~/lab-layout && git init -q -b main app && cd app
git config user.name Lab && git config user.email lab@example.com
mkdir -p services/api services/web infra docs
for d in services/api services/web infra docs; do echo x > "$d/README"; done
git add . && git commit -qm "Initial layout"
```

---

## 1. Worktrees: Several Branches Checked Out at Once

> [!model] Mental model: one repository, several checked-out folders
> All of a repository's history lives in one `.git` object store. A **worktree** is an extra folder that checks out a different branch from that same store, so you can work on a fix while a long build or an AI agent runs in another folder, without a second clone or constant stashing. Each branch can be checked out in only one worktree at a time.

```layers
title: Worktrees share one object store
~/repo | main ;; ~/repo-hotfix | fix/login ;; ~/repo-agent | feat/report
.git object store | all commits and branches, shared by every worktree
```

Without worktrees, an urgent fix in the middle of a feature means `git stash`, `git switch`, fix, switch back, `git stash pop`, and rebuilding everything twice. A **worktree** is a second working directory attached to the same repository: same history and objects, a different branch checked out. Tested:

```bash
git worktree add -b fix/login ../app-fix-login       # new branch, new directory
git worktree list
# /home/you/lab-layout/app            e041e48 [main]
# /home/you/lab-layout/app-fix-login  e041e48 [fix/login]

cd ../app-fix-login
echo fix > services/api/login.py && git add . && git commit -qm "Fix login"
cd ../app
git branch -v              # the commit is visible here at once: one repository
# + fix/login a585983 Fix login
# * main      e041e48 init
```

Rules Git enforces (tested):

- **A branch can be checked out in only one worktree.** `git switch fix/login` in the main directory fails with `'fix/login' is already used by worktree at '.../app-fix-login'`. To look at a branch that is checked out elsewhere, use `git worktree add --detach ../app-review main`.
- **`git worktree remove` refuses** when the worktree has changes: `contains modified or untracked files, use --force to delete it`.
- A worktree directory deleted with `rm -rf` leaves an entry behind; `git worktree prune` cleans it up.

Good uses: a hotfix next to an unfinished feature; reviewing a colleague's pull request while your build runs; a long test run on one branch while you keep working on another; comparing two versions side by side.

> [!tip] Worktrees and AI agents
> Coding agents that run in parallel each get their **own worktree on their own branch** (Claude Code, for example, can start a session in a new worktree). The agents cannot overwrite each other's files or your uncommitted work, and each one's result arrives as a branch you review and merge through a pull request ([[Branching Workflows & Pull Requests]]). When a task is done or abandoned, `git worktree remove` and `git branch -D` clean it up completely.

**Practice:**

- [ ] Create a worktree for a fix branch, commit there, and see the commit from the main directory
- [ ] Try to switch to a branch that is checked out in another worktree; then add a `--detach` worktree instead
- [ ] Remove a worktree with uncommitted changes (see the refusal), and prune one deleted with `rm -rf`

---

## 2. Monorepo or Polyrepo

**Monorepo**: many services, libraries and the infrastructure code in one repository. **Polyrepo**: one repository per service or library.

| | Monorepo | Polyrepo |
| :--- | :--- | :--- |
| A change across services | one pull request, one review, one merge | one PR per repository, merged in the right order |
| Sharing code | import it directly | publish versioned packages, then bump versions everywhere |
| Ownership and permissions | by path, with `CODEOWNERS` | by repository |
| CI | must build and test **only what changed** (path filters, a build system like Bazel, Nx, Turborepo or Pants) | simple per repository; cross-repository testing is the hard part |
| Releases | per service, from tags with prefixes (`api/v1.4.0`) or by deploying every merge | per repository, plain tags |
| Scale problems | clone size, CI time, tooling | version drift, dependency updates across dozens of repositories |
| Typical users | Google, Meta and many platform teams; small teams by default | many microservice organisations; open-source projects |

There is no universal answer; most teams sit in between, for example one repository per product plus a separate infrastructure repository. Questions that decide it: How often do changes span several services? Can CI run only what changed? Who must be able to read what?

**Practice:**

- [ ] Write down, for a team you know, whether a monorepo or polyrepo fits better, and why

---

## 3. Submodules: Another Repository Inside Yours

A **submodule** pins another repository at an exact commit, in a subdirectory. Tested with a local repository (the URL below is an example):

```bash
git submodule add https://git.example.com/platform/scripts.git vendor/scripts
cat .gitmodules
# [submodule "vendor/scripts"]
#   path = vendor/scripts
#   url = https://git.example.com/platform/scripts.git
git submodule status
#  20b090a142d608932d3b08ed1ce175058ffe360a vendor/scripts (heads/main)
git commit -m "Add scripts as a submodule"
```

The traps, all from real use:

- **A plain `git clone` leaves the submodule directory empty** (tested). Clone with `git clone --recurse-submodules`, or run `git submodule update --init` afterwards.
- **The parent repository records a commit, not a branch.** New commits in the submodule's repository change nothing until someone runs `git submodule update --remote` and commits the new pointer.
- **Detached HEAD inside the submodule** after every update: commits made there are easy to lose ([[Rewriting History & Recovering Work]]).
- CI must check out submodules too (and have access to their repositories).

Alternatives: a **package** (versioned, through a registry), a **subtree** (`git subtree` copies the other repository's history into a subdirectory, so plain clones just work), or simply **vendoring** a copy. For Terraform and Ansible, their own module and role sources pinned to a Git tag do this job better.

**Practice:**

- [ ] Add a submodule, clone the repository without and with `--recurse-submodules`

---

## 4. Huge Repositories: Partial Clone and Sparse Checkout

When a repository is too large to clone and check out whole:

```bash
git clone --filter=blob:none --no-checkout https://git.example.com/acme/monorepo.git
cd monorepo
git sparse-checkout set services/api infra       # only these directories (cone mode)
git checkout main
ls                    # infra  services   (only services/api inside services)
git sparse-checkout add docs                     # widen later
git sparse-checkout disable                      # everything again
```

- **Partial clone** (`--filter=blob:none`): all commits and trees, but file contents only when needed. Requires server support: GitHub and GitLab have it; a plain path or `file://` URL does not (tested: `filtering not recognized by server, ignoring`).
- **Sparse checkout**: the working directory contains only the listed directories. The sparse checkout itself was tested on such a clone.
- **Shallow clone** (`--depth 1`): only the latest commit. Fine for CI builds; no history for `log`, `blame` or `bisect`.

**Practice:**

- [ ] Do a sparse checkout of two directories and widen it with `sparse-checkout add`

---

## 5. Large Files: Git LFS

Git keeps every version of every file forever. Commit a 2 GB ISO and every clone downloads 2 GB, even after you delete it. **Git LFS** stores large files on an LFS server and commits only a small pointer. Tested:

```bash
# RHEL: sudo dnf install git-lfs        Ubuntu: sudo apt install git-lfs
git lfs install                  # once per user (adds the LFS filters to ~/.gitconfig)
git lfs track "*.iso"
cat .gitattributes
# *.iso filter=lfs diff=lfs merge=lfs -text
git add .gitattributes big.iso && git commit -m "Add installer image"
git lfs ls-files
# dc2c48b500 * big.iso
git show HEAD:big.iso            # what Git itself stores
# version https://git-lfs.github.com/spec/v1
# oid sha256:dc2c48b500923c11615d9ae29afd740f1fbd5d3d41d8af8ed335a67aa49fd531
# size 300000
```

Commit `.gitattributes` **before** the large files. Files already in history stay there; moving them needs `git lfs migrate`, which rewrites history. Hosting plans limit LFS storage and bandwidth, and build artifacts and release binaries belong in an artifact registry, not in Git at all ([[D06 - CI-CD]]). The `check-added-large-files` hook ([[Signed Commits & Secret Scanning]]) stops accidents.

**Practice:**

- [ ] Track `*.iso` with Git LFS and look at what `git show HEAD:file.iso` returns

---

## 6. What You Will Stumble Upon at Work

- **"fatal: '...' is already used by worktree"** when switching branches: that branch is checked out in another worktree. `git worktree list` shows where.
- **An empty `vendor/` directory after cloning**: a submodule. `git submodule update --init --recursive`.
- **CI in a monorepo takes an hour for a one-line change.** It builds everything: add path filters or a build tool that knows the dependency graph.
- **A clone that takes 20 minutes**: someone committed large files years ago. Partial clone helps now; `git lfs migrate` or `git filter-repo` fixes history, at the cost of a rewrite.
- **Pointer files instead of images** in a checkout: Git LFS is not installed on that machine. `git lfs install && git lfs pull`.

---

## Self-Check Questions

> [!question]- 1. What is a worktree, and what does it share with the main checkout?
> A second working directory attached to the same repository. It shares all history, objects and branches; only the checked-out branch and the working files differ.

> [!question]- 2. Why can the same branch not be checked out in two worktrees?
> Committing in one would move the branch under the other's working files. Git refuses; use `--detach` to look at the same commit.

> [!question]- 3. Why do parallel AI agents each get their own worktree?
> They cannot overwrite each other's files or your uncommitted work, and each agent's result is a separate branch to review and merge, or to delete with its worktree.

> [!question]- 4. Name one strength and one cost of a monorepo.
> Strength: a change across services is one pull request, and code is shared without publishing packages. Cost: CI must build only what changed, and clones and tooling must cope with the size.

> [!question]- 5. You cloned a repository and `vendor/lib` is empty. Why, and how do you fix it?
> It is a submodule, and a plain clone does not fetch submodules. Run `git submodule update --init` (or clone with `--recurse-submodules`).

> [!question]- 6. What does the parent repository store for a submodule?
> The path and URL (in `.gitmodules`) and the exact commit of the submodule, not a branch.

> [!question]- 7. What is the difference between a partial clone and a sparse checkout?
> A partial clone (`--filter=blob:none`) downloads file contents only when needed; a sparse checkout limits which directories appear in the working directory. They are often used together.

> [!question]- 8. How does Git LFS keep large files out of history?
> Git commits a small pointer file (version, sha256 and size); the real content is stored on an LFS server and downloaded on checkout.

> [!question]- 9. Why must `.gitattributes` be committed before the large files?
> LFS only handles files that match its patterns when they are added. Files committed before that are stored by Git itself and stay in history unless you rewrite it with `git lfs migrate`.

---

## Quick Cheat Sheet

| Task | Command |
| :--- | :--- |
| New worktree with a new branch | `git worktree add -b fix/x ../app-fix-x` |
| Look at a branch checked out elsewhere | `git worktree add --detach ../app-review main` |
| List, remove, clean up | `git worktree list`, `git worktree remove ../dir`, `git worktree prune` |
| Add a submodule | `git submodule add <url> path` |
| Clone with submodules | `git clone --recurse-submodules <url>` |
| Fetch submodules after cloning | `git submodule update --init --recursive` |
| Move a submodule to its latest commit | `git submodule update --remote path`, then commit |
| Partial clone, sparse checkout | `git clone --filter=blob:none --no-checkout <url>`, `git sparse-checkout set dir1 dir2` |
| Only the latest commit | `git clone --depth 1 <url>` |
| Track large files | `git lfs install`, `git lfs track "*.iso"`, commit `.gitattributes` |
| List LFS files | `git lfs ls-files` |

---

## Connections

- **Parent:** [[D01 - Git and Version Control]]
- **Before this:** [[Git for Sysadmins]], [[Branching Workflows & Pull Requests]]
- **Related:** [[Rewriting History & Recovering Work]] (detached HEAD), [[Signed Commits & Secret Scanning]] (`check-added-large-files`), [[AI-Assisted Administration]]
- **Where this leads:** [[D06 - CI-CD]] (path filters and building only what changed), [[D07 - Infrastructure as Code]] (modules pinned to Git tags)
