---
title: "Branching Workflows & Pull Requests"
parent: "[[D01 - Git and Version Control]]"
order: 1
status: sub-node
difficulty: medium
aliases:
  - "Pull Requests"
  - "Trunk-Based Development"
  - "Code Review"
tags: [devops, git, version-control, pull-request, code-review, trunk-based-development, branch-protection]
category: DevOps Roadmap
verified: 2026-12-15
---

# Branching Workflows & Pull Requests

**Parent:** [[D01 - Git and Version Control]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> [[Git for Sysadmins]] covers Git on your own: commit, branch, merge, push. This note is about Git in a team: how changes travel from a branch to `main` through a pull request, why most teams work on short-lived branches off one trunk, and how to keep a shared branch safe without slowing everyone down.

> [!abstract] What you will be able to do after this note
> - Explain **trunk-based development** and why most teams moved away from GitFlow
> - Choose between a **merge commit, squash merge and rebase merge**, and say what each does to history
> - Keep a branch current with `git pull --rebase` and resolve a **rejected push**
> - Rewrite your own pushed branch safely with `--force-with-lease --force-if-includes`, never plain `--force`
> - Open, review and merge a **pull request** that is small enough to review well
> - Protect `main` with **branch protection or rulesets**, required checks and `CODEOWNERS`

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA Linux+ (XK0-006)** | **4.4** Git: branches, merge and rebase |
> | **RHCSA, LPIC-1, LFCS** | Not tested: team workflows are not exam objectives |
> | **DevOps and platform roles** | Expected from day one: every change to code, pipelines and infrastructure goes through a reviewed pull request |

---

## 0. Set Up a Practice Area

A bare repository plays the server (GitHub, GitLab); two clones play two people.

```bash
mkdir -p ~/lab-git-team && cd ~/lab-git-team
git init -q --bare -b main origin.git
git clone -q origin.git alice && git clone -q origin.git bob
git -C alice config user.name Alice; git -C alice config user.email alice@example.com
git -C bob config user.name Bob;     git -C bob config user.email bob@example.com
cd alice && echo base > README && git add . && git commit -qm "Initial commit" && git push -q origin main
cd ../bob && git pull -q origin main
```

---

## 1. Trunk-Based Development

> [!model] Mental model: short-lived branches that come home every day or two
> Trunk-based development keeps `main` always releasable and makes every branch small and short-lived: branch, make one focused change, open a pull request, let CI and a reviewer check it, merge, delete the branch. Long-lived branches drift away from `main` and turn merging into a project of its own. The merge method (merge commit, squash, rebase) only decides how that history looks afterwards.

```flow
dir: right
title: The life of a short-lived branch
branch from main | one focused change
->
small commits | push often
-> open PR
CI and review | required checks
-> merge
main | branch deleted
```

One long-lived branch, `main` (the trunk), is always releasable. Every change is a **short-lived branch** off `main`, merged back within a day or two through a pull request. Releases are tags on `main` (see [[Commit Conventions, Tags & Releases]]); unfinished work hides behind a **feature flag** instead of living on a branch for weeks.

```text
main   ──●────●────●────●────●────●──   always deployable
           \  /      \  /     \  /
            ●●        ●●       ●●        branches live hours to a few days
```

**Why it won.** The longer a branch lives, the more it drifts from `main` and the more painful the merge. Small changes are easier to review, easier to test and easier to roll back. The DORA research on software delivery links trunk-based development with higher deployment frequency and lower change failure rates.

**GitFlow** (2010) uses long-lived `develop` and `release/*` branches next to `main`, plus `feature/*` and `hotfix/*`. It suits software shipped in numbered versions to customers who install it, where several versions are supported at once. For a service you deploy yourself many times a day, it adds merges and waiting without adding safety; its own author added a note in 2020 recommending simpler workflows for continuously delivered software.

| | Trunk-based | GitFlow |
| :--- | :--- | :--- |
| Long-lived branches | `main` only | `main`, `develop`, `release/*` |
| Branch lifetime | hours to days | days to weeks |
| Unfinished features | behind feature flags | on their branches |
| Releases | tags on `main` | `release/*` branches merged to `main` |
| Fits | services deployed continuously | boxed software with several supported versions |

> [!note] Release branches are still fine
> Trunk-based teams that must patch an old version cut a `release/1.4` branch **from a tag** when they need it, and cherry-pick fixes from `main` into it ([[Rewriting History & Recovering Work]]). The fix always lands on `main` first.

---

## 2. Three Ways to Merge a Pull Request

GitHub and GitLab offer all three; a repository usually allows only one or two.

```bash
cd ~/lab-git-team/alice
git switch -c feature/greeting
for i in 1 2 3; do echo "line $i" >> greeting.txt; git add .; git commit -qm "WIP $i"; done
git switch main
```

**Merge commit** (`git merge --no-ff`): keeps every commit of the branch and adds a merge commit with two parents. Full history, but `main` fills with "WIP" commits and the graph becomes hard to read.

**Squash merge** (`git merge --squash` then one commit): the whole branch becomes **one commit** on `main`. Tested:

```bash
git merge --squash feature/greeting
git commit -qm "Add greeting (#12)"
git log --oneline --graph
# * f60f695 Add greeting (#12)
# * 20f6d29 Initial commit
git push -q origin main
```

**Rebase merge** (fast-forward after a rebase): replays each commit of the branch on top of `main`, no merge commit. Linear history that keeps the individual commits, so each one must be clean.

| | Merge commit | Squash | Rebase |
| :--- | :--- | :--- | :--- |
| Commits on `main` per PR | all + 1 merge | 1 | all |
| History | graph | linear | linear |
| `git revert` of the whole PR | `revert -m 1 <merge>` | `revert <commit>` | one revert per commit |
| Good when | commits matter individually and the graph is useful | the PR is the unit of change (most teams) | every commit is clean and meaningful |

> [!tip] A sensible default
> Squash merges with the pull request title as the commit message: `main` gets one well-named commit per change, `git log --oneline` reads like a changelog, and reverting a change is one command.

`git merge --ff-only` refuses whenever a fast-forward is not possible, which is a good setting for `git pull` on `main` (`git config --global pull.ff only`):

```bash
git merge --ff-only other-branch
# fatal: Not possible to fast-forward, aborting.
```

**Practice:**

- [ ] Merge the same three-commit branch as a merge commit, a squash and a rebase; compare `git log --oneline --graph`

---

## 3. Keeping Up With `main`: Rejected Pushes and `pull --rebase`

Bob commits while Alice pushes first; Bob's push is rejected (tested):

```bash
cd ~/lab-git-team/bob
echo b > bob.txt && git add . && git commit -qm "Bob change"
git push origin main
#  ! [rejected]        main -> main (fetch first)
# hint: Updates were rejected because the remote contains work that you do not
```

`git pull` would merge and create a "Merge branch 'main' of ..." commit. **`git pull --rebase`** replays Bob's commit on top of what is on the server, keeping history linear:

```bash
git pull --rebase -q origin main
git log --oneline
# 2fdefb9 Bob change
# f60f695 Add greeting (#12)
# 20f6d29 Initial commit
git push -q origin main
```

Make it the default: `git config --global pull.rebase true`. On a feature branch, `git rebase origin/main` (after `git fetch`) does the same: your branch now starts from the current `main`, and conflicts are resolved once, commit by commit.

**Practice:**

- [ ] Get a push rejected, then fix it with `git pull --rebase`

---

## 4. Rewriting a Pushed Branch: `--force-with-lease --force-if-includes`

After rebasing a branch you already pushed, a normal push is rejected because history changed. **Never use plain `--force`** on a branch someone else may have pushed to: it overwrites their commits without a word.

`--force-with-lease` pushes only if the remote branch is still where your last fetch saw it. Tested: Bob pushed after Alice's last fetch, so the lease is stale and the push is refused; plain `--force` silently threw Bob's commit away.

```bash
git push --force-with-lease origin main
#  ! [rejected]        main -> main (stale info)
git push --force origin main
#  + 7a945e5...7283c60 main -> main (forced update)      # Bob's commit is gone
```

The catch: an editor or IDE that runs `git fetch` in the background updates `origin/main` for you, and the lease then passes even though you never looked at Bob's commit. **`--force-if-includes`** (Git 2.30 or later) also checks that your branch contains what you fetched. Tested after a background fetch:

```bash
git push --force-with-lease origin main
#  + ae5d64e...4a0bd49 main -> main (forced update)       # lease alone: Bob's work lost
git push --force-with-lease --force-if-includes origin main
#  ! [rejected]        main -> main (remote ref updated since checkout)
```

Make the safe form short to type:

```bash
git config --global alias.pushf 'push --force-with-lease --force-if-includes'
```

> [!warning] Rewrite only your own branches
> Rebase and force-push your own feature branch freely. Never rewrite `main` or a branch others build on; protect `main` so nobody can (section 6).

**Practice:**

- [ ] Build the practice area (two clones and a bare "server") and push from both
- [ ] Show that `--force-with-lease` refuses after someone else pushed, and that plain `--force` does not
- [ ] Reproduce the background-fetch case and see `--force-if-includes` refuse

---

## 5. Pull Requests That Get Reviewed Well

A pull request (GitHub) or merge request (GitLab) is a proposal to merge a branch, with a discussion, review and automated checks attached.

**Keep it small.** Reviewers find far more problems in 200 changed lines than in 2,000; a huge PR gets a skim and an approval. Split refactoring from behaviour changes, and land a large feature as a series of small PRs behind a feature flag.

**Write the description for the reviewer:**

```markdown
## What and why
Raise the nginx worker_connections limit to 4096: the 502s on 2026-12-10
came from running out of connections (graph linked in the incident).

## How to verify
nginx -t passes; load test at 3x peak shows no 502s.

## Risk and rollback
Memory per worker grows by about 2 MB. Roll back by reverting this PR.
```

**Review checklist:** does it do what the description says; is it tested; what happens when it fails; is anything secret, hardcoded or environment-specific; would you be able to undo it at 3 a.m.

**Draft pull requests** show work in progress and run CI without asking for review. **Stacked pull requests** (B branches off A, C off B) keep each review small when changes depend on each other; when A merges, rebase B onto `main`.

The GitHub CLI does the same from the terminal (`gh pr create --fill`, `gh pr checkout 12`, `gh pr review --approve`, `gh pr merge --squash`); GitLab has `glab mr create`.

**Practice:**

- [ ] Write a pull request description with what, why, how to verify, and how to roll back

---

## 6. Protecting `main`: Rules, Required Checks and `CODEOWNERS`

Set these on the server, in the repository settings (GitHub: **rulesets** or branch protection rules; GitLab: **protected branches** and merge request approvals):

- **Require a pull request** before merging: no direct pushes to `main`
- **Require approvals** (one or two), and dismiss approvals when new commits are pushed
- **Require status checks** to pass: the CI pipeline, tests, linting, secret scanning ([[Signed Commits & Secret Scanning]])
- **Require the branch to be up to date** with `main` before merging, or use a **merge queue**, which tests each PR on top of the ones merging before it
- **Block force pushes and deletion** of `main`
- **Require signed commits** if your organisation verifies authorship
- Optionally **require linear history**, which allows only squash or rebase merges

**`CODEOWNERS`** (in `.github/`, the repository root or `docs/` on GitHub; GitLab supports the same file) names who must review changes to which paths:

```text
# last matching pattern wins
*                    @acme/platform
/terraform/          @acme/infra
/.github/workflows/  @acme/platform @acme/security
*.sql                @acme/dba
```

With "require review from code owners" turned on, a change to `terraform/` cannot merge without someone from `@acme/infra` approving.

**Practice:**

- [ ] Write a `CODEOWNERS` file for a repository with application code, Terraform and CI workflows

---

## 7. What You Will Stumble Upon at Work

- **"This branch is out of date with the base branch."** Required "up to date" setting: click "Update branch", or `git fetch && git rebase origin/main && git pushf`.
- **A PR that has been open for three weeks.** It drifted; rebase it, split it, or close it and start again from `main`. Long-lived branches are the problem trunk-based development solves.
- **CI passes on the branch but `main` breaks after merging.** Two PRs each passed alone and conflict in behaviour. A merge queue, or requiring branches to be up to date, prevents it.
- **"Who approved this?"** Pull request history is the audit trail for production changes: change management in regulated companies often relies on it, which is one reason direct pushes to `main` are blocked.
- **A colleague force-pushed `main`.** You cannot run `git reflog` on GitHub's copy, but any clone fetched before the push still has the old commits: find the old tip there (`git reflog show origin/main`), push it back with `--force-with-lease`, then turn on force-push protection.

---

## Self-Check Questions

> [!question]- 1. What is trunk-based development, in one sentence?
> Everyone integrates small, short-lived branches into one always-releasable `main` (the trunk) at least daily, with releases tagged from `main` and unfinished features hidden behind flags.

> [!question]- 2. When does GitFlow still make sense?
> For software released in numbered versions that customers install, where several versions are supported at the same time. For a continuously deployed service it adds branches and merges without adding safety.

> [!question]- 3. What does a squash merge put on `main`, and how do you undo the change later?
> One commit containing the whole pull request. Undo it with `git revert <that commit>`.

> [!question]- 4. Why use `git pull --rebase` instead of a plain `git pull`?
> It replays your local commits on top of the remote ones instead of creating a merge commit, so history stays linear and readable.

> [!question]- 5. What does `--force-with-lease` check, and what hole does `--force-if-includes` close?
> It pushes only if the remote branch is still at the commit your last fetch recorded. A background fetch updates that record without you seeing the new commits, so the lease passes; `--force-if-includes` also requires your branch to contain what was fetched.

> [!question]- 6. Name four protections you would put on `main`.
> Require pull requests, require approvals, require passing status checks, block force pushes and deletion (also: require up-to-date branches or a merge queue, require signed commits, require code owner review).

> [!question]- 7. What does `CODEOWNERS` do?
> It maps paths to the people or teams who must review changes to them; with code owner review required, a change to those paths cannot merge without their approval.

> [!question]- 8. Why are small pull requests safer, not just nicer?
> Reviewers actually read them, tests cover them better, and if one breaks production it is easy to find and revert. Large pull requests get skimmed and mix many changes into one risky deploy.

> [!question]- 9. Two pull requests both pass CI alone, but `main` breaks after both merge. What prevents this?
> Requiring branches to be up to date with `main` before merging, or a merge queue that tests each pull request on top of the ones queued before it.

---

## Quick Cheat Sheet

| Task | Command |
| :--- | :--- |
| New branch from current `main` | `git switch -c feature/x` |
| Bring your branch up to date | `git fetch && git rebase origin/main` |
| Pull without merge commits | `git pull --rebase` (default: `git config --global pull.rebase true`) |
| Only fast-forward | `git merge --ff-only branch` |
| Squash a branch into one commit | `git merge --squash branch && git commit` |
| Merge keeping a merge commit | `git merge --no-ff branch` |
| Safe force push | `git push --force-with-lease --force-if-includes` |
| Push and set upstream once | `git push -u origin HEAD` |
| PR from the terminal (GitHub) | `gh pr create --fill`, `gh pr checkout 12`, `gh pr merge --squash` |

---

## Connections

- **Parent:** [[D01 - Git and Version Control]]
- **Before this:** [[Git for Sysadmins]] (commits, branches, merge conflicts, remotes)
- **Next:** [[Rewriting History & Recovering Work]] (rebase, cherry-pick, reflog, bisect)
- **Related:** [[Commit Conventions, Tags & Releases]], [[Signed Commits & Secret Scanning]], [[Worktrees & Repository Layout]]
- **Where this leads:** [[D06 - CI-CD]] (the checks a pull request must pass), [[D10 - GitOps and Deployment Strategies]] (merging to `main` deploys)
