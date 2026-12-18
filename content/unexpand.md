---
title: "unexpand"
parent: "[[05 - Text Processing]]"
status: sub-node
difficulty: easy
priority: later
tags: [devops, linux, text-processing, unexpand, tabs, whitespace, sysadmin]
category: Linux Roadmap
verified: 2026-12-17
---

# unexpand

**Parent:** [[05 - Text Processing]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> `unexpand` is the reverse of [[expand]]: it converts **runs of spaces into TAB characters** wherever they line up with tab stops. You rarely need it, and that is the right instinct: modern practice is *spaces for indentation* (YAML, Python, most style guides). You still meet it for the exceptions: **Makefiles**, Go and kernel-style C code, TSV data, and tools that expect tabs. Its main trap is its **default of converting only leading blanks**, which differs from what many people expect.

> [!abstract] What you will be able to do after this note
> - Convert leading spaces to tabs (default) and **all** runs of spaces (`-a`)
> - Set tab stops (`-t N`), and know that **`-t` implies `-a`**
> - Fix a Makefile whose recipe lines were saved with spaces
> - Verify the result (`cat -A`) and decide when **not** to use tabs

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Editing text files (background) |
> | **CompTIA Linux+ (XK0-006)** | **1.5** Shell operations. Topics: Text filters: `expand`, `unexpand` |
> | **LPIC-1 (v5.0)** | **103.2** Process text streams using filters. Topics: **`unexpand`** is named in "process text streams using filters" |
> | **LFCS** | Not a listed competency in the current curriculum; assumed background for its hands-on tasks |

> [!warning] Exam tip
> Default tab stop is **8**. By default `unexpand` converts **only leading** spaces; **`-a`** converts all sequences of two or more spaces that reach a tab stop. Giving **`-t N`** also turns on `-a`. Both tools read files or stdin and write stdout.

---

## 0. Set Up a Practice Area

```bash
cd ~/lab-text 2>/dev/null || { mkdir -p ~/lab-text && cd ~/lab-text; }
printf '        indented\n' > lead.txt                       # 8 leading spaces
printf 'a       b\n'        > inner.txt                      # "a" + 7 spaces + "b"  (b starts at column 9 = a tab stop)
printf 'all:\n    echo hi\n' > Makefile.bad                 # recipe line indented with 4 spaces (invalid in make)
```

---

## 1. The Basics

> [!model] Mental model: the reverse of expand, with the same tab stops
> `unexpand` replaces runs of spaces with tabs wherever the run reaches a tab stop, so the text still lines up. By default it only converts **leading** spaces (indentation); `-a`, or any `-t`, converts runs anywhere in the line.

```bash
unexpand lead.txt | cat -A               # ^Iindented$      8 leading spaces → 1 TAB
unexpand inner.txt | cat -A              # a       b$       unchanged: inner spaces are NOT touched by default
unexpand -a inner.txt | cat -A           # a^Ib$            -a converts all runs that reach a tab stop
unexpand -t 4 file                       # tab stops every 4 columns  (and implies -a!)
unexpand --first-only -t 4 file          # -t 4 but ONLY leading blanks (GNU: --first-only)
expand -t 4 file | unexpand -t 4 --first-only     # normalize: ↔ round-trip with the same stops
```
| Option | Meaning |
| :--- | :--- |
| *(none)* | Convert **leading** blanks only (tab stop 8) |
| `-a` / `--all` | Convert **all** blank sequences that end on a tab stop |
| `-t N` | Tab stops every N columns; **implies `-a`** |
| `--first-only` | Convert only leading blanks (cancels the `-a` that `-t` implies) |

A single space is never converted by itself (a tab would be no shorter), and spaces that don't **reach** a tab stop stay spaces: `a<3 spaces>b` doesn't change with default stops of 8.

**Practice:**

- [ ] Run `unexpand` on `lead.txt` and `inner.txt` with and without `-a`; check with `cat -A`
- [ ] `printf 'a   b\n' | unexpand -a | cat -A` and explain why nothing changed (not on a tab stop)
- [ ] Compare `unexpand -t 4 file` with `unexpand -t 4 --first-only file` on a line with inner spaces
- [ ] Round-trip: `expand -t 4 f | unexpand -t 4 --first-only | cmp - f` on a tab-indented file

---

## 2. Why You Would Use It

### Fix a Makefile
```
Makefile:2: *** missing separator.  Stop.
```
`make` requires **recipe lines to start with a TAB**.
```bash
unexpand -t 4 --first-only Makefile.bad > Makefile       # 4 leading spaces → 1 TAB (tab stop 4)
cat -A Makefile                                          # check: ^Iecho hi$
make
```
(If your recipe lines were indented with 8 spaces, plain `unexpand` works because the default stop is 8. If they use another width, pass the same `-t`.)
Also set `.RECIPEPREFIX = >` in the Makefile if you prefer a visible character instead of tabs.

### Tab-based code styles
Projects like the Linux kernel, Go (`gofmt`), and some C codebases use tabs. Formatters (`gofmt`, `clang-format`, `indent`) do this properly; `unexpand` is the quick-and-dirty tool.

### Tab-separated data (TSV)
Space-aligned text to tabs: `unexpand -a -t 8`... but real TSV needs a tab **between every field** regardless of alignment, which is **`sed 's/  */\t/g'`** or `awk -v OFS='\t' '{$1=$1}1'`, not `unexpand` ([[awk]]).

**Practice:**

- [ ] Fix `Makefile.bad` and run `make`

---

## 3. When NOT to Use Tabs

| Case | Use |
| :--- | :--- |
| **YAML** (Ansible, Kubernetes, cloud-init, Compose) | **Spaces only** (tabs are a syntax error) |
| **Python** | Spaces (PEP 8: 4) |
| **Markdown** nested lists and code blocks | Spaces |
| **Shell scripts** | Either; but `<<-` heredocs strip leading tabs only |
| **JSON** | Spaces (or none) |
| Anything under an `.editorconfig` that says `indent_style = space` | Follow the file |

---

## 4. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu / Debian |
| :--- | :--- | :--- |
| `unexpand`, `expand` | GNU coreutils | GNU coreutils |
| Editor settings for Makefiles | Vim: `:set noexpandtab` (autocmd for `make` filetype) | same; `nano`: no automatic fix, type `Tab` (check `tabstospaces` is off) |
| `make` | `dnf install make` | `apt install make` (or `build-essential`) |
| Code formatters | `clang-format`, `gofmt` | same |
| Show whitespace | `cat -A`, Vim `:set list` | same |

**Practice:**

- [ ] Configure Vim: `autocmd FileType make setlocal noexpandtab` in `~/.vimrc`

---

## 5. What You Will Stumble Upon at Work (Real-World Traps)

1. **`-t` silently implies `-a`**, so inner spaces in text (`a    b`) turn into tabs and a table looks different (or a data field is corrupted). Add `--first-only` when you only want indentation.
2. **Converting the wrong files** (YAML, Python, Markdown, JSON). Always check the file type first.
3. **Tab stops mismatch**: converting with `-t 4` and then viewing with tab width 8 makes lines look over-indented. Use the same setting everywhere or use spaces.
4. **Spaces inside strings and code** (aligned comments) are converted if you use `-a`.
5. **Mixed indentation** isn't fixed by `unexpand` alone: normalize first with `expand -t N`, then `unexpand -t N --first-only`.
6. **Editors convert on save** (`expandtab`): your fix disappears or breaks again. Set filetype-specific settings (`FileType make setlocal noexpandtab`).
7. **`unexpand f > f`** truncates the file; write to a temp file.
8. **CRLF** line endings are untouched; fix with `tr -d '\r'`.

---

## 6. Legacy vs. Modern Patterns You Will Encounter at Work

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| `unexpand` to make files "smaller" | Ignore; whitespace size doesn't matter | Minification belongs to build tools |
| Tabs everywhere in old C/Unix code | Follow the project's `.editorconfig` / `clang-format` | Consistent style |
| Manual tab insertion in Makefiles | `.RECIPEPREFIX`, or editor settings per filetype | Avoid invisible bugs |
| Space-aligned reports converted for TSV | `awk -v OFS='\t'`, `csvkit`, `mlr` | Proper field handling |
| Ad-hoc whitespace fixes | `editorconfig` + CI check + formatters | Prevent regressions |

**Practice:**

- [ ] Produce real TSV from a space-aligned table with `awk -v OFS='\t'`
- [ ] Add an `.editorconfig` that fixes the style for `Makefile` and YAML

---

## 7. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Using `unexpand` on YAML/Python.**
> 2. **Expecting every space run to become a tab** (default: leading only).
> 3. **Forgetting `-t` implies `-a`.**
> 4. **Using the wrong tab width** for the file.
> 5. **Not verifying with `cat -A`.**
> 6. **Overwriting the file with its own output.**

---

## 8. Self-Check Questions

> [!question]- 1. What does `unexpand` do by default?
> Converts leading runs of spaces (that reach tab stops of 8) into tabs.

> [!question]- 2. What does `-a` do?
> Converts all sequences of spaces that end on a tab stop, not just leading ones.

> [!question]- 3. What else does `-t N` do?
> It sets the tab stops and also enables `-a`.

> [!question]- 4. Why does a Makefile need tabs?
> `make` requires recipe lines to start with a TAB character; spaces give `missing separator`.

> [!question]- 5. Which formats must not use tabs?
> YAML (and Python style).

> [!question]- 6. Which command is the reverse of `unexpand`?
> `expand`.

> [!question]- 7. How do you see the result of the conversion?
> `cat -A file`.

---

## 9. Advanced (Read After You're Comfortable With Sections 1–9)

> [!info] This section is optional for now
> Normalizing mixed indentation and keeping it consistent.

### A1. Normalize a mixed file
```bash
expand -t 4 messy.c | unexpand -t 4 --first-only > clean.c        # everything to spaces first, then leading groups of 4 → tabs
```

### A2. Convert only some files
```bash
find . -name 'Makefile*' -type f -exec sh -c 'unexpand -t 4 --first-only "$1" > "$1.new" && mv "$1.new" "$1"' _ {} \;
git diff --stat
```

### A3. Show whitespace while you work
```bash
cat -A file | head          # ^I = TAB
sed -n l file | head        # another visible form: \t for tabs
vim -c 'set list' file      # list mode shows tabs as ^I (and line ends as $)
```

### A4. Per-filetype editor rules
`~/.vimrc`: `autocmd FileType make setlocal noexpandtab`, `autocmd FileType yaml setlocal expandtab shiftwidth=2`. `.editorconfig` applies the same rules in many editors (VS Code, JetBrains, Vim plugin).

### A5. Check in CI
`git diff --check`, `editorconfig-checker`, `yamllint`, `checkmake`. Catching whitespace errors in CI is better than fixing files by hand.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Leading spaces → tabs (stop 8) | `unexpand file` |
| All space runs → tabs | `unexpand -a file` |
| Stop of 4, leading only | `unexpand -t 4 --first-only file` |
| Stop of 4, everywhere | `unexpand -t 4 file` (implies `-a`) |
| Tabs → spaces | `expand file` ([[expand]]) |
| Normalize | `expand -t 4 f \| unexpand -t 4 --first-only` |
| Show tabs | `cat -A file` |
| Fix a Makefile | `unexpand -t 4 --first-only Makefile.bad > Makefile` |
| Safe in-place | `… > f.new && mv f.new f` |
| Real TSV | `awk -v OFS='\t' '{$1=$1}1'` |

---

## Connections
- **Parent:** [[05 - Text Processing]]
- **Sibling Sub-Nodes:** [[expand]], [[tr]], [[cut]], [[paste]]
- **Related Spine Notes:** [[03 - Shell and Other Basics]], [[Vim]], [[Nano]]
