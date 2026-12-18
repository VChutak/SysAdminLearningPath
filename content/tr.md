---
title: "tr"
parent: "[[05 - Text Processing]]"
status: sub-node
difficulty: easy
tags: [devops, linux, text-processing, tr, characters, sysadmin]
category: Linux Roadmap
verified: 2026-12-17
---

# tr

**Parent:** [[05 - Text Processing]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> `tr` ("translate") works on **single characters**: it converts them (`a-z` → `A-Z`), deletes them (`-d`), squeezes repeats (`-s`), or keeps only some (`-cd`). It reads **only stdin** and writes stdout: you can't give it a file name, so you always write `tr … < file` or `cmd | tr …`. It is the small tool that fixes the practical problems of text: Windows line endings, repeated spaces that break `cut`, uppercase/lowercase, unwanted characters, and turning `:` or `,` lists into one-per-line.

> [!abstract] What you will be able to do after this note
> - Translate, delete, squeeze and complement character sets (`tr a b`, `-d`, `-s`, `-c`)
> - Use ranges and **character classes** (`[:upper:]`, `[:digit:]`, `[:space:]`)
> - Fix **CRLF** files and normalize whitespace before `cut`/`awk`
> - Turn lists into lines (`tr ':' '\n'`), make random strings, and count characters
> - Know what `tr` **cannot** do (words, patterns, multibyte text) and use `sed` instead

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Processing text and command output |
> | **CompTIA Linux+ (XK0-006)** | **1.5** Shell operations. Topics: Text filters: `tr`, `sed`, `cut`, `sort` |
> | **LPIC-1 (v5.0)** | **103.2** Process text streams using filters. Topics: **`tr`** is named in "process text streams using filters" |
> | **LFCS** | Not a listed competency in the current curriculum; assumed background for its hands-on tasks |

> [!warning] Exam tip
> `tr` takes **no file argument**: `tr a b file` is an error. Use `tr a b < file`. Also: `tr 'abc' 'xyz'` translates **character by character** (a→x, b→y, c→z), not the word "abc" to "xyz" (that is `sed`).

---

## 0. Set Up a Practice Area

```bash
cd ~/lab-text 2>/dev/null || { mkdir -p ~/lab-text && cd ~/lab-text; }   # access.log: see [[stdout - stdin - stderr]] §0
printf 'line one\r\nline two\r\n' > windows.txt          # a file with Windows (CRLF) line endings
printf 'a   b    c\n' > spaces.txt
```

---

## 1. Translate: `tr SET1 SET2`

> [!model] Mental model: character for character, by position
> `tr` maps each character in set 1 to the character in the **same position** in set 2, one character at a time. It knows nothing about words, patterns or lines, which makes it fast and simple: `tr 'a-z' 'A-Z'` uppercases, `-d` deletes, `-s` squeezes repeats. For anything longer than one character, use `sed`.

```bash
echo 'Hello World' | tr 'a-z' 'A-Z'               # HELLO WORLD
echo 'Hello World' | tr '[:lower:]' '[:upper:]'   # same, with classes (preferred: also right for other locales)
echo 'Hello' | tr '[:lower:][:upper:]' '[:upper:][:lower:]'   # hELLO   swap case
echo 'hello' | tr 'a-y' 'b-z'                     # ifmmp   (a→b, b→c, …) a simple shift
echo 'a:b:c' | tr ':' '\n'                        # one item per line
echo "$PATH" | tr ':' '\n'                        # PATH, one directory per line
echo 'a b c' | tr ' ' '_'                         # a_b_c
echo 'secret' | tr 'a-zA-Z' 'n-za-mN-ZA-M'        # ROT13: frperg   (running it again returns 'secret')
```
Rules:
- The sets are matched **by position**. If SET2 is shorter, its **last character is repeated** (GNU): `tr 'abc' 'x'` turns a, b and c into `x`.
- **Ranges** `a-z`, **classes** `[:alpha:]` `[:alnum:]` `[:digit:]` `[:lower:]` `[:upper:]` `[:space:]` `[:punct:]` `[:blank:]`, escapes `\n` `\t` `\r` `\\`, and octal `\012`.

**Practice:**

- [ ] Uppercase and lowercase a string with ranges and with classes
- [ ] Print `$PATH` one entry per line

---

## 2. Delete: `-d`

```bash
echo 'abc123' | tr -d '0-9'                       # abc
echo 'abc123' | tr -d '[:alpha:]'                 # 123
tr -d '\r' < windows.txt > unix.txt               # convert Windows (CRLF) to Unix (LF) line endings
tr -d '\n' < file                                 # remove all newlines (join lines with nothing between)
tr -d '[:space:]' <<< ' a b '                     # ab
tr -d '"' < file                                  # drop quotes: 'ID="rhel"' → ID=rhel
tr -d '\000' < file.bin > cleaned                 # remove NUL bytes
```
`tr -d '\r'` is the one you will use most. Check with `file windows.txt` (it says *with CRLF line terminators*), or `cat -A` (shows `^M$`) or `od -c`.

**Practice:**

- [ ] Detect CRLF in `windows.txt` with `file`, `cat -A`, `od -c`, then convert with `tr -d '\r'`

---

## 3. Squeeze: `-s`

```bash
tr -s ' ' < spaces.txt                            # a b c   (runs of spaces → one)
df -h | tr -s ' ' | cut -d' ' -f1,5               # makes padded columns usable by cut
echo 'aaabbb' | tr -s 'ab'                        # ab
tr -s '\n' < file                                 # remove blank lines (squeeze newlines)
tr -s '[:blank:]' ' '  < file                     # tabs and spaces → single spaces
echo 'a,,b,,,c' | tr -s ','                       # a,b,c
```
`-s` squeezes **repeats of the characters in the last set** (SET2 if given, otherwise SET1). `tr -s ' ' '_'` first translates space to `_` **then** squeezes `_`.

**Practice:**

- [ ] Make `df -h` output usable with `tr -s ' ' | cut`

---

## 4. Complement: `-c`

`-c` means "everything **except** the characters in SET1".
```bash
echo 'a1-b2_c3' | tr -cd '[:alnum:]'              # a1b2c3    keep only letters and digits (delete everything else)
echo 'abc123' | tr -cd '0-9'                      # 123       digits only (no newline kept: echo's newline is deleted too!)
echo 'abc123' | tr -cd '0-9\n'                    # 123       add \n to keep the line ending
tr -c 'a-z' ' ' <<< 'Hello, World!'               # replace every non-lowercase character with a space
head -c 200 /dev/urandom | tr -dc 'A-Za-z0-9' | head -c 20; echo      # a random 20-character password
tr -cs '[:alnum:]' '\n' < file                    # split text into WORDS, one per line (non-alphanumerics become newlines, squeezed)
```
**Word frequency** in one pipeline:
```bash
tr -cs '[:alpha:]' '\n' < file | tr '[:upper:]' '[:lower:]' | sort | uniq -c | sort -rn | head
```

**Practice:**

- [ ] Extract only the digits from a string; keep the newline with `\n`
- [ ] Generate a 20-character random password with `/dev/urandom`
- [ ] Run the word-frequency pipeline on any text (e.g. a man page: `man tr | col -b | …`)
- [ ] Apply ROT13 twice and get the original text back

---

## 5. Counting Characters

```bash
tr -cd 'e' < file | wc -c                         # how many 'e' characters
tr -cd '\n' < file | wc -c                        # number of newlines (=lines)
tr -cd ',' <<< 'a,b,c,d' | wc -c                  # 3   number of commas → number of fields - 1
```

**Practice:**

- [ ] Count commas in a line and the occurrences of one letter in a file

---

## 6. What `tr` Cannot Do

| You want | `tr` | Use instead |
| :--- | :--- | :--- |
| Replace a **word or string** (`foo` → `bar`) | ✗ (works per character) | `sed 's/foo/bar/g'` |
| Match a **pattern** / regex | ✗ | `sed`, `grep`, `awk` |
| Work on a **file argument** | ✗ (stdin only) | `tr … < file` |
| Handle **multibyte (UTF-8)** characters | GNU `tr` works **byte by byte**: `tr 'é' 'e'` mangles | `sed 's/é/e/g'`, `iconv -f utf8 -t ascii//TRANSLIT`, `perl -CS -pe` |
| Replace a character by **several** characters | ✗ | `sed 's/,/, /g'` |
| Use **different** sets of different lengths cleanly | Pads SET2 with its last char | `sed y/…/…/` (strict) |
| Remove only **leading/trailing** spaces | ✗ | `sed 's/^[ \t]*//;s/[ \t]*$//'` |

---

> [!lab] Lab `tr-clean`: Clean a file that came from Windows
> `/srv/text/hosts-windows.txt` has Windows line endings and mixed-case names. Write `/root/answers/hosts-clean.txt` with Unix line endings and every name lowercase, same order. `cat -A` shows the `^M`.
>
> ```bash
> lab setup tr-clean
> lab shell
> lab check tr-clean
> ```
>
> - [ ] Lab `tr-clean` passed

**Practice:**

- [ ] Show that `tr` corrupts `é` (`echo 'café' | tr 'é' 'e'`) and fix it with `sed` or `iconv`

## 7. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu / Debian |
| :--- | :--- | :--- |
| `tr` | GNU coreutils | GNU coreutils (BusyBox `tr` in Alpine/initramfs has fewer features) |
| CRLF check / convert | `file f`, `tr -d '\r'`, `dos2unix` (package `dos2unix`) | same (`apt install dos2unix`) |
| Ranges in other locales | Prefer **classes** `[:lower:]`, not `a-z` | same |
| Non-ASCII conversion | `iconv` (glibc) | `iconv` |
| Random strings | `tr -dc … < /dev/urandom`; or `openssl rand -base64 24`, `pwgen` | same; `pwmake` (RHEL), `pwgen` |

---

## 8. What You Will Stumble Upon at Work (Real-World Traps)

1. **CRLF files** from Windows editors: scripts fail with `bad interpreter: /bin/bash^M`, or the last field of a parsed file ends in `\r`, so comparisons fail. `tr -d '\r'` or `dos2unix`.
2. **`tr a-z A-Z` and locales.** Ranges are locale-dependent in some implementations; classes `[:lower:]` are safe.
3. **`tr` on UTF-8** text (names with accents) corrupts bytes. Use `sed`/`perl`/`iconv`.
4. **`tr` with a file name** → `tr: extra operand`. Redirect input.
5. **Forgetting `\n` with `-cd`** deletes the newline, so the output has no line ending and the prompt appears on the same line.
6. **`/dev/urandom` generators** that output nothing useful: you need enough bytes (`head -c 200`) because `-dc` throws most away. Alternatively `tr -dc … < /dev/urandom | head -c 20`. Both rely on SIGPIPE to stop ([[pipe]]).
7. **Treating SET1 as a string.** `tr 'abc' 'xyz'` is three one-character rules.
8. **SET2 shorter than SET1** silently repeats the last character in GNU, but POSIX leaves this undefined. Don't rely on it.
9. **`tr ' ' '\n'`** on text with multiple spaces creates **empty lines**. Add `-s`.
10. **Quoting:** `tr '[:upper:]'` needs quotes (brackets are shell globs).

---

## 9. Legacy vs. Modern Patterns You Will Encounter at Work

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| `tr 'a-z' 'A-Z'` | `tr '[:lower:]' '[:upper:]'`, or `${var^^}` in Bash, or `awk 'toupper($0)'` | Locale-safe; no process for variables |
| `echo $x \| tr A-Z a-z` | `${x,,}` (Bash 4+) | Built-in, no subprocess |
| `tr -d '\r'` | `dos2unix`, or fix the editor (`.gitattributes`, `core.autocrlf`) | Remove the cause |
| `cat f \| tr …` | `tr … < f` | No extra process |
| `tr ':' '\n' <<< "$PATH"` | same (still good); in Bash `IFS=: read -ra dirs <<< "$PATH"` | Both fine |
| Random password with `tr`/`urandom` | `openssl rand -base64 24`, `pwgen -s 24 1`, a secrets manager | Better entropy handling, policies |
| ROT13 as "encryption" | Real crypto: `gpg`, `age`, `openssl enc` | ROT13 is not security |

---

## 10. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Passing a file name** to `tr`.
> 2. **Expecting word replacement** (`tr foo bar`).
> 3. **Using `-d` with two sets** (`tr -d 'a' 'b'` is an error).
> 4. **Using `tr` on UTF-8 text.**
> 5. **Forgetting `-s`** so `tr ' ' '\n'` creates empty lines.
> 6. **Forgetting to keep `\n` with `-cd`.**
> 7. **Unquoted ranges and classes** that the shell expands as globs.

---

## 11. Self-Check Questions

> [!question]- 1. Can `tr` read a file given as an argument?
> No. It reads stdin: `tr a b < file`.

> [!question]- 2. How do you convert a file from Windows to Unix line endings with `tr`?
> `tr -d '\r' < in > out`.

> [!question]- 3. What does `tr -s ' '` do?
> Squeezes runs of spaces into a single space.

> [!question]- 4. What does `tr -cd '0-9'` do?
> Deletes everything except digits (including the newline).

> [!question]- 5. Does `tr abc xyz` replace the string "abc" with "xyz"?
> No: it replaces each `a` with `x`, `b` with `y`, `c` with `z`.

> [!question]- 6. How do you print `$PATH` one directory per line?
> `echo "$PATH" | tr ':' '\n'`.

> [!question]- 7. Which tool should you use to replace a word?
> `sed 's/old/new/g'`.

---

## 12. Advanced (Read After You're Comfortable With Sections 1–12)

> [!info] This section is optional for now
> Bytes vs characters, NUL handling and tooling for encodings.

### A1. NUL-separated data
```bash
find . -type f -print0 | tr '\0' '\n'              # human-readable list (breaks on names with newlines)
tr '\n' '\0' < list.txt | xargs -0 ls -l           # turn a newline list into NUL-separated for xargs -0
cat /proc/$$/environ | tr '\0' '\n'                # environment of a process (/proc files use NUL separators)
tr '\0' ' ' < /proc/$$/cmdline; echo               # command line of a process
```

### A2. Encoding and accents
```bash
echo 'café' | iconv -f UTF-8 -t ASCII//TRANSLIT    # cafe
iconv -f ISO-8859-1 -t UTF-8 old.txt > new.txt     # fix a legacy encoding
file -i file.txt                                   # detect charset
```

### A3. Normalize whitespace fully
```bash
tr '[:space:]' ' ' < file | tr -s ' '              # all whitespace (including newlines and tabs) → single spaces
```

### A4. Make identifiers/slugs
```bash
echo 'My New Server #1' | tr '[:upper:] ' '[:lower:]-' | tr -cd 'a-z0-9-'      # my-new-server-1
```

### A5. Base conversions and hex
Use `xxd`/`od`, not `tr`; but `tr -d ' \n'` cleans up hex dumps: `xxd -p file | tr -d '\n'`.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Lower → UPPER | `tr '[:lower:]' '[:upper:]'` |
| Replace char | `tr ':' ' '` |
| List to lines | `tr ':' '\n'` |
| Delete chars | `tr -d 'chars'` |
| Remove CR (Windows) | `tr -d '\r'` |
| Squeeze repeats | `tr -s ' '` |
| Keep only digits | `tr -cd '0-9\n'` |
| Keep alphanumerics | `tr -cd '[:alnum:]\n'` |
| Words one per line | `tr -cs '[:alpha:]' '\n'` |
| Random password | `tr -dc 'A-Za-z0-9' < /dev/urandom \| head -c 20` |
| Count a char | `tr -cd 'x' < f \| wc -c` |
| NUL ↔ newline | `tr '\0' '\n'` · `tr '\n' '\0'` |

---

## Connections
- **Parent:** [[05 - Text Processing]]
- **Sibling Sub-Nodes:** [[cut]], [[sort]], [[uniq]], [[wc]], [[grep]], [[awk]]
- **Related Spine Notes:** [[03 - Shell and Other Basics]], [[Redirects]]
