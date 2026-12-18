---
title: "expand"
parent: "[[05 - Text Processing]]"
status: sub-node
difficulty: easy
priority: later
tags: [devops, linux, text-processing, expand, tabs, whitespace, sysadmin]
category: Linux Roadmap
verified: 2026-12-17
---

# expand

**Parent:** [[05 - Text Processing]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> `expand` converts **TAB characters into spaces**. It sounds trivial, but tabs versus spaces causes real problems in sysadmin work: **YAML forbids tabs** (Ansible playbooks, Kubernetes manifests, cloud-init, Docker Compose), `Makefile`s *require* tabs, columns look different in every terminal, and pasted code arrives with mixed whitespace. `expand` is the safe way to make whitespace predictable. Its opposite is [[unexpand]] (spaces → tabs).
expand_exp
> [!abstract] What you will be able to do after this note
> - Convert tabs to spaces with the right **tab stops** (`-t 4`, `-t 8`, custom lists)
> - Convert only **leading** tabs (`-i`) and leave tabs inside text alone
> - Find tabs in files (`grep -P '\t'`, `cat -A`) and fix YAML tab errors
> - Choose between `expand`, `sed`, editors (`:retab`), and formatters

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Editing configuration files; YAML in automation (RHCE-level) |
> | **CompTIA Linux+ (XK0-006)** | **1.5** Shell operations. Topics: Text filters: `expand`, `unexpand`, `tr`, `sed` |
> | **LPIC-1 (v5.0)** | **103.2** Process text streams using filters. Topics: **`expand`** is named in "process text streams using filters" |
> | **LFCS** | Not a listed competency in the current curriculum; assumed background for its hands-on tasks |

> [!warning] Exam tip
> `expand` reads files or stdin and writes stdout. The default tab stop is **8**, so `expand file` replaces each TAB by spaces up to the next multiple of 8 columns. Use `-t N` to change it. Know that `unexpand` does the reverse and by default only touches **leading** blanks.

---

## 0. Set Up a Practice Area

```bash
cd ~/lab-text 2>/dev/null || { mkdir -p ~/lab-text && cd ~/lab-text; }
printf 'a\tb\tc\n' > tabs.txt                                    # TABs between fields
printf 'name:\n\t- web\n\t- db\n' > bad.yaml                     # YAML with TAB indentation (invalid)
```

---

## 1. The Basics

> [!model] Mental model: a tab is a jump to the next stop, not a number of spaces
> A tab character means "move to the next tab stop", like the stops on a typewriter, so one tab can be worth 1 to 8 columns depending on where it starts. `expand` replaces each tab with exactly the spaces needed to reach the same column, so the text looks identical but no longer depends on anyone's tab setting.

```bash
expand tabs.txt                          # a       b       c      each TAB → spaces up to the next multiple of 8
expand -t 4 tabs.txt                     # a   b   c              tab stops every 4 columns
expand -t 2,10,20 file                   # custom stops at columns 2, 10, 20 (then every 8 after? see Advanced)
expand -i file                           # only LEADING tabs (initial whitespace); tabs later in the line stay
expand < tabs.txt                        # from stdin;   cmd | expand -t4
expand tabs.txt | cat -A                 # show the result: spaces now, no ^I
cat -A tabs.txt                          # a^Ib^Ic$        (^I = TAB, $ = end of line): how to SEE tabs
```
| Option | Meaning |
| :--- | :--- |
| `-t N` | Tab stops **every N columns** (default 8) |
| `-t N1,N2,…` | Explicit tab stops |
| `-i` | Convert only **initial** (leading) tabs |

**Why "up to the next stop" matters:** a TAB isn't "8 spaces"; it moves to the **next tab stop**. `a<TAB>b` becomes `a` + 7 spaces + `b` (8 columns), while `abcdefg<TAB>b` has only 1 space. That keeps columns aligned the way they looked with tabs.

**Practice:**

- [ ] `cat -A tabs.txt`, `expand tabs.txt | cat -A`, `expand -t 4 tabs.txt`
- [ ] Use `-i` on a line with a leading and an inner tab

---

## 2. Find and Fix Tabs

```bash
grep -nP '\t' file                       # lines containing a TAB (-P = Perl regex; GNU grep)
grep -n $'\t' file                       # Bash alternative (a literal tab)
grep -rnP '^\t' --include='*.yml' --include='*.yaml' .      # tab-indented YAML anywhere under the current directory
cat -A file | head                       # ^I shows tabs;  $ shows line ends;  M- / ^M shows odd characters
expand -t 2 bad.yaml > fixed.yaml        # convert tabs to 2 spaces (YAML's usual indent)
sed -i 's/\t/  /g' bad.yaml              # in-place alternative: every tab → 2 spaces (no column logic)
```
**Typical YAML error:**
```
yaml: line 2: found character that cannot start any token while scanning for the next token
```
or Ansible's `found a tab character that violates indentation`. Fix with `expand` (after checking the indentation level you actually want), then validate: `yamllint file.yaml`, `ansible-playbook --syntax-check play.yml`, `python3 -c 'import yaml,sys; yaml.safe_load(open(sys.argv[1]))' file.yaml`.

**Practice:**

- [ ] Find tabs in a file with `grep -nP '\t'`
- [ ] Break a YAML with a tab, read the error from `yamllint` or Python, and fix it with `expand`

---

## 3. Where Tabs Are Required (Do NOT Expand These)

| File | Rule |
| :--- | :--- |
| **`Makefile`** recipes | Recipe lines **must** start with a TAB (`*** missing separator`) |
| Some **TSV/`cut`** data | The TAB is the field delimiter: expanding destroys it |
| `/etc/fstab`, `/etc/hosts`, `/etc/passwd`-style files | Whitespace-separated files accept **spaces or tabs**; either is fine |
| **Heredocs** with `<<-EOF` | Strip **leading TABs** only (not spaces) |
| Go source, kernel code | Tabs by convention; keep them |
| **YAML / Python** | Spaces only (YAML: tabs forbidden; Python 3: mixing is an error) |
| `.editorconfig`-driven projects | Follow the project's rule |

---

> [!lab] Lab `tabs-yaml-make`: Tabs out of YAML, tabs kept in a Makefile
> In `/root/practice/build`, `config.yaml` is indented with tabs, which YAML forbids: convert it to spaces. The `Makefile` must keep its tabs, or `make` breaks. `grep -P '\t'` and `cat -A` find tabs.
>
> ```bash
> lab setup tabs-yaml-make
> lab shell
> lab check tabs-yaml-make
> ```
>
> - [ ] Lab `tabs-yaml-make` passed

**Practice:**

- [ ] Create a tiny Makefile and observe `missing separator` when you use spaces

## 4. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu / Debian |
| :--- | :--- | :--- |
| `expand`, `unexpand` | GNU coreutils | GNU coreutils |
| Vim: tabs to spaces | `:set expandtab tabstop=2 shiftwidth=2` then `:retab` | same |
| Nano: tabs to spaces | `set tabsize 2` and `set tabstospaces` in `~/.nanorc` | same (nano is the Ubuntu default editor) |
| YAML linting | `dnf install yamllint` (EPEL / AppStream) | `apt install yamllint` |
| Default `vi` | `vi` = vim-minimal | `vi` = vim-tiny |
| Ansible lint | `ansible-lint` (pip/EPEL) | `apt install ansible-lint` |

**Practice:**

- [ ] In Vim: `:set expandtab tabstop=2` then `:retab` on the same file

---

## 5. What You Will Stumble Upon at Work (Real-World Traps)

1. **YAML tab errors** after copying from a web page, wiki, or terminal: invisible and confusing. Use `cat -A` and `grep -P '\t'`.
2. **Mixed tabs and spaces** (Python `TabError`, YAML). Normalize the file to one style.
3. **Makefile "missing separator"** after an editor converted tabs to spaces.
4. **Different tab widths** in different tools: a file aligned with tab stops 8 looks broken at 4. Converting to spaces makes it stable.
5. **`expand` changes only tabs**, not trailing whitespace or mixed indentation levels; it doesn't re-indent.
6. **Heredoc `<<-`** only strips tabs: if your editor expanded them, the end marker is never found.
7. **Tabs in `git diff` / `diff -u`** shown as whitespace noise. `git diff -w` or `--ws-error-highlight`.
8. **Pasting into the terminal**: the shell's tab completion triggers on a pasted TAB; use `Ctrl+V` then Tab to insert a literal tab, or bracketed-paste mode.
9. **Don't rewrite files in place with a pipe into the same file**: `expand f > f` truncates the file. Use a temp file or `sponge`.

---

## 6. Legacy vs. Modern Patterns You Will Encounter at Work

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| `expand` in a pre-commit check | `.editorconfig` + `editorconfig-checker`, `pre-commit` hooks, `yamllint` | Enforced consistently |
| Hand-fixing YAML in `vi` | `:set expandtab`, `:retab`, or an editor with YAML mode | Prevents tabs |
| `sed -i 's/\t/    /g'` | `expand -t 4` | Respects tab stops |
| Formatting by hand | Formatters: `prettier`, `yq -P`, `black`, `shfmt`, `gofmt` | Correct, repeatable |
| Ansible with tabs sprinkled in | `ansible-lint`, `yamllint` in CI | Catch errors before deploy |
| `column -t` for aligning output | Still valid; `printf` with widths | Alignment of data |

**Practice:**

- [ ] Demonstrate "next tab stop": `printf 'a\tb\nabcdefg\tb\n' | expand`

---

## 7. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Expanding a Makefile** or a TSV.
> 2. **Assuming a TAB equals 8 spaces** (it moves to the next stop).
> 3. **`expand file > file`** (empties the file).
> 4. **Not checking with `cat -A`** before and after.
> 5. **Fixing the tab but not the indentation depth** in YAML.
> 6. **Forgetting `-i`** and changing tabs inside text columns.

---

## 8. Self-Check Questions

> [!question]- 1. What does `expand` do?
> Converts tab characters to spaces.

> [!question]- 2. What is the default tab stop?
> 8 columns.

> [!question]- 3. How do you convert tabs to 4-column stops?
> `expand -t 4 file`.

> [!question]- 4. How do you convert only leading tabs?
> `expand -i file`.

> [!question]- 5. Why is a tab in a YAML file a problem?
> YAML does not allow tabs for indentation, so parsers fail.

> [!question]- 6. Which file type requires tabs?
> `Makefile` recipe lines.

> [!question]- 7. How do you make tabs visible?
> `cat -A file` (tab shows as `^I`).

> [!question]- 8. Why is `expand f > f` wrong?
> The shell truncates `f` before it is read.

---

## 9. Advanced (Read After You're Comfortable With Sections 1–9)

> [!info] This section is optional for now
> Custom tab stops, whole-tree conversion, and keeping whitespace consistent over time.

### A1. Custom tab stops
`expand -t 4,12,20` puts stops at columns 4, 12, 20; beyond the last stop, each TAB becomes a **single space**. Use a single number for regular stops.

### A2. Convert a tree safely
```bash
git ls-files '*.yml' '*.yaml' -z | xargs -0 -I{} sh -c 'expand -t 2 "$1" > "$1.new" && mv "$1.new" "$1"' _ {}
git diff --stat                                              # review before committing
```
Run on a clean working tree so you can `git restore` if needed.

### A3. Detect mixed indentation
```bash
grep -nP '^( +\t|\t+ )' file                                 # lines where spaces and tabs are mixed at the start
```

### A4. Keep it from coming back
`.editorconfig`:
```
[*.{yml,yaml}]
indent_style = space
indent_size = 2
```
plus `yamllint` in CI and a pre-commit hook.

### A5. Related: trailing whitespace and line endings
`sed -i 's/[[:space:]]*$//' file` strips trailing blanks; `tr -d '\r'` / `dos2unix` fixes CRLF ([[tr]]); `git diff --check` lists whitespace errors.

**Practice:**

- [ ] Safe in-place conversion with a temp file (`expand f > f.new && mv f.new f`)
- [ ] Count tabs in a file: `tr -cd '\t' < file | wc -c`

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Tabs → spaces (stop 8) | `expand file` |
| Tab stop of 4 / 2 | `expand -t 4 file` · `-t 2` |
| Only leading tabs | `expand -i file` |
| Spaces → tabs (leading) | `unexpand file` ([[unexpand]]) |
| Show tabs | `cat -A file` |
| Find tabs | `grep -nP '\t' file` |
| Count tabs | `tr -cd '\t' < file \| wc -c` |
| Tabs → 2 spaces, no column logic | `sed 's/\t/  /g'` |
| Safe in-place | `expand f > f.new && mv f.new f` |
| Vim | `:set expandtab` · `:retab` |
| Lint YAML | `yamllint file.yaml` |

---

## Connections
- **Parent:** [[05 - Text Processing]]
- **Sibling Sub-Nodes:** [[unexpand]], [[tr]], [[cut]], [[paste]]
- **Related Spine Notes:** [[03 - Shell and Other Basics]], [[Vim]], [[Nano]]
