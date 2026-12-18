---
title: "Commit Conventions, Tags & Releases"
parent: "[[D01 - Git and Version Control]]"
order: 3
status: sub-node
difficulty: easy
aliases:
  - "Conventional Commits"
  - "Semantic Versioning"
  - "Git Tags"
tags: [devops, git, version-control, conventional-commits, semver, tags, releases, changelog]
category: DevOps Roadmap
verified: 2026-12-15
---

# Commit Conventions, Tags & Releases

**Parent:** [[D01 - Git and Version Control]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> A release is a commit that someone gave a name. This note covers writing commit messages a machine can read (Conventional Commits), numbering versions so the number says what changed (Semantic Versioning), marking releases with annotated tags, and generating a changelog from history instead of writing it by hand.

> [!abstract] What you will be able to do after this note
> - Write good commit messages: a short subject, a body that explains **why**
> - Use **Conventional Commits** (`feat:`, `fix:`, `feat!:`, `BREAKING CHANGE:`)
> - Choose the next version number with **Semantic Versioning** (MAJOR.MINOR.PATCH)
> - Create, list, push and verify **annotated tags**, and know why lightweight tags are not for releases
> - Name any build with `git describe` and generate a **changelog** from the commits between two tags
> - Know what release tools (release-please, semantic-release) automate

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA Linux+ (XK0-006)** | **4.4** Git: tags |
> | **RHCSA, LPIC-1, LFCS** | Not tested |
> | **DevOps and platform roles** | Release tagging and versioning feed every CI/CD pipeline and container image tag |

---

## 0. Set Up a Practice Area

```bash
mkdir -p ~/lab-release && cd ~/lab-release
git init -q --bare -b main origin.git && git clone -q origin.git app && cd app
git config user.name Lab && git config user.email lab@example.com
git commit -q --allow-empty -m "feat: add health endpoint"
```

---

## 1. A Good Commit Message

> [!model] Mental model: commit messages are the raw material of releases
> When commits follow a convention (`feat:`, `fix:`, `feat!:`), tools can read history to decide the next **semantic version** (a breaking change bumps MAJOR, a feature MINOR, a fix PATCH), create an **annotated tag** for it, and generate the changelog. Good messages explain **why** a change was made, because the diff already shows what.

```flow
dir: right
title: From commits to a release
commits | feat:, fix:, feat!:
-> read since the last tag
next version | 1.4.2 to 1.5.0
->
annotated tag | v1.5.0
->
changelog and release |
```

```text
fix(nginx): raise worker_connections to 4096               <- subject: what, imperative, about 50 characters

The 502 errors on 2026-12-10 came from running out of       <- body: why, and anything surprising
worker connections at peak (1024 per worker). 4096 leaves
headroom at 3x peak; memory per worker grows by about 2 MB.

Refs: INC-1234                                              <- trailers: links, co-authors
Co-Authored-By: Jane Doe <jane@example.com>
```

- **Subject**: imperative mood ("raise", not "raised" or "raises"), no full stop, about 50 characters, at most 72.
- **Blank line**, then a **body** wrapped at 72 characters: the diff shows what changed; the message is the only place that says **why**.
- **Trailers** at the end, one per line: issue references, `Co-Authored-By:` (also used to mark AI-written code), `Signed-off-by:` (the Developer Certificate of Origin, added by `git commit -s`).

A year later, `git log` and `git blame` ([[Git for Sysadmins]]) are how someone finds out why a setting is what it is. "fix stuff" tells them nothing.

**Practice:**

- [ ] Rewrite three of your recent commit messages in the subject, body, trailer format

---

## 2. Conventional Commits

A small, widely used format that makes the subject machine-readable:

```text
<type>(<optional scope>)<optional !>: <description>
```

| Type | Means | Version bump |
| :--- | :--- | :--- |
| `feat` | a new feature | MINOR |
| `fix` | a bug fix | PATCH |
| `feat!`, `fix!`, or a `BREAKING CHANGE:` footer | an incompatible change | MAJOR |
| `docs`, `chore`, `ci`, `build`, `refactor`, `test`, `perf`, `style` | no user-visible change (`perf` sometimes counts as a fix) | none |

Examples (used in the practice area):

```bash
git commit -q --allow-empty -m "fix(nginx): raise worker_connections to 4096"
git commit -q --allow-empty -m "feat(api)!: drop the v1 endpoints" -m "BREAKING CHANGE: clients must use /v2."
git commit -q --allow-empty -m "docs: update README"
```

Only `feat` and `fix` are defined by the specification itself; the other types come from common configurations (the Angular convention). With squash merges ([[Branching Workflows & Pull Requests]]) the pull request title becomes the commit subject, so teams check the **title** format in CI rather than every commit.

**Practice:**

- [ ] Make one `feat`, one `fix` and one breaking commit; say which version each would produce from `1.4.2`

---

## 3. Semantic Versioning

**MAJOR.MINOR.PATCH**, for example `2.4.1`:

- **PATCH** (`2.4.1` to `2.4.2`): bug fixes only, nothing changes for users
- **MINOR** (`2.4.2` to `2.5.0`): new features, everything that worked still works
- **MAJOR** (`2.5.0` to `3.0.0`): something that worked before no longer does; users must act

Rules worth knowing:

- Pre-releases sort before the release: `3.0.0-rc.1` < `3.0.0`.
- `0.y.z` means "anything may change": no compatibility promise before `1.0.0`.
- Build metadata after `+` (`1.2.3+20261215.git5fa5c66`) is ignored for ordering.
- Version **constraints** in package managers rely on it: `~1.4` accepts patch releases, `^1.4` accepts minor releases (the exact syntax differs between npm, pip, Terraform and others).

> [!note] Not everything uses SemVer
> **Calendar versioning** (CalVer: `2026.12`, Ubuntu's `24.04`) suits products released on a schedule. Services deployed many times a day often skip numbers and identify a deploy by its commit hash or a build number. Libraries, CLIs, Helm charts, Terraform modules and APIs are where SemVer matters most: other people's code depends on the number.

---

## 4. Tags: Annotated vs Lightweight

A **lightweight tag** is just a name for a commit. An **annotated tag** is its own object with a tagger, a date, a message and optionally a signature. Releases should always be annotated. Tested:

```bash
git tag -a v1.0.0 -m "Release 1.0.0" HEAD~3     # annotated, on the first commit
git tag v1.0.0-light                            # lightweight
git cat-file -t v1.0.0          # tag
git cat-file -t v1.0.0-light    # commit
git tag -d v1.0.0-light
```

| | Annotated (`-a`) | Lightweight |
| :--- | :--- | :--- |
| Stores | tagger, date, message, optional signature | only the commit hash |
| `git describe` uses it | yes | only with `--tags` |
| `git push --follow-tags` pushes it | yes | no |
| For | releases | private bookmarks |

### Naming any build: `git describe`

`git describe` names the current commit relative to the most recent annotated tag. Tested, three commits after `v1.0.0`:

```bash
git describe
# v1.0.0-3-g5fa5c66      # tag, commits since it, "g" + abbreviated hash
```

CI pipelines use it to stamp a version into a build or an image tag: an exact tag gives `v1.0.0`; anything in between is clearly not a release. Add `--dirty` to mark uncommitted changes.

### Sorting and pushing

Tag a few more releases on the later commits, then list them. Plain `git tag --list` sorts as text, so `v1.10.0` comes before `v1.9.0`. Sort by version instead (tested):

```bash
git tag -a v1.9.0 -m "Release 1.9.0" HEAD~2
git tag -a v1.10.0 -m "Release 1.10.0" HEAD~1
git tag -a v2.0.0 -m "Release 2.0.0"
git tag --sort=-v:refname | head -4
# v2.0.0
# v1.10.0
# v1.9.0
# v1.0.0
```

**Pushing:** `git push` does not push tags. `git push --follow-tags` pushes annotated tags that point at commits being pushed; `git push origin v2.0.0` pushes one tag. Tested:

```bash
git push -q --follow-tags origin main
git ls-remote --tags origin | grep -vc '\^{}'      # 4: every release tag is on the server
```
 Set `git config --global push.followTags true` to make it the default.

**Never move a published tag.** Others have already fetched it, and Git does not update an existing tag on fetch; their `v1.2.0` and yours would differ silently. Release `v1.2.1` instead. **Signed tags** (`git tag -s`, or `tag.gpgSign true`) prove who made the release: [[Signed Commits & Secret Scanning]].

**Practice:**

- [ ] Create an annotated and a lightweight tag; compare them with `git cat-file -t` and `git show`
- [ ] List tags in version order with `--sort=-v:refname`
- [ ] Push tags with `--follow-tags` and check them with `git ls-remote --tags origin`
- [ ] Run `git describe` on a tagged commit and three commits later

---

## 5. A Changelog From History

With conventional commits, the changelog is a query. Tested, everything since `v1.0.0`:

```bash
git log --format='- %s (%h)' v1.0.0..HEAD
# - docs: update README (5fa5c66)
# - feat(api)!: drop the v1 endpoints (c40882c)
# - fix(nginx): raise worker_connections to 4096 (c7216ef)
git log --format=%s v1.0.0..HEAD | grep -E '^feat(\(.+\))?!?:'      # only features
git log --format=%B v1.0.0..HEAD | grep -c 'BREAKING CHANGE'        # 1: next version is a MAJOR
git shortlog -sn v1.0.0..HEAD                                        # commits per author
```

`A..B` means "commits in B that are not in A": exactly what changed between two releases.

**Release tools** do all of this automatically from conventional commits: read the commits since the last tag, decide the bump, write `CHANGELOG.md`, tag, and create the GitHub or GitLab release. **release-please** opens a "release PR" that you merge to release; **semantic-release** releases on every merge to `main`. Either way, the commit messages are the input, which is why teams enforce the format.

**Practice:**

- [ ] Generate a changelog for a range of tags with `git log --format`

---

## 6. What You Will Stumble Upon at Work

- **"Which version is running in production?"** The image tag or `git describe` output in the build answers it; `latest` does not. Never deploy `latest`.
- **A tag points at the wrong commit.** If nobody has fetched it yet, `git tag -d v1.2.0 && git push origin :refs/tags/v1.2.0` and tag again. If it is published, release the next patch version instead.
- **CI fails on the pull request title.** The repository checks the Conventional Commits format; rename the title (`fix: ...`), not the commits.
- **"Should this be MAJOR?"** If anyone who uses it must change something (a config key, an API field, a CLI flag), yes.
- **`fatal: No names found, cannot describe anything.`** There is no annotated tag yet; tag a first release, or use `git describe --tags --always`.

---

## Self-Check Questions

> [!question]- 1. What belongs in the body of a commit message that the diff cannot show?
> Why the change was made: the problem, the reasoning, alternatives considered, and anything surprising. The diff already shows what changed.

> [!question]- 2. Give the Conventional Commits form of a bug fix to the nginx config.
> `fix(nginx): <description>`, for example `fix(nginx): raise worker_connections to 4096`.

> [!question]- 3. How do you mark a breaking change in Conventional Commits?
> An exclamation mark after the type or scope (`feat!:`, `feat(api)!:`), or a `BREAKING CHANGE:` footer in the body.

> [!question]- 4. The current version is 2.4.1. What is next after a feat? After a fix? After a breaking change?
> 2.5.0, 2.4.2 and 3.0.0.

> [!question]- 5. Why should releases use annotated tags?
> They store who tagged, when and why, can be signed, are used by `git describe`, and are pushed by `--follow-tags`. A lightweight tag is only a pointer to a commit.

> [!question]- 6. Why should you never move a published tag?
> Others have already fetched it and Git does not update an existing tag on fetch, so different people would have different commits under the same version. Release the next version instead.

> [!question]- 7. What does `v1.0.0-3-g5fa5c66` from `git describe` mean?
> Three commits after the tag `v1.0.0`, at the commit whose abbreviated hash is `5fa5c66` (the `g` stands for git).

> [!question]- 8. Which commits does `git log v1.0.0..v2.0.0` show?
> Commits reachable from `v2.0.0` that are not reachable from `v1.0.0`: what changed between the two releases.

> [!question]- 9. Why does plain `git tag --list` put `v1.10.0` before `v1.9.0`, and how do you fix it?
> It sorts as text. Use `git tag --sort=v:refname` (or `-v:refname` for newest first).

---

## Quick Cheat Sheet

| Task | Command |
| :--- | :--- |
| Commit with subject and body | `git commit -m "fix(x): subject" -m "Why..."` |
| Add a sign-off trailer | `git commit -s` |
| Annotated tag | `git tag -a v1.2.0 -m "Release 1.2.0"` |
| Signed tag | `git tag -s v1.2.0 -m "..."` |
| Tags in version order | `git tag --sort=-v:refname` |
| Show a tag | `git show v1.2.0` |
| Push tags with commits | `git push --follow-tags` |
| Push one tag | `git push origin v1.2.0` |
| Delete a tag (local and remote) | `git tag -d v1.2.0 && git push origin :refs/tags/v1.2.0` |
| Name this build | `git describe` (`--tags --always --dirty`) |
| Changelog between releases | `git log --format='- %s (%h)' v1.1.0..v1.2.0` |

---

## Connections

- **Parent:** [[D01 - Git and Version Control]]
- **Before this:** [[Git for Sysadmins]] (tags for named rollback), [[Branching Workflows & Pull Requests]]
- **Related:** [[Rewriting History & Recovering Work]] (release branches and cherry-picks), [[Signed Commits & Secret Scanning]] (signed tags)
- **Where this leads:** [[D06 - CI-CD]] (versioned builds and releases), [[D05 - Containers in Depth]] (image tags)
