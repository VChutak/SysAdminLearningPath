---
title: "Literals"
parent: "[[17 - Shell Programming]]"
status: sub-node
difficulty: medium
tags: [devops, linux, bash, scripting, shell, quoting, sysadmin]
category: Linux Roadmap
verified: 2026-12-17
---

# Literals

**Parent:** [[17 - Shell Programming]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> A **literal** is a value written directly in a script: text, a number, a path, a block of configuration. The shell is unusual because **almost everything is text**, and the shell *rewrites* your text (expanding `$VAR`, `*`, `~`, `$(...)`) before a command ever sees it. **Quoting** is how you control that rewriting. Most real-world shell bugs, such as a script that breaks on a file with a space, deletes the wrong thing, or writes a config file with empty values, are quoting bugs. Learn the four quoting forms, here-documents and how numbers work, and your scripts get dramatically safer. This note uses **Bash**, the default shell on RHEL and Ubuntu logins.

> [!abstract] What you will be able to do after this note
> - Choose between **single quotes, double quotes, `$'...'` and backslash** and predict what each does
> - Write numbers, strings, "booleans" and empty values correctly (and know the shell has no real types)
> - Do integer arithmetic with `$(( ))`, and use `bc`/`awk` for decimals
> - Generate multi-line files with **here-documents** and pass strings with **here-strings**
> - Tell **globs, brace expansion, tilde and command substitution** apart from plain text
> - Pick `printf` over `echo` for anything non-trivial
> - Avoid the portability trap between Ubuntu's `sh` (dash) and RHEL's `sh` (bash)

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | **Create simple shell scripts**, process script inputs, process output of commands within a script. Quoting underlies all of them |
> | **CompTIA Linux+ (XK0-006)** | **1.5** Shell operations; **4.2** Shell scripting. Topics: Basic shell scripting: shell script elements, shell parameter expansion, comparisons, search and replace |
> | **LPIC-1 (v5.0)** | **105.2** Customize or write simple scripts. Topics: Standard `sh` syntax, quoting, command substitution, correct shebang |
> | **LFCS** | Not a listed competency in the current curriculum; assumed background for its hands-on tasks |

> [!warning] Exam tip
> When a task says "write a script that prints/creates…", the checker runs your script and compares output. Quote variables (`"$var"`), use `printf` for exact output, put a correct shebang on line 1, `chmod +x`, and **run it** before you finish. Unquoted variables and `echo -e` are the two most common ways to lose points.

---

## 0. Set Up a Practice Area

```bash
mkdir -p ~/lab-shell && cd ~/lab-shell
echo "$BASH_VERSION"                        # 5.2 on RHEL 10 and Ubuntu 24.04, 5.1 on RHEL 9
ls -l /bin/sh                               # RHEL: -> bash   |   Ubuntu/Debian: -> dash   (matters, Section 9)
touch "my file.txt" report.log notes.log    # a name with a SPACE: the classic test case
name="Alice Smith"
```
Run each example in an interactive shell, then again inside a script file (`nano t.sh`, `bash t.sh`): a few things behave differently (history expansion with `!`, aliases).

---

## 1. How the Shell Reads a Line (Why Quoting Exists)

> [!model] Mental model: the shell rewrites your line before running it; quotes control the rewriting
> Before running anything, the shell rewrites the line: it expands `$variables`, `$(commands)`, `*` globs, `{a,b}` braces and `~`, and splits the result into words. Quoting is how you switch those steps off: **single quotes** switch off everything, **double quotes** keep `$` and `` ` `` but stop word splitting and globbing, and a backslash protects one character. Choose the quote by asking which rewrites you still want.

Before running a command, Bash processes the line in a fixed order. Quoting decides which steps happen.

```text
  type a line
      │
      ▼
 1. split into words/operators (spaces separate words; quotes group them)
 2. brace expansion            {a,b}  {1..5}
 3. tilde expansion            ~  ~alice
 4. parameter / variable       $var  ${var}
    arithmetic                 $((1+2))
    command substitution       $(date)
 5. word splitting             result split on spaces/tabs/newlines (IFS)   ← only for UNQUOTED results
 6. pathname expansion (glob)  *  ?  [a-z]                                  ← only for UNQUOTED results
 7. quote removal              the quotes themselves disappear
      │
      ▼
   run the command with the final list of arguments
```
Steps 5 and 6 are the source of most bugs: **an unquoted expansion gets split on whitespace and then globbed.**

```bash
name="Alice Smith"
touch $name            # creates TWO files: Alice  and  Smith
touch "$name"          # creates ONE file:  Alice Smith
rm $name               # dangerous: tries to delete files "Alice" and "Smith"
```

**Practice:**

- [ ] In `~/lab-shell`: `name="Alice Smith"`, then `touch $name` and `touch "$name"`; compare with `ls`; clean up

Try it: type a command line and follow it through every expansion step until the command receives its final arguments.

```explore expand
```

---

## 2. The Four Ways to Quote

| Form | Syntax | Variables / `$()` expand? | Backslash escapes? | Use it for |
| :--- | :--- | :--- | :--- | :--- |
| **Single quotes** | `'text'` | **No**, everything is literal | **No** (cannot contain `'`) | Fixed text, regexes, `awk`/`sed` programs, `grep` patterns |
| **Double quotes** | `"text $var $(cmd)"` | **Yes** | Only before `$` `` ` `` `"` `\` and newline | Text with variables: **the default for variables** |
| **Backslash** | `\$` `\"` `\ ` | n/a | Escapes **one** character | A single special character |
| **ANSI-C** | `$'a\tb\n'` | No | **Yes**: `\n \t \\ \' \xHH \uHHHH` | Real tabs/newlines in a literal |

```bash
name="Alice"
echo 'Hello $name'            # Hello $name           (nothing expanded)
echo "Hello $name"            # Hello Alice
echo "Cost: \$5"              # Cost: $5
echo "She said \"hi\""        # She said "hi"
echo 'It'\''s fine'           # It's fine   (close ', add an escaped ', reopen ')
echo "It's fine"              # It's fine   (easier: ' is harmless inside double quotes)
echo $'line1\nline2\tTabbed'  # real newline and tab
echo "${name}_backup"         # braces mark where the variable name ends
echo "$name_backup"           # EMPTY: Bash looks for a variable called name_backup
```
- **Quotes can be mixed and joined:** `echo "Today is "$(date +%A)` or `'$HOME is '"$HOME"`.
- **`$'...'` is Bash/ksh/zsh only.** It is not available in POSIX `sh` (dash).
- **Interactive-only trap:** in an interactive shell, `echo "Hello!"` can fail with `event not found` because of **history expansion** (`!`). Use single quotes, or `set +H`. History expansion is off in scripts.
- **Show what the shell sees:** `printf '[%s]\n' $name "$name"` prints each argument on its own line in brackets, which makes splitting visible.

### What to quote: the rule
> [!important] Quote every `$variable` and `$(command)` unless you deliberately *want* splitting and globbing.
> `"$var"`, `"$(cmd)"`, `"${arr[@]}"`, `"$@"`. The exceptions are rare: inside `[[ ... ]]` on the left side, in an assignment `x=$y`, and in `case $x in`, where no splitting happens. When in doubt, quote it. A tool such as **ShellCheck** will flag the misses (see [[Debugging]]).

**Practice:**

- [ ] Print the same sentence with single quotes, double quotes, `\$`, and `$'...'` (with a tab and a newline)

---

## 3. Strings, Empty Values, and "Booleans"

The shell has **no types**: every value is a string, and numbers are strings that arithmetic can read.

```bash
s="hello world"              # assignment: NO spaces around =
s2='a $literal string'
empty=""                     # set but empty
unset gone                   # not set at all (different from empty!)
echo "${#s}"                 # 11  (length)
echo "${s:0:5}"              # hello
path="/var/log"; echo "$path/messages"    # join by writing them together
cat <<< "${s^^}"             # HELLO WORLD   (Bash 4+; see [[Variables]])
```
| Question | How |
| :--- | :--- |
| Is a variable **empty**? | `[ -z "$v" ]` · non-empty: `[ -n "$v" ]` |
| Is it **set** (even if empty)? | `[[ -v v ]]` or `${v+x}` |
| Is this a **boolean**? | There is none. Use **exit status**: `0` = true/success, non-zero = false/failure |
| "True" and "false" | `true` and `false` are *commands* (exit 0 and 1): `if true; then …` |
| A flag variable | Use `flag=1` / `flag=0` and test `[ "$flag" -eq 1 ]`. **Never** `if $flag` with strings from users (it executes the string!) |
| Concatenate | `"$a$b"`, `"${a}_${b}"`, or `a+="more"` (append) |

```bash
# the string "false" is NOT false in a test:
v=false;  [ "$v" ] && echo "non-empty, so TRUE"      # prints!  (see [[Conditionals]])
```

---

## 4. Numbers and Arithmetic

Bash does **integer arithmetic only**. Use `$(( ))` or `(( ))`.

```bash
echo $(( 7 + 3 ))            # 10
echo $(( 7 / 2 ))            # 3     (integer division, truncated)
echo $(( 7 % 2 ))            # 1     (remainder)
echo $(( 2 ** 10 ))          # 1024
a=5; echo $(( a * 2 ))       # no $ needed inside (( ))
(( a++ ))                    # increment (command form, sets exit status!)
b=$(( a + 1 ))               # assign a result
echo $(( 0x1F ))             # 31   (hex)      echo $(( 2#101 ))   # 5   (binary, any base: base#number)
echo $(( 010 ))              # 8    ← a leading 0 means OCTAL
```
> [!failure] Leading zeros are octal
> `$(( 08 ))` is an **error** (`value too great for base`), and `010` is 8. This bites when you use `$(date +%H)` (`08`, `09`). Force decimal with `$(( 10#$hour ))`.

**Decimals** need another tool:
```bash
echo "scale=2; 10 / 3" | bc          # 3.33          (install bc if missing)
awk 'BEGIN { printf "%.2f\n", 10/3 }'  # 3.33         (always present)
printf '%.1f\n' 3.14159              # 3.1  (printf formats floats, but cannot calculate)
```
**Useful number tools:** `seq 1 5` (1…5), `shuf`, `$RANDOM` (0–32767), `numfmt --to=iec 1048576` (→ `1.0M`), `expr` (old style, avoid).

**Practice:**

- [ ] Do `$(( 7 / 2 ))`, `$(( 7 % 2 ))`, `$(( 2**10 ))`, `$(( 0x1F ))`; reproduce the `08` error and fix it with `10#08`
- [ ] Compute `10/3` to 2 decimals with `bc` and with `awk`

---

## 5. Here-Documents and Here-Strings (Multi-line Literals)

A **here-document** feeds a block of text to a command's standard input. It is how scripts create config files.

```bash
cat > app.conf <<EOF
# generated on $(date -I) by $USER
host=$HOSTNAME
path=/srv/app
EOF
```
The delimiter (`EOF` here, any word works) must be alone at the start of a line to end the block.

| Variant | Behavior |
| :--- | :--- |
| `<<EOF` | **Variables and `$(...)` expand** inside |
| **`<<'EOF'`** (quoted delimiter) | **Fully literal**: no expansion. Use for scripts, nginx configs, or anything containing `$` |
| **`<<-EOF`** | Strips leading **tab** characters (not spaces), so the block can be indented inside functions |
| `<<< "text"` | **Here-string**: one string as stdin: `grep -c a <<< "banana"`, `read a b <<< "x y"` |

```bash
cat > /tmp/nginx-snippet.conf <<'EOF'
location / {
    proxy_set_header Host $host;       # $host is nginx's, not the shell's
}
EOF

# write a root-owned file from a script (redirect runs as YOU, so use tee):
sudo tee /etc/motd >/dev/null <<'EOF'
Authorized use only.
EOF

# append instead of overwrite:
sudo tee -a /etc/hosts >/dev/null <<< "10.0.1.50 db01"
```
> [!warning] `sudo cat > /etc/file <<EOF` does not work
> The redirection `>` is performed by **your** shell *before* `sudo` runs. Use **`sudo tee`** (see [[Redirects]]).

---

> [!lab] Lab `quote-conf`: Write a file with exactly the right quoting
> Create `/etc/lab-literals/app.conf` with exactly five lines: `host=` and this machine's real hostname; `path_literal=$PATH` with the dollar sign kept; `greeting=It's "quoted"`; `columns=a`, a real tab, then `b`; and `total=` with the sum of `08` and `09` worked out by the shell.
>
> ```bash
> lab setup quote-conf
> lab shell
> lab check quote-conf
> ```
>
> - [ ] Lab `quote-conf` passed

**Practice:**

- [ ] Create `app.conf` with a here-doc that **expands** `$HOSTNAME`, then another with `<<'EOF'` that does **not**
- [ ] Write a root-owned file with `sudo tee` and a here-string, then append a line with `tee -a`

## 6. Things That Look Like Literals but Are Not

| Written | What happens | Example |
| :--- | :--- | :--- |
| `*  ?  [abc]` | **Glob**: expands to matching file names (not regex) | `ls *.log` → `notes.log report.log`. No match → the pattern stays as the literal text `*.log` (unless `shopt -s nullglob`) |
| `{a,b,c}`  `{1..5}` | **Brace expansion**: generates strings, no files needed | `mkdir -p proj/{src,docs,tests}` · `cp app.conf{,.bak}` (→ `app.conf app.conf.bak`). **Cannot use variables** in `{1..$n}`: use `seq` or a `for ((;;))` loop |
| `~` `~alice` | **Tilde**: home directory | `cd ~`. **Inside quotes it is literal**: `"~/x"` stays `~/x` |
| `$var` `${var}` | **Parameter expansion** | [[Variables]] |
| `$(cmd)` | **Command substitution**: replaced with the command's output (trailing newlines removed) | `today=$(date +%F)` · legacy backticks `` `cmd` `` do the same and nest badly |
| `$(( ))` | **Arithmetic** | Section 4 |
| `<(cmd)` | **Process substitution**: a temporary file name holding the output | `diff <(sort a) <(sort b)` |
| `#` | Starts a **comment** (only at the start of a word) | `echo a#b` prints `a#b` |
| `\` at end of line | **Line continuation** | Long commands, readable scripts |

```bash
files=$(ls)              # one string; filenames with spaces/newlines will be mangled
files=(*.log)            # an array: correct way to hold file names (see [[Variables]])
echo "$(date)"           # quote command substitution too
```

**Practice:**

- [ ] `mkdir -p proj/{src,docs,tests}`; `cp app.conf{,.bak}`; `echo {1..5}`; try `n=5; echo {1..$n}` and explain
- [ ] `ls *.nomatch` and `shopt -s nullglob; echo *.nomatch`

---

## 7. `echo` vs `printf`

| | `echo` | `printf` |
| :--- | :--- | :--- |
| Behavior | **Differs between shells and systems** (`-e`, `-n`, and backslashes are not portable; `echo -e` prints `-e` under dash/`sh`) | **Consistent** everywhere |
| Format control | None | `%s` string, `%d` integer, `%5.2f` float, `%-10s` padding, `%q` shell-safe quoting |
| Newline | Added automatically | **You** add `\n` |
| Rule | Fine for a plain message | **Use for anything with variables, escapes, or formatting** |

```bash
printf '%s\n' "$name"                       # safe even if $name is "-n" or contains backslashes
printf '%-10s %5d\n' "web01" 42             # aligned columns
printf 'Name: %s\tCount: %d\n' "$name" 3
printf '%q\n' "a b'c"                       # a\ b\'c   (re-usable as shell input)
printf '%s\n' "${arr[@]}"                   # one array element per line
printf '%(%F %T)T\n' -1                     # Bash 4.2+: current date/time without calling date
echo "error: failed" >&2                    # messages for humans go to stderr (see [[Redirects]])
```

**Practice:**

- [ ] `printf '[%s]\n' $name "$name"` and explain the difference
- [ ] Use `printf '%-10s %5d\n'` to print an aligned two-column table

---

## 8. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu / Debian |
| :--- | :--- | :--- |
| Login and interactive shell | **bash** | **bash** |
| **`/bin/sh` is…** | **bash** (in POSIX mode) | **dash**: faster but far less featureful |
| `$'...'`, `[[ ]]`, `${v^^}`, arrays, `<<<`, `<()` under `sh script.sh` | Mostly work (bash POSIX mode) | **Fail or misbehave** under dash |
| Bash version | RHEL 10: 5.2 · RHEL 9: 5.1 | Ubuntu 24.04: 5.2 · 22.04: 5.1 |
| Who uses `/bin/sh` | `cron`, `system()` calls, `sh -c`, git hooks, many Makefiles | same |
| Script that must run on both | Use `#!/bin/bash` (and say so), or write strict POSIX `sh` | Same: `#!/usr/bin/env bash` or POSIX |
| `echo -e` | works in bash | works in bash, **prints `-e` in dash** |
| ShellCheck | EPEL (`dnf install epel-release` then `ShellCheck`) | `apt install shellcheck` |

**Practice:**

- [ ] Compare `echo -e 'a\tb'` under `bash` and `dash` (`dash -c "echo -e 'a\tb'"`); then use `printf`
- [ ] Check `ls -l /bin/sh` on both RHEL and Ubuntu VMs; run a `[[ ]]` test with `sh -c` on each

---

## 9. What You Will Stumble Upon at Work (Real-World Traps)

1. **A script that works when you run `bash script.sh` but fails from `cron` or `sh script.sh` on Ubuntu**: bashisms under dash (`[[ ]]`, `==` in `[ ]`, `${v^^}`, `$'...'`). Fix with the right shebang (`#!/bin/bash`) and run it as `./script.sh`.
2. **Files with spaces, newlines, or leading dashes in names.** Quote everything; use `--` to end options (`rm -- "$file"`), and `find … -print0` with `xargs -0` for lists.
3. **`rm -rf $DIR/*` with `$DIR` empty becomes `rm -rf /*`.** Use `rm -rf -- "${DIR:?}"/*` (the `:?` aborts when empty, see [[Variables]]).
4. **A here-doc with `$` in it silently loses text** (`$host` expanded to empty). Use `<<'EOF'` whenever the content isn't meant for the shell.
5. **Indented here-doc terminator** isn't recognized: the closing `EOF` must be at the **start of the line** (or use `<<-` with **tabs**, which editors often convert to spaces).
6. **Windows line endings (`\r`)** inside a script or a here-doc show up as `^M` and break the shebang (`bad interpreter`) or values. Convert with `dos2unix` (see [[Vim]] Section 9).
7. **Trailing newline surprises.** `$(cmd)` strips trailing newlines, while `echo` adds one. A file written with `printf '%s' "$x"` has none.
8. **Secrets in literals.** A password written in a script is readable by anyone who can read the file, and appears in `ps` if passed as an argument, and in shell history. Read from a file with mode `600`, an environment variable the service manager sets, or a secrets tool (Vault, `systemd-creds`).
9. **`echo $PATH_TO_FILE` of a value that starts with `-`** is treated as an option. Use `printf '%s\n'`.
10. **JSON/YAML built with string concatenation** breaks on quotes in the data. Use `jq -n --arg k "$v" '{key:$k}'` (see Advanced).

---

## 10. Legacy vs. Modern Patterns You Will Encounter at Work

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| `` `command` `` backticks | `$(command)` | Nests cleanly, easier to read |
| `echo -e "a\tb"` | `printf 'a\tb\n'` or `$'a\tb'` | Portable and predictable |
| `expr 1 + 2`, `let` | `$(( 1 + 2 ))` | Built-in, faster, no external process |
| `[ $x = a ]` (unquoted) | `[[ $x == a ]]` or `[ "$x" = a ]` | No splitting problems |
| `echo "line" >> file` many times | One here-doc or `printf` block | One write, atomic-ish, readable |
| `cat file \| grep x` | `grep x file` | Fewer processes |
| `ls \| while read f` | `for f in *`, or `find -print0` | `ls` output is not safe to parse |
| `sed`-templating config files | `envsubst`, here-docs, **Ansible `template`/Jinja2** | Reviewable, repeatable |

---

## 11. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Spaces around `=`** in an assignment: `x = 5` runs a command named `x`. Write `x=5`.
> 2. **Unquoted variables** (`rm $file`, `cp $src $dst`, `[ $a = b ]`).
> 3. **Single quotes around a variable**, expecting it to expand (`echo '$HOME'`).
> 4. **Double quotes around a glob**, expecting it to expand (`ls "*.log"` looks for a file literally named `*.log`).
> 5. **`"~/file"`**: the tilde doesn't expand inside quotes. Use `"$HOME/file"`.
> 6. **`$name_backup`** instead of `${name}_backup`.
> 7. **`echo -e` and `echo -n`** in scripts that run under `sh`.
> 8. **`sudo cmd > /root/file`**: the redirect isn't run by sudo. Use `| sudo tee`.
> 9. **Leading-zero numbers** (`08`) in arithmetic.
> 10. **Expecting decimals** from `$(( 10 / 4 ))` (it gives `2`).
> 11. **Forgetting that a failed glob stays literal**, so `rm *.tmp` with no matches tries to remove a file named `*.tmp` (and errors).
> 12. **Using `eval` to "fix" quoting.** It only makes it more dangerous.

**Practice:**

- [ ] Show why `echo "$name_backup"` is empty and fix it with `${name}_backup`

---

## 12. Self-Check Questions

> [!question]- 1. What is the difference between `'$HOME'` and `"$HOME"`?
> Single quotes keep the text literally (`$HOME`); double quotes allow expansion (`/home/alice`).

> [!question]- 2. What does `touch $name` do when `name="Alice Smith"`, and how do you fix it?
> It creates two files (`Alice` and `Smith`) because the unquoted value is word-split. Quote it: `touch "$name"`.

> [!question]- 3. How do you put a literal `'` inside a single-quoted string?
> Close, escape, and reopen: `'It'\''s'`, or use double quotes: `"It's"`.

> [!question]- 4. What does `$'a\tb'` do and where does it work?
> It gives a real tab between `a` and `b`. Bash, ksh, and zsh only, not dash/POSIX `sh`.

> [!question]- 5. What does `echo $(( 7 / 2 ))` print, and how do you get 3.5?
> `3` (integer division). Use `bc` or `awk`: `awk 'BEGIN{print 7/2}'`.

> [!question]- 6. Why does `$(( 08 + 1 ))` fail?
> A leading zero means octal, and 8 is not a valid octal digit. Use `$(( 10#08 + 1 ))`.

> [!question]- 7. What's the difference between `<<EOF` and `<<'EOF'`?
> Unquoted: variables and `$(...)` expand. Quoted: everything is literal.

> [!question]- 8. Why doesn't `sudo cat > /etc/motd <<EOF` work, and what does?
> The `>` is done by your own shell, which has no permission. Use `sudo tee /etc/motd >/dev/null <<'EOF'`.

> [!question]- 9. Why is `printf` preferred over `echo` in scripts?
> `echo` options and escapes vary between shells; `printf` is consistent and offers formatting.

> [!question]- 10. What does `ls *.log` do if no file matches?
> The pattern stays literal, so `ls` reports `cannot access '*.log'`. `shopt -s nullglob` makes it expand to nothing.

> [!question]- 11. What is `/bin/sh` on RHEL vs Ubuntu, and why does it matter?
> bash on RHEL, dash on Ubuntu. Bash-only syntax in a script run by `sh` (or by cron) fails on Ubuntu.

> [!question]- 12. How do you safely print a variable that might start with `-`?
> `printf '%s\n' "$var"`.

---

## 13. Advanced (Read After You're Comfortable With Sections 1–13)

> [!info] This section is optional for now
> Escaping for other shells, templating, safe data handling, and quoting inside remote commands.

### A1. `printf %q`, `${var@Q}`, and passing values through layers
Every extra layer (`ssh`, `sudo bash -c`, `su -c`, `watch`) re-parses the string, which means **the shell sees your quoted text twice**.
```bash
cmd="ls -l $(printf '%q' "$dir")"          # escape a value for re-use as shell input
printf -v quoted '%q' "$value"             # store the escaped form in a variable
echo "${value@Q}"                          # Bash 4.4+: quoted form of the value
ssh host "ls -l $(printf '%q' "$dir")"     # the remote shell parses it again, so escape it
ssh host 'bash -s' -- "$arg" <<'EOF'       # better: send a quoted script, pass data as arguments
printf '%s\n' "$1"
EOF
sudo bash -c 'echo "$1"' _ "$value"        # data as arguments, not spliced into the code
```

### A2. Templating
```bash
export NAME=web01 PORT=8080
envsubst '${NAME} ${PORT}' < app.conf.tpl > app.conf    # replaces ONLY the listed variables (gettext package)
```
For anything real, use a templating tool (**Jinja2 in Ansible**, `gomplate`, Helm).

### A3. Building JSON and YAML safely
```bash
jq -n --arg host "$HOSTNAME" --argjson port 8080 '{host:$host, port:$port}'
curl -s https://api.example.com/x | jq -r '.items[].name'      # parse, don't grep
```
`yq` does the same for YAML. Do not glue JSON together with string concatenation.

### A4. Locale, encoding, and bytes
- `LC_ALL=C` makes `sort`, `grep`, and glob ranges (`[a-z]`) behave **bytewise and predictably**; set it in scripts that parse output, and note that the **system locale changes sort order**.
- `$'\xff'` produces raw bytes; NUL bytes cannot live in shell variables (use `-print0`, `read -d ''`, and `mapfile -d ''`).
- Unicode escapes: `$'é'` needs a UTF-8 locale.

### A5. `eval`, and why to avoid it
`eval` re-parses a string as code, so **any user-supplied value becomes executable**. Alternatives: arrays for argument lists (`cmd "${args[@]}"`), `declare -n` namerefs, `printf -v`, and `case` statements. If you must, build the string with `printf %q`.

### A6. `shopt` options that change how literals and globs behave
| Option | Effect |
| :--- | :--- |
| `nullglob` | A pattern with no match expands to **nothing** (safe in loops) |
| `failglob` | A pattern with no match is an **error** |
| `dotglob` | `*` also matches hidden files |
| `globstar` | `**` matches recursively (Bash 4+) |
| `extglob` | `!(*.log)`, `+(a\|b)`, `@(x\|y)` patterns |
| `nocaseglob` / `nocasematch` | Case-insensitive globbing / `case` and `[[ ]]` matching |

**Practice:**

- [ ] Print `It's "quoted"` correctly in one command

---

## Quick Cheat Sheet

| Goal | Syntax |
| :--- | :--- |
| Literal text | `'text'` |
| Text with variables | `"text $var $(cmd)"` |
| Escape one character | `\$` `\"` `\\` |
| Real tab / newline | `$'a\tb\n'` |
| `'` inside `'…'` | `'It'\''s'` |
| Safe variable | `"$var"` · `"${var}_x"` · `"$@"` · `"${arr[@]}"` |
| Integer math | `$(( a + b ))` · `(( a++ ))` · `$(( 10#$h ))` |
| Decimals | `bc` · `awk` |
| Multi-line (expanding / literal) | `<<EOF` / `<<'EOF'` (`<<-` strips tabs) |
| String as stdin | `<<< "text"` |
| Write root file | `sudo tee [-a] file >/dev/null <<'EOF'` |
| Generate names | `{a,b}` · `{1..5}` · `file{,.bak}` |
| Command output | `$(cmd)` |
| Print reliably | `printf '%s\n' "$x"` |
| Empty / set tests | `[ -z "$v" ]` · `[ -n "$v" ]` · `[[ -v v ]]` |
| Check what the shell sees | `printf '[%s]\n' $var` · `set -x` |
| Which `sh`? | `ls -l /bin/sh` |

---

## Connections
- **Parent:** [[17 - Shell Programming]]
- **Sibling Sub-Nodes:** [[Variables]], [[Loops]], [[Conditionals]], [[Debugging]]
- **Related Spine Notes:** [[03 - Shell and Other Basics]], [[Redirects]], [[Environment Variables]], [[Command Help]]
