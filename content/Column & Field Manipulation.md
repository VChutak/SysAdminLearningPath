---
title: "Column & Field Manipulation"
parent: "[[05 - Text Processing]]"
status: sub-node
difficulty: medium
priority: later
aliases:
  - "Column  Field Manipulation cut  paste  join  split  tr  expand"
  - "Column & Field Manipulation (cut, paste, join, split, tr, expand, unexpand)"
tags: [devops, linux, cut, paste, join, split, tr, expand, unexpand, text-processing, sysadmin]
category: Linux Roadmap
verified: 2026-12-14
---

# Column & Field Manipulation (`cut`, `paste`, `join`, `split`, `tr`, `expand`, `unexpand`)

**Parent:** [[05 - Text Processing]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> System configuration files (`/etc/passwd`, `/etc/group`, CSV exports, whitespace-padded CLI tables) are structured by delimiters, fixed character columns, or tabs. Knowing when **`cut`** is the fastest single-delimiter extractor—and when its strict single-character delimiter limitation requires **`tr -s ' '`** or **`awk`**—prevents broken field parsing in automation scripts.
>
> The layer underneath that is **knowing what the tool assumes about the data**. `cut`, `tr`, `paste`, `join`, and `split` were designed in an era of line-oriented, locale-agnostic, unquoted text. They do exactly what they promise on that input, and they silently mangle anything else — quoted CSV, UTF-8, mixed delimiters, and files that are not sorted on the join key are all outside their contract. The senior-sysadmin habit is to pick the tool whose *implicit assumptions* match the data, not the one whose man page mentions the operation you are trying to do. `cut -d ','` on a quoted CSV will "work" and produce subtly wrong output, which is worse than failing.

---

## 1. `cut`: Fast Single-Delimiter & Byte/Character Slicing

> [!model] Mental model: a line is a row, a delimiter makes columns
> These tools treat text as a table: each line is a row, and a **delimiter** splits it into fields. Each tool assumes a different kind of delimiter: `cut` exactly one character, `awk` runs of whitespace by default, `tr` single characters only. Most "wrong column" bugs are a delimiter mismatch, such as `cut -d' '` on output aligned with several spaces. Real CSV (quoted commas) is not a delimiter problem at all; use a CSV-aware tool.

**`cut`** extracts columns from each line using a **single-character delimiter (`-d`)** or fixed character offsets (`-c`):

```bash
# 1. Extract usernames (field 1) and login shells (field 7) from colon-delimited /etc/passwd:
cut -d ':' -f 1,7 /etc/passwd

# 2. Extract field ranges (fields 1 through 3, or field 3 to end of line):
cut -d ',' -f 1-3,5- metrics.csv

# 3. Extract fixed character positions (e.g., ISO date prefix YYYY-MM-DD from log timestamps):
cut -c 1-10 /var/log/app.log | sort | uniq -c

# 4. Complement flag (--complement): Print everything EXCEPT column 2 (e.g., strip password hash field):
cut -d ':' --complement -f 2 /etc/passwd
```

> [!warning] The #1 `cut` Trap: Consecutive Spaces!
> `cut -d ' '` treats **every individual space** as a separate delimiter! On space-aligned output like `ps aux` or `df -h` (`root      1422  0.0 ...`), `cut -d ' ' -f 2` returns an **empty string** because field 2 is the space between columns 1 and 2!
> - **Fix:** Either squeeze repeated spaces first (`tr -s ' ' | cut -d ' ' -f 2`) or use **`awk '{print $2}'`** (which natively treats any run of spaces/tabs as a single field separator).

### The Other `cut` Behaviors Worth Knowing
The space-squeeze trap is the one that costs the most time, but `cut` has several other behaviors that determine whether it is the right tool:

**`-c` (characters) vs. `-b` (bytes).** These are usually identical — except when they are not. In a UTF-8 locale, `-c` counts **characters** (a `é` is one character, two bytes) while `-b` counts **bytes**. `cut -c 1-10` on a line containing UTF-8 is correct; `cut -b 1-10` may slice a multi-byte character in half and produce invalid UTF-8. Use `-c` unless you specifically need byte offsets.

**`-f` with `--output-delimiter=`.** By default the output field separator is the same as `-d`. The `--output-delimiter` flag decouples them — the standard way to convert a colon-delimited file to tab-delimited (or to a format `awk` or another tool expects):

```bash
cut -d ':' -f 1,3 --output-delimiter=$'\t' /etc/passwd
cut -d ':' -f 1,7 --output-delimiter=' -> ' /etc/passwd | head
```

**`-s` (only-delimited) — the "quiet the noise" flag.** By default `cut` prints lines that contain no delimiter **unchanged** (the whole line, as field 1). That is almost never what you want for `/etc/passwd`, where comment lines have no colons. `-s` suppresses those lines:

```bash
# Without -s, comment lines (no colon) pass through whole:
cut -d ':' -f 1 /etc/passwd | head -3
# root
# daemon
# bin

# With -s, only lines that actually have the delimiter are processed:
cut -d ':' -s -f 1 /etc/passwd | head -3
```

The default behavior (print the whole line) is occasionally useful and frequently surprising. Pass `-s` when the input may contain lines without the delimiter and you only want data-bearing lines.

**`-z` / `--zero-terminated`.** Operates on null-separated records instead of newline-separated. The standard use is `find ... -print0 | cut -z ...` when filenames may contain newlines. Rarely needed outside filename pipelines, but worth knowing because it is the only way to use `cut` safely on paths.

### What `cut` Cannot Do (and Why)
The limitation is not a missing feature — it is a design boundary, and knowing it prevents a whole class of bugs:

- **`cut` requires a single-character delimiter.** `-d ', '` (comma-space) is an error: `cut: the delimiter must be a single character`. Multi-character delimiters (`::`, ` | `, `\t\t`) are not supported. For those, `awk -F '::'` or `sed 's/::/\t/g' | cut -f` are the alternatives.
- **`cut` treats every occurrence of the delimiter as a field boundary.** There is no concept of quoting, escaping, or grouping. A CSV field containing a literal comma (`"Smith, John",42`) is split into three fields, not two. See §5.
- **`cut` has no concept of a header row.** It cannot select by column name; you must know the field number. `cut -d ',' -f 3` on a CSV with a header row works on the header too, producing a "header" line that is the 3rd column's name — harmless, but if the CSV's column order changes, the script silently reads the wrong field.
- **`cut` cannot reorder fields in a useful way.** `-f 2,1` is accepted but the output order is the *source* order (1 then 2), not the requested order (2 then 1). If you need reordering, `awk -F, '{print $2 "," $1}'` is the correct tool.
- **`cut` cannot filter by value.** There is no `-f 3=foo`. `awk` and `grep` are the tools for that.

### Reading `cut -c` Correctly on Fixed-Width Data
Fixed-width output (the kind `ps -o`, `ls -l`, `df` produce) is where `cut -c` shines, and it is also where its interaction with `--output-delimiter` matters:

```bash
# ISO date prefix from a log line (YYYY-MM-DD = chars 1-10):
cut -c 1-10 /var/log/app.log | sort | uniq -c

# Two adjacent fields from a fixed-width column output, joined with a tab:
ps -eo pid=,cmd= | cut -c 1-7,8-  # 1-7 = PID column, 8- = command
```

The characteristic failure is `cut -c` on data whose **column widths vary** — `ls -l` for a hostname or a username of unusual length shifts every subsequent column. `ps -o` and `df -h` are relatively stable; `ls -l` is not, which is why parsing `ls -l` with `cut -c` is a classic "works on my machine, not on production" script.

### When to Use `awk` Instead
The rule of thumb: **`cut` is faster on simple single-character delimiters and fixed-width data; `awk` is correct on everything else.** The crossover is when any of the following is true:

- The delimiter is more than one character, or is "any run of whitespace."
- The input may contain quoted fields.
- You need to filter, reorder, compute, or do anything other than extract.
- The output needs a different delimiter than the input (though `--output-delimiter` covers a lot of that).

```bash
# cut can do this:
cut -d ':' -f 1,7 /etc/passwd

# awk is the correct tool for the same operation, and generalizes:
awk -F: '{print $1 "\t" $7}' /etc/passwd

# awk is the ONLY reasonable tool for "any whitespace" delimiters:
ps aux | awk '{print $2, $11}'
```

**Practice:**

- [ ] Extract all non-system usernames (`UID >= 1000`) and their home directories from `/etc/passwd` using `cut -d ':'`
- [ ] Demonstrate the `cut -d ' '` failure on `ps aux | cut -d ' ' -f 2` and the `awk '{print $2}'` fix; explain why `cut` returns empty
- [ ] Use `cut --complement -d ':' -f 2 /etc/passwd` to strip the password-hash field, then pipe through `head`; confirm the line count matches the original
- [ ] Use `cut -s -d ':' -f 1 /etc/passwd` on a file with a comment line and show that `-s` suppresses the comment; then remove `-s` and show the comment pass through as-is

---

## 2. `tr`: Character Translation, Deletion & Whitespace Squeezing

**`tr`** (*translate*) operates strictly on **`stdin` → `stdout`** (it does **not** accept a filename argument—use `< file` or `| tr`):

```bash
# 1. Squeeze (-s) consecutive spaces into a single space before piping to 'cut':
df -h | tr -s ' ' | cut -d ' ' -f 1,5,6

# 2. Convert uppercase to lowercase (or vice versa):
echo "PROD-US-EAST-1" | tr '[:upper:]' '[:lower:]'

# 3. Delete (-d) Windows carriage returns (\r / CRLF) that break Linux Bash scripts & SSH keys!
tr -d '\r' < windows-script.sh > linux-script.sh

# 4. Replace colon-separated $PATH into newline-separated list:
tr ':' '\n' <<< "$PATH"

# 5. Generate a cryptographically random 32-character alphanumeric token from /dev/urandom:
LC_ALL=C tr -dc 'A-Za-z0-9' < /dev/urandom | head -c 32; echo
```

### Why `tr` Has No Filename Argument
`tr` is one of the pure POSIX filters: it reads from standard input and writes to standard output, and it has no knowledge of files. This is not an oversight. It is the Unix model — a tool's interface is a stream, and a filename is one way to get a stream into that interface. The convention `cmd < file > out` is the same for `tr`, `sed`, `sort`, and every other filter.

The practical implication is the shell redirection: `< file` and `> out` are what you use instead of a filename argument, and the pipe `|` is what you use when the input is the output of the previous stage. There is no `tr -f file` because `tr < file` is the same thing.

### The Three Modes: Translate, Delete, Squeeze
`tr` has three modes, and they compose in specific ways:

**Translate (default).** Each character in `set1` is replaced by the character at the same position in `set2`:

```bash
echo "hello" | tr 'el' 'ip'    # hippo
echo "hello" | tr 'a-z' 'A-Z'  # HELLO (range expansion)
```

If `set2` is shorter than `set1`, its last character is repeated to fill the gap. If `set1` is shorter, the extra characters in `set2` are ignored.

**Delete (`-d`).** Each character in `set1` is deleted from the input. `-d` takes one set, not two:

```bash
echo "a1b2c3" | tr -d '0-9'    # abc
```

**Squeeze (`-s`).** Runs of consecutive characters in `set1` are collapsed to one. `-s` can be combined with `-d` (delete, then squeeze) or with translation (translate, then squeeze the output):

```bash
echo "hello    world" | tr -s ' '       # hello world
echo "a1b22c333" | tr -s '0-9'          # a1b2c3
```

### POSIX Character Classes
The `[:upper:]`, `[:lower:]`, and `[:digit:]` classes in the examples above are the portable form, and they matter more than they look. On a system with a non-C locale, `[A-Z]` matches only the ASCII uppercase letters — a `É` is not matched, which is usually fine, but in some locales the range `[A-Z]` also includes unexpected characters (`[A-Z]` in some locales is not a contiguous range). The POSIX classes are defined to match what they say regardless of locale:

| Class | Matches |
| :--- | :--- |
| `[:upper:]` | Uppercase letters |
| `[:lower:]` | Lowercase letters |
| `[:alpha:]` | Letters (upper + lower) |
| `[:digit:]` | Digits `0`–`9` |
| `[:alnum:]` | Letters + digits |
| `[:space:]` | Whitespace (space, tab, newline, CR, FF, VT) |
| `[:blank:]` | Space and tab only |
| `[:punct:]` | Punctuation |
| `[:cntrl:]` | Control characters |
| `[:graph:]` | Printable, excluding space |
| `[:print:]` | Printable, including space |
| `[:xdigit:]` | Hex digits |

### The `LC_ALL=C` Prefix Is Not Optional for the Random Token
The token-generation example includes `LC_ALL=C` for a specific reason: **`tr` behaves differently on multibyte characters depending on the locale**. In a UTF-8 locale, `tr -dc 'A-Za-z0-9'` operates on *characters*, and a random byte stream from `/dev/urandom` is almost never valid UTF-8 — the behavior on invalid sequences is implementation-defined, and different `tr` implementations (GNU, BSD) produce different output. `LC_ALL=C` forces byte-oriented operation, which is what you want for a byte-stream filter:

```bash
# The canonical "random password" idiom — LC_ALL=C makes this deterministic:
LC_ALL=C tr -dc 'A-Za-z0-9!@#$%^&*' < /dev/urandom | head -c 32; echo
```

The general rule: **if your input is binary or non-UTF-8 bytes, prefix `tr` with `LC_ALL=C`** so it operates per-byte rather than per-character. The `tr -d '\r'` for CRLF stripping is a related case — in the C locale, `\r` is a byte; in a UTF-8 locale with a multibyte character immediately before the `\r`, the behavior on the `\r` itself is the same, but the surrounding characters may be treated differently.

### `tr` for the CRLF Problem
The `tr -d '\r'` fix is the single most common use of `tr` in a CI pipeline, and it is worth knowing what it does and does not do:

- **What it does:** removes every `\r` byte from the stream. A file with CRLF line endings becomes LF-only.
- **What it does not do:** fix a script whose shebang line has a `\r` at the end and a `#!` at the start — `#!/bin/bash\r` becomes `#!/bin/bash\r` (no change) if the fix is applied *after* the file has been copied but before it is executed. The `\r` is stripped by `tr` only if `tr` runs on the file content. A file whose shebang is broken *and* whose `tr` fix is applied is fixed; a file whose shebang is broken and whose `tr` fix is *not* applied fails with `bad interpreter: No such file or directory` (the error names `bash\r` as the interpreter, and `bash\r` is not a path).
- **What it does not do either:** convert a script that expects Windows line endings at the tool level. SQL files, `.bat`-adjacent tooling, and some compilers expect a trailing `\r`. `tr -d '\r'` unconditionally removes them, which is correct for shell scripts, Python, and JSON and wrong for some other formats.

The full family of "sanitize line endings" tools:

```bash
tr -d '\r' < input.txt > output.txt          # stream, no temp file
sed -i 's/\r$//' input.txt                    # in place, line-oriented
dos2unix input.txt                            # the dedicated tool (also fixes .bak)
sed -i -e 's/\r$//' -e '1s/^\xEF\xBB\xBF//' input.txt   # CRLF + BOM, one pass
```

The last one is worth knowing because **BOM (`EF BB BF`) is a separate problem from CRLF**, and `tr -d '\r'` does not remove it. A UTF-8 BOM at the start of a shell script produces `#!/bin/bash` with an invisible three-byte prefix, and the error is *also* `bad interpreter: No such file or directory`. The `sed` form strips both; a script that only strips `\r` leaves the BOM.

### `tr` as a `$PATH` Renderer
`tr ':' '\n' <<< "$PATH"` is a useful diagnostic, and it generalizes to any colon- or semicolon-delimited list in the environment:

```bash
tr ':' '\n' <<< "$PATH"
tr ':' '\n' <<< "$LD_LIBRARY_PATH"
tr ';' '\n' <<< "$(java -XshowSettings:properties -version 2>&1 | grep 'java.class.path')"
```

The output is one element per line, which makes it sortable, greppable, and diffable. The reason this idiom appears in almost every "which binary is this" investigation is that `PATH` order matters, and the line-per-entry view is the only way to see it.

### The `tr` Byte vs. Character Boundary (the `ß` Trap)
In a UTF-8 locale, `tr`'s handling of multibyte characters is **not guaranteed** to be what you expect. The specific case that bites:

```bash
echo "straße" | tr 'ß' 'ss'
# In C locale:   "strasse" (each ß byte replaced)
# In UTF-8 locale: error, or "strasse" depending on the tr implementation
```

`tr` in POSIX is defined in terms of **bytes**, not characters, and a multibyte character like `ß` (two bytes in UTF-8) cannot be meaningfully mapped to a two-byte string `ss` by a byte-translating tool. GNU `tr` in a UTF-8 locale will often *reject* multibyte characters in the sets (`tr: Illegal byte sequence`); BSD `tr` may produce garbled output; `busybox tr` may do the C-locale thing and mangle UTF-8. The robust alternative for multibyte translation is `sed` or `perl`:

```bash
echo "straße" | sed 's/ß/ss/g'    # strasse — correct everywhere
echo "straße" | perl -CSD -pe 's/ß/ss/g'
```

The general rule: **`tr` is for byte-level and single-byte-character work; `sed`/`perl` for anything involving multibyte characters.** The `[:upper:]`/`[:lower:]` classes are the exception — they are defined to work correctly on whatever the locale considers upper/lower, which is why they are the portable form.

**Practice:**

- [ ] Generate a 32-character random token with `LC_ALL=C tr -dc 'A-Za-z0-9' < /dev/urandom | head -c 32` and explain what `LC_ALL=C` changes; run the same command without it and observe the difference
- [ ] Use `tr ':' '\n' <<< "$PATH"` to render `$PATH` line by line, and `nl` the output to number the entries; explain why the first entry wins when two binaries share a name

---

## 3. `paste`, `join` & `split`: Merging Columns, Relational Joins & Chunking Huge Files

### `paste` (Merge Lines Side-by-Side or Serialize Rows into Delimited Lists)
```bash
# Combine two files line-by-line separated by a comma or tab:
paste -d ',' hostnames.txt ip-addresses.txt

# Serialize (-s) a vertical list of pod names into a single comma-separated string:
kubectl get pods -o name | paste -sd ',' -
# Output: pod/api-1,pod/api-2,pod/api-3
```

**`paste -d` accepts a list of delimiters, cycled.** With `-d ',-'` and three input files, the delimiters are `,` between file 1 and 2, `-` between 2 and 3, then `,` again. This is rare but occasionally useful for aligning oddly-shaped output:

```bash
paste -d ':|' a.txt b.txt c.txt
```

**`paste -d '\0'`** is the null-delimiter form for filename-safe pipelines — the same role `-print0` plays for `find`:

```bash
find . -type f -print0 | paste -z - - > /dev/null   # not common, but the pattern exists
```

**`paste - - -` reads three lines per output line from a single input**, which is how you "un-flow" a single-column list into three columns:

```bash
printf 'a\nb\nc\nd\ne\nf\n' | paste - - -
# a	b	c
# d	e	f
```

This is the `xargs -n 3` equivalent for simple cases and is faster because `paste` does no process spawning.

### `join` (SQL-Style Inner/Outer Join on Sorted Files)
```bash
# Join two files sharing a common key in column 1 (CRITICAL: BOTH inputs MUST be sorted on the join key!):
join -t ':' -1 1 -2 1 <(sort users.txt) <(sort roles.txt)

# Include unmatched lines from file 1 (-a 1) like a SQL LEFT JOIN:
join -a 1 -e "NONE" -o 1.1,1.2,2.2 <(sort hosts.txt) <(sort owners.txt)
```

**`join` is not a SQL join; it is a merge-join on sorted input.** The "MUST be sorted" requirement is not a performance optimization — it is how the algorithm works. `join` walks both inputs simultaneously, comparing the current key of each, and the algorithm is only correct if the inputs are sorted on the key. Feeding unsorted input produces **silently wrong output** — rows that should have matched simply do not, and there is no error.

The correct incantation with `sort` is worth memorizing, including the **sort key**, which is frequently the source of "it still doesn't work":

```bash
# Sort by the join key specifically (field 1), not the whole line:
join -t: -1 1 -2 1 <(sort -t: -k1,1 users.txt) <(sort -t: -k1,1 roles.txt)

# With a comma delimiter and key in field 2 of file 1, field 1 of file 2:
join -t, -1 2 -2 1 <(sort -t, -k2,2 left.csv) <(sort -t, -k1,1 right.csv)
```

The `-k1,1` is critical: `sort -k1` sorts by "field 1 to end of line," which for `key,value` is the whole line — that is *also* sorted on the key, so it happens to work. But for a key followed by a value that itself contains the delimiter, `sort -k1` and `sort -k1,1` produce different orders, and `join` requires the latter.

**`LC_ALL=C sort` for deterministic ordering.** `join` inherits the locale for its string comparison. In a UTF-8 locale with locale-aware collation, `sort` orders `a`, `A`, `b`, `B` differently than in the C locale — and `join` expects the same order. The safe pattern for join is to sort and join with the same locale:

```bash
LC_ALL=C join -t: -1 1 -2 1 <(LC_ALL=C sort -t: -k1,1 a.txt) <(LC_ALL=C sort -t: -k1,1 b.txt)
```

**The `-t` default is whitespace — including the space-squeeze behavior.** Without `-t`, `join` splits on any run of whitespace, exactly like `awk`'s default. A file that is space-aligned and a file that is tab-aligned will join correctly without `-t`; a CSV will not. Always pass `-t` for anything other than whitespace-aligned input.

**Outer joins and the unmatched-line format.** `-a 1` includes unmatched lines from file 1 (LEFT JOIN), `-a 2` for file 2 (RIGHT JOIN), `-a 1 -a 2` for FULL OUTER. The unmatched side's fields are empty by default; `-e <string>` fills them:

```bash
join -a 1 -a 2 -e 'NULL' -o 0,1.2,2.2 \
  <(sort hosts.txt) <(sort owners.txt)
```

`0` in the `-o` format refers to the join field itself — useful to include the key once when you are combining both sides.

**`-v` for "only unmatched."** `-v 1` is the complement of `-a 1` — it prints only lines from file 1 that had no match (SQL `LEFT JOIN ... WHERE right.key IS NULL`):

```bash
# Which hosts have no owner assigned?
join -v 1 <(sort hosts.txt) <(sort owners.txt)
```

### `split` (Chunk Massive Logs/Dumps for Transfer or Parallel Processing)
```bash
# Split a 10GB database dump into 500MB chunks with numeric suffixes (-d):
split -b 500M -d --additional-suffix=.sql huge-dump.sql dump-part-
# Creates: dump-part-00.sql, dump-part-01.sql, ...
# Reassemble later with: cat dump-part-*.sql > huge-dump.sql

# Split a 1,000,000-line URL list into 100,000-line batches:
split -l 100000 -d urls.txt batch-
```

**The suffix length is `-a <n>`, and the default is 2.** With `-a 2`, you get `00`–`99` — 100 chunks, then `split` errors: `split: output file suffixes exhausted`. For more than 100 chunks, pass `-a 3` (or higher). This is the single most common `split` failure: the command works on a small test, then fails on the real input with a message that is clear only if you have seen it before.

```bash
# 500 chunks of a 50 GB file, each named with a 3-digit suffix:
split -b 100M -d -a 3 --additional-suffix=.bin huge.bin part-

# Numeric suffix (default) vs. alphabetic:
split -l 1000 -d input.txt numeric-      # x00, x01, ...
split -l 1000 input.txt alphabetic-      # xaa, xab, ... (the default)
```

**`-n <N>` (GNU coreutils 8.8+, so every current distribution).** Split into exactly `N` files, balanced by line count, rather than by a fixed size. Useful when you want a fixed number of parallel workers:

```bash
split -n 8 bigfile.txt chunk-   # exactly 8 chunks, balanced
```

The catch: `-n` with `l/N` (lines) vs. `N` (bytes) matters — `-n 8` splits by **bytes**, which can split a line in half. `-n l/8` splits by lines, balanced, which is what you usually want:

```bash
split -n l/8 -d bigfile.txt chunk-      # 8 line-balanced chunks
```

**`--filter=<command>`** runs a command on each chunk and does not write the chunk to disk. This is the streaming pattern — no intermediate files, no disk space cost:

```bash
# gzip each chunk on the fly, no uncompressed intermediate:
split -b 100M --filter='gzip > $FILE.gz' huge.bin chunk-

# Process each chunk independently and discard it:
split -l 100000 --filter='python3 process.py "$FILE"' big-input.txt
```

The `$FILE` variable is set by `split` to the chunk's filename, which exists only if you create it — hence the `.gz` suffix on the output in the first example.

**Reassembly depends on the suffix pattern.** `cat dump-part-*.sql > huge-dump.sql` works because the glob sorts lexicographically and `-d` produces zero-padded numeric suffixes. With alphabetic suffixes (`xaa`, `xab`), the same is true. With `-a` mismatched (some `-a 2` chunks and some `-a 3`), the lexicographic order breaks and `cat` produces a corrupt file. The rule: **remember the suffix pattern; reassemble with the same glob you split with.**

**`csplit` is the "split by pattern" tool** and belongs in the same conversation:

```bash
# Split a log at every "=== BEGIN ===" marker:
csplit -z -f section- input.txt '/=== BEGIN ===/' '{*}'
```

The `{*}` repeats the split until the file is exhausted; `-z` suppresses empty splits; `-f` sets the prefix. `csplit` does not have `-b`/`-l` equivalents that matter for this note, but it is the tool for "split on a delimiter line" that `split` cannot do.

### Parallel Processing with `split` + `xargs`
The point of `split` is often to feed a parallel worker pool. The pattern is:

```bash
# 1. Split into 8 line-balanced chunks
split -n l/8 -d -a 2 bigfile.txt chunk-

# 2. Feed each chunk to one worker in parallel
ls chunk-* | xargs -P 8 -I{} worker.sh {}

# 3. Reassemble in order
cat chunk-00 chunk-01 ... chunk-07 > result.txt
```

The two gotchas: `-P 8` must match the `-n 8` (otherwise you have idle workers or contention), and the reassembly order must be the chunk order, not the `ls` order (which on some filesystems is not lexicographic). `ls chunk-* | sort` is the safe reassembly input.

**Practice:**

- [ ] Convert a multi-line file of hostnames into a single comma-separated string using `paste -sd ','`
- [ ] Split a sample log file into 100-line chunks using `split -l 100 -d` and recombine them with `cat`
- [ ] Create two files with a shared key, sort both on the key, and `join` them; then unsort one and re-run, and confirm the row count drops (the silent failure)
- [ ] Use `join -a 1 -e 'NULL' -o 1.1,1.2,2.2` for a LEFT JOIN and `join -v 1` for "unmatched only"; explain what each returns
- [ ] Use `split -b 100M -d -a 3` on a >10 GB file and confirm the suffix pattern is `part-000`, `part-001`, ...; use `split -n l/8 -d` on a text file and confirm each chunk has complete lines
- [ ] Use `split --filter='gzip > $FILE.gz'` to compress chunks on the fly and confirm the intermediate uncompressed files never exist
- [ ] Build a pipeline that uses `paste -d ','` to merge two sorted files, then `sort` and `uniq -c` to count duplicates; explain why `paste` is the right tool here and `join` is not
- [ ] On a UTF-8 file, run `cut -b 1-10` and `cut -c 1-10` on the same line and pipe both through `iconv -f utf-8 -t utf-8 > /dev/null`; identify which one fails and why

---

## 4. `expand` & `unexpand`: Tab-to-Space Normalization

YAML files ([[Kubernetes Basics|Kubernetes]], [[Ansible Basics|Ansible]], Netplan) strictly forbid literal `\t` tab characters and fail with cryptic parser errors if a single tab sneaks in:

```bash
# Convert all leading/embedded tabs into 2 spaces cleanly:
expand -t 2 broken-manifest.yaml > clean-manifest.yaml

# Convert leading spaces back into tabs (e.g., Makefiles, which REQUIRE real tabs!):
unexpand -t 4 --first-only Makefile.spaces > Makefile
```

### `expand` vs. `unexpand`: Which Direction, and Why It Matters
The two commands are inverses in *intent* but not in *behavior*, and the difference is the reason both exist:

- **`expand`** converts **tabs to spaces**. Every `\t` becomes enough spaces to reach the next tabstop. `-t 2` means tabstops are at columns 2, 4, 6, ...; `-t 4` means 4, 8, 12, ...
- **`unexpand`** converts **spaces to tabs**. Every run of spaces that reaches a tabstop becomes a `\t`.

The direction that matters for YAML is `expand` (tabs are forbidden, so convert them to spaces). The direction that matters for Makefiles is `unexpand` (make *requires* a real tab for recipe lines, and spaces are an error: `Makefile:4: *** missing separator. Stop.`). The two requirements are exact opposites, which is why both tools exist and why a script that "normalizes indentation" has to know which format it is processing.

### The `expand` Flags That Actually Get Used
- **`-t <n>`** — tabstop width (default 8). `-t 2` for YAML/Ansible (2-space indent), `-t 4` for Python and many C-style configs.
- **`-t <list>`** — comma- or space-separated tabstop columns: `-t 4,8,12,16` means tabstops only at those columns. Rarely used but the correct tool for aligning with a legacy layout.
- **`-i`** — only convert **leading** tabs (the indentation), not tabs embedded in the middle of a line. Almost always what you want for source files: an embedded tab in a string literal should stay a tab.
- **`-a`** — convert all tabs (the default on most `expand` implementations, but explicit is better).

```bash
# Only fix indentation; leave tabs inside strings alone:
expand -i -t 2 broken-manifest.yaml > clean-manifest.yaml

# Verify no tabs remain:
grep -P '\t' clean-manifest.yaml && echo "TABS REMAIN" || echo "clean"
# or the POSIX way:
grep -n $'\t' clean-manifest.yaml
```

The `grep -n $'\t'` form is worth knowing because `grep -P '\t'` requires PCRE support (available in GNU grep but not in BusyBox grep, which some images ship). `$'\t'` is a Bash escape that produces a literal tab character in the pattern, which plain `grep` matches.

### The `unexpand` Flags, and the `--first-only` Trap
`unexpand`'s default behavior is **only leading spaces** (it converts indentation, not interior whitespace) — which is the opposite of `expand`'s default (`expand` does all tabs by default; `unexpand` does only leading by default). The flags:

- **`--first-only`** — only the leading spaces (explicitly, the default behavior).
- **`-a` / `--all`** — convert all runs of spaces to tabs, including interior ones. Rarely what you want for source, occasionally what you want for column output.

The Makefile case is the standard use: `unexpand -t 4 --first-only Makefile.spaces > Makefile` converts 4-space-indented recipe lines to real tabs, which `make` requires. `--first-only` is redundant with the default, but writing it makes the intent explicit and survives a future where someone runs `unexpand -a`.

### The "Mixed Tabs and Spaces" Problem (Which `expand` Cannot Fix)
`expand` and `unexpand` operate per-line, per-tabstop. They do not understand the *structure* of the file, so a file that mixes tabs and spaces inconsistently — say, some lines indented with a tab, others with four spaces, others with two — is converted into a different kind of inconsistent file, not a consistent one:

```text
# Before (mixed, invalid YAML):
\tkey1: value1
    key2: value2
  key3: value3

# After expand -t 2 (still inconsistent, now in spaces):
  key1: value1
    key2: value2
  key3: value3
```

`expand` correctly converted the tab to two spaces. It did not fix `key2` being four spaces and `key3` being two. The file still fails YAML parsing. The actual fix for mixed indentation is a language-aware formatter (`prettier` for YAML, `yq` for structured re-emission, `yamllint` for detection), not a byte-level converter.

The place `expand` genuinely solves a problem is when the file is **consistent except for the tab/space choice** — which is the case for a file that was authored with tabs and needs to conform to a tab-free format, or vice versa. `expand`/`unexpand` are correct there, and they are the wrong tool for anything else.

### Why `cat -A` Is the Verification
`cat -A` (or `cat -vET`) renders tabs as `^I` and line ends as `$`, which makes invisible whitespace visible:

```bash
cat -A clean-manifest.yaml | head
# key1: value1$
#   key2: value2$      ← two spaces, no ^I
```

This is the check the checklist's "verify zero `\t` bytes remain" refers to. `grep -P '\t'` is the scriptable equivalent. `od -c` or `hexdump -C` is the byte-level equivalent when even `cat -A` is not enough.

**Practice:**

- [ ] Sanitize a tab-indented YAML snippet using `expand -t 2` and verify zero `\t` bytes remain with `cat -A`
- [ ] Take a Makefile with a real tab in a recipe line, run `expand -t 4` on it, and confirm `make` now fails with `missing separator`; then restore the tab with `unexpand -t 4 --first-only` and confirm `make` works

---

## 5. CSV and Structured Data: Why `cut` Is the Wrong Tool

This section is the one that matters most in modern fleets, because the failure it describes is silent. `cut -d ','` on a CSV file **will produce output**, and the output **will be wrong** if any field contains a quoted comma, a quoted quote, or an embedded newline. The wrongness is not obvious unless you know to look.

### The Problem, Concretely
Take a perfectly valid CSV:

```csv
name,amount,note
"Smith, John",42,"said ""hello"""
"O'Brien",17,"no comma"
```

`cut -d ',' -f 1` produces:

```
name
"Smith
"O'Brien"
```

The first data row was split at the comma inside the quoted name. The third row — `"said ""hello"""` — contains two commas that `cut` treats as field boundaries; the escaped quote `""` is also just two comma-adjacent fields. The correct extraction is `"Smith, John"` and `O'Brien`, and `cut` produces neither.

The root cause: **RFC 4180 CSV has quoting and escaping rules, and `cut` knows none of them**. The `-d ','` flag is a lie — the file's actual delimiter is "a comma that is not inside a quoted field," which `cut` cannot express.

### The Tools That Get It Right
For CSV, the correct tools are the ones with a CSV parser inside them:

**`mlr` (Miller)** — the single most useful CSV tool for shell, and the one to reach for first:

```bash
mlr --csv cut -f name,amount input.csv             # column selection by name (header-aware!)
mlr --icsv --ojson cat input.csv                    # CSV to JSON
mlr --csv filter '$amount > 20' input.csv           # row filtering
mlr --csv sort -f name input.csv                    # sort by column name
mlr --csv cat -n input.csv | head                   # like cut, but header-aware
```

**`xsv` / `qsv`** — Rust-based, fast, but `qsv` (the maintained fork) is the one still being developed:

```bash
xsv select name,amount input.csv
xsv search -s name 'Smith' input.csv
```

**`csvkit`** — Python-based, slower, but the most Unix-pipeline-friendly for one-liners:

```bash
csvcut -c name,amount input.csv
csvgrep -c name -m 'Smith' input.csv
csvsql --query "SELECT name, amount FROM stdin WHERE amount > 20" input.csv
```

**Python's `csv` module** — the universal fallback, available on any host with Python:

```bash
python3 -c '
import csv, sys
r = csv.DictReader(sys.stdin)
for row in r:
    print(row["name"], row["amount"], sep="\t")
' < input.csv
```

**`awk` with `FPAT`** (GNU awk only) — for the case where you must use `awk` and the CSV is simple enough that a regex field pattern works:

```bash
awk -v FPAT='([^,]*)|("[^"]+")' -F ',' '{print $1}' input.csv
```

The `FPAT` approach handles quoted fields but not escaped quotes (`""` inside a quoted field), and it is GNU-awk-specific. It is the right tool when `mlr`/`csvkit` are not installed, and the wrong tool for anything more complex than a single-level quoted CSV.

### TSV and the Null-Delimiter Trick
For tab-separated data, `cut -d $'\t'` works because **tabs inside a field are not the same kind of problem** — TSV has no quoting convention, and the standard is that tabs are not allowed in field content. This is why TSV is the "easy" delimiter format, and why so many Unix tools default to it. The one caveat: a field with a literal tab (which is invalid TSV but common in hand-edited files) still breaks `cut`, and the fix is the same as for CSV — a parser that knows the format.

For filename-safe data, the null delimiter is the standard:

```bash
find . -type f -print0 | xargs -0 -n 1 echo       # filenames with newlines are safe
```

There is no equivalent for CSV because there is no single byte that is "not a valid CSV field content" — the format's flexibility is the reason a proper parser is required.

### The Rule
**Use `cut` for files whose fields are guaranteed not to contain the delimiter. Use a real CSV/TSV/JSON parser for everything else.** `/etc/passwd` (colon-delimited, no colons in fields), `ps -o` output (space-padded), and `df -h` output (space-padded) are `cut`-safe. CSV, JSON, YAML, and any format with a quoting convention are not.

### JSON and YAML: `jq` and `yq`
The same rule applies to structured data, and the tools are standard enough that they belong in the "always use" list:

```bash
# jq — the universal JSON tool
jq -r '.items[].name' response.json
jq -r '.[] | select(.status == "error") | .message' events.json
jq -r '.users | keys[]' users.json

# yq — YAML (the mikefarah/yq implementation, not the Python one)
yq '.spec.containers[].image' deployment.yaml
yq -r '.metadata.labels | keys' manifest.yaml

# jq for yaml via yq:
yq -o json deployment.yaml | jq '.spec.replicas'
```

The pattern to internalize: **`jq`/`yq` for anything with a schema; `cut`/`awk` for flat text; `mlr`/`csvkit` for CSV/TSV.** The three categories are not interchangeable, and using the wrong one is how "it worked on my machine" becomes a postmortem.

---

## 6. Legacy vs. Modern Patterns You Will Stumble Upon at Work

- **Windows CRLF (`\r\n`) Script Failures (`/bin/bash^M: bad interpreter`):** When developers edit shell scripts or `.env` files on Windows without Git `autocrlf=input`, Linux fails with `bad interpreter: No such file or directory`. You will frequently see `tr -d '\r'`, `sed -i 's/\r$//'`, or `dos2unix` used in CI pipelines to sanitize text artifacts.
  - The failure mode is *silent in the file content* — `cat` does not show the `\r` unless you use `cat -A`, and `file` reports the type correctly. `file script.sh` says `Bourne-Again shell script, ASCII text executable, with CRLF line terminators` — that last phrase is the tell, and `cat -A` is the confirmation (`#!/bin/bash^M$`). **`tr -d '\r'` is the fix, but it must run before the shebang is interpreted, which means before execution, which means in a `dos2unix`-style step, not as part of the script itself.**
- **Structured JSON/YAML CLI Parsers (`jq` & `yq`):** While `cut`, `tr`, and `paste` remain indispensable for flat logs, CSVs, and `/etc/*` files, modern DevOps pipelines **never** parse JSON or YAML with `cut`/`grep`—always use **`jq`** (for JSON APIs/Docker/AWS CLI) and **`yq`** (for Kubernetes/GitHub Actions YAML).
  - The corollary: **do not pipe `kubectl get -o yaml | grep` either.** `yq '.items[].metadata.name'` is the correct form, and it correctly handles multi-document YAML, quoted strings, and the indentation that `grep` will happily mangle.

### The Modern "Flat Text" Stack
The `cut`/`tr`/`awk` core is still correct for flat text, but the modern toolset adds a layer above it for structured data:

| Task | Legacy | Modern (when the input is structured) |
| :--- | :--- | :--- |
| CSV field extraction | `cut -d ','` | `mlr --csv cut -f`, `csvcut -c`, `xsv select` |
| CSV filtering | `grep`, `awk -F, '$3 > 20'` | `mlr --csv filter '$amount > 20'`, `csvsql` |
| CSV → JSON | hand-rolled `awk` | `mlr --icsv --ojson cat` |
| JSON extraction | `grep`, `sed`, `jq` | `jq` (always `jq`) |
| YAML extraction | `grep`, `sed`, `yq` | `yq` (always `yq`) |
| Whitespace-delimited columns | `cut -d ' '` (broken) | `awk '{print $N}'` (correct) |
| Regex-delimited fields | `sed -E 's/.../.../'` | `gawk` with `FPAT`, or the dedicated parser |

The direction of travel is clear: **the more structure the data has, the more it deserves a parser.** `cut`'s value is that it is in coreutils — always present, no installation. When that constraint does not apply (or `mlr`/`csvkit` is in the base image), the structured tools are correct and the `cut` form is a source of silent bugs.

### `mlr` in the Shell, Concretely
The Miller tool is worth a few more examples because it is the natural upgrade from `cut` for tabular data:

```bash
# Select columns by name (not number) — survives reordering:
mlr --csv cut -f name,amount data.csv

# Rename, then select:
mlr --csv rename amount,value then cut -f name,value data.csv

# Filter by value (like awk, but CSV-aware):
mlr --csv filter '$amount > 100' data.csv

# Group and aggregate:
mlr --csv stats1 -a sum,mean -f amount -g region data.csv

# Convert a flat CSV to JSON:
mlr --icsv --ojson cat data.csv
```

The `then` chaining is the key concept — `mlr` verbs compose, and the result is a pipeline that would be three `awk` scripts and a `paste` in the legacy form.

**Practice:**

- [ ] Convert a colon-delimited file to tab-delimited with `cut -d ':' -f 1,3 --output-delimiter=$'\t'` and verify with `cat -A`
- [ ] Use `tr -d '\r'` to sanitize a Windows-created script; `file` it before and after and confirm the `with CRLF line terminators` suffix disappears
- [ ] Construct a small quoted CSV, run `cut -d ',' -f 1` on it, and show that the output is wrong; then run the same extraction with `mlr --csv cut -f name` (or `csvcut -c name`) and show the correct output
- [ ] Use `tr -s ' '` to squeeze spaces in a log line that contains a quoted multi-space string, and show that the quoted content changed; then do the same extraction with `awk '{print $N}'` and show that it did not

---

## 7. What You Will Stumble Upon at Work (Real-World Traps)

1. **`cut -d ' '` on `ps aux` / `df -h` returning empty fields.** The single most common `cut` mistake; covered in §1. The fix is `awk '{print $N}'` or `tr -s ' ' | cut`. The diagnostic: run `cut -d ' ' -f 2` on a single line and observe the empty output; the fields are visible in `awk` but not in `cut`.
2. **`join` on unsorted input silently returns nothing.** Covered in §3: `join` is a merge-join, and it requires both inputs sorted on the join key. The failure is not an error — it is *fewer rows than expected*, or zero. The diagnostic is to sort both sides with the same `sort -k<key>,<key>` and the same `LC_ALL` and re-run. The "I sorted it" claim should always be checked against the actual `sort` invocation, because `sort -k1` and `sort -k1,1` are not the same.
3. **`split` suffixes exhausted at 100 chunks.** Covered in §3: `-a 2` (default) gives 100 chunks max. The fix is `-a 3` (or `-a 4`). The diagnostic is the error message `split: output file suffixes exhausted`, which appears *after* the chunks have been written, so a rerun has to clean up first.
4. **`tr` failing on multibyte characters.** Covered in §2: `tr 'ß' 'ss'` is not what you want, and the failure mode depends on the `tr` implementation. The fix is `sed 's/ß/ss/g'`. The general diagnostic is that `tr` works on bytes, and multibyte characters are more than one byte.
5. **`paste -d ' '` with mismatched line counts.** `paste` fills shorter files with empty fields to match the longest. This is usually what you want, but not always — a file with a trailing newline has one extra "empty line" that `paste` joins with an empty field. The diagnostic is to `wc -l` both files before `paste`; the fix is to ensure both have consistent trailing newlines (or to `head -n -1` the longer one).
6. **`expand` on mixed indentation "fixing" nothing.** Covered in §4: `expand` is a byte-level converter, not a formatter. A file with mixed tabs and spaces comes out with mixed spaces. The fix is a language-aware formatter (`prettier`, `yq`, `yamllint`), and the diagnostic is `cat -A` showing that the indentation widths are still inconsistent.
7. **`unexpand` breaking Makefiles.** The inverse of the YAML problem: a Makefile requires **real tabs** in recipe lines, and a file that has been "fixed" with `expand` (or by a well-meaning formatter) now has spaces and fails with `missing separator`. The fix is `unexpand -t <n> --first-only`, or — better — restoring the recipe lines with real tabs by hand or from version control. The diagnostic is `cat -A Makefile | grep -n '^ '` showing leading spaces where a `^I` is required.
8. **`cut -c` on UTF-8 producing invalid output.** Covered in §1: `-b` (bytes) can slice a multibyte character in half; `-c` (characters) is the correct form for UTF-8-aware slicing. The diagnostic is to pipe the output through `iconv -f utf-8 -t utf-8 > /dev/null`, which fails on invalid UTF-8. The fix is `-c`, or `awk 'BEGIN{FS=""} {print ...}'` for character-level slicing.
9. **`sort` and `join` disagreeing because of locale.** Covered in §3: `sort` in a UTF-8 locale orders differently than in `C`, and `join` inherits the locale for comparison. The diagnostic is to run both with `LC_ALL=C` and see whether the row count changes. The fix is to set `LC_ALL=C` for both, or to use the same locale consistently.
10. **`cut -d ','` on a quoted CSV producing plausible-but-wrong output.** Covered in §5: the failure is silent. The diagnostic is to check whether the CSV has any quoted fields containing commas (a `grep -c '"[^"]*,[^"]*"'` heuristic), and if so, to use a CSV parser. The rule of thumb: **if the source of the CSV is a spreadsheet export, a data warehouse, or an application API, assume it has quoted commas and use `mlr`/`csvkit`.**
11. **`tr -s ' '` squeezing spaces inside quoted strings.** The squeeze is unconditional — it does not know about quoting. A log line with a quoted message that contains multiple spaces (`msg="hello    world"`) becomes `msg="hello world"` after `tr -s ' '`, which changes the data. The fix is to use `awk`'s field-aware parsing (which does not touch the content) instead of `tr | cut`. The diagnostic is a diff of the original and processed lines that shows whitespace-only changes inside quotes.
12. **`split -n` (bytes) cutting a line in half.** Covered in §3: `-n 8` splits by bytes, and a byte split can land mid-line. The fix is `-n l/8` (line-balanced). The diagnostic is to check that the last line of each chunk is complete (no truncation) and that the concatenation matches the original.

---

## Self-Check Questions

> [!question]- 1. Print the user name and login shell from `/etc/passwd` with `cut`.
> `cut -d: -f1,7 /etc/passwd`.

> [!question]- 2. Why does `echo "a  b" | cut -d' ' -f2` print an empty line, and what do you use instead?
> `cut` treats every single space as a separator, so two spaces make an empty field 2. Use `awk '{print $2}'`, which splits on runs of whitespace, or squeeze first with `tr -s ' '`.

> [!question]- 3. What does `cut -s` do?
> It skips lines that contain no delimiter. Without it, such lines are printed whole.

> [!question]- 4. What are `tr`'s three modes?
> Translate one set of characters to another (`tr 'a-z' 'A-Z'`), delete characters (`tr -d '\r'`), and squeeze runs of a character into one (`tr -s ' '`).

> [!question]- 5. A script copied from Windows fails with `/bin/bash^M: bad interpreter`. How do you fix it with `tr`?
> Strip the carriage returns: `tr -d '\r' < script.sh > script.unix.sh` (or `sed -i 's/\r$//' script.sh`, or `dos2unix`).

> [!question]- 6. Why doesn't `tr` take a file name, and how do you feed it a file?
> It reads only standard input. Use `tr ... < file`, or a pipe.

> [!question]- 7. How do you show each `PATH` entry on its own line?
> `tr ':' '\n' <<< "$PATH"`.

> [!question]- 8. Why does `tr 'ß' 'ss'` give the wrong result on UTF-8 text?
> GNU `tr` works on bytes, not characters, and maps one character to one character. Use `sed 's/ß/ss/g'` for multibyte text.

> [!question]- 9. What do `paste -d, a.txt b.txt`, `paste - - -` and `paste -sd,` do?
> Join the two files' lines side by side with a comma; arrange standard input into three columns; join all lines of one input into a single comma-separated line.

> [!question]- 10. What must be true of `join`'s inputs, and what happens otherwise?
> Both must be sorted on the join field, in the same locale. Otherwise `join` warns `input is not in sorted order` and silently misses matches. Sort with `<(sort -k1,1 file)`.

> [!question]- 11. How do you list hosts in `hosts.txt` that have no owner in `owners.txt`?
> `join -v 1 <(sort hosts.txt) <(sort owners.txt)`.

> [!question]- 12. How do you cut a 5 GB dump into 500 MB pieces and put it back together?
> `split -b 500M -d dump.sql dump-part-`, then `cat dump-part-* > dump.sql` (the numeric suffixes keep the order), and compare checksums.

> [!question]- 13. What does `unexpand -t 4` do differently from `unexpand -t 4 --first-only`?
> `-t` implies `-a`, converting every run of spaces to tabs, even inside lines. `--first-only` converts only the leading indentation.

> [!question]- 14. Why is `cut -d,` the wrong tool for real CSV, and what do you use?
> It splits on commas inside quoted fields too. Use a CSV-aware tool such as `mlr --csv cut -f name,amount file.csv`, csvkit or Python's `csv` module. For JSON, use `jq`.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Fields by delimiter | `cut -d: -f1,7 /etc/passwd` · `cut -d, -f1-3,5-` |
| All fields but one | `cut -d: --complement -f2` |
| Characters by position | `cut -c1-10` |
| Whitespace-separated fields | `awk '{print $2}'` |
| Change the output separator | `cut -d: -f1,3 --output-delimiter=$'\t'` |
| Case / delete / squeeze | `tr 'A-Z' 'a-z'` · `tr -d '\r'` · `tr -s ' '` |
| Random token | `LC_ALL=C tr -dc 'A-Za-z0-9' < /dev/urandom \| head -c 32` |
| Side by side / one line | `paste -d, a b` · `paste -sd, file` |
| Join on field 1 | `join -t: <(sort -t: -k1,1 a) <(sort -t: -k1,1 b)` |
| Unmatched lines | `join -v 1 <(sort a) <(sort b)` |
| Split / rejoin | `split -b 500M -d F part-` · `split -n l/8 -d F chunk-` · `cat part-* > F` |
| Tabs and spaces | `expand -t 2 F` · `unexpand -t 4 --first-only F` · `cat -A F` |
| CSV / JSON | `mlr --icsv --ojson cat F.csv` · `jq -r '.items[].name' F.json` |

---

## Connections
- **Parent:** [[05 - Text Processing]]
- **Sibling Sub-Nodes:** [[Standard Streams, Pipes & tee]], [[Line Filtering & Searching|Line Filtering & Searching (grep, head, tail, wc, nl)]], [[Sorting, Deduplication & awk Processing|Sorting, Deduplication & Awk Processing (sort, uniq, awk)]]
- **Related Spine Notes:** [[03 - Shell and Other Basics]], [[04 - Working with Files]], [[17 - Shell Programming]]
