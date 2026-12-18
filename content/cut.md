---
title: "cut"
parent: "[[05 - Text Processing]]"
status: sub-node
difficulty: easy
tags: [devops, linux, text-processing, cut, fields, columns, sysadmin]
category: Linux Roadmap
verified: 2026-12-17
---

# cut

**Parent:** [[05 - Text Processing]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> `cut` extracts **columns** from each line: either **fields** separated by a delimiter (`/etc/passwd` is colon-separated), or fixed **character/byte positions**. It is the simplest way to answer "give me the usernames", "give me the IP address column", or "give me everything after the `=`". It is fast and available everywhere, but it is also *simple*: one single-character delimiter, no reordering, and no idea about quotes or repeated spaces. Knowing when to stop using `cut` and switch to [[awk]] is part of the skill.

> [!abstract] What you will be able to do after this note
> - Extract fields (`-d -f`), characters (`-c`), and bytes (`-b`) from files and pipelines
> - Select **ranges and lists** (`-f1,3`, `-f2-`, `-f-3`) and **exclude** fields (`--complement`)
> - Parse `/etc/passwd`, `/etc/os-release`, `key=value` files, and simple log lines
> - Recognize `cut`'s **limits** (repeated spaces, quoted CSV, field order) and the right tool for each

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Processing and analyzing command output and files (users, groups, logs) |
> | **CompTIA Linux+ (XK0-006)** | **1.5** Shell operations. Topics: Text filters: `cut`, `sort`, `uniq`, `awk`, `grep` |
> | **LPIC-1 (v5.0)** | **103.2** Process text streams using filters. Topics: **`cut`** is named in "process text streams using filters" |
> | **LFCS** | Not a listed competency in the current curriculum; assumed background for its hands-on tasks |

> [!warning] Exam tip
> `cut -d: -f1 /etc/passwd` (list users) and `cut -d: -f1,7 /etc/passwd` (user and shell) are classics. **The delimiter must be a single character** and `-d' '` splits on **every single space**: `cut` is wrong for column-aligned output like `ps` or `df` (use `awk`, or squeeze with `tr -s ' '` first).

---

## 0. Set Up a Practice Area

```bash
cd ~/lab-text 2>/dev/null || { mkdir -p ~/lab-text && cd ~/lab-text; }   # access.log: see [[stdout - stdin - stderr]] §0
cp /etc/passwd passwd.copy
printf 'name,role,city\nalice,admin,Chisinau\nbob,dev,Berlin\n' > team.csv
printf 'a\tb\tc\n1\t2\t3\n' > tabs.tsv
```

---

## 1. Fields: `-d` and `-f`

> [!model] Mental model: cut uses scissors at one exact character
> `cut -d` cuts every line at **each** occurrence of one delimiter character and keeps the pieces you name with `-f`, counted from 1. It does not understand "columns of spaces": two spaces in a row make an empty field. Use it for files with a fixed single separator (`:` in `/etc/passwd`, `,` in simple CSV, tabs); use `awk` when the separator is "any amount of whitespace".

```explore text cut sort
alice:x:1001:1001:Alice Ng:/home/alice:/bin/bash
bob:x:1002:1002:Bob Ruiz:/home/bob:/bin/zsh
carol:x:1003:1001:Carol Ito:/home/carol:/bin/bash
dave:x:999:999:backup service:/var/backups:/usr/sbin/nologin
erin:x:1010:1001:Erin Wu:/home/erin:/bin/bash
frank:x:1004:1002:Frank Ode:/home/frank:/bin/zsh
```

```bash
cut -d: -f1 passwd.copy                  # first field = user names ( -d: = delimiter is a colon)
cut -d: -f1,7 passwd.copy                # fields 1 and 7: user and login shell
cut -d: -f1,3-4 passwd.copy              # a list and a range: 1, 3, 4
cut -d: -f3- passwd.copy                 # field 3 to the end
cut -d: -f-2 passwd.copy                 # fields 1 to 2
cut -d, -f2,3 team.csv                   # CSV (simple, no quotes in the data)
cut -f2 tabs.tsv                         # default delimiter is TAB, so no -d needed
cut -d: -f1 --complement passwd.copy     # everything EXCEPT field 1 (GNU)
cut -d: -f1,7 --output-delimiter=' ' passwd.copy     # print with a different separator (GNU)
cut -d: -f6 -s passwd.copy               # -s: skip lines that contain no delimiter at all (otherwise they print whole)
```
| Option | Meaning |
| :--- | :--- |
| `-f LIST` | Select **fields** (needs `-d`, default TAB) |
| `-d C` | Field **delimiter**: a **single character** |
| `-s` | Only lines that **contain** the delimiter |
| `--complement` | Invert the selection (GNU) |
| `--output-delimiter=STR` | Separator in the output (GNU) |
| `-c LIST` / `-b LIST` | Select **characters** / **bytes** by position |
| `-z` | Lines end with NUL instead of newline |

**LIST syntax:** `N` · `N-M` · `N-` (N to end) · `-M` (start to M) · comma-separated mixes: `1,3-5,9-`.

**Practice:**

- [ ] `cut -d: -f1 passwd.copy`; then `-f1,7`, `-f3-`, `-f-2`, `--complement`

---

## 2. Characters and Bytes: `-c`, `-b`

```bash
cut -c1-15 access.log                    # first 15 characters of each line (fixed width columns)
cut -c1 passwd.copy | sort | uniq -c     # first letter of each line
echo "2026-11-28 10:01" | cut -c1-10     # 2026-11-28
echo "2026-11-28 10:01" | cut -c12-      # 10:01
```
> [!note] In GNU `cut`, `-c` is the same as `-b`
> GNU `cut` counts **bytes** even for `-c`: with UTF-8 text such as `héllo`, `cut -c1-2` can split a multibyte character in half. For non-ASCII data use `awk` (gawk with a UTF-8 locale), `sed`, or `python`. Fixed positions are fine for ASCII logs, `ls -l` (careful: widths vary), and fixed-width reports.

---

## 3. Real Examples

```bash
cut -d: -f1 /etc/passwd | sort                              # every account name
cut -d: -f7 /etc/passwd | sort | uniq -c | sort -rn         # which shells are in use and how many accounts each
grep -v nologin /etc/passwd | cut -d: -f1,7                 # accounts that can actually log in (filter, then cut)
cut -d: -f1 /etc/group | head                               # group names
grep '^ID=' /etc/os-release | cut -d= -f2 | tr -d '"'       # distro id: rhel / rocky / ubuntu (values may be quoted)
echo "$PATH" | tr ':' '\n' | cut -d/ -f2 | sort -u          # first path component of each PATH entry
cut -d' ' -f1 access.log | sort | uniq -c | sort -rn        # access.log: requests per client IP
cut -d'"' -f2 access.log                                    # the request line between the quotes: GET /index.html HTTP/1.1
cut -d'"' -f2 access.log | cut -d' ' -f2 | sort -u          # the paths requested
cut -d' ' -f4 access.log | cut -c2-12 | sort | uniq -c      # the date part from [28/Nov/2026:10:01:02 → 28/Nov/2026
last -n 20 | cut -d' ' -f1 | sort | uniq -c                 # logins per user (last: columns are space-padded, see below)
df -h | tr -s ' ' | cut -d' ' -f1,5                          # tr -s squeezes repeated spaces so cut works
```
**Chaining `cut`:** when a line has nested separators (`"GET /x HTTP/1.1"` inside quotes inside spaces), cut once on the outer delimiter, then again on the inner one.

**Practice:**

- [ ] `cut -c1-10` on `access.log`; extract the date; extract the request with `-d'"' -f2`
- [ ] Requests per IP and the list of distinct paths from `access.log`
- [ ] Put a `\r` at the end of a line (`printf 'a:b\r\n'`) and strip it with `tr -d '\r'`

---

## 4. Where `cut` Stops Working

| Problem | Example | Use instead |
| :--- | :--- | :--- |
| **Repeated delimiters** (aligned columns) | `ps`, `df`, `ls -l`, `free` pad with several spaces; `cut -d' ' -f2` gets an empty field | `awk '{print $2}'` (splits on any run of whitespace), or `tr -s ' ' \| cut …` |
| **Multi-character delimiter** | fields separated by `::` or `, ` | `awk -F'::'`, or `sed` to convert it to one character first |
| **Quoted CSV** (`"Smith, John",42`) | commas inside quotes | `awk` with gawk `FPAT`/`--csv`, `csvkit` (`csvcut`), `python -c 'import csv'`, `mlr` |
| **Reordering** (`-f3,1` still prints field 1 first) | `cut -d: -f3,1` outputs fields in **file order** | `awk -F: '{print $3, $1}'` |
| **Multibyte text** with `-c` | accented letters, CJK | `awk`, `python`, or `cut` only on ASCII |
| **Different field count per line** | log lines with optional fields | `awk` with `NF` and `$NF` (last field) |
| **Last field when the count varies** | `awk '{print $NF}'` | `rev \| cut -f1 \| rev` trick works but `awk` is cleaner |
| **Structured data** (JSON/YAML) | | `jq`, `yq` |

---

> [!lab] Lab `cut-passwd`: Users with a login shell
> Write the names of all accounts whose shell is `/bin/bash` to `/root/answers/bash-users.txt`, sorted. Field 7 of `/etc/passwd` is the shell, field 1 the name.
>
> ```bash
> lab shell
> lab check cut-passwd
> ```
>
> - [ ] Lab `cut-passwd` passed

**Practice:**

- [ ] Count how many accounts use each login shell
- [ ] Show `cut -d' ' -f2` on `df -h` output, see the empty fields, and fix with `tr -s ' '` and with `awk`
- [ ] Demonstrate that `cut -f3,1` does not reorder, then reorder with `awk`
- [ ] Make `team.csv` contain `"Smith, John"` and show how `cut` breaks it

## 5. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu / Debian |
| :--- | :--- | :--- |
| `cut` | GNU coreutils | GNU coreutils (BusyBox `cut` in Alpine/initramfs lacks `--complement`) |
| `--complement`, `--output-delimiter` | Supported | Supported |
| Distro id | `cut -d= -f2` from `/etc/os-release` (`ID="rhel"`) | `ID=ubuntu` (unquoted) |
| Users with login shells | `grep -v nologin\|false /etc/passwd` | same |
| `/etc/passwd` and LDAP/SSSD users | `getent passwd \| cut -d: -f1` shows **all** sources | same |
| Package names: first field of `rpm -qa` | n/a | `dpkg -l \| tr -s ' ' \| cut -d' ' -f2` (or `dpkg-query -W -f='${Package}\n'`) |

**Practice:**

- [ ] List only accounts that can log in (filter `nologin` and `false` with `grep -v`, then cut)
- [ ] Compare `getent passwd | cut -d: -f1 | wc -l` with `cut -d: -f1 /etc/passwd | wc -l`

---

## 6. What You Will Stumble Upon at Work (Real-World Traps)

1. **Space-padded output** from `ps`, `df`, `ls -l`, `who`, `last`. Fields shift when a name is longer or shorter. Use `awk`, or tool options built for parsing (`ps -o`, `df --output`, `stat -c`, `who -q`).
2. **`/etc/passwd` only shows local users.** Use `getent passwd` to include LDAP/SSSD/AD accounts.
3. **Windows line endings** (`\r`) make the last field include `^M`. Remove with `tr -d '\r'` first ([[tr]]).
4. **A line without the delimiter is printed whole** (unless `-s`). Header or blank lines sneak into your output.
5. **CSV with quotes** is silently split in the wrong places.
6. **Locale and multibyte characters** with `-c`.
7. **Field numbers start at 1**, not 0.
8. **A tab delimiter in `-d`:** `-d $'\t'` (Bash) or the default; typing a literal Tab in a script is fragile.
9. **Using `cut` to parse config files with comments**: filter comments out first (`grep -v '^#'`).
10. **Machine-readable alternatives exist.** `ip -j addr`, `lsblk -J`, `systemctl show -p`, `stat -c`, `findmnt -n -o`, `ps -o … --no-headers`: parsing with `cut` is a last resort.

---

## 7. Legacy vs. Modern Patterns You Will Encounter at Work

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| `ps aux \| tr -s ' ' \| cut -d' ' -f2` | `ps -eo pid=` or `pgrep` | Direct, stable output |
| `ifconfig \| grep inet \| cut …` | `ip -4 -o addr show \| awk '{print $4}'`, `ip -j addr \| jq …` | `ifconfig` is deprecated and its format varies |
| `cat file \| cut …` | `cut … file` | No extra process |
| `cut` on `/etc/passwd` for a user lookup | `getent passwd user` · `id -u user` | Works with LDAP/SSSD |
| `cut` for `/etc/os-release` | `. /etc/os-release; echo "$ID"` | Handles quoting |
| `grep \| cut \| sort \| uniq` chains | One `awk` program | Fewer processes ([[awk]]) |
| Parsing JSON with `cut`/`grep` | `jq` | Correct and readable |

**Practice:**

- [ ] Read the distro ID from `/etc/os-release` with `cut` and then with `. /etc/os-release`

---

## 8. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **`cut -d' '` on aligned columns.**
> 2. **Forgetting `-d`** with a non-tab file (the whole line prints).
> 3. **Expecting `-f3,1` to reorder.**
> 4. **A multi-character delimiter** (`cut: the delimiter must be a single character`).
> 5. **Using `-c` for non-ASCII text.**
> 6. **Cutting before filtering**, so header/blank lines pollute the result.
> 7. **Forgetting `sort` before `uniq`** in count pipelines.
> 8. **Parsing CSV with quoted commas.**

---

## 9. Self-Check Questions

> [!question]- 1. How do you print the username and shell of every account?
> `cut -d: -f1,7 /etc/passwd`.

> [!question]- 2. What is the default delimiter of `cut -f`?
> A tab character.

> [!question]- 3. Can the delimiter be more than one character?
> No, it must be a single character. Use `awk -F` with a longer separator.

> [!question]- 4. How do you print everything except the first field?
> `cut -d: -f2- file` or `cut -d: -f1 --complement file`.

> [!question]- 5. Why does `cut -f3,1` print field 1 first?
> `cut` always outputs fields in their original order. Use `awk '{print $3, $1}'` to reorder.

> [!question]- 6. Why is `cut -d' ' -f2` wrong for `df -h` output?
> The columns are separated by several spaces, so each space is a delimiter and fields come out empty. Use `awk '{print $2}'`.

> [!question]- 7. What does `-s` do?
> Skips lines that don't contain the delimiter.

> [!question]- 8. How do you cut characters 5–10 of each line?
> `cut -c5-10`.

---

## 10. Advanced (Read After You're Comfortable With Sections 1–10)

> [!info] This section is optional for now
> Reversal tricks, reading the last field, and more robust parsing.

### A1. The last field with `rev`
```bash
echo '/var/log/nginx/access.log' | rev | cut -d/ -f1 | rev      # access.log  (same as basename)
echo '/var/log/nginx/access.log' | awk -F/ '{print $NF}'        # the awk way
```

### A2. Turn a delimiter into something `cut` can use
```bash
sed 's/::/\t/g' file | cut -f2                      # multi-char delimiter → tab
tr -s ' ' < file | cut -d' ' -f3                    # squeeze repeated spaces first
```

### A3. Work with NUL-separated data
`find . -print0 | cut -z -d/ -f2 | sort -zu | tr '\0' '\n'` (use `-z` with `sort -z`/`uniq -z` when file names may contain newlines).

### A4. Proper CSV/TSV tooling
```bash
csvcut -c name,city team.csv                         # csvkit (pip install csvkit)
mlr --icsv --opprint cut -f name,city team.csv       # Miller
gawk --csv '{print $1}' team.csv                     # gawk 5.3+
python3 -c 'import csv,sys; [print(r[0]) for r in csv.reader(sys.stdin)]' < team.csv
```

### A5. Prefer built-in options to parsing
```bash
stat -c '%U %a %n' /etc/passwd            # owner, mode, name
df --output=source,pcent /                 # chosen columns directly
ps -eo pid=,comm= --sort=-%mem | head      # no header, fixed columns
findmnt -n -o SOURCE,TARGET /              # mounts
```

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Field 1 of a colon file | `cut -d: -f1 file` |
| Fields 1 and 7 / range | `cut -d: -f1,7 file` · `-f2-4` |
| From field N / up to N | `-f3-` · `-f-3` |
| All but field 1 | `--complement -f1` or `-f2-` |
| TSV (default tab) | `cut -f2 file.tsv` |
| Characters / bytes | `cut -c1-10` · `cut -b1-10` |
| Skip lines without delimiter | `-s` |
| Different output separator | `--output-delimiter=','` |
| Multi-space columns | `tr -s ' ' \| cut -d' ' -f2` · or `awk '{print $2}'` |
| Reorder fields | `awk -F: '{print $3,$1}'` |
| Last field | `awk '{print $NF}'` |
| Frequency table of a field | `cut -d: -f7 f \| sort \| uniq -c \| sort -rn` |

---

## Connections
- **Parent:** [[05 - Text Processing]]
- **Sibling Sub-Nodes:** [[awk]], [[tr]], [[sort]], [[uniq]], [[paste]], [[grep]]
- **Related Spine Notes:** [[03 - Shell and Other Basics]], [[Users and Groups]]
