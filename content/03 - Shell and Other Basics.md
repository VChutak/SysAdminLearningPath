---
title: "03 - Shell and Other Basics"
parent: "[[Linux Roadmap]]"
order: 3
status: core-concept
tags: [devops, linux, shell, bash, path, environment-variables, redirects, sudo]
category: Linux Roadmap
verified: 2026-12-14
outcome: "Understand how the shell finds and runs commands, use pipes, redirection, variables and history, and read man pages to answer your own questions."
---

# 03 - Shell and Other Basics

**Parent:** [[Linux Roadmap]] | **Previous:** [[02 - Editing Files]] | **Next:** [[04 - Working with Files]] | **Canvas:** [[Linux-Roadmap.canvas|Roadmap]]

> [!info] Core Spine Node
> Before writing full automation scripts ([[17 - Shell Programming]]), you must understand how the interactive Linux shell resolves commands (`$PATH`), stores session state (Environment Variables), documents tools (`man`/`--help`), redirects standard streams (`>`, `>>`, `2>&1`), and escalates privileges safely (`sudo`).

---

## Sub-notes in reading order

Every note under this spine, in roadmap order. Work through them top to bottom; indented notes go deeper into the one above.

1. [[Command Path]]: Explain what `$PATH` is and how the shell uses it to find programs
1. [[Environment Variables]]: Create, read, change, export, and remove variables correctly
1. [[Command Help]]: Pick the fastest help source for any situation (`help`, `--help`, `man`, `info`, `/usr/share/doc`)
1. [[Redirects]]: Explain stdin, stdout, stderr, and why errors are kept separate
1. [[Super User]]: Explain what root is, and why you shouldn't use it all the time

## 1. Command Path (`$PATH`) & Command Resolution

When you type `nginx` or `kubectl`, the shell searches directories listed in the `$PATH` environment variable **from left to right** and executes the first matching binary:

```bash
# Inspect your current executable search path
echo "$PATH"
# Output: /usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin

# Prepend a custom binary directory (e.g., ~/.local/bin) for the current session
export PATH="$HOME/.local/bin:$PATH"

# Verify which binary wins when multiple versions are installed
which -a python3
```

---

## 2. Environment Variables (`env`, `export`, `.bashrc`)

- **Shell Variables (Local):** `APP_ENV=staging` — visible *only* inside the current shell process.
- **Environment Variables (Exported):** `export APP_ENV=staging` — inherited by all child processes spawned by that shell.

```bash
env                          # Print all exported environment variables
printenv DB_HOST             # Print a specific variable
unset DB_HOST                # Remove a variable from the environment
```

### Shell Startup Files (Interactive Login vs. Non-Login)
- `/etc/profile` & `/etc/environment`: System-wide defaults for all users.
- `~/.bash_profile` or `~/.profile`: Executed on **login shells** (e.g., [[SSH & Tunneling|SSH]] login).
- `~/.bashrc`: Executed on **interactive non-login shells** (opening a new terminal tab). *(Best practice: source `~/.bashrc` inside `~/.bash_profile` so behavior is consistent everywhere.)*

---

## 3. Command Help (`man`, `--help`, `tldr`)

Never memorize obscure CLI flags when comprehensive documentation is built right into the OS:

```bash
tar --help                   # Quick flag summary built into the binary
man 5 crontab                # Open manual page (Section 1=User cmds, 5=File formats, 8=Admin cmds)
apropos "disk space"         # Search all man page descriptions by keyword
```

---

## 4. Standard Streams & I/O Redirects

Every Linux process opens three standard file descriptors by default:
- **`0` (`stdin`):** Standard input (keyboard or piped data)
- **`1` (`stdout`):** Standard output (normal program output)
- **`2` (`stderr`):** Standard error (diagnostic & error messages)

```bash
# Overwrite (>) vs. Append (>>) stdout to a file
ls -la /etc > /tmp/etc-list.txt
echo "2026-11-19: backup complete" >> /var/log/backup.log

# Redirect stderr (2) separately from stdout (1)
find / -name "*.conf" 1> /tmp/found.txt 2> /tmp/errors.txt

# Discard noisy errors by sending stderr to /dev/null
find / -name "*.conf" 2> /dev/null

# Redirect BOTH stdout and stderr into the same file (Order matters: 1 first, then 2>&1!)
./deploy.sh > /var/log/deploy.log 2>&1
# Modern Bash shorthand for above:
./deploy.sh &> /var/log/deploy.log

# Feed file contents into a command via stdin (<) or inline Here-Document (<<EOF)
cat <<'EOF' > /tmp/app.conf
SERVER_PORT=8080
LOG_LEVEL=info
EOF
```

---

## 5. Super User (`root`, `su`, `sudo`)

The **`root` user (`UID 0`)** bypasses all kernel permission checks. In production, direct `root` SSH login is disabled (see [[SSH & Tunneling|SSH]]), and administrators elevate privileges per command via **`sudo`**:

```bash
sudo systemctl restart nginx         # Execute a single command as root (logged to /var/log/secure on RHEL, /var/log/auth.log on Ubuntu)
sudo -u postgres psql                # Run a command as a specific service user ('postgres')
sudo -i                              # Open an interactive root login shell (loads /root/.profile)
sudo visudo                          # Safely edit /etc/sudoers with syntax validation
```

---


> [!example] RHCSA (RHEL 10) essential-tools tasks covered by this spine
> ```bash
> # Locate, read and use system documentation
> man -k partition ; man 5 fstab ; info coreutils ; ls /usr/share/doc/chrony*
> # Input/output redirection
> grep -E '^(root|daemon):' /etc/passwd > /root/found.txt 2> /root/err.txt
> cmd >> log 2>&1 ; cmd &> /dev/null ; cmd | tee out.txt
> # Log in and switch users in multiuser targets
> su - alice ; sudo -i ; ssh alice@server2 ; exit
> ```
> If `man -k` finds nothing, rebuild the index with `mandb`.

---

## 6. Hands-On Checklist
- [ ] Add `$HOME/.local/bin` to your `$PATH` in `~/.bashrc` and verify with `echo $PATH`
- [ ] Run a command that produces both output and errors, splitting `stdout` and `stderr` into two separate files and then merging them with `2>&1`
- [ ] Use `man 5 fstab` and `man 5 sshd_config` to inspect file-format manual pages

---

## Connections
- **Parent:** [[Linux Roadmap]]
- **Previous:** [[02 - Editing Files]] | **Next:** [[04 - Working with Files]]
- **Related Notes:** [[17 - Shell Programming]], [[05 - Text Processing]], [[08 - User Management]], [[SSH & Tunneling|SSH]]
