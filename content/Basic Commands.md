---
title: "Basic Commands"
parent: "[[01 - Navigation Basics]]"
status: sub-node
difficulty: easy
tags: [devops, linux, cli, navigation, posix, sysadmin, bash, coreutils]
category: Linux Roadmap
verified: 2026-12-17
---

# Basic Commands

**Parent:** [[01 - Navigation Basics]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> Command-line fluency is not about memorizing hundreds of obscure flags—it is about understanding **how the shell parses arguments**, **how paths resolve**, **how symlink boundaries behave**, and **how to inspect system state non-destructively** before making changes on live production servers.
>
> The layer underneath that is **provenance**: before you type a command that changes anything, you should be able to answer, without guessing, *which binary will actually run*, *which directory you are really in*, *which host you are on*, and *whose privileges you are using*. Every "how did this happen" incident begins with someone who was confident about one of those four and wrong about it. The commands in this note exist mostly to make those four answers cheap to obtain.

---

## 1. Shell Invocation, Prompt Context & Path Resolution

> [!model] Mental model: the shell is a loop that reads, expands, finds and runs
> Every line you type goes through the same steps. The shell reads it, **expands** it (variables, `~`, `*` globs, quotes removed), splits it into words, **finds** what the first word means, **runs** it, and stores the result in `$?`. Most surprises at the prompt come from the expansion step: by the time `ls` runs, `*.log` has already been replaced by a list of names.

```flow
title: What happens to one command line
you type: ls -l ~/*.log |
-> 1. expand
ls -l /home/alice/a.log /home/alice/b.log | variables, ~ and globs replaced
-> 2. find the command
/usr/bin/ls | alias, function, builtin, then PATH
-> 3. run it
output on screen | exit status saved in $?
```

Before executing any command on a production host, always verify three pieces of context: **Who am I?**, **Where am I?**, and **Which host am I on?**

```bash
# 1. Verify current effective user, UID, GID, and supplementary groups
id
# Output: uid=1001(deploy) gid=1001(deploy) groups=1001(deploy),27(sudo),999(docker)

# 2. Verify hostname, kernel release, and architecture
uname -nrm
# Output: prod-web-01 6.8.0-48-generic x86_64

# 3. Print Working Directory: Logical (-L, default) vs. Physical (-P)
pwd -L    # Shows path including symlinks (e.g., /var/www/current)
pwd -P    # Resolves all symlinks to the true canonical path (e.g., /var/www/releases/2026-11-19-a4f1c)
```

> [!warning] The Symlink Trap in `pwd` and `cd`
> Modern zero-downtime deployment tools (Capistrano, Deployer, Ansible `community.general.deploy_helper`) point `/var/www/current` via a symbolic link to a timestamped release folder. If you `cd /var/www/current` and run `pwd`, logical `pwd` reports `/var/www/current`. Always run **`pwd -P`** or **`readlink -f .`** before editing files or running cleanup scripts so you know *which exact release directory* you are modifying.

### The Fourth Question: Whose Privileges, and Through Whom?
"Who am I" has three different answers depending on what you are asking, and conflating them is a classic source of "it worked when I tested it."

```bash
whoami            # Effective username (after sudo/su)
id -un            # Same as whoami, but from the id command
logname           # The user who originally logged in (survives sudo; empty in cron/systemd)
echo "$SUDO_USER" # The invoking user when running under sudo (empty otherwise)
echo "$SUDO_UID"  # Their numeric UID — what you want for chown after a sudo-created file
```

The practical rule: **`whoami` tells you who you *are*; `$SUDO_USER` tells you who *invoked* you.** A file created by `sudo vim /etc/foo` is owned by `root`, not by you—`$SUDO_UID`/`$SUDO_GID` are how you hand it back. In a script run from cron or a systemd unit, `logname` is empty and `$SUDO_USER` is unset; any code that assumes a human is present will misbehave there.

→ [[tracking original vs. current user]]

### Host Identity: Beyond `uname`
`uname -nrm` is the portable check. Two richer ones are worth knowing because they answer questions `uname` cannot:

```bash
hostnamectl status        # Static/transient hostname, OS, kernel, virtualization, machine ID, chassis
cat /etc/machine-id       # Stable per-installation identifier — differs from the cloud instance ID
cat /sys/class/dmi/id/product_uuid  # Hardware/instance UUID (root-only on some systems)
```

`/etc/machine-id` is the right key for "is this the same installation as before" (it survives reboots, hostname changes, and cloning is detectable because a cloned VM may carry the *original's* machine-id—a real and reportable misconfiguration in fleet management). The DMI product UUID is the right key for "is this the same hardware or cloud instance."

→ [[machine-id vs cloud instance id]]

### Session Provenance: Where Did This Shell Come From?
When you inherit a session from someone else—a shared `tmux`, a `su` from a colleague, an SSH connection multiplexed through a bastion—the environment variables record the trail:

```bash
echo "$SSH_CONNECTION"   # "<client-ip> <client-port> <server-ip> <server-port>" — set by sshd
echo "$SSH_CLIENT"       # "<client-ip> <client-port> <server-port>"
echo "$SSH_TTY"          # The pty sshd allocated, e.g. /dev/pts/3
echo "$TERM"             # Terminal type — matters when output looks garbled
echo "$0"                # The shell binary as invoked
ps -o pid,ppid,comm -p $$  # This shell's PID and its parent
```

`$SSH_CONNECTION` is the fastest answer to "which address am I coming from" when debugging `AllowUsers`/`Match Address` rules, and it is what makes `auth.log` correlation possible without leaving the shell. `$TERM` being `dumb` or unset is why interactive tools (`top`, `vim`, `less`) sometimes refuse to start—the shell is fine, the terminal description is not.

### Environment vs. Shell Variables
A variable is either *shell-local* or *exported* into the environment of child processes—and the difference is what makes `PATH` edits "not take effect."

```bash
FOO=bar            # shell-local: not visible to any child process
export FOO         # now exported: children inherit it
export BAZ=qux     # declare and export in one step

env | grep -E '^(PATH|HOME|SHELL)='   # the exported environment
set | head                            # all shell variables and functions
```

`PATH` is the one that bites most often: `export PATH=/opt/bin:$PATH` in an interactive shell affects that shell and its children, but not your next SSH login, and not systemd services (which get their own environment from the unit file). Persisting a `PATH` change means `~/.bashrc` or `~/.profile` for your user, `/etc/profile.d/*.sh` for all logins, and `Environment=`/`EnvironmentFile=` in a systemd unit for services.

![](https://www.youtube.com/watch?v=h36Xc38SDHg)

**Practice:**

- [ ] Compare `whoami`, `id -un`, `logname`, and `echo "$SUDO_USER"` in a normal shell, under `sudo -i`, and under `sudo -u nobody`; explain which answer each gives
- [ ] Run `hostnamectl status` and `cat /etc/machine-id`; explain why the machine-id, not the hostname, is the stable identifier
- [ ] Run `echo "$SSH_CONNECTION"` in an SSH session and in a local console; explain why it is empty in one of them

---

## 2. Directory Traversal (`cd`, `pushd`, `popd`)

| Command | Behavior | Production Use Case |
| :--- | :--- | :--- |
| **`cd /var/log/nginx`** | Absolute path navigation from root `/` | Jumping directly to known system directories |
| **`cd ../conf.d`** | Relative path navigation from current directory | Moving between sibling directories inside an app tree |
| **`cd ~` or `cd`** | Returns to `$HOME` (`/home/deploy` or `/root`) | Returning to user home directory |
| **`cd -`** | Swaps `$PWD` and `$OLDPWD` (previous directory) | Toggling rapidly between `/etc/nginx/sites-available` and `/var/log/nginx` during debugging |
| **`pushd /etc/systemd/system`** | Pushes current dir onto a directory stack and changes to target | Multi-hop navigation across 3+ directories without losing your place |
| **`popd` / `dirs -v`** | Pops the top directory off the stack (`dirs -v` lists numbered stack) | Returning cleanly back through nested diagnostic paths |

### `cd -` Is a Variable, Not Just a Keystroke
`cd -` does not remember "the last place" internally—it swaps `$PWD` and `$OLDPWD`, and it **prints the new directory** so you can see where you landed. That makes it scriptable:

```bash
cd /var/log/nginx
cd /etc/nginx/conf.d
cd -                 # prints /var/log/nginx and goes there
cd -                 # prints /etc/nginx/conf.d and goes back
echo "$OLDPWD"       # always the previous directory
```

Because `$OLDPWD` is an ordinary environment variable, `cd "$OLDPWD"` and `cp file "$OLDPWD"/` work the same way.

### `pushd`/`popd` for Nested Investigations
During a multi-step diagnosis you often descend into three unrelated trees (`/etc/nginx`, `/var/log/nginx`, `/var/lib/nginx`) and then have to get back. The directory stack solves that:

```bash
pushd /etc/nginx            # stack: /etc/nginx <home>
pushd /var/log/nginx        # stack: /var/log/nginx /etc/nginx <home>
pushd /var/lib/nginx        # stack: /var/lib/nginx /var/log/nginx /etc/nginx <home>

dirs -v                     # numbered listing; 0 is current
#  0  /var/lib/nginx
#  1  /var/log/nginx
#  2  /etc/nginx
#  3  /home/deploy

popd                        # back to /var/log/nginx
popd                        # back to /etc/nginx
dirs -c                     # clear the stack when done
```

`pushd +1` and `popd +1` rotate to and remove the *n*-th entry by index, which is how you jump straight back to a specific place without popping everything above it.

### The Three `cd` Traps
1. **`CDPATH`.** If `CDPATH` is set (some legacy scripts and older `.bashrc` files export it), `cd logs` may silently land in `/opt/app/logs` rather than `./logs`, because the shell searches `CDPATH` entries before the relative path. If `cd` behaves "magically," check `echo "$CDPATH"` before concluding the filesystem is haunted.
2. **Leading `-` in a directory name.** A directory literally named `-rf` (or any name starting with `-`) is interpreted as an option. `cd -- -rf` is the fix; `cd -rf` will fail or do something surprising.
3. **Spaces and globbing.** `cd My Documents` is `cd My` with an extra argument—almost always an error. `cd "My Documents"` or `cd My\ Documents` is correct. An unquoted glob (`cd */nginx`) expands in the shell *before* `cd` runs, which is occasionally useful and frequently the cause of "it went to the wrong directory."

---

> [!lab] Lab `basic-commands-find`: Find a file deep in a tree
> Somewhere under `/srv/maze` is a file named `treasure`; dozens of decoy folders hold `notes.txt` files. Find it without opening folders one by one, and put its content into `/root/answers/treasure.txt`. Leave the maze as it is.
>
> ```bash
> lab setup basic-commands-find
> lab shell
> lab check basic-commands-find
> ```
>
> - [ ] Lab `basic-commands-find` passed

**Practice:**

- [ ] Practice `pushd`, `dirs -v`, and `popd` across three different directories (`/etc`, `/var/log`, `/tmp`)

## 3. Listing & Inspecting Directory Contents (`ls`, `stat`, `file`, `tree`)

### Mastering `ls` (GNU Coreutils)
Avoid running bare `ls` on production systems—it hides dotfiles, obscures symlinks, and omits permissions/ownership:

```bash
# Standard sysadmin inspection flags:
ls -lahtr
# -l : Long format (type, permissions, hard-link count, owner, group, size, mtime, name)
# -a : Include hidden dotfiles (.env, .gitignore, .ssh) — use -A to omit '.' and '..'
# -h : Human-readable sizes (KiB, MiB, GiB)
# -t : Sort by modification time (newest first)
# -r : Reverse sort order (puts newest files right above your prompt at the bottom!)

# Inspect a directory's OWN permissions/ownership rather than its contents (-d)
ls -ld /var/log/nginx /etc/ssh

# Append file-type indicators (/ dir, @ symlink, * executable, = socket, | FIFO)
ls -lAF
```

### Reading the Long Format Column by Column
The `-l` output is dense and every field matters during an incident:

```
-rw-r-----  1 deploy www-data 8192 Nov 19 14:02 access.log
 │└┬┘└┬┘└┬┘  │   │       │      │       │        └─ name
 │ │  │  │   │   │       │      │       └─ mtime (content last modified)
 │ │  │  │   │   │       │      └─ size in bytes (-h for human)
 │ │  │  │   │   │       └─ group owner
 │ │  │  │   │   └─ user owner
 │ │  │  │   └─ hard link count (directories: 2 + number of subdirectories)
 │ │  │  └─ other permissions
 │ │  └─ group permissions
 │ └─ user permissions
 └─ file type (- regular, d dir, l symlink, s socket, p FIFO, c/b device, D door)
```

Two entries that surprise people:
- **A directory's link count is `2 + number of immediate subdirectories`.** `.` and `..` account for the base of 2; each subdirectory adds one via its own `..`. A directory whose link count drops unexpectedly has had a subdirectory removed—and this is one of the cheapest ways to notice changes in a tree you thought was static.
- **Size on a directory is its own metadata size** (typically 4096 bytes on ext4), not the size of its contents. `du -sh` is the tool for contents; `ls -ld` is the tool for the directory entry itself.

### `ls` Can Hang Your SSH Session
This is worth its own subsection because it is a real production failure:

`ls -l` must **sort all filenames in memory** and **call `stat()` on every entry** to fill in size, mtime, and permissions. On a directory with 500,000 files—a mail spool, a session directory, a `/tmp` that has never been cleaned, a `node_modules` tree—that is a million-plus syscalls before the first line prints. The SSH session appears frozen.

```bash
# Stream entries unsorted, without stat() — returns immediately:
ls -f /var/spool/mail

# The safe enumeration tools for huge directories:
find /var/spool/mail -maxdepth 1 -type f | head
find /var/spool/mail -maxdepth 1 -type f -printf '%f\n' | wc -l
```

`-f` means "do not sort, do not imply `-a`, do not `stat`"—which is why it is fast, and why its output is effectively the raw directory order from the filesystem.

→ [[what is a spool directories]]

### `stat`, `file`, `readlink`, `tree`
- **`stat <path>`:** Displays exact Inode number, octal permissions (`0640`), UID/GID, and nanosecond **Access (`atime`)**, **Modify (`mtime` — content changed)**, and **Change (`ctime` — metadata/permissions changed)** timestamps.
- **`file <path>`:** Inspects magic bytes—not file extensions—to identify true file types (e.g., detecting if `backup.tar.gz` is actually an HTML `404` error page downloaded by `curl`!).
- **`tree -L 2 -pugsh`:** Displays a visual tree up to 2 levels deep with permissions (`-p`), user (`-u`), group (`-g`), and human sizes (`-h`).

→ [[what are magic bytes]]

```bash
# Machine-readable single-line stat output for scripts:
stat --printf='%n\t%i\t%a\t%U:%G\t%s\t%y\n' /etc/hosts

# MIME type rather than human description:
file -i /usr/bin/ssh          # application/x-pie-executable; charset=binary

# What does this symlink actually point to?
readlink /etc/alternatives/awk            # relative target, one hop
readlink -f /etc/alternatives/awk         # fully resolved absolute path
realpath --relative-to=/etc /etc/alternatives/awk
```

### The Three Timestamps, and Why `atime` Is Unreliable
- **`mtime`** — the file's *content* last changed. This is what `ls -l` shows and what most people mean by "when was this modified."
- **`ctime`** — the *inode* last changed: permissions, ownership, link count, **or content**. You cannot set `ctime` directly; only the kernel moves it, and only as a side effect of a metadata change. `touch -d` can forge `mtime` and `atime` but **not** `ctime`, which is why `ctime` is the more trustworthy field in a forensics context.
- **`atime`** — the file was last *read*. On nearly every modern Linux system this is mounted with **`relatime`** (the kernel default since 2.6.30), which updates `atime` only if the previous `atime` is older than `mtime`, or older than 24 hours. The performance cost of strict `atime` updates on every read was too high, so the kernel stopped doing it faithfully.

The practical consequence: **do not use `atime` to answer "was this file opened."** On a `relatime` mount, a file read five minutes ago may still show yesterday's `atime`. If you genuinely need read-tracking, that is `auditd`'s job (`-w /path -p r`), not the filesystem's.

Check the mount options before trusting any timestamp:

```bash
findmnt -no OPTIONS /            # look for relatime, noatime, strictatime
```

### `file` Is Not Optional on Downloaded Artifacts
Any file that arrived over the network—`curl` output, a vendor tarball, an attachment—should be `file`-checked before it is executed, extracted, or trusted. A surprising fraction of "corrupt archive" reports are actually a 404 HTML page, an SSO login redirect, or a truncated download with the original filename preserved. `file` reads magic bytes and tells you the truth:

```bash
file vendor-installer.tar.gz
# vendor-installer.tar.gz: HTML document, ASCII text   ← it's a 404 page, not a tarball
```

---

> [!lab] Lab `basic-commands-inspect`: Hidden names, links and real types
> In `/srv/inspect`, write four lines to `/root/answers/inspect.txt`: (1) the name of the hidden file, (2) the full path the link `current` points to, (3) what `report.txt` really is, as one word from `file`, (4) the year `notes.md` was last modified.
>
> ```bash
> lab setup basic-commands-inspect
> lab shell
> lab check basic-commands-inspect
> ```
>
> - [ ] Lab `basic-commands-inspect` passed

**Practice:**

- [ ] Use `stat --printf='%n %i %a %U:%G %s %y\n'` on three files and read each field; identify which timestamp is `mtime` and which is `ctime`
- [ ] Demonstrate the `relatime` behavior: `cat` a file, run `stat` on it immediately, and show that `atime` did not change

## 4. Command Discovery & Shell Precedence (`type`, `which`, `command`)

When debugging why a command behaves unexpectedly (e.g., `rm` prompting interactively or `python` pointing to an unexpected virtualenv), check **shell execution order**:
1. **Shell Aliases** (`alias ll='ls -alF'`)
2. **Shell Functions**
3. **Shell Builtins** (`cd`, `echo`, `pwd`, `test`, `[`)
4. **External Binaries in `$PATH`** (`/usr/local/bin`, `/usr/bin`, `/bin`)

```bash
# Always prefer 'type -a' over 'which' (which only searches $PATH and misses aliases/builtins!)
type -a ls python3 echo
# Output example:
# ls is aliased to `ls --color=auto'
# ls is /usr/bin/ls

# Bypass any alias or function to execute the raw binary directly:
\ls -la
command ls -la
```

### The Precedence Order, Precisely
The list above is the right shape but has one refinement worth knowing: **the `PATH` hash sits between builtins and the `PATH` search.** The shell caches the full path of every external command it has run (the "hash table") so it does not re-walk `PATH` on every invocation. When you install a new binary into a directory already on `PATH`, the shell may still run the *old* one from its cache:

```bash
type -a terraform     # resolves to the cached path
hash -r               # clear the hash table
type -a terraform     # now resolves to the new binary
```

`hash -r` after `pip install --user`, `go install`, or dropping a binary into `/usr/local/bin` is the fix for "the version didn't change." Some shells (`zsh`) rehash automatically on `PATH` change; `bash` does not.

The complete resolution order for a bare command name in Bash:

1. **Alias** — expanded textually *before* parsing; not a process, cannot take options the alias does not pass through.
2. **Function** — a shell construct; runs in the current shell, so it can modify your variables and `cd`.
3. **Builtin** — compiled into the shell (`cd`, `echo`, `read`, `test`, `printf`, `pwd`, `type`, `command`, `export`, `set`…).
4. **Hash table entry** — a previously resolved external path.
5. **`PATH` search** — left to right through `$PATH`.

If nothing resolves, you get `command not found` (exit status **127**).

### The Discovery Tools, Compared
| Tool | Searches | Output | Use it for |
| :--- | :--- | :--- | :--- |
| `type -a <cmd>` | alias, function, builtin, PATH, hash | One line per match, in precedence order | Interactive debugging: "all the things this name could mean" |
| `type -p <cmd>` | PATH only, suppressing non-binaries | Path or nothing | "Is there a binary by this name, ignoring aliases" |
| `command -v <cmd>` | alias, function, builtin, PATH | Path, or the keyword (`alias`, `builtin`) | **Scripts** — POSIX-specified, no external process |
| `command -V <cmd>` | same as `-v` | Verbose description | Human-readable, script-safe |
| `which <cmd>` | PATH only, **no aliases/functions/builtins** | Path, but see the caveat | Only when you specifically want the PATH binary |
| `hash` / `hash -r` | current shell's cache | Cached path list | After installing or replacing a binary |

`which` deserves its bad reputation: it is an **external binary**, not a shell builtin, so it cannot see aliases, functions, or builtins—and on minimal images (`debian:slim`, `alpine`, distroless) it is simply **not installed**. A script that begins `if which foo; then` fails on those images with `which: not found`. `command -v foo` is built into every POSIX shell and always works.

### Bypassing Aliases, Functions, and Builtins
Three different mechanisms, for three different problems:

```bash
\ls -la              # a backslash suppresses alias expansion for that word (alias only)
command ls -la       # runs the builtin 'command', which ignores aliases and functions
builtin cd /tmp      # forces the shell builtin, ignoring a function named 'cd'
/bin/ls -la          # absolute path: skips aliases, functions, and PATH entirely
env ls -la           # runs 'ls' from PATH as a child process (bypasses functions/builtins)
```

The distinction matters in scripts: `\ls` does **not** bypass a function, only an alias. `command ls` bypasses both. If you are writing a script that must behave identically for every user who runs it, use `command` or the absolute path—never rely on the absence of an alias.

### Functions and `unset -f`
A function shadows a builtin or binary for the rest of the shell's life. When a colleague's `.bashrc` defines a `cd` that logs your directory changes, or a `grep` that adds `--color`, `type -a` shows both:

```bash
type -a grep
# grep is a function
# grep is /usr/bin/grep

unset -f grep       # remove the function for this shell
declare -F | grep . # list all defined functions in the current shell
```

`env -i bash --noprofile --norc` is the nuclear option: a clean shell with no aliases, functions, or inherited environment—useful for reproducing a user-reported problem that turns out to be their dotfiles.

---

> [!lab] Lab `basic-commands-which`: An impostor command
> After setup, `uptime` claims the machine has been up for 999 days. Find out which file actually runs, write its full path to `/root/answers/impostor.txt`, then remove it so `uptime` runs the real one again.
>
> ```bash
> lab setup basic-commands-which
> lab shell
> lab check basic-commands-which
> ```
>
> - [ ] Lab `basic-commands-which` passed

**Practice:**

- [ ] Use `type -a` and `\ls` to inspect and bypass shell aliases on your system
- [ ] Install or create a dummy binary in a directory already in `$PATH`, run `type -a <name>`, then `hash -r`, then `type -a <name>` again, and explain the difference

## 5. Exit Status, Pipelines & Argument Parsing

Every command returns an integer to its parent. `0` means success; anything else means failure, with a small set of conventional meanings worth memorizing (`1` general error, `2` misuse of shell builtin, `126` found but not executable, `127` command not found, `128+n` killed by signal *n*).

```bash
ls /nonexistent
echo "$?"           # 2 — ls's own error code for an inaccessible path

some_command; echo "$?"       # run, then inspect the status
some_command && next          # 'next' runs only if some_command succeeded
some_command || fallback      # 'fallback' runs only if some_command failed
! some_command                # invert the status (0 if some_command failed)
```

### Pipelines: Only the Last Command's Status Survives (Unless You Ask)
By default, `$?` after a pipeline reports the status of the **last** command. A pipeline where the *first* command fails can therefore look successful:

```bash
false | true
echo "$?"            # 0 — because 'true' is the last command

set -o pipefail      # make the pipeline report the rightmost *failing* status
false | true
echo "$?"            # 1 — because 'false' failed

echo "${PIPESTATUS[@]}"   # per-command statuses of the last pipeline: "1 0"
```

`PIPESTATUS` is Bash-specific and is reset by *any* subsequent command—capture it immediately. In scripts, `set -o pipefail` (usually alongside `set -euo pipefail`) is the difference between a backup script that silently produces truncated archives and one that fails loudly.

### Argument Parsing: The Rules the Shell Enforces Before Your Command Runs
A command never sees its raw command line. The shell expands the line *first*, then hands the resulting argument vector to the program:

1. **Alias expansion** (if enabled).
2. **Tilde expansion** (`~` → `$HOME`, `~user` → that user's home).
3. **Parameter expansion** (`$VAR`, `${VAR:-default}`).
4. **Command substitution** (`$(...)` — the modern form; backticks nest badly and are best avoided).
5. **Arithmetic expansion** (`$(( 2 + 2 ))`).
6. **Word splitting** — unquoted `$VAR` is split on `IFS` (space, tab, newline by default).
7. **Glob expansion** — `*`, `?`, `[...]` are expanded against the filesystem.
8. **Quote removal** — the quotes themselves disappear.

Three consequences that show up in production constantly:

```bash
# 1. Always double-quote variables; unquoted expansion is word-split and globbed.
file="my report.txt"
rm $file          # deletes 'my' AND 'report.txt' — two arguments!
rm "$file"        # deletes the one file with a space in its name

# 2. Glob expansion happens in the SHELL, before the command runs.
rm /var/spool/mail/*        # with 500k files: "Argument list too long" (E2BIG)
find /var/spool/mail -type f -delete          # the correct tool for huge directory contents

# 3. '--' ends option parsing; use it for any filename that might start with '-'.
rm -- -weird-filename
```

A fourth, subtler one: **GNU `getopt` permutes arguments**, so `ls /tmp -l` works and `-l` is treated as an option even after a path. Under `POSIXLY_CORRECT=1` it would be treated as a filename. If a command suddenly treats a flag as a path (or vice versa), the environment—not the binary—is usually the difference.

### `echo` vs. `printf`
`echo` is a shell builtin whose behavior for backslashes and leading `-n` differs between `bash`, `dash` (`/bin/sh` on Debian/Ubuntu), `zsh`, and the external `/bin/echo`. A script with `#!/bin/sh` that does `echo -e "a\tb"` may print a literal `-e` on one host and a tab on another:

```bash
echo -e "a\tb"        # bash builtin: tab.   dash builtin: "-e a<TAB>b" or literal
printf 'a\tb\n'       # identical everywhere — POSIX, builtin, no ambiguity
printf '%s\n' "$var"  # the only safe way to print an arbitrary string
```

For anything written to a file, parsed by another tool, or shipped in a script that will run under `/bin/sh`, **use `printf`**.

---

> [!lab] Lab `basic-commands-exit`: A script that answers yes or no
> Write `/root/answers/user-exists.sh`: given a user name, it prints nothing and exits 0 if the user exists, 1 if not, and 2 when called without exactly one argument. Make it executable.
>
> ```bash
> lab shell
> lab check basic-commands-exit
> ```
>
> - [ ] Lab `basic-commands-exit` passed

**Practice:**

- [ ] Show `false | true; echo $?` returning `0`, then repeat with `set -o pipefail` and `echo "${PIPESTATUS[@]}"`
- [ ] Reproduce `Argument list too long` in a scratch directory with ~200k empty files, then fix it with `find -delete`
- [ ] Create a file named `-rf` in a scratch directory and delete it with `rm -- -rf`; explain why `rm -rf` is wrong there
- [ ] Compare `echo -e "a\tb"` under `bash` and under `dash` (`dash -c 'echo -e "a\tb"'`), then show `printf 'a\tb\n'` producing identical output in both

## 6. Legacy vs. Modern Tools You Will Encounter at Work

| Legacy / Classic Tool | Modern Replacement / Evolution | What You Will See in Production |
| :--- | :--- | :--- |
| **`which`** | **`type -a`** / **`command -v`** | `which` is external and non-POSIX (not even installed on minimal RHEL/container images). Use `command -v` in scripts and `type -a` interactively |
| **`ls -l` on 500,000+ files** | **`ls -f`** or **`find . -maxdepth 1`** | Standard `ls -l` sorts all filenames in memory and calls `stat()` on every file—hanging SSH sessions on bloated mail/session directories. `ls -f` disables sorting and streams directory entries immediately |
| **Classic `ls` / `find`** | **`eza`** / **`fd`** (Rust CLI tools) | Increasingly installed on developer workstations and jump hosts for git-aware tree listings and parallel search, though **never rely on them in server automation** (stick to POSIX/GNU Coreutils) |
| **Split `/bin` vs `/usr/bin`** | **UsrMerge (`/bin -> usr/bin`)** | On modern Ubuntu, Debian, and RHEL 9 and 10, `/bin`, `/sbin`, `/lib` are symlinks to `/usr/bin`, `/usr/sbin`, `/usr/lib`. Older enterprise RHEL 6/7 hosts still keep them separate |

### Three More Splits Worth Knowing
The table above covers the four you will hit first; three more show up often enough to be worth a line each:

- **`/bin/sh` is not Bash.** On Debian/Ubuntu it is `dash`; on RHEL/Fedora it is `bash` in POSIX mode; on Alpine it is `busybox ash`; on macOS it is `bash` 3.2. A script written against Bash features (`[[ ]]`, arrays, `set -o pipefail`, `local`) and invoked as `sh` will fail on half the fleet. If you need Bash, say so in the shebang: `#!/usr/bin/env bash`.
- **BusyBox vs. GNU Coreutils.** Alpine and embedded images ship **BusyBox**, whose `ls`, `find`, `grep`, `sed`, and `stat` accept *some* GNU flags and reject others. `stat --printf` works on GNU, not BusyBox; `find -printf` is GNU-only. A diagnostic one-liner that works on your laptop may fail on the container you are debugging—and the failure often looks like "the file isn't there" rather than "the flag isn't supported."
- **`ss` vs. `netstat`.** `netstat` is deprecated on modern distributions (net-tools is no longer installed by default on RHEL 9/10 or Ubuntu 24.04); `ss` is the replacement and the one to learn. Both are outside this note's scope but are the same legacy/modern split.

### UsrMerge in Practice
On a modern host, `/bin` is a symlink, which means `pwd -P` and `readlink -f` give different answers than the path you typed:

```bash
ls -ld /bin /sbin /lib
# lrwxrwxrwx 1 root root 7 ... /bin -> usr/bin
# lrwxrwxrwx 1 root root 8 ... /sbin -> usr/sbin

pwd -L    # /bin
pwd -P    # /usr/bin
```

This is exactly the symlink trap from §1, and it is the most common place it bites: a script that hardcodes `/bin/tool` still works (the symlink resolves), but a script that compares `pwd` output to `/bin` may not, because `pwd -P` reports `/usr/bin`.

**Practice:**

- [ ] Run `pwd -P` inside a symlinked directory (`/bin` or `/var/run`) to observe logical vs. physical path resolution
- [ ] Run `stat` and `file` on a binary (`/usr/bin/ssh`), a symlink (`/bin/sh`), and a config file (`/etc/hosts`) to compare Inodes and magic-byte detection

---

## 7. What You Will Stumble Upon at Work (Real-World Traps)

1. **`Argument list too long` (`E2BIG`).** The shell expands `rm /var/spool/mail/*` into every filename before `rm` runs, and the kernel caps the argument vector. The fix is to move the expansion *into* a tool that streams: `find ... -delete`, `find ... -print0 | xargs -0 rm`, or `ls -f | head` for inspection. This appears precisely when you are trying to clean up the thing that caused the problem.
2. **`command not found` with exit 127 that "worked a second ago."** Almost always the `PATH` hash (§4) or a `PATH` change in a shell that was not re-initialized. `hash -r`, then `type -a`. If it persists, `echo "$PATH" | tr ':' '\n'` and confirm the binary's directory is actually in it—`sudo` resets `PATH` via `secure_path` in `/etc/sudoers`, which is why a tool in `~/.local/bin` works for you and not under `sudo`.
3. **`sudo: command not found` for a binary that exists.** `secure_path` in `/etc/sudoers` overrides your `PATH` when running `sudo`. Use the absolute path (`sudo /home/deploy/.local/bin/tool`) or add a `Defaults env_keep += "PATH"` (understand the security trade-off before doing this).
4. **A file that "doesn't exist" but `ls` shows it.** Either a trailing carriage return from a Windows-edited filename (`ls | cat -A` shows `^M`) or a non-UTF-8 byte sequence. `ls -b` shows escapes; `find . -inum <inode> -delete` removes it when typing the name is impossible.
5. **`cd` to a symlinked release directory then `rm -rf *` deletes the wrong release.** Covered in §1, but it belongs here too: `pwd` lies, `pwd -P` does not. Every destructive script that operates on a deployment path should start with `cd "$(readlink -f "$target")"`.
6. **`echo` behaving differently under `/bin/sh`.** `dash` and `busybox ash` do not support `echo -e` the way Bash does. Any script with a `#!/bin/sh` shebang that relies on `echo -e` is a portability bug waiting for the wrong base image.
7. **`atime` used as evidence.** Covered in §3: `relatime` makes `atime` unreliable for "was this read." Use `auditd` if that question actually matters.
8. **`ls -l` output parsed by a script.** Filenames can contain spaces, newlines, and control characters; the long format's columns are not stable across locales. For scripts, use `find -print0` + `xargs -0`, or `stat --printf`. `ls` is for humans.

---

## Self-Check Questions

> [!question]- 1. After `sudo -i`, what do `whoami`, `logname` and `$SUDO_USER` each tell you?
> `whoami`: the effective user, now root. `logname`: the user who originally logged in. `$SUDO_USER` (and `$SUDO_UID`): who invoked sudo, which is what you need to hand a root-created file back with `chown`.

> [!question]- 2. You ran `FOO=bar` and then a script, and the script can't see `FOO`. Why?
> `FOO=bar` makes a shell-local variable. Only exported variables (`export FOO`) are passed to child processes.

> [!question]- 3. You added a directory to `PATH` in your shell. Why doesn't a systemd service see it?
> An export affects only that shell and its children. A service gets its environment from its unit file (`Environment=`, `EnvironmentFile=`), not from your login shell.

> [!question]- 4. What does `cd -` do, and what do `pushd` / `popd` add?
> `cd -` swaps `$PWD` and `$OLDPWD`, toggling between two directories. `pushd` keeps a stack of directories, `popd` walks back through it, and `dirs -v` lists it.

> [!question]- 5. How do you `cd` into a directory named `-rf`, and into one named `My Documents`?
> `cd -- -rf` (the `--` ends option parsing). `cd "My Documents"` or `cd My\ Documents`.

> [!question]- 6. Why can `ls -l` hang on a directory with 500,000 files, and what do you use instead?
> It sorts every name in memory and calls `stat()` on each entry. Use `ls -f` (no sort, no stat) or `find DIR -maxdepth 1 -type f | head`.

> [!question]- 7. What do `mtime`, `ctime` and `atime` record?
> `mtime`: the content last changed (what `ls -l` shows). `ctime`: the inode last changed (permissions, owner, links, or content); only the kernel sets it. `atime`: the file was last read.

> [!question]- 8. Why can't you trust `atime` to prove a file was opened?
> Most systems mount with `relatime`, which updates `atime` only when it is older than `mtime` or more than a day old. Use auditd when you need real read tracking.

> [!question]- 9. A downloaded "archive" won't extract. What do you check first?
> `file download.tar.gz`. Often it is an HTML error page (a 404 or a login page) saved under the archive's name.

> [!question]- 10. In what order does bash resolve a bare command name?
> Alias, function, builtin, the hash table of remembered paths, then a search of `PATH`.

> [!question]- 11. You installed a new version of a tool, but the shell still runs the old one. Why, and what is the fix?
> Bash remembered the old full path in its hash table. Run `hash -r` (or `hash -d NAME`) and check with `type -a NAME`.

> [!question]- 12. Which lookup belongs in a script, and why not `which`?
> `command -v NAME`. It is POSIX, built in and sees aliases, functions and builtins. `which` is an external program that only searches `PATH` and is missing on many minimal images.

> [!question]- 13. Does `\ls` bypass a function named `ls`? What does?
> No. A backslash only skips alias expansion. `command ls` skips aliases and functions; `/usr/bin/ls` skips everything.

> [!question]- 14. Why does `false | true; echo $?` print 0, and how do you make a script notice the failure?
> `$?` holds the status of the last command in the pipeline. Use `set -o pipefail` (usually `set -euo pipefail`), or read `${PIPESTATUS[@]}` right after the pipeline.

> [!question]- 15. Why prefer `printf` over `echo` in scripts?
> `echo`'s handling of `-e`, `-n` and backslashes differs between bash, dash and `/bin/echo`. `printf '%s\n' "$var"` behaves the same everywhere.

> [!question]- 16. You `cd /var/www/current` and `pwd` shows that path, but the files are in a release directory. How do you see where you really are?
> `current` is a symlink. `pwd -P` (or `readlink -f .`) prints the physical path it resolves to.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Effective user / who invoked sudo | `whoami` · `id` · `echo "$SUDO_USER"` · `logname` |
| Physical working directory | `pwd -P` · `readlink -f PATH` |
| Toggle / stack directories | `cd -` · `pushd DIR` · `popd` · `dirs -v` |
| Odd directory names | `cd -- -rf` · `cd "My Documents"` |
| Huge directory | `ls -f DIR` · `find DIR -maxdepth 1 -type f \| head` |
| Timestamps and type | `stat FILE` · `file FILE` · `findmnt -no OPTIONS /` |
| What will this name run | `type -a NAME` · `command -v NAME` (scripts) |
| Forget remembered paths | `hash -r` |
| Bypass alias / function | `\ls` (alias only) · `command ls` · `/usr/bin/ls` |
| Exported variables | `export VAR=value` · `env` · `set` (all shell variables) |
| Pipeline failures | `set -euo pipefail` · `echo "${PIPESTATUS[@]}"` |
| Safe printing | `printf '%s\n' "$var"` |

---

## Connections
- **Parent:** [[01 - Navigation Basics]]
- **Sibling Sub-Nodes:** [[Moving Files / Directories]], [[Creating & Deleting Files / Dirs]], [[Directory Hierarchy Overview]]
- **Related Spine Notes:** [[03 - Shell and Other Basics]], [[04 - Working with Files]], [[17 - Shell Programming]]
