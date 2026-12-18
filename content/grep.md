---
title: "grep"
parent: "[[05 - Text Processing]]"
status: sub-node
difficulty: medium
tags: [devops, linux, text-processing, grep, regex, search, logs, sysadmin]
category: Linux Roadmap
verified: 2026-12-17
---

# grep

**Parent:** [[05 - Text Processing]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> `grep` ("global regular expression print") **searches text for lines that match a pattern** and prints them. It is probably the most used command in a sysadmin's day: *find the error in the log, find which config file sets this option, check whether a package is installed, filter a command's output, test whether a string exists in a script.* It reads files or stdin, so it works at any point of a pipeline. Learn it well: the options (`-i -v -n -c -r -l -o -w -x -A -B -C -q`), the **three regex flavours** (basic, extended `-E`, fixed `-F`), and the **exit status**, which is how scripts use it.

> [!abstract] What you will be able to do after this note
> - Search files, directories (`-r`), and command output; show line numbers, counts, file names, context, and only the matching part
> - Write **basic and extended regular expressions** (anchors, classes, groups, alternation, quantifiers) and use `-F` for literal text
> - Use grep's **exit codes** in `if`, `&&`, `||` and `set -e` scripts correctly
> - Search logs on **RHEL and Ubuntu**, including rotated `.gz` files and the journal
> - Avoid classic traps: `grep` matching itself, regex vs glob, quoting, binary files, `-P` portability

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | **Use grep and basic regular expressions to analyze text**; find settings and log entries |
> | **CompTIA Linux+ (XK0-006)** | **1.5** Shell operations. Topics: Regular expressions, `grep`/`egrep`, searching files and logs |
> | **LPIC-1 (v5.0)** | **103.7** Search text files using regular expressions. Topics: `grep`, `egrep`, `fgrep`, `sed`, basic and extended regular expressions |
> | **LFCS** | Not a listed competency in the current curriculum; assumed background for its hands-on tasks |

> [!warning] Exam tip
> Always **quote** the pattern (`grep 'a.*b' file`) so the shell doesn't expand it. Know the three variants: **`grep`** (basic regex), **`grep -E`** (extended: `+ ? | ( ) { }` work unescaped), **`grep -F`** (fixed text, no regex). Know the exit codes: **0** match, **1** no match, **2** error.

---

## 0. Set Up a Practice Area

```bash
cd ~/lab-text 2>/dev/null || { mkdir -p ~/lab-text && cd ~/lab-text; }   # access.log: see [[stdout - stdin - stderr]] §0
cp /etc/passwd passwd.copy
mkdir -p conf && printf 'PermitRootLogin yes\n#PermitRootLogin no\nPort 22\n' > conf/sshd_config
```

---

## 1. The Basics

> [!model] Mental model: grep is a filter that keeps or drops whole lines
> `grep` reads lines and **keeps each line where the pattern matches anywhere in it** (or, with `-v`, drops it). It never changes or shortens a line. `-i` relaxes case, `-w` demands a whole word, `-c` counts kept lines instead of printing them, and the pattern is a regular expression, not a plain string: `.` means any character.

```explore text grep uniq sort
sshd Failed password for root
sshd Accepted publickey for alice
cron session opened for root
sshd Failed password for root
sshd Failed password for admin
sshd Accepted publickey for bob
sshd failed password for alice
cron session opened for root
```

```bash
grep 'alice' access.log             # lines containing "alice"
grep -i 'ALICE' access.log          # ignore case
grep -v ' 200 ' access.log          # INVERT: lines that do NOT contain " 200 "
grep -n 'POST' access.log           # with line numbers   (3:…  5:…)
grep -c ' 200 ' access.log          # COUNT of matching lines (4)
grep -l 'alice' *.log               # only the NAMES of files that match
grep -L 'alice' *.log               # names of files with NO match
grep -H pattern file                # always print the file name (default with 2+ files);  -h never
grep -m 3 ' 200 ' access.log        # stop after 3 matches
grep -o '[0-9.]*\.[0-9]*' file      # print ONLY the matching part (one per line)
grep -q 'alice' access.log          # QUIET: no output, just the exit status (for scripts)
grep -s pattern file                # suppress "No such file" errors
grep -r 'PermitRootLogin' conf/     # RECURSIVE through a directory   (-R also follows symlinks)
grep -rn --include='*.conf' 'ssl' /etc/nginx/     # only certain files
grep -r --exclude-dir=.git 'TODO' .
```
| Option | Meaning |
| :--- | :--- |
| `-i` | Ignore case |
| `-v` | Invert the match |
| `-n` | Line numbers |
| `-c` | Count matching lines (per file) |
| `-l` / `-L` | Files with / without a match |
| `-o` | Print only the matched text |
| `-q` | Quiet; exit status only (stops at the first match) |
| `-s` | Silence file errors |
| `-r` / `-R` | Recursive (`-R` follows symlinks) |
| `-H` / `-h` | Always / never print file names |
| `-m N` | Stop after N matching lines |
| `-w` | Match **whole words** only |
| `-x` | Match the **whole line** only |
| `-A N` / `-B N` / `-C N` | N lines **After / Before / Context** |
| `-E` / `-F` / `-P` | Extended regex / **F**ixed string / Perl regex |
| `-e PAT` | Pattern (repeat for several; needed if it begins with `-`) |
| `-f FILE` | Read patterns from a file |
| `--color=auto` | Highlight matches (often a default alias) |
| `--include`, `--exclude`, `--exclude-dir` | File filters for `-r` |
| `-a` | Treat binary files as text; `-I` ignore them |
| `-z` | NUL-separated input |
| `--line-buffered` | Flush after each line (live pipelines: [[tail]]) |

**Practice:**

- [ ] Search `access.log` with `-i`, `-v`, `-n`, `-c`, `-o`, `-w`, `-x`, `-m`
- [ ] Use `-r --include` to find which file under `/etc` sets `PasswordAuthentication`

---

## 2. Context and Whole-Word Matching

```bash
grep -A2 'POST /api' access.log          # the match and 2 lines AFTER
grep -B1 ' 404 ' access.log              # 1 line BEFORE
grep -C3 'Failed password' /var/log/secure          # 3 lines of context around each match   ("--" separates groups)
grep -w 'login' access.log               # the WORD login (matches "/login", not "loginx")
grep -x 'Port 22' conf/sshd_config       # the WHOLE line must equal this
grep -w 'root' /etc/passwd               # "root" but not "rootless"
```
`-w` considers letters, digits and `_` as word characters, so `/login` matches `-w login` (the slash is a separator). `-x` and `-w` also work with `-F`.

**Practice:**

- [ ] Show context: `-A1`, `-B1`, `-C1` around the 500 error

---

## 3. Regular Expressions (the Part to Practice)

### Basic (BRE: default `grep`) vs. Extended (ERE: `grep -E`)
| Meaning | BRE (`grep`) | ERE (`grep -E`) | Example |
| :--- | :--- | :--- | :--- |
| Any one character | `.` | `.` | `a.c` |
| Zero or more of the previous | `*` | `*` | `ab*` |
| One or more | `\+` (GNU) | `+` | `[0-9]\+` / `[0-9]+` |
| Zero or one | `\?` (GNU) | `?` | `colou\?r` / `colou?r` |
| Alternation (or) | backslash + pipe (GNU) | pipe | see the example below the table |
| Grouping | `\( \)` | `( )` | `\(ab\)*` / `(ab)*` |
| Repeat N / N–M times | `\{3\}` `\{2,4\}` | `{3}` `{2,4}` | `[0-9]\{3\}` / `[0-9]{3}` |
| Start / end of line | `^` `$` | `^` `$` | `^root`  `bash$` |
| Word boundaries | `\<` `\>` or `\b` | same | `\<error\>` |
| Bracket set / negated | `[abc]` `[^abc]` | same | `[^#]` |
| Range | `[a-z]` `[0-9]` | same | |
| Character classes | `[[:digit:]]` `[[:alpha:]]` `[[:space:]]` `[[:upper:]]` `[[:alnum:]]` | same | |
| Back-reference | `\1` | `\1` | `\(.\)\1` (doubled letter) |

Alternation examples (a pipe cannot sit inside a table cell, so they are here):
```bash
grep 'cat\|dog' file      # BRE (GNU): backslash-pipe
grep -E 'cat|dog' file     # ERE: plain pipe (preferred)
```

**Use `-E` by default**: it reads like most other languages. In the exam, both forms may appear. `egrep` is a deprecated alias of `grep -E` (it prints a warning on new versions); `fgrep` = `grep -F`.

```bash
grep '^root' passwd.copy                          # lines STARTING with root
grep 'bash$' passwd.copy                          # lines ENDING with bash
grep -v '^#' conf/sshd_config                     # not comments
grep -v -e '^#' -e '^$' /etc/ssh/sshd_config      # not comments, not blank lines (active config)
grep -E '^(root|alice):' passwd.copy              # either user
grep -E '^[^:]+:[^:]*:[0-9]{4}:' passwd.copy      # UID with exactly 4 digits
grep -E ' (4|5)[0-9]{2} ' access.log              # HTTP status 4xx or 5xx
grep -E '[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+' access.log          # lines with an IPv4-looking address
grep -oE '[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+' access.log | sort -u     # the unique IPs (looks valid, but see "IP validation" in Advanced)
grep -E '^\s*$' file                              # blank lines (\s works in GNU grep; [[:space:]] is portable)
grep 'a\.b' file                                  # a literal dot: escape it
grep -F 'a.b*c' file                              # or use -F: everything is literal
```
> [!important] Regex is not a glob
> Shell globs (`*.txt`, `?`) and regex are different languages. In regex, `*` means "repeat the previous item", so `grep '*.log'` is wrong; **`.*`** means "anything". And `.` matches any character, not just a dot: escape it (`\.`) when you mean a literal dot.

**Practice:**

- [ ] List non-comment, non-blank lines of `/etc/ssh/sshd_config` with `grep -v -e '^\s*#' -e '^\s*$'`
- [ ] Find every 4xx/5xx request with `grep -E ' (4|5)[0-9]{2} '` and count them
- [ ] Demonstrate BRE vs ERE: `grep 'cat|dog'` vs `grep -E 'cat|dog'` vs `grep 'cat\|dog'`

Try it: type a pattern, switch between `grep`, `grep -E` and `grep -P`, and watch which characters each flavour treats as special.

```explore regex
```

---

## 4. Exit Status: How Scripts Use `grep`

| Exit code | Meaning |
| :--- | :--- |
| **0** | At least one line matched |
| **1** | **No** line matched (not an error) |
| **2** | An error occurred (file missing, bad regex) |

```bash
if grep -q '^PermitRootLogin yes' /etc/ssh/sshd_config; then echo "root login allowed"; fi
grep -qs alice /etc/passwd || echo "alice does not exist"
grep -q "$user:" /etc/passwd && echo "exists"
count=$(grep -c ERROR app.log || true)          # grep -c exits 1 when the count is 0: protect it under set -e
```
Use **`-q`** in conditions (it stops at the first match and prints nothing). In a pipeline under `set -o pipefail`, a `grep` that finds nothing makes the whole pipeline "fail": add `|| true` where "no match" is normal.

**Practice:**

- [ ] Prove `grep` exit codes 0, 1, 2 (`grep root /etc/passwd`, `grep zzzz /etc/passwd`, `grep root /nonexistent`) and use `-q` in an `if`

---

## 5. Everyday Sysadmin Searches

```bash
# Logs (RHEL → Ubuntu file names)
sudo grep 'Failed password' /var/log/secure              # Ubuntu: /var/log/auth.log
sudo grep -i 'error' /var/log/messages                   # Ubuntu: /var/log/syslog
sudo grep -c 'Failed password' /var/log/secure
sudo zgrep 'Failed password' /var/log/secure*.gz         # rotated, compressed logs without unpacking (zgrep = grep for .gz)
journalctl -u sshd --since today | grep -i 'invalid user'     # or: journalctl -u sshd -g 'invalid user'  (-g = built-in grep)
dmesg | grep -i -E 'error|fail|oom|segfault'
sudo ausearch -m avc -ts recent | grep -c denied         # SELinux (RHEL): see also ausearch/sealert

# Configuration
grep -rn 'PasswordAuthentication' /etc/ssh/              # config can live in sshd_config AND in sshd_config.d/*.conf
grep -Rl 'listen 443' /etc/nginx/                        # which file defines this?
grep -v -e '^\s*#' -e '^\s*$' /etc/chrony.conf           # the effective lines only
grep -E '^\s*[^#]' /etc/fstab                            # non-comment lines

# Processes, packages, network
ps aux | grep '[s]shd'                                   # the [s] trick: the grep process itself doesn't match its own pattern
pgrep -a sshd                                            # better: pgrep
rpm -qa | grep -i kernel                                 # RHEL packages;   dpkg -l | grep -i linux-image  (Ubuntu)
ss -tlnp | grep ':22 '                                   # who listens on port 22
ip -4 addr | grep -oE 'inet [0-9.]+'                     # IPv4 addresses
lsmod | grep -w nfs                                      # is the module loaded
systemctl list-unit-files | grep -w enabled              # enabled units

# Users and groups
grep ':/bin/bash$' /etc/passwd                           # users with bash;  or: getent passwd | grep bash
grep -c '^root:' /etc/shadow                             # (needs root)
grep '^wheel' /etc/group                                 # RHEL admin group;   Ubuntu: grep '^sudo' /etc/group
```
**Search many patterns from a file:** `grep -F -f bad_ips.txt access.log` (fixed strings, fast), `grep -v -F -f whitelist.txt` for exclusions.

---

> [!lab] Lab `grep-failed`: Who is trying to break in?
> From `/srv/text/auth.log`, list the unique IP addresses that had `Failed password for invalid user`, sorted, one per line, in `/root/answers/attackers.txt`. `grep -o` with an IP regex, or `awk`.
>
> ```bash
> lab setup grep-failed
> lab shell
> lab check grep-failed
> ```
>
> - [ ] Lab `grep-failed` passed

**Practice:**

- [ ] Extract the unique IP addresses with `grep -oE … | sort -u`
- [ ] Compare `ps aux | grep sshd` with `grep '[s]shd'` and `pgrep -a sshd`
- [ ] Search a rotated log with `zgrep`; search the journal with `journalctl -g`
- [ ] On RHEL find failed SSH logins in `/var/log/secure`; on Ubuntu in `/var/log/auth.log`

## 6. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu / Debian |
| :--- | :--- | :--- |
| `grep` | GNU grep 3.11 on RHEL 10 (`-P` supported, built with PCRE2) | GNU grep 3.11 on 24.04 (`-P` supported) |
| `egrep` / `fgrep` | Deprecated wrappers (warning in grep ≥ 3.8) | same |
| Auth log | `/var/log/secure` | `/var/log/auth.log` |
| System log | `/var/log/messages` | `/var/log/syslog` |
| Admin group | `wheel` | `sudo` |
| SELinux denials | `grep denied /var/log/audit/audit.log`, `ausearch -m avc` | AppArmor: `journalctl -k \| grep DENIED` |
| Default `ps`/`rpm`/`dpkg` | `rpm -qa` | `dpkg -l`, `apt list --installed` |
| Colors | `alias grep='grep --color=auto'` set in `/etc/profile.d/colorgrep.sh` | alias in `~/.bashrc` (default skeleton) |
| Faster alternative | `ripgrep` (`rg`): EPEL/COPR or `cargo` | `apt install ripgrep` (`rg`) |
| Journal built-in search | `journalctl -g PATTERN` | `journalctl -g PATTERN` (needs journald built with PCRE2) |

---

## 7. What You Will Stumble Upon at Work (Real-World Traps)

1. **`ps aux | grep sshd` matches the grep itself.** Use `pgrep`, or `grep '[s]shd'`, or `grep -v grep`.
2. **Unquoted patterns** get mangled by the shell: `grep *.log file`, `grep a|b file` (a pipe!), `grep $var` with spaces. Quote, and quote variables: `grep -- "$pattern" file`.
3. **Pattern starting with `-`**: use `grep -e '-x' file` or `grep -- '-x' file`.
4. **`.` is not a dot.** `grep 192.168.1.1` also matches `192x168y1z1`. Escape or use `-F`.
5. **Special characters in user input** (`grep "$input"`) are interpreted as regex. Use **`-F`** for literal search.
6. **`Binary file matches`** message: the file contains NUL bytes or non-text data. Use `-a` to force text, or `strings file | grep …`.
7. **Exit status 1 aborts scripts** with `set -e` or `pipefail`: use `|| true` or `if grep -q`.
8. **BRE `+ ? |` need backslashes** (GNU) and may not work elsewhere (BSD/macOS); `-E` is portable.
9. **`-P` (Perl regex) is not POSIX**: not available on every grep (macOS, BusyBox, some containers). Don't rely on it in portable scripts.
10. **Searching rotated logs**: `grep` doesn't read `.gz`. Use `zgrep` (and `bzgrep`/`xzgrep`).
11. **CRLF files**: `grep 'foo$'` fails because the line ends with `\r` ([[tr]]).
12. **Locale and speed**: in UTF-8 locales `grep` can be much slower; `LC_ALL=C grep …` is faster for ASCII data. Character classes and ranges like `[a-z]` can behave differently in non-C locales.
13. **`-c` counts lines, not matches.** For the number of occurrences: `grep -o pattern file | wc -l`.
14. **`-r` follows into `/proc`, `/sys`, devices and binaries**: restrict the path and use `--include`, `-I`, `--exclude-dir`.
15. **Permissions**: `grep: /var/log/secure: Permission denied`. Use `sudo`, and remember `sudo grep … file`, not `sudo grep … < file` (redirection happens as you).
16. **Colour codes in pipes**: `--color=always` puts escape sequences in the output; use `=auto`.

---

## 8. Legacy vs. Modern Patterns You Will Encounter at Work

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| `egrep`, `fgrep` | `grep -E`, `grep -F` | The wrappers are deprecated |
| `cat file \| grep x` | `grep x file` | No extra process |
| `ps aux \| grep x \| grep -v grep` | `pgrep -a x` · `systemctl status unit` | Reliable |
| `grep -r pattern .` on big trees | `rg pattern` (ripgrep), `ugrep`, `git grep` | Faster, ignores `.git`/binaries |
| `grep … /var/log/messages` for services | `journalctl -u unit -g pattern` | Structured, time filters |
| `grep \| awk \| sort \| uniq -c` pipelines | One `awk` program, or `journalctl -o json \| jq`, or a log platform (Loki, ELK, Splunk) | Fewer processes, searchable history |
| `grep -P` regex tricks | `grep -E`, or `rg`/`awk` when portability matters | `-P` isn't everywhere |
| Searching logs by hand across servers | Central logging; `ansible -m shell -a "grep …"`; `pssh` | Scales |
| Ad-hoc `grep` of config to audit | `sshd -T`, `nginx -T`, `systemctl cat`, `ansible-lint`/OpenSCAP | Shows the **effective** configuration |

---

## 9. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Not quoting the pattern.**
> 2. **Using glob syntax in a regex** (`grep '*.log'`).
> 3. **Treating `.` as a literal dot.**
> 4. **Forgetting `-i`** when the case is unknown.
> 5. **`grep` matching itself** in `ps` output.
> 6. **Counting with `-c` and expecting match counts** (it counts lines).
> 7. **Using `-r` on `/`** and drowning in `/proc` and binary files.
> 8. **Relying on exit status 1 as "error"** (it means "no match").
> 9. **Using `-E` syntax in basic mode** (`grep 'a|b'` matches literally `a|b` in BRE; use `\|` or `-E`).
> 10. **Searching only `sshd_config`** and missing `sshd_config.d/`.

---

## 10. Self-Check Questions

> [!question]- 1. What do `-i`, `-v`, `-n`, `-c`, `-l`, `-r` do?
> Ignore case, invert, line numbers, count of matching lines, list file names, recurse into directories.

> [!question]- 2. What is the difference between `grep`, `grep -E`, and `grep -F`?
> Basic regex, extended regex (`+ ? | () {}` unescaped), and fixed literal strings.

> [!question]- 3. What do exit codes 0, 1 and 2 mean?
> Match found, no match, error.

> [!question]- 4. How do you list only the active lines of a config file?
> `grep -v -e '^\s*#' -e '^\s*$' file`.

> [!question]- 5. How do you avoid `grep` matching itself in `ps` output?
> `grep '[s]shd'`, or use `pgrep`.

> [!question]- 6. What does `-w` do versus `-x`?
> `-w` matches whole words; `-x` requires the whole line to match.

> [!question]- 7. How do you print only the matching part?
> `grep -o`.

> [!question]- 8. How do you search compressed rotated logs?
> `zgrep pattern file*.gz`.

> [!question]- 9. How do you show 3 lines before and after each match?
> `grep -C3 pattern file`.

> [!question]- 10. Why might `grep 192.168.1.1 file` give false positives?
> The dots match any character; escape them or use `-F`.

---

## 11. Advanced (Read After You're Comfortable With Sections 1–11)

> [!info] This section is optional for now
> Perl regexes, lookarounds, validation, performance and better tools.

### A1. Perl-compatible regex (`-P`)
```bash
grep -oP 'user=\K\w+' file                    # \K drops what came before: prints only the user name
grep -oP '(?<=from )[0-9.]+' /var/log/secure  # lookbehind: the IP after "from "
grep -P '\t' file                             # tab; also \d \s \w, lazy quantifiers (.*?)
grep -P '^(?!#).+' file                       # negative lookahead: lines not starting with #
```
Great for extraction, but not portable (see traps) and PCRE can be slow or hit backtracking limits; `awk`/`sed` are the portable fallback.

### A2. IP address validation is harder than it looks
`[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+` also matches `999.999.999.999`. A strict IPv4 regex: `grep -E '\b((25[0-5]|2[0-4][0-9]|1?[0-9]?[0-9])\.){3}(25[0-5]|2[0-4][0-9]|1?[0-9]?[0-9])\b'`. For real validation use `ipcalc`, `python3 -c 'import ipaddress…'`, or `sipcalc`.

### A3. Multiple patterns, files of patterns, and exclusions
```bash
grep -E 'error|warn|fail' log                 # any of
grep -e error -e warn log                     # same
grep -F -f patterns.txt log                   # many fixed strings (fast: Aho-Corasick)
grep -vFf allowlist.txt log                   # exclude
grep -E 'error' log | grep -v 'known benign'  # chained filters
```

### A4. Multi-line matches
```bash
grep -Pzo 'start[\s\S]*?end' file | tr '\0' '\n'      # -z treats the whole file as one line (NUL separator); -P for lazy match
awk '/start/,/end/' file                              # range match: usually simpler
```

### A5. Performance
- `LC_ALL=C grep` for ASCII data; `-F` for literal strings; `-m`/`-q` to stop early; avoid `.*` at the start of a pattern.
- **ripgrep (`rg`)** and **ugrep** are much faster for big trees; `git grep` for repositories.
- For logs, filter with `journalctl --since/--until/-u/-p` **first**, then `grep` the smaller output.

### A6. Fail2ban-style analysis and security checks
```bash
sudo grep 'Failed password' /var/log/secure | grep -oE 'from [0-9.]+' | sort | uniq -c | sort -rn | head       # top attacking IPs (Ubuntu: auth.log)
sudo grep -E 'Accepted (password|publickey)' /var/log/secure | awk '{print $9, $11}' | sort | uniq -c           # who logged in from where
```
For ongoing protection use **fail2ban**, **sshd hardening** (keys only, `PasswordAuthentication no`), and central logging rather than manual grepping.

### A7. Grep in scripts safely
```bash
grep -qxF -- "$line" file || printf '%s\n' "$line" >> file        # append only if the exact line is absent (idempotent edit)
```
`-q` quiet, `-x` whole line, `-F` literal, `--` end of options. For anything bigger, use Ansible's `lineinfile`.

**Practice:**

- [ ] Use `-F -f` with a list of IPs to filter a log
- [ ] Time `grep` on a big file with and without `LC_ALL=C`

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Search | `grep 'text' file` |
| Ignore case / invert | `-i` · `-v` |
| Line numbers / count | `-n` · `-c` |
| Only matching part | `-o` |
| Whole word / whole line | `-w` · `-x` |
| Context | `-A N` `-B N` `-C N` |
| Recursive, filtered | `grep -rn --include='*.conf' pat dir` |
| File names only | `-l` / `-L` |
| Extended regex / literal | `-E` / `-F` |
| Several patterns | `-e a -e b` · `-E 'a\|b'` · `-f file` |
| Skip comments & blanks | `grep -v -e '^\s*#' -e '^\s*$' f` |
| Script test | `grep -q pat f && …` |
| Exit status | 0 match · 1 none · 2 error |
| Compressed logs | `zgrep pat f.gz` |
| Journal | `journalctl -u unit -g pat` |
| Avoid self-match | `grep '[s]shd'` · `pgrep -a sshd` |
| Live | `tail -F f \| grep --line-buffered pat` |

---

## Connections
- **Parent:** [[05 - Text Processing]]
- **Sibling Sub-Nodes:** [[awk]], [[sort]], [[uniq]], [[cut]], [[tr]], [[wc]], [[tail]], [[pipe]]
- **Related Spine Notes:** [[03 - Shell and Other Basics]], [[Logs Location]], [[Checking Service Logs]], [[Authentication Logs]]
