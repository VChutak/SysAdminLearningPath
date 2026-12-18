---
title: "nl"
parent: "[[05 - Text Processing]]"
status: sub-node
difficulty: easy
priority: later
tags: [devops, linux, text-processing, nl, line-numbers, sysadmin]
category: Linux Roadmap
verified: 2026-12-17
---

# nl

**Parent:** [[05 - Text Processing]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> `nl` ("number lines") prints a file with **line numbers** in front of each line. It is the more configurable sibling of `cat -n`: it can skip blank lines, restrict numbering to lines matching a pattern, change the width, the separator, the format (left, right, zero-padded), and even number a document in logical pages. Sysadmins mostly use it to **refer to a line** ("error at line 42 of the config") and to number the output of other commands. The surprising default: **`nl` does not number blank lines.**

> [!abstract] What you will be able to do after this note
> - Number lines (`nl file`) and understand the default (`-b t`: non-empty lines only)
> - Number **all** lines (`-b a`), only matching lines (`-b pREGEX`), format (`-n`), width (`-w`), separator (`-s`), start and step (`-v`, `-i`)
> - Choose between `nl`, `cat -n`, `grep -n`, `awk 'NR'`, and `sed -n =` for numbering and finding line numbers
> - Use line numbers to **edit and extract** (`sed -n '42p'`, `vim +42`)

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Viewing and processing text files |
> | **CompTIA Linux+ (XK0-006)** | **1.5** Shell operations. Topics: Viewing files: `cat -n`, `nl`, `less -N`, `sed`, `grep -n` |
> | **LPIC-1 (v5.0)** | **103.2** Process text streams using filters. Topics: **`nl`** is named in "process text streams using filters" |
> | **LFCS** | Not a listed competency in the current curriculum; assumed background for its hands-on tasks |

> [!warning] Exam tip
> `nl file` skips blank lines and numbers the rest; **`nl -ba file`** (or `cat -n file`) numbers **every** line. Remember `grep -n` shows the line numbers of **matches**, which is how you usually find the line to fix.

---

## 0. Set Up a Practice Area

```bash
cd ~/lab-text 2>/dev/null || { mkdir -p ~/lab-text && cd ~/lab-text; }   # access.log: see [[stdout - stdin - stderr]] §0
printf 'alpha\n\nbeta\n\ngamma\n' > blanks.txt          # 5 lines, 2 of them empty
```

---

## 1. The Basics

> [!model] Mental model: numbers are a view added on output
> `nl` never changes the file; it prints each line with a number in front. Its default skips empty lines (`-b t`), so its numbers can differ from the real line numbers that `sed`, `vim` or an error message use. When you need a line number to act on, use `grep -n` or `cat -n`, which count every line.

```bash
nl blanks.txt                 #      1	alpha
                              #       	             (blank line: NOT numbered)
                              #      2	beta
                              #       	
                              #      3	gamma
nl -ba blanks.txt             # number ALL lines:  1 alpha / 2 (blank) / 3 beta / 4 (blank) / 5 gamma
cat -n blanks.txt             # same as nl -ba
cat -b blanks.txt             # number non-blank lines only (like nl default)
nl -ba -w2 -s': ' blanks.txt  #  1: alpha  /  2:  /  3: beta …     width 2, separator ": "
nl -ba -n rz -w4 blanks.txt   # 0001	alpha    right-justified, zero-padded, width 4
nl -ba -v 10 -i 10 blanks.txt # numbers 10, 20, 30, … (start 10, increment 10)
nl file1 file2                # numbering continues across files
echo -e 'a\nb' | nl           # works on stdin
```
| Option | Meaning | Values |
| :--- | :--- | :--- |
| `-b STYLE` | Which **body** lines to number | `t` non-empty (**default**), `a` all, `n` none, `pREGEX` only lines matching REGEX |
| `-n FORMAT` | Number format | `ln` left-justified, `rn` right (**default**), `rz` right with leading zeros |
| `-w N` | Number **width** | default 6 |
| `-s STR` | **Separator** after the number | default TAB |
| `-v N` | **Start** number | default 1 |
| `-i N` | **Increment** | default 1 |
| `-l N` | Count N consecutive blank lines as one (with `-ba`) | |
| `-h STYLE` / `-f STYLE` | Numbering style for header / footer sections | rarely used |
| `-p` | Don't restart numbering at each logical page | |

**Practice:**

- [ ] `nl blanks.txt` vs `nl -ba blanks.txt` vs `cat -n blanks.txt` vs `cat -b blanks.txt`
- [ ] Use width 3, separator `: `, zero padding, and a start/increment of 100/10
- [ ] Number two files at once and see the continuous numbering

---

## 2. Number Only Some Lines

```bash
nl -b p'^b' blanks.txt                        # only lines starting with 'b' (REGEX is a basic regular expression)
nl -ba -s' ' /etc/fstab | sed -n '1,5p'       # number a config so you can refer to line numbers
nl -b p'ERROR' app.log                        # number only the error lines  (grep -n 'ERROR' app.log shows ORIGINAL line numbers instead)
```
**Careful:** `nl -b p…` numbers the matching lines **1, 2, 3…** in sequence; it doesn't show their position in the file. To see the **original** line numbers of matches use `grep -n`.

---

## 3. Line Numbers: Which Tool?

| You want | Command |
| :--- | :--- |
| Number every line | `cat -n file` · `nl -ba file` · `awk '{print NR": "$0}' file` |
| Number non-blank lines | `nl file` · `cat -b file` |
| Show the **original** line number of matches | **`grep -n pattern file`** |
| Show numbers while paging | `less -N file` (toggle with `-N` inside `less`) |
| Show numbers in an editor | `vim`: `:set number` · `nano -l file` |
| Print a specific line | `sed -n '42p' file` · `awk 'NR==42' file` |
| A range | `sed -n '40,45p' file` |
| Print line numbers of blank lines | `grep -n '^$' file` |
| Total number of lines | `wc -l < file` ([[wc]]) |
| Number the output of a command | `cmd \| nl -ba` · `cmd \| cat -n` |
| Open at a line | `vim +42 file` · `nano +42 file` · `less +42g file` |

**Practice:**

- [ ] Print line 3 and lines 2–4 of a file with `sed -n`
- [ ] Show a file with line numbers in `less` (`-N`) and in Vim (`:set number`)

---

## 4. Real-World Uses

```bash
grep -n 'PermitRootLogin' /etc/ssh/sshd_config            # 38:#PermitRootLogin prohibit-password   → line 38
sudoedit +38 /etc/ssh/sshd_config                         # jump straight to the line (or sudo vim +38 …)
nl -ba /etc/hosts                                         # show a file with numbers when asking someone for help
sudo journalctl -u sshd -n 20 -o cat | nl -ba             # number journal entries
ls /etc/yum.repos.d | nl                                  # numbered menu: easier to talk about ("the 3rd file")
kubectl get pods | nl                                     # same idea
python3 -m py_compile script.py                           # errors mention "line N": view with nl -ba script.py | sed -n '38,46p'
bash -n script.sh                                         # syntax errors report line numbers; look at them with nl -ba
```
**Error messages that quote line numbers** (shell scripts, `visudo -c`, `sshd -t`, `nginx -t`, systemd unit parsing in `journalctl`) are why you want numbering tools: find the line, fix it, re-run the check.

**Practice:**

- [ ] Find the line of `PermitRootLogin` in `sshd_config` and open it at that line
- [ ] Make a deliberate syntax error in a script, run `bash -n`, and locate the line
- [ ] Number the output of `ls /etc | head`

---

## 5. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu / Debian |
| :--- | :--- | :--- |
| `nl`, `cat -n` | GNU coreutils | GNU coreutils |
| `grep -n` | GNU grep | GNU grep |
| Config checkers that report lines | `sshd -t`, `visudo -c`, `nginx -t`, `httpd -t`, `named-checkconf` | `sshd -t`, `visudo -c`, `nginx -t`, `apachectl configtest` |
| Default editor for `sudoedit`/`visudo` | `vi` (vim-minimal) unless `EDITOR` is set | `nano` (Ubuntu default) |
| Open at a line | `vi +42 file` | `nano +42 file` |

---

## 6. What You Will Stumble Upon at Work (Real-World Traps)

1. **Blank lines not numbered** by default: the numbers then don't match your editor's. Use `nl -ba` (or `cat -n`).
2. **`nl` numbering ≠ original line numbers** when you use `-b p…`. Use `grep -n`.
3. **TAB after the number** by default: copied into a script it can break. Use `-s ' '` if needed.
4. **Line numbers go stale** as soon as the file is edited. Re-number after changes; edit from the bottom of the file upwards when applying several line-based edits.
5. **CRLF files**: line numbers match, but the display looks odd. Convert ([[tr]]).
6. **Very long lines** make numbered output unreadable; use `cut -c1-100` or `less -S`.
7. **Different "line" definitions:** a file without a final newline: `nl` still numbers the last line, but `wc -l` doesn't count it ([[wc]]).
8. **Numbering `ps`/`ls` output for scripts** is fragile; parse structured output instead.
9. **Logical page sections** (`\:\:\:`) in the input can reset numbering: rare, but it explains weird results in a text with those markers.

---

## 7. Legacy vs. Modern Patterns You Will Encounter at Work

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| `nl file` to show a file | `cat -n file`, `less -N file`, `bat file` (`bat` shows numbers, highlighting; package `bat`) | Simpler or nicer |
| `cat file \| nl` | `nl file` | No extra process |
| `grep pattern file \| nl` | `grep -n pattern file` | Shows the real line numbers |
| `awk 'BEGIN{n=0}{n++; print n, $0}'` | `awk '{print NR, $0}'` | `NR` is built in |
| Scripts that edit `file` with `sed -i '5d'` by number | Pattern-based edits, `crudini`, `augeas`, Ansible `lineinfile`/`blockinfile`, `sed -i '/pattern/d'` | Line numbers change; patterns are robust |
| Pasting numbered output into tickets | A code block with `nl -ba`, or a gist/paste tool | Easy to discuss |

---

## 8. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Assuming `nl` numbers blank lines.**
> 2. **Using `nl -b pPATTERN`** and expecting original line numbers.
> 3. **Editing files by line number from old output.**
> 4. **Forgetting `-ba`** when comparing with an editor.
> 5. **Typing `-b` options as `-bp pattern`** (the pattern is attached: `-bpERROR` or `-b p'ERROR'`).
> 6. **Using `nl` where `grep -n` was needed.**

---

## 9. Self-Check Questions

> [!question]- 1. Does `nl file` number blank lines?
> No, by default only non-empty lines.

> [!question]- 2. How do you number every line?
> `nl -ba file` or `cat -n file`.

> [!question]- 3. How do you see the line numbers of lines matching a pattern in the original file?
> `grep -n pattern file`.

> [!question]- 4. What do `-w`, `-s`, and `-n rz` control?
> Width of the number, the separator after it, and zero-padded right-justified format.

> [!question]- 5. How do you print only line 42?
> `sed -n '42p' file` (or `awk 'NR==42'`).

> [!question]- 6. How do you open a file at line 42 in Vim?
> `vim +42 file`.

> [!question]- 7. What separates the number and the text by default?
> A tab.

---

## 10. Advanced (Read After You're Comfortable With Sections 1–10)

> [!info] This section is optional for now
> Logical pages, merging line numbers with other tools, and safe line-based edits.

### A1. Logical pages (header/body/footer)
`nl` understands section delimiters in the input: `\:\:\:` starts a header, `\:\:` a body, `\:` a footer. Each page restarts numbering unless you pass `-p`. Used for numbering formatted documents; rare in admin work.

### A2. Number only lines that match, but keep real numbers
```bash
awk '/ERROR/ {print NR": "$0}' app.log          # real line numbers of matches
grep -n ERROR app.log                           # same thing
```

### A3. Show context with line numbers
```bash
grep -n -C2 'PermitRootLogin' /etc/ssh/sshd_config     # 2 lines of context, numbered; ':' marks the match, '-' marks context
sed -n '30,45p' file | nl -ba -v30                      # numbers that match the original line numbers
```

### A4. Safe line-based edits
```bash
sed -n '38p' file                         # check what is on line 38 FIRST
sed -i.bak '38s/^#//' file                # uncomment line 38, keeping a backup
diff -u file.bak file                     # verify exactly what changed
```
When you must delete or insert several lines by number, work from the **bottom up** so earlier numbers stay valid.

### A5. Pretty viewers
`bat` (numbers + syntax highlighting + git markers), `less -N`, and `column -t` for table-like output. On Ubuntu the binary may be called `batcat`; on RHEL install `bat` from EPEL/Cargo.

**Practice:**

- [ ] Number only the lines that match a pattern; compare with `grep -n`

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Number non-blank lines | `nl file` |
| Number all lines | `nl -ba file` · `cat -n file` |
| Zero-padded, width 4 | `nl -ba -n rz -w4 file` |
| Custom separator | `nl -ba -s': ' file` |
| Start / step | `nl -ba -v10 -i10 file` |
| Only matching lines | `nl -b p'REGEX' file` |
| Real line numbers of matches | `grep -n pattern file` |
| One line / a range | `sed -n '42p'` · `sed -n '40,45p'` |
| `less` with numbers | `less -N file` |
| Open at line | `vim +42 file` |
| Count lines | `wc -l < file` |

---

## Connections
- **Parent:** [[05 - Text Processing]]
- **Sibling Sub-Nodes:** [[grep]], [[wc]], [[head]], [[tail]], [[awk]]
- **Related Spine Notes:** [[03 - Shell and Other Basics]], [[Vim]], [[Nano]]
