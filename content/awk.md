---
title: "awk"
parent: "[[05 - Text Processing]]"
status: sub-node
difficulty: hard
tags: [devops, linux, text-processing, awk, gawk, mawk, reports, logs, sysadmin]
category: Linux Roadmap
verified: 2026-12-14
---

# awk

**Parent:** [[05 - Text Processing]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> `awk` is a **small programming language for text that is organized in columns**. It reads input line by line, splits each line into **fields** (`$1`, `$2`, …), and runs your code on lines that match a condition. Where `grep` finds lines and `cut` slices fixed columns, `awk` can **filter, calculate, reformat, count, and summarize** in one command: sum a column, count by key, print selected fields in a new order, join two files, deduplicate. A handful of idioms cover 90 % of sysadmin use. The traps to know: the **awk on your server may be `gawk` (RHEL) or `mawk` (Ubuntu)**, and they differ in advanced features.

> [!abstract] What you will be able to do after this note
> - Read and write `awk 'PATTERN { ACTION }'` programs, with `BEGIN` and `END`
> - Use fields, `NF`, `NR`, `FS`/`-F`, `OFS`, variables, arithmetic, `printf`, and built-in string functions
> - Filter by condition or regex; sum, average, min/max; **count by key** with associative arrays; deduplicate; join two files
> - Parse **access logs, `ps`, `df`, `/etc/passwd`**, and reformat output
> - Pass **shell variables** safely (`-v`) and avoid shell-quoting traps
> - Know **gawk vs mawk vs busybox awk** differences and when to switch to `jq`/`python`

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Processing text and command output (`awk` one-liners appear in tasks and scripts) |
> | **CompTIA Linux+ (XK0-006)** | **1.5** Shell operations. Topics: Text processing: `awk`, `sed`, `cut`, `sort`, `grep` |
> | **LPIC-1 (v5.0)** | **103.2** Process text streams using filters; **103.7** Search text files using regular expressions. Topics: `awk` is not named in v5.0, but sits alongside `sed`/regex work; know basic field printing |
> | **LFCS** | Not a listed competency in the current curriculum; assumed background for its hands-on tasks |

> [!warning] Exam tip
> The core one-liners: `awk '{print $1}' file`, `awk -F: '{print $1, $3}' /etc/passwd`, `awk '$3 > 1000' file`, `awk '{s+=$1} END{print s}' file`, `awk 'NR==5' file`. Remember: **single quotes** around the program, `$1` inside awk is a **field**, not a shell variable, and **`-F`** sets the input field separator.

---

## 0. Set Up a Practice Area

```bash
cd ~/lab-text 2>/dev/null || { mkdir -p ~/lab-text && cd ~/lab-text; }   # access.log: see [[stdout - stdin - stderr]] §0
cp /etc/passwd passwd.copy
awk --version 2>&1 | head -1 || awk -W version 2>&1 | head -1          # which awk do you have? (GNU Awk / mawk)
readlink -f "$(command -v awk)"                                         # /usr/bin/gawk  or  /usr/bin/mawk
```
`access.log` fields (split on whitespace): `$1` IP · `$2` `-` · `$3` user · `$4 $5` `[time +0000]` · `$6` `"GET` · `$7` path · `$8` `HTTP/1.1"` · `$9` **status** · `$10` **bytes**.

---

## 1. How `awk` Works

> [!model] Mental model: a loop over lines you never have to write
> `awk` already contains the loop: for every input line it splits the line into fields `$1 … $NF`, then tries each `pattern { action }` in order and runs the action when the pattern is true. `BEGIN` runs once before the first line and `END` once after the last, which is where totals and reports go.

```flow
title: How awk runs a program
BEGIN { ... } | once, before any input
->
read the next line | split into $1, $2 ... $NF; NR counts lines
->
each pattern { action } | runs when the pattern is true; then the next line
-> no more lines
END { ... } | once: print totals
```

```
awk 'PATTERN { ACTION }'  file
        │         └── what to do with matching lines
        └── which lines (condition or regex); omitted = every line
```
For each input line: split into fields → test PATTERN → if true, run ACTION. If ACTION is omitted, the default is `{ print }` (print the line). If PATTERN is omitted, ACTION runs on every line.

```bash
awk '{print $1}' access.log                 # first field of every line (the IP)
awk '{print $1, $9}' access.log             # IP and status, separated by a space (the "," inserts OFS)
awk '{print $1 " -> " $9}' access.log       # string concatenation: just put values next to each other
awk '{print}' file                          # whole line (same as: awk 1 file  /  awk '{print $0}')
awk 'NR==3' access.log                      # only line number 3  (pattern only → prints the line)
awk 'NR>=2 && NR<=4' access.log             # lines 2 to 4
awk '$9 == 404' access.log                  # lines whose 9th field equals 404
awk '$9 >= 400' access.log                  # HTTP errors (numeric comparison)
awk '/POST/' access.log                     # lines matching a regex (like grep)
awk '!/200/' access.log                     # lines NOT matching
awk '$3 == "alice"' access.log              # string comparison (quotes)
awk '$9 >= 400 && $1 ~ /^203/' access.log   # and (&&), or (||); ~ = "matches regex"
awk 'END{print NR}' access.log              # number of lines (8)
```
**Built-in variables:**
| Variable | Meaning |
| :--- | :--- |
| `$0` | The whole current line |
| `$1 … $NF` | Fields; `$NF` is the **last** field; `$(NF-1)` the one before it |
| `NF` | Number of fields in this line |
| `NR` | Line number (cumulative over all files) |
| `FNR` | Line number within the current file |
| `FS` / `-F` | **Input** field separator (default: runs of blanks and tabs) |
| `OFS` | **Output** field separator (default: one space) |
| `RS` / `ORS` | Input / output **record** separator (default: newline) |
| `FILENAME` | Current file name |

**Practice:**

- [ ] Print fields 1 and 9 of `access.log`, the last field, and the number of fields per line
- [ ] Select lines by number, range, regex, and numeric condition (`$9 >= 400`)

Try it: pick a one-liner or write your own, and switch to the sed tab to compare the two tools on the same log.

```explore script awk sed
```

---

## 2. Field Separators: `-F`

```bash
awk -F: '{print $1, $7}' passwd.copy                  # /etc/passwd: user and shell   (-F: = separator is a colon)
awk -F: -v OFS=: '{print $1, $7}' passwd.copy         # keep colons in the output (OFS)
awk -F, '{print $2}' team.csv                         # simple CSV (not quoted CSV!)
awk -F'\t' '{print $2}' file.tsv                      # tab
awk -F'"' '{print $2}' access.log                     # the request between the quotes:  GET /index.html HTTP/1.1
awk -F'[][]' '{print $2}' access.log                  # the text inside [ ]: separator is "[" or "]"
awk -F' +' '{print $2}' file                          # a regex as the separator
awk '{print $NF}' file                                # last field, whatever the number of fields
awk 'BEGIN{FS=":"} {print $1}' passwd.copy            # setting FS in BEGIN is the same as -F
```
- The **default separator** (a single space) means *any run of spaces or tabs*, ignoring leading blanks: perfect for `ps`, `df`, `ls -l`, `free` (where `cut -d' '` fails: [[cut]]).
- A single-character `-F` (except space) is used literally; longer ones are **regular expressions**.

**Practice:**

- [ ] Parse `/etc/passwd` with `-F:`: users with UID ≥ 1000, users with a real shell
- [ ] Extract the request path with `-F'"'` and the `split()` function; build the top-paths list

---

## 3. `BEGIN`, `END`, Counting, and Summing

```bash
awk 'BEGIN{print "ip status"} {print $1, $9} END{print "done"}' access.log     # header, per-line, footer
awk '{sum += $10} END{print sum}' access.log                  # total bytes: 4059
awk '{sum += $10} END{print sum/NR}' access.log               # average bytes per request (507.375)
awk '{s += $10} END{printf "%.1f KB\n", s/1024}' access.log   # formatted
awk 'NR==1 || $10 > max {max=$10} END{print max}' access.log  # maximum of a column  (1024)
awk '$9 == 200 {n++} END{print n+0}' access.log               # count of matching lines (n+0 prints 0 instead of an empty string)
awk -F: '$3 >= 1000 {print $1}' passwd.copy                   # regular (non-system) users: UID ≥ 1000
awk -F: '$7 !~ /nologin|false/ {print $1}' passwd.copy        # users with a real login shell
```
`BEGIN` runs **once before** the first line (set `FS`, print headers); `END` runs **once after** the last (print totals). Uninitialized variables are `0` or `""` automatically.

**Practice:**

- [ ] Sum the bytes column (4059), compute the average, and the maximum

---

## 4. Associative Arrays: Count and Group by Key (the Superpower)

```bash
awk '{c[$1]++} END{for (ip in c) print c[ip], ip}' access.log | sort -rn
#   3 203.0.113.5
#   3 198.51.100.7
#   2 192.0.2.44
awk '{c[$9]++} END{for (s in c) print s, c[s]}' access.log | sort      # requests per status: 200 ×4, and 401, 403, 404, 500 one each
awk '{b[$1] += $10} END{for (ip in b) print ip, b[ip]}' access.log | sort -k2,2nr      # bytes per IP
awk -F'"' '{split($2, r, " "); c[r[2]]++} END{for (p in c) print c[p], p}' access.log | sort -rn | head -3     # top paths: /index.html ×3, /login ×2
awk -F: '{c[$7]++} END{for (s in c) print c[s], s}' passwd.copy | sort -rn          # accounts per shell
```
`c[$1]++` means "increment the counter whose name is the first field". The `for (k in array)` order is **undefined**, so pipe to `sort`. This does what `sort | uniq -c` does ([[uniq]]) in **one pass, without sorting the whole input**: much better for big logs.

### Deduplicate while keeping the original order
```bash
awk '!seen[$0]++' file                  # drop repeated lines   (first occurrence stays, order preserved)
awk '!seen[$1]++' access.log            # first line for each distinct IP
```
How it works: `seen[$0]++` returns the old count (0 the first time → `!0` = true → print), then increments.

**Practice:**

- [ ] Count requests per IP and per status with associative arrays; sort the result
- [ ] Deduplicate with `awk '!seen[$0]++'` and compare with `sort -u`

---

## 5. Formatting Output: `print`, `printf`, `OFS`

```bash
awk '{printf "%-16s %3d %6d\n", $1, $9, $10}' access.log      # aligned columns: %s string, %d integer, %f float
awk 'BEGIN{printf "%5.2f|%-8s|%05d\n", 3.14159, "ab", 42}'    #  3.14|ab      |00042
awk -v OFS=, '{print $1, $9}' access.log                      # CSV output
awk '{$1=$1} 1' OFS=, <<< 'a   b    c'                        # a,b,c : assigning a field rebuilds $0 with OFS; the lone 1 means "print"
awk '{$2=""; print}' file                                     # blank out a field (leaves a double space)
awk '{print NR": "$0}' file                                   # number lines
awk '{print length($0)}' file                                 # line length
```
`print` adds a newline (`ORS`); `printf` does **not**: add `\n`. Always give `printf` a format string; never `printf $0` (a `%` in the data would be interpreted).

**Practice:**

- [ ] Format a report with `printf` and `OFS`; produce CSV from `access.log`

---

## 6. Strings, Numbers, and Built-in Functions

```bash
awk '{print toupper($3), length($1)}' access.log
awk 'BEGIN{s="hello world"; print substr(s,1,5), index(s,"world"), toupper(s)}'     # hello 7 HELLO WORLD
awk '{n = split($1, a, "."); print a[1]"."a[2]}' access.log                         # split a string into an array: first two octets
awk '{gsub(/\./, "-", $1); print $1}' access.log                                    # replace ALL matches in a field (sub = first only)
awk '{if ($9 >= 500) print "SERVER", $0; else if ($9 >= 400) print "CLIENT", $0}' access.log
awk '$10 > 500 {print $7, ($10 > 1000 ? "big" : "medium")}' access.log              # ternary
awk 'BEGIN{print int(7/2), 7%3, 2^10, sqrt(16)}'                                    # 3 1 1024 4
awk 'match($0, /[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+/) {print substr($0, RSTART, RLENGTH)}' file       # regex extraction (RSTART, RLENGTH)
```
Common functions: `length`, `substr(s,start,len)`, `index`, `split`, `sub`, `gsub`, `match`, `sprintf`, `tolower`, `toupper`, `int`, `sqrt`, `exp`, `log`, `rand`/`srand`.
Comparisons: if **both** sides look like numbers they compare as numbers, otherwise as strings. Force with `$1+0` (number) or `$1""` (string).

---

## 7. Control Flow and Programs in Files

```bash
awk '{ for (i = NF; i > 0; i--) printf "%s%s", $i, (i > 1 ? OFS : ORS) }' file        # reverse the fields
awk 'NR > 1 && $9 == 500 { exit 1 } END{ print "ok" }' access.log                    # exit codes (beware: END still runs after exit)
awk '{ while (match($0, /[0-9]+/)) { n++; $0 = substr($0, RSTART+RLENGTH) } } END{print n}' access.log     # loop on a regex
```
Longer programs go in a file: `awk -f report.awk access.log`. Start it with a shebang `#!/usr/bin/awk -f` to make it executable. Use `next` to skip to the next line and `exit` to stop.

---

## 8. Using Shell Variables (Safely)

```bash
status=404
awk -v s="$status" '$9 == s' access.log                       # ✓ pass with -v   (value arrives as a string; numeric-looking → compared numerically)
awk -v ip="203.0.113.5" '$1 == ip {n++} END{print n}' access.log
awk '$9 == '"$status"'' access.log                            # works, but fragile: quoting breaks on spaces or special characters
awk -v pat="$regex" '$0 ~ pat' file                           # a variable regex (the shell gives awk a STRING; backslashes get processed twice!)
awk '{print ENVIRON["HOME"]; exit}' file                      # environment variables via ENVIRON
```
**Never** put `$var` inside a single-quoted awk program expecting the shell to substitute: inside `'…'` the shell does nothing, and inside `"…"` the shell expands `$1` (usually to nothing) **before awk runs**.

**Practice:**

- [ ] Use `-v` to pass a shell variable; show what breaks with double quotes

---

## 9. Two Files at Once: `NR==FNR`

```bash
awk 'NR==FNR {name[$1]=$2; next} $1 in name {print $0, name[$1]}' ip-names.txt access.log     # lookup file first, then the main file
awk 'NR==FNR {a[$1]; next} !($1 in a)' blocklist.txt access.log                                # lines whose IP is NOT in the blocklist
```
`NR==FNR` is true only while reading the **first** file, so you load it into an array, `next` skips the rest of the program, and the second file is looked up in the array. This is a join that needs **no sorting** (compare [[join]]).

**Practice:**

- [ ] Join two files with `NR==FNR` and compare with `join`

---

## 10. Everyday Sysadmin One-Liners

```bash
df -h | awk 'NR>1 {print $5, $6}'                              # use% and mount point
df -h | awk 'NR>1 && $5+0 > 80 {print "WARN", $6, $5}'         # filesystems over 80 % (note $5+0: "85%" → 85)
ps aux | awk '$3 > 50 {print $2, $11}'                         # processes using >50 % CPU:  PID, command
ps -eo pid,%mem,comm --sort=-%mem | awk 'NR<=6'                # top 5 memory users (+header)
free -m | awk '/^Mem:/ {printf "%.0f%% used\n", $3/$2*100}'
ip -4 -o addr | awk '{print $2, $4}'                           # interface and address
ss -tn state established | awk 'NR>1 {split($4,a,":"); c[a[1]]++} END{for(i in c) print c[i], i}' | sort -rn      # connections per local address
ls -l | awk '{sum += $5} END{print sum " bytes"}'
getent passwd | awk -F: '$3 >= 1000 && $3 < 60000 {print $1}'  # human users (RHEL/Ubuntu: UID_MIN is 1000)
rpm -qa --qf '%{NAME} %{SIZE}\n' | awk '{s[$1]=$2} END{for(k in s) print s[k], k}' | sort -rn | head       # biggest packages (RHEL)
dpkg-query -W -f='${Installed-Size}\t${Package}\n' | sort -rn | head       # Ubuntu equivalent without awk
awk '{print $1}' /var/log/nginx/access.log | sort | uniq -c | sort -rn | head      # top clients
sudo awk '/Failed password/ {c[$(NF-3)]++} END{for(i in c) print c[i], i}' /var/log/secure | sort -rn | head    # failed SSH logins per IP ("… from IP port N ssh2": IP is 4th from the end)
last -w | awk 'NF>=3 && $1 !~ /^(reboot|wtmp)/ {c[$1]++} END{for(u in c) print c[u], u}' | sort -rn
```

**Practice:**

- [ ] `df -h` filesystems over a threshold; the top memory processes from `ps`
- [ ] Failed SSH logins per IP from `/var/log/secure` (RHEL) or `/var/log/auth.log` (Ubuntu)

---

## 11. gawk vs. mawk vs. BusyBox: Which `awk` Do You Have?

| | **RHEL** | **Ubuntu** |
| :--- | :--- | :--- |
| `/usr/bin/awk` is | **gawk** (GNU awk) | **mawk** (fast, minimal) by default on Ubuntu/Debian; `gawk` is installable |
| Install the other | `dnf install gawk` | `sudo apt install gawk` (then `awk` may still be mawk: use `gawk` explicitly, or `update-alternatives --config awk`) |
| Check | `awk --version` | `awk -W version` (mawk) · `gawk --version` |
| BusyBox / Alpine / initramfs | `busybox awk`: a subset | same |

| Feature | gawk | mawk | POSIX awk |
| :--- | :---: | :---: | :---: |
| Fields, arrays, `printf`, `sub/gsub/match/split/substr/index` | ✓ | ✓ | ✓ |
| `-v`, `-f`, `-F` | ✓ | ✓ | ✓ |
| `gensub()`, `asort()`, `asorti()`, `PROCINFO`, `IGNORECASE` | ✓ | ✗ | ✗ |
| `strftime()`, `systime()`, `mktime()` | ✓ | recent mawk only (1.3.4+) | ✗ |
| `length(array)` | ✓ | ✓ (1.3.4) | extension |
| `FPAT`, `--csv` (5.3+), `BEGINFILE`/`ENDFILE`, `\y` word boundary, `RS` as regex, `tolower` on UTF-8 | ✓ | ✗ (RS regex ✓) | ✗ |
| `{n,m}` interval regex | ✓ | ✓ in recent mawk (1.3.4-2020+), older: ✗ | ✓ |
| UTF-8 aware `length`/`substr` | ✓ (in a UTF-8 locale) | **bytes** | varies |
| In-place editing `-i inplace` | ✓ (4.1+) | ✗ | ✗ |
| Speed on big files | good | **fastest** | |

> [!important] Portable scripts
> Write to **POSIX awk** (fields, arrays, `printf`, the common string functions) and test on both `gawk` and `mawk`. If you need gawk features, call **`gawk`** explicitly (shebang `#!/usr/bin/gawk -f`) and add `gawk` to the package list (Ansible/cloud-init). Don't assume `awk` behaves like your laptop's.

---

> [!lab] Lab `awk-bytes`: Total bytes per client with awk
> In `/srv/text/web.log` the last field is the response size. With one `awk` program (an associative array) and `sort`, write the 5 clients that downloaded the most bytes to `/root/answers/bytes.txt` as `IP total`, biggest first.
>
> ```bash
> lab setup awk-bytes
> lab shell
> lab check awk-bytes
> ```
>
> - [ ] Lab `awk-bytes` passed

**Practice:**

- [ ] Check which awk you have on RHEL and Ubuntu; run `awk 'BEGIN{print gensub(/a/,"b","g","aaa")}'` on each

## 12. What You Will Stumble Upon at Work (Real-World Traps)

1. **`mawk` vs `gawk`**: a one-liner with `gensub`, `asort`, `strftime` or `IGNORECASE` works on RHEL and fails on Ubuntu (`function gensub never defined`).
2. **Shell quoting**: using double quotes lets the shell eat `$1`. Keep the program in **single quotes**; for a literal single quote inside, close/reopen (`'\''`), put the program in a file, or use `-v q="'"`.
3. **`-F` and regex special characters**: `-F'|'` is fine (single char, literal), but `-F'||'` or `-F'.'` need care: a **single-character separator is literal**, a longer one is a regex. For a dot use `-F'[.]'`; for a pipe use `-F'|'` or `-F'[|]'`.
4. **Quoted CSV**: `awk -F,` breaks on `"Smith, John"`. Use gawk `--csv` (5.3+) / `FPAT`, `csvkit`, `mlr`, or `python`.
5. **Numeric vs string comparison**: `$1 > 100` is numeric if `$1` looks numeric; a value like `85%` is **a string**: use `$5+0`. A leading `0x`/`+` or locale decimal commas can surprise.
6. **Uninitialized variable prints as empty**: use `n+0` to print `0`.
7. **Array iteration order is undefined**: sort the output.
8. **`$1=$1` rebuilds `$0`** with `OFS` and collapses whitespace: handy to normalize, but it changes alignment.
9. **Windows line endings**: the last field carries `\r` and comparisons fail. `tr -d '\r'` first, or `RS='\r?\n'` in gawk/mawk.
10. **Locale decimal separator**: `LC_ALL=C` makes `1.5` parse consistently.
11. **In-place edit**: `awk … file > file` empties the file. Use a temp file or `gawk -i inplace`.
12. **awk is not a JSON/YAML/XML parser.** Use `jq`, `yq`, `xmllint`.
13. **Missing newline at end**: awk handles it (counts the last line), unlike `wc -l`.
14. **Performance**: `awk` is fast; the slow parts of pipelines are usually `sort` and process starts. Prefer one awk over `grep | cut | sort | uniq`.
15. **`printf` with user data as the format**: use `printf "%s\n", $0`.
16. **Special variable names**: don't call your own variable `NF`, `NR`, or `index`; a variable named like a function is a syntax error.
17. **Regex dialect**: awk uses **ERE** (no back-references in the pattern, and `\d`, `\w`, `\s` are not portable: use `[0-9]`, `[[:alnum:]_]`, `[[:space:]]`).

---

## 13. Legacy vs. Modern Patterns You Will Encounter at Work

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| `cat f \| grep x \| awk '{print $2}'` | `awk '/x/ {print $2}' f` | One process |
| `grep \| cut \| sort \| uniq -c \| sort -rn` | `awk '{c[$1]++}…' \| sort -rn` | One pass, no giant sort |
| `awk` to parse command output | The command's own machine-readable options: `ps -o`, `df --output`, `ip -j`, `lsblk -J`, `systemctl show`, `stat -c` | Stable formats |
| `awk` to parse JSON | `jq` | Correct and readable |
| `awk '{print $NF}'` on `ifconfig` | `ip -j addr \| jq …` | `ifconfig` is deprecated and varies |
| Long awk scripts for reports | `python3`, or a metrics/log platform (Prometheus, Loki, Grafana, ELK) | Maintainable, testable |
| `awk` + `gensub` in portable scripts | `sed -E` / POSIX awk, or require `gawk` | Works on mawk systems |
| Editing config with `awk`/`sed -i` | Ansible `lineinfile`/`template`, `crudini`, `augeas` | Idempotent |
| Manual log crunching on each server | Central logs + queries | Scale and history |

---

## 14. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Double quotes around the program** (the shell expands `$1`).
> 2. **Confusing shell variables and awk variables** (`$var` vs `-v var=`).
> 3. **Forgetting `-F`** for colon or comma files.
> 4. **Using `-F' '`** (a single space is the special default; `-F'[ ]'` is "exactly one space").
> 5. **Comparing `85%`** as a number.
> 6. **Expecting sorted `for (k in a)` output.**
> 7. **`awk … file > file`.**
> 8. **Using gawk-only functions on Ubuntu.**
> 9. **Parsing quoted CSV** with `-F,`.
> 10. **Forgetting that `print $1, $2`** uses `OFS`, while `print $1 $2` concatenates with nothing.
> 11. **Using `printf` without `\n`.**
> 12. **Writing `awk '/pattern/ {print}'`** when `grep` is enough (fine, but know both).

---

## 15. Self-Check Questions

> [!question]- 1. What do `$0`, `$1`, `$NF`, `NF`, `NR` mean?
> Whole line, first field, last field, number of fields, current line number.

> [!question]- 2. How do you print the user names and shells from `/etc/passwd`?
> `awk -F: '{print $1, $7}' /etc/passwd`.

> [!question]- 3. How do you sum the 3rd column?
> `awk '{s+=$3} END{print s}' file`.

> [!question]- 4. What does `awk '{c[$1]++} END{for(k in c) print c[k], k}'` do?
> Counts how many times each value of field 1 occurs.

> [!question]- 5. What does `awk '!seen[$0]++'` do?
> Prints each distinct line once, keeping the first-seen order.

> [!question]- 6. How do you use a shell variable inside awk?
> `awk -v x="$var" '… x …'`.

> [!question]- 7. What do `BEGIN` and `END` blocks do?
> `BEGIN` runs once before the first line; `END` runs once after the last.

> [!question]- 8. Why does `awk -F, '{print $2}'` fail on `"Smith, John",42`?
> It splits on every comma, including those inside quotes. Use a CSV-aware tool.

> [!question]- 9. Which `awk` is the default on Ubuntu and on RHEL?
> Ubuntu/Debian: `mawk`; RHEL-family: `gawk`.

> [!question]- 10. What does `NR==FNR` detect?
> That awk is still reading the first input file.

---

## 16. Advanced (Read After You're Comfortable With Sections 1–16)

> [!info] This section is optional for now
> gawk-only features, multi-line records, reports, and when to stop using awk.

### A1. gawk-specific tools (RHEL, or `apt install gawk`)
```bash
gawk '{print gensub(/([0-9]+)\.([0-9]+)/, "\\2.\\1", "g")}' file        # regex with back-references in the replacement
gawk '{a[NR]=$1} END{n=asort(a); for(i=1;i<=n;i++) print a[i]}' file    # sort inside awk
gawk 'BEGIN{print strftime("%F %T", systime())}'                        # dates
gawk -i inplace '{sub(/old/,"new")} 1' file                             # edit in place (gawk 4.1+)
gawk -v IGNORECASE=1 '/error/' file                                     # case-insensitive match
gawk --csv '{print $2}' file.csv                                        # real CSV parsing (gawk 5.3+)
gawk -v FPAT='([^,]+)|("[^"]+")' '{print $2}' file.csv                  # quoted CSV with FPAT (older gawk)
```
Check what's installed: `gawk --version`; RHEL 8/9 ship gawk 4.2/5.1 (no `--csv`, which needs 5.3+); RHEL 10 ships 5.3, so `--csv` works there.

### A2. Multi-line records
```bash
awk 'BEGIN{RS=""; FS="\n"} {print $1}' file        # paragraph mode: blank-line-separated records, one field per line
awk 'BEGIN{RS=";"} {print}' file                    # custom record separator
```

### A3. Time windows and log slicing
```bash
awk '$4 >= "[28/Nov/2026:10:02" && $4 < "[28/Nov/2026:10:04"' access.log       # string comparison works for same-format timestamps
awk -F'[][ :/]+' '{print $7":"$8}' access.log | sort | uniq -c                   # requests per hour:minute (fields 7 and 8 after splitting on [ ] space : /)
```
For anything involving date arithmetic, use `journalctl --since/--until` or convert to epoch seconds (`gawk mktime`).

### A4. A small report script
```awk
#!/usr/bin/awk -f
# report.awk : requests, errors and bytes per client
{ req[$1]++; bytes[$1] += $10; if ($9 >= 400) err[$1]++ }
END {
    printf "%-16s %5s %5s %7s\n", "ip", "req", "err", "bytes"
    for (ip in req) printf "%-16s %5d %5d %7d\n", ip, req[ip], err[ip]+0, bytes[ip]
}
```
Run: `chmod +x report.awk && ./report.awk access.log`. Rows come out in undefined order; to sort them while keeping the header, use `./report.awk access.log | (read -r h; echo "$h"; sort -k2,2nr)`. Works on gawk and mawk.

### A5. Pipes and commands from awk
```bash
awk '{ cmd = "date -d @" $1 " +%F"; cmd | getline d; close(cmd); print d, $2 }' file      # run a command per line (slow: avoid on big files; always close(cmd))
awk '{ print $1 | "sort -u" } END { close("sort -u") }' file                              # pipe output into a command
awk '{ print > ("status_" $9 ".log") }' access.log                                       # split a file by a field (one file per status)
```

### A6. When to stop using awk
Use **`jq`** for JSON, **`yq`**/Python for YAML, **`mlr`/`csvkit`/`duckdb`** for CSV and tabular analytics, **`python3`** when the script grows beyond ~20 lines or needs dates, HTTP, or tests, and **Prometheus/Loki/ELK** for ongoing log analysis and alerting.

**Practice:**

- [ ] Write an executable `report.awk` with a shebang and run it with `-f` and directly

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Print fields | `awk '{print $1, $3}' f` |
| Last field | `awk '{print $NF}' f` |
| Custom separator | `awk -F: '{print $1}' f` |
| Filter by value | `awk '$3 > 100' f` |
| Filter by regex | `awk '/ERROR/' f` · `awk '$2 ~ /^a/' f` |
| Line / range | `awk 'NR==5'` · `awk 'NR>=5 && NR<=9'` |
| Sum / average | `awk '{s+=$1} END{print s, s/NR}' f` |
| Count by key | `awk '{c[$1]++} END{for(k in c) print c[k],k}' f \| sort -rn` |
| Dedupe (keep order) | `awk '!seen[$0]++' f` |
| Reformat | `awk '{printf "%-10s %5d\n", $1, $2}' f` |
| Change output separator | `awk -v OFS=, '{$1=$1}1' f` |
| Shell var in awk | `awk -v v="$x" '$1==v' f` |
| Join two files | `awk 'NR==FNR{a[$1]=$2;next} $1 in a{print $0,a[$1]}' f1 f2` |
| Header / footer | `BEGIN{…} {…} END{…}` |
| Program in a file | `awk -f prog.awk f` |
| Which awk | `awk --version` / `awk -W version` |
| gawk on Ubuntu | `apt install gawk` |

---

## Connections
- **Parent:** [[05 - Text Processing]]
- **Sibling Sub-Nodes:** [[grep]], [[cut]], [[sort]], [[uniq]], [[join]], [[paste]], [[tr]], [[wc]]
- **Related Spine Notes:** [[03 - Shell and Other Basics]], [[Logs Location]], [[Authentication Logs]]
