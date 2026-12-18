---
title: "Rewriting History & Recovering Work"
parent: "[[D01 - Git and Version Control]]"
order: 2
status: sub-node
difficulty: hard
aliases:
  - "Git Rebase"
  - "Git Reflog"
  - "Git Bisect"
  - "Cherry-pick"
tags: [devops, git, version-control, rebase, reflog, bisect, cherry-pick, reset]
category: DevOps Roadmap
verified: 2026-12-15
---

# Rewriting History & Recovering Work

**Parent:** [[D01 - Git and Version Control]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> Git almost never loses a commit; people lose track of where it is. This note covers tidying your branch before review (interactive rebase, fixups), moving single fixes between branches (cherry-pick), the three kinds of `reset`, getting "lost" work back with `reflog`, and letting Git find the commit that broke something (`bisect`).

> [!abstract] What you will be able to do after this note
> - Clean up a branch before review with **`rebase -i`**, `--fixup` and `--autosquash`
> - Choose between `reset --soft`, `--mixed` and `--hard`, and between `reset` and `revert`
> - **Recover** commits after a bad `reset`, rebase or branch deletion with `git reflog`
> - Copy one fix to another branch with **`cherry-pick -x`**
> - Revert a **merge commit** with `revert -m 1`
> - Find the commit that introduced a bug automatically with **`git bisect run`**

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA Linux+ (XK0-006)** | **4.4** Git: rebase, reset and revert |
> | **LFCS** | Essential Commands: Basic Git operations (reset and revert go beyond the basics) |
> | **RHCSA, LPIC-1** | Not tested |

> [!warning] The one rule
> Rewrite (rebase, amend, reset) **only commits that nobody else has**: your local work or your own feature branch. For anything already on `main` or shared, use `git revert`, which adds a new commit instead of changing old ones.

---

## 0. Set Up a Practice Area

Eight commits, each adding its own file; commit 5 also introduces a bad setting for `bisect` to find.

```bash
mkdir -p ~/lab-history && cd ~/lab-history && git init -q -b main && git config user.name Lab && git config user.email lab@example.com
for i in 1 2 3 4 5 6 7 8; do
  echo "setting $i" > f$i.conf
  [ "$i" = 5 ] && echo "timeout=0" >> f5.conf
  git add . && git commit -qm "Add f$i"
done
git log --oneline | head -3
```

---

## 1. Tidy a Branch Before Review: `rebase -i`, `--fixup`, `--autosquash`

You find a mistake in a commit you made two commits ago. Instead of a "fix typo" commit that reviewers have to read separately, make a **fixup commit** for it:

```bash
echo "fix" >> f7.conf && git add f7.conf
git commit -q --fixup HEAD~1          # "fixup! Add f7"
git log --oneline | head -3
# 50f3fac fixup! Add f7
# 786c4c4 Add f8
# 1d98e49 Add f7
```

`git rebase -i --autosquash` moves each `fixup!` commit under its target and folds it in. Normally an editor opens with the plan; `GIT_SEQUENCE_EDITOR=:` accepts it unchanged, which is handy in scripts and labs. Tested:

```bash
GIT_SEQUENCE_EDITOR=: git rebase -i --autosquash HEAD~3
# Successfully rebased and updated refs/heads/main.
git log --oneline | head -2
# 4dd142f Add f8
# 7e7d8b5 Add f7            # now contains the fix
```

In the interactive editor, each line is one commit and the first word says what to do with it:

| Command | Effect |
| :--- | :--- |
| `pick` | keep the commit |
| `reword` | keep it, edit the message |
| `edit` | stop after it so you can change it (`git commit --amend`, then `git rebase --continue`) |
| `squash` | fold into the commit above, combine the messages |
| `fixup` | fold into the commit above, keep only its message |
| `drop` | remove the commit |
| (reorder lines) | reorder commits |

Make autosquash the default with `git config --global rebase.autoSquash true`. If a rebase goes wrong mid-way, **`git rebase --abort`** puts everything back as it was.

> [!note] Changing the last commit
> `git commit --amend` replaces the most recent commit: add forgotten files or fix the message. It is a rewrite too, so only for commits you have not shared (or your own branch, followed by a safe force push: [[Branching Workflows & Pull Requests]]).

**Practice:**

- [ ] Build the practice area and make a `--fixup` commit, then fold it in with `rebase -i --autosquash`
- [ ] Use `reword` and `drop` in an interactive rebase, then `git rebase --abort` one halfway through

---

## 2. The Three `reset` Modes

`git reset <commit>` moves the current branch to `<commit>`. The mode decides what happens to the changes of the commits you moved past. Tested with a commit that added `bad.txt`:

```bash
echo x > bad.txt && git add bad.txt && git commit -qm "Bad commit"
git reset --soft HEAD~1 && git status --short
# A  bad.txt                  # commit undone, change still staged
git reset -q HEAD && git status --short
# ?? bad.txt                  # --mixed (the default): unstaged, file still there
rm bad.txt
```

| Mode | Branch moves | Staging area | Working files | Use it to |
| :--- | :--- | :--- | :--- | :--- |
| `--soft` | yes | keeps the changes staged | untouched | redo the last commit(s) as one |
| `--mixed` (default) | yes | cleared | untouched | unstage, or split a commit |
| `--hard` | yes | cleared | **overwritten** | throw local work away completely |

`git restore <file>` (discard changes in a file) and `git restore --staged <file>` (unstage) cover the everyday cases without moving the branch; `git switch` changes branches. Both arrived in Git 2.23 to split up what `git checkout` used to do.

**Practice:**

- [ ] Undo a commit with each of `--soft`, `--mixed` and `--hard`, and compare `git status`

---

## 3. Getting Lost Work Back: `git reflog`

> [!model] Mental model: branches are sticky notes, commits stay put
> A commit is a permanent snapshot that points at its parent. A **branch is only a sticky note** with a commit hash on it, and `HEAD` says which note you are on. `reset`, `rebase` and deleting a branch only **move or remove notes**; the commits themselves stay in the repository until garbage collection, weeks later. The reflog is the list of every place your `HEAD` note has been, so it can find a commit no note points at any more.

```flow
dir: right
title: After git reset --hard HEAD~3, nothing is deleted yet
main points at f2dd22c | where the branch note is now
-> but
4dd142f still exists | no branch points at it
-> reflog: HEAD@{1}
git reset --hard HEAD@{1} | the note moves back
```

The **reflog** records every position `HEAD` has been at on this clone: commits, resets, rebases, checkouts. A commit that no branch points to any more is still in the repository, and the reflog tells you its hash. Tested, after a `reset --hard` three commits back:

```bash
git reset -q --hard HEAD~3
git log --oneline | head -1
# f2dd22c Add f5                         # f6, f7, f8 "gone"
git reflog -3
# f2dd22c HEAD@{0}: reset: moving to HEAD~3
# 4dd142f HEAD@{1}: reset: moving to HEAD
# 4dd142f HEAD@{2}: reset: moving to HEAD~1
git reset -q --hard 'HEAD@{1}'
git log --oneline | head -1
# 4dd142f Add f8                         # back
```

The same works after a rebase that went wrong (`git reset --hard ORIG_HEAD` right after it, or find the entry in the reflog) and after deleting a branch (`git branch rescue <hash>`).

> [!note] What the reflog cannot save
> - Changes that were **never committed** or stashed: `reset --hard` and `restore` overwrite them for good. Commit or `git stash` early when unsure.
> - Entries older than the expiry: 90 days for reachable commits, 30 days for unreachable ones by default; `git gc` then removes them.
> - Another clone's history: the reflog is local. A server like GitHub does not give you one.

**Practice:**

- [ ] "Lose" three commits with `reset --hard` and get them back from the reflog

---

## 4. Copying One Fix: `cherry-pick -x`

A fix landed on `main` and must also go to the `release/1.4` branch, without everything else on `main`. `cherry-pick` re-applies one commit's change as a new commit; `-x` records where it came from. Tested:

```bash
git switch -qc release HEAD~4
echo hot > hot.txt && git add hot.txt && git commit -qm "Fix crash on empty config"
H=$(git rev-parse HEAD)
git switch -q main
git cherry-pick -x "$H"
git log -1 --format=%B
# Fix crash on empty config
#
# (cherry picked from commit 0b4aff15645af0b07cb99bfb8e382436be31d927)
```

In trunk-based teams the direction is from `main` to the release branch: fix on `main` first, then cherry-pick, so the fix cannot be forgotten in the next release. A range works too: `git cherry-pick A..B` picks the commits after A up to B.

**Practice:**

- [ ] Cherry-pick a fix from one branch to another with `-x` and read the message

---

## 5. Undoing a Merge: `revert -m 1`

A merged pull request broke production. On a shared branch you revert, never reset. A merge commit has two parents, so Git asks which side to keep. Tested:

```bash
git revert --no-edit HEAD
# error: commit 4b76fd3... is a merge but no -m option was given.
git revert --no-edit -m 1 HEAD
# [main 5a71c3f] Revert "Merge feat"
```

`-m 1` keeps the first parent (`main` as it was before the merge) and undoes everything the branch brought in.

> [!warning] Re-merging after a reverted merge
> Git remembers that the branch's commits are already merged. Merging the same branch again later brings in **only newer commits**, not the reverted ones. To bring the feature back, revert the revert (`git revert <revert-commit>`), then merge the fixes. With squash merges this problem does not arise: reverting and re-applying are both single commits.

**Practice:**

- [ ] Revert a merge commit, first without `-m` to see the error

---

## 6. Finding the Commit That Broke It: `git bisect`

Something worked in a release three weeks and 200 commits ago and is broken now. `git bisect` does a binary search: about 8 steps for 200 commits. Give it a command that exits 0 for good and non-zero for bad, and it runs the whole search by itself. Tested, finding the commit that added `timeout=0`:

```bash
git bisect start HEAD HEAD~7                     # bad first, then a known-good commit
git bisect run sh -c '! grep -q "timeout=0" f*.conf'
# f2dd22c2e11047cfa4d529920b38a8c0465b9dfa is the first bad commit
git bisect reset                                  # back to where you started
```

The test command can be anything: a test suite (`make test`), a script that builds and curls the service, or `nginx -t -c ...`. Exit code **125** tells bisect to skip a commit that cannot be tested (for example, it does not build). Without `run`, mark each step yourself with `git bisect good` or `git bisect bad`.

**Practice:**

- [ ] Find a bad commit with `git bisect run` and a one-line test

---

## 7. What You Will Stumble Upon at Work

- **"I did `reset --hard` and lost a day of work."** If it was committed: `git reflog`. If it was only in the working directory: it is gone, unless your editor has local history. Commit early on a branch; squash later.
- **"Your branch and 'origin/feature' have diverged"** after a rebase. Expected: you rewrote commits. Push with `--force-with-lease --force-if-includes` if it is your branch; if not, you should not have rebased it.
- **The same conflict, again and again**, during a long rebase. Turn on `git config --global rerere.enabled true`: Git records how you resolved a conflict and reuses the resolution.
- **A secret in an old commit.** Rewriting history to remove it is possible but not enough: the secret must be rotated. See [[Signed Commits & Secret Scanning]].
- **Detached HEAD.** You checked out a commit or tag instead of a branch. Commits made here are reachable only through the reflog once you switch away; `git switch -c new-branch` keeps them.

---

## Self-Check Questions

> [!question]- 1. When is it safe to rewrite history, and what do you use otherwise?
> Only for commits nobody else has: local commits and your own feature branch. For shared branches like `main`, use `git revert`, which adds a new commit that undoes the change.

> [!question]- 2. What do `--fixup` and `--autosquash` do together?
> `git commit --fixup <commit>` makes a commit named `fixup! <message>`; `git rebase -i --autosquash` moves it under its target and folds it in, so the fix disappears into the original commit.

> [!question]- 3. What is the difference between `reset --soft`, `--mixed` and `--hard`?
> All three move the branch. `--soft` keeps the changes staged, `--mixed` keeps them in the working files but unstaged, `--hard` discards them from the working files too.

> [!question]- 4. You ran `git reset --hard HEAD~3` by mistake. How do you get the commits back?
> `git reflog` shows where `HEAD` was before the reset; `git reset --hard 'HEAD@{1}'` (or the hash from the reflog) returns to it.

> [!question]- 5. What can the reflog not recover?
> Changes that were never committed or stashed, entries that have expired and been garbage-collected, and anything from another clone (the reflog is local).

> [!question]- 6. Why add `-x` to `git cherry-pick`?
> It appends "(cherry picked from commit ...)" to the message, so anyone can trace the copy back to the original fix.

> [!question]- 7. Why does `git revert` of a merge commit need `-m 1`?
> A merge has two parents; `-m 1` says to keep the first parent (the branch you merged into) and undo what the merged branch brought in.

> [!question]- 8. How does `git bisect run` decide good or bad, and how do you skip a commit?
> By the exit code of your command: 0 is good, 1 to 127 (except 125) is bad, 125 means skip this commit.

> [!question]- 9. What does `rerere` do?
> It records how you resolved a conflict and applies the same resolution automatically the next time the same conflict appears, useful in long rebases.

---

## Quick Cheat Sheet

| Task | Command |
| :--- | :--- |
| Fix an older commit | `git commit --fixup <commit>` then `git rebase -i --autosquash <base>` |
| Edit the last commit | `git commit --amend` |
| Stop a rebase, restore everything | `git rebase --abort` |
| Undo last commit, keep it staged | `git reset --soft HEAD~1` |
| Unstage a file | `git restore --staged file` |
| Discard changes in a file | `git restore file` |
| Where has HEAD been? | `git reflog` |
| Go back to before the last move | `git reset --hard 'HEAD@{1}'` |
| Rescue a commit as a branch | `git branch rescue <hash>` |
| Copy one commit here | `git cherry-pick -x <hash>` |
| Undo a pushed commit | `git revert <hash>` |
| Undo a merged branch | `git revert -m 1 <merge-hash>` |
| Find the breaking commit | `git bisect start BAD GOOD`, `git bisect run <test>`, `git bisect reset` |
| Reuse conflict resolutions | `git config --global rerere.enabled true` |

---

## Connections

- **Parent:** [[D01 - Git and Version Control]]
- **Before this:** [[Git for Sysadmins]] (revert vs reset, merge conflicts), [[Branching Workflows & Pull Requests]]
- **Related:** [[Commit Conventions, Tags & Releases]] (release branches and tags), [[Signed Commits & Secret Scanning]] (removing a leaked secret)
- **Where this leads:** [[D06 - CI-CD]] (bisect with your test suite), [[D14 - Reliability and Incident Response]] (rolling back a bad change)
