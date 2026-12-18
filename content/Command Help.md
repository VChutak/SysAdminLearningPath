---
title: "Command Help"
parent: "[[03 - Shell and Other Basics]]"
status: sub-node
difficulty: easy
aliases:
  - "Command Help (man, --help, info, tldr)"
tags: [devops, linux, man, info, help, tldr, documentation, cli, sysadmin]
category: Linux Roadmap
verified: 2026-12-17
---

# Command Help (`man`, `--help`, `info`, `tldr`)

**Parent:** [[03 - Shell and Other Basics]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> Production servers often have **no internet access**: air-gapped networks, regulated banking and government systems, emergency recovery shells. So does the **RHCSA exam room**. Knowing how to use the documentation that's already **on the machine** (`man` pages and their sections, Bash's `help`, `--help` flags, `info`, and `/usr/share/doc/`) lets you check exact option syntax and config file formats in seconds, instead of guessing or relying on half-remembered blog posts.

> [!abstract] What you will be able to do after this note
> - Pick the fastest help source for any situation (`help`, `--help`, `man`, `info`, `/usr/share/doc`)
> - Navigate and **search inside** man pages quickly
> - **Read a SYNOPSIS line** (`[ ]`, `...`, `|`) and understand what's optional
> - Use **man sections** (why `man crontab` and `man 5 crontab` are different)
> - Find a command when you **don't know its name** (`man -k` / `apropos`)
> - Fix "No manual entry" on minimal installs and containers (RHEL and Ubuntu)
> - Use modern helpers (`tldr`, online docs, AI) without trusting them blindly

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Explicit objective: *Locate, read, and use system documentation including man, info, and files in `/usr/share/doc`*. It's also your **only reference** during the exam |
> | **CompTIA Linux+ (XK0-006)** | **1.5** Shell operations. Topics: System Management: using man pages and command help |
> | **LPIC-1 (v5.0)** | **103.1** Work on the command line. Topics: `man`, `man` sections, `apropos`, `whatis` |
> | **LFCS** | Not a listed competency in the current curriculum; assumed background for its hands-on tasks |

---

## 1. The Help Ladder: Fastest to Deepest

> [!model] Mental model: climb the help ladder only as far as you need
> Help comes in layers, from quick to deep. First find out **what** the command is (`type`): a builtin's help is `help`, a program's quick summary is `--help`, the full reference is `man` (or `info` for GNU tools), and examples live in `/usr/share/doc` and the project's website. Most questions are answered on the first or second rung.

```flow
title: The help ladder, fastest first
type cmd | builtin, alias, or a file?
-> builtin
help cmd | bash's own commands
-> a program
cmd --help | a one-screen summary
-> need detail
man cmd | the full reference; man -k when you do not know the name
-> still stuck
/usr/share/doc, project docs | examples and background
```

When you need to know how a command or config file works, climb from the top:

```text
  0. What is it?     type -a <name>               (builtin? alias? program? Decides which help to use)
  1. Builtin help:   help cd / help test          (Bash builtins and keywords)
  2. Quick summary:  <cmd> --help | less          (Built into the program: options at a glance)
  3. Manual page:    man [section] <topic>        (Authoritative reference: options, files, exit codes, examples)
  4. GNU manuals:    info <topic>                 (Long-form docs for GNU tools: coreutils, tar, grep, sed, bash)
  5. Package docs:   /usr/share/doc/<package>/    (READMEs, sample configs, changelogs, migration notes)
  6. Outside:        tldr, vendor docs, man7.org  (Only when you have internet. Verify against 1–5!)
```

| Situation | Best tool |
| :--- | :--- |
| "What was that flag again?" | `cmd --help \| grep -- '-r'` |
| "What exactly does this option do / what's the exit code?" | `man cmd` |
| "What's the file format of `/etc/fstab`?" | `man 5 fstab` |
| "How does `cd` / `test` / `set` work?" | `help cd` |
| "I don't know which command does X" | `man -k keyword` |
| "Show me a sample config" | `/usr/share/doc/<package>/` or the man page's **EXAMPLES** |
| "Give me a quick real-world example" (workstation) | `tldr cmd` |

**Practice:**

Do these on **both** VMs.

- [ ] Find the EXIT STATUS section of `man grep`. What does exit code 1 mean?

---

## 2. Step 0: Find Out What You're Dealing With (`type`)

Help depends on **what kind of command** it is (see [[Command Path]]):

```bash
type cd        # cd is a shell builtin          → help cd
type ls        # ls is aliased to `ls --color=auto' → man ls (for the real program)
type tar       # tar is /usr/bin/tar            → man tar / tar --help
type -a echo   # echo is a shell builtin
               # echo is /usr/bin/echo         ← TWO different echos!
```

> [!warning] Gotcha: `man echo` documents the wrong `echo`
> Some commands exist **both** as a Bash builtin and as a program: `echo`, `printf`, `test`/`[`, `kill`, `pwd`, `time`. When you type `echo`, the **builtin** runs, but `man echo` describes **`/usr/bin/echo`**. Their options can differ. For what actually runs in your shell, use **`help echo`**.

**Practice:**

- [ ] Run `type cd ls echo tar`, then pick the right help tool for each
- [ ] `man echo` vs. `help echo`: find one difference

---

## 3. Bash Builtins: `help`

Builtins are part of Bash itself, so they don't have their own man pages on most systems. On Ubuntu, `man cd` gives "No manual entry for cd"; on RHEL it opens a generic page listing every builtin. Use `help`:

```bash
help                 # list ALL builtins and keywords
help cd              # full help for cd
help -d cd           # one-line description
help test            # every file/string/number test: -f, -d, -z, -n, -eq, -nt ...
help [[              # Bash's extended test syntax
help set             # all 'set' options, including -e, -u, -o pipefail
help export          # export options (-n, -p, -f)
compgen -b           # list builtin names (good for "is X a builtin?")
```

In Bash 4.4+, `cd --help` also prints the help text. In other shells (`sh`/dash on Ubuntu, BusyBox in containers), builtins usually **don't** accept `--help`, so `help` (in Bash) or `man bash` / `man dash` is the reliable route.

**Practice:**

- [ ] `help`, `help cd`, `help test`, `help set`. Find what `set -u` does

---

## 4. Quick Help: `--help`

Almost every program prints a usage summary with `--help`:

```bash
ls --help                    # GNU coreutils: complete option list
ls --help | less             # scroll through long output (q to quit)
tar --help | grep -- '--exclude'     # find one option fast ('--' stops grep treating the pattern as an option)
cp --help | grep -i backup
systemctl --help
ip help                      # some tools use a subcommand instead
ip addr help                 # ...and per-subcommand help
nmcli connection help        # (RHEL networking tool)
```

> [!warning] `-h` does not always mean "help"
> In `ls -h`, `df -h`, `du -h`, and `free -h`, `-h` means **human-readable sizes**. In `grep -h` it means "hide filenames". In `ssh -h` it's an error. **`--help` (two dashes) is the safe choice.**

Also useful: `cmd --version` (or `-V`), to see which version you're dealing with. Options differ between RHEL 9's older tools and newer Ubuntu releases (see [[Moving Files / Directories]]).

**Practice:**

- [ ] `ls --help | grep -- '-t'`, `cp --help | grep -i backup`, `ip addr help`

---

## 5. Mastering `man` Pages

### 5.1 Opening and navigating

```bash
man ls
man 5 fstab          # a specific SECTION (see 5.3)
man -a passwd        # open ALL matching pages one after another (q moves to the next)
```

`man` displays pages in the **`less`** pager:

| Key | Action |
| :--- | :--- |
| `Space` / `f` · `b` | Page down · page up |
| `↓` `↑` / `j` `k` | Line down / up |
| `g` · `G` | Top · bottom |
| `/word` + Enter | Search **forward** for "word" |
| `?word` + Enter | Search backward |
| `n` · `N` | Next · previous match |
| `&pattern` | Show only lines matching the pattern (`&` + Enter to reset) |
| `h` | `less` help (all keys) |
| `q` | Quit |

> [!tip] Search tricks that save minutes
> - **`/EXAMPLES`**: jump straight to the examples (many pages have them: `find`, `tar`, `rsync`, `semanage-fcontext`, `nmcli-examples`, `sudoers`)
> - **`/^ *-r`**: find where option `-r` is **defined** (the line starts with spaces then `-r`), skipping every mention of it elsewhere
> - **`/EXIT STATUS`** or **`/FILES`**: jump to those sections
> - Searches are case-sensitive if you type uppercase. Press `-i` inside `less` to toggle case-insensitive search

### 5.2 Anatomy of a man page

| Section heading | What you'll find |
| :--- | :--- |
| **NAME** | Command name + one-line description (what `man -k` searches) |
| **SYNOPSIS** | The **syntax**: how to call it (see 5.4) |
| **DESCRIPTION** | What it does |
| **OPTIONS** | Every flag, explained |
| **EXAMPLES** | Copy-able examples (not every page has them) |
| **EXIT STATUS** | What the return codes mean (`$?`); important for scripts |
| **FILES** | Config files and paths it uses (e.g. `/etc/ssh/sshd_config`) |
| **ENVIRONMENT** | Environment variables it reads (see [[Environment Variables]]) |
| **SEE ALSO** | Related pages. **Follow these**; it's how you discover the right tool |
| **BUGS / NOTES / HISTORY** | Caveats and quirks |

### 5.3 Manual sections

Man pages are split into **numbered sections**. The same name can exist in several, which is the explanation for one of the most common surprises: `man crontab` shows the **command** (`crontab -e`, `-l`), while `man 5 crontab` shows the **file format** (`0 2 * * * ...`).

| Section | Category | Useful examples |
| :--- | :--- | :--- |
| **1** | **User commands** | `man ls`, `man ssh`, `man tar`, `man find`, `man systemctl`, `man journalctl` |
| **2** | System calls (kernel C API) | `man 2 rename`, `man 2 open`, `man 2 clone`, `man 2 unlink` |
| **3** | Library functions (glibc, etc.) | `man 3 printf`, `man 3 getaddrinfo` |
| **4** | Special files and devices (`/dev`) | `man 4 null`, `man 4 random`, `man 4 pts` |
| **5** | **File formats and config files** | **`man 5 fstab`**, **`man 5 sshd_config`**, **`man 5 crontab`**, **`man 5 sudoers`**, **`man 5 passwd`**, **`man 5 systemd.service`**, **`man 5 journald.conf`** |
| **6** | Games | `man 6 fortune` (if installed) |
| **7** | **Overviews, concepts, protocols** | **`man 7 signal`** (`SIGTERM`, `SIGKILL`, `SIGHUP` numbers), **`man 7 capabilities`**, **`man 7 namespaces`**, **`man 7 regex`**, `man 7 epoll`, `man 7 hier` |
| **8** | **System administration commands** (usually need root) | `man 8 mount`, `man 8 useradd`, `man 8 lvcreate`, `man 8 mkfs.xfs`, `man 8 iptables`, `man 8 sshd` |
| 9 | Kernel routines (rarely installed) | — |

You'll also see suffixed sections: **`1p`/`3p`** (POSIX versions of a command, from Ubuntu's `manpages-posix` package), **`1ssl`** (OpenSSL), and **`8`** pages for daemons.

```bash
man -f passwd       # which sections contain "passwd"? (same as: whatis passwd)
# passwd (1)     - update user's authentication tokens
# passwd (5)     - password file
# passwd (1ssl)  - OpenSSL application commands      ← if openssl is installed
man 5 passwd        # the /etc/passwd format
```

> [!tip] Remember 1, 5, 7, 8
> **1** = commands you run · **5** = files you edit · **7** = concepts · **8** = admin commands. That covers most of a sysadmin's needs.

### 5.4 Reading the SYNOPSIS

```text
cp [OPTION]... [-T] SOURCE DEST
cp [OPTION]... SOURCE... DIRECTORY
cp [OPTION]... -t DIRECTORY SOURCE...
```

| Notation | Meaning |
| :--- | :--- |
| `[ ... ]` | **Optional** |
| `...` | Can be **repeated** (one or more) |
| `a \| b` | **Either** a **or** b |
| **bold** / plain literal text | Type it **exactly** as shown |
| *underlined* / `CAPITALS` / `<angle>` | **Replace** with your own value (a file name, a number) |
| `{ a \| b }` | **Required** choice of one |

So the three lines above say that `cp` copies one file to a destination; or several sources into a directory; or, with `-t`, the directory comes first. That's exactly the `-t`/`-T` behavior from [[Moving Files / Directories]], read straight from the man page.

### 5.5 Finding pages when you don't know the name

```bash
man -k partition           # search NAME lines of all pages (same as: apropos partition)
apropos "disk space"
man -k '^user'             # regex: page names starting with "user" (useradd, usermod, userdel...)
apropos -s 8 firewall      # only section 8
apropos -a logical volume  # -a: ALL words must match
man -K 'PermitRootLogin'   # full-text search inside ALL pages (slow, but finds anything)
whatis tar                 # one-line description
man -w ssh                 # path to the man page file
```

> [!warning] `man -k` returns "nothing appropriate"?
> The search database (`whatis`/`mandb` index) hasn't been built, which is common right after install or in fresh VMs and containers. Fix:
> ```bash
> sudo mandb          # RHEL and Ubuntu (old RHEL 6: makewhatis)
> ```
> Both distros also rebuild it periodically (a systemd timer or cron job), but on the RHCSA, **run `mandb` yourself** if `man -k` comes up empty.

**Practice:**

- [ ] Open `man find`, jump to `/EXAMPLES`, use `n`/`N`, then `g`/`G`, then quit with `q`
- [ ] In `man ls`, find where `-t` is defined using `/^ *-t`
- [ ] Read the SYNOPSIS of `cp`, `tar`, and `useradd`, and explain each `[ ]` and `...`
- [ ] `man -f passwd crontab printf`: list the sections of each
- [ ] Compare `man crontab` with `man 5 crontab`, and `man passwd` with `man 5 passwd`
- [ ] Read `man 5 fstab`, `man 5 sshd_config` (search `PermitRootLogin`), and `man 7 signal` (find the number of SIGKILL)
- [ ] `man -k partition`, `apropos -s 8 user`, `apropos -a logical volume`

---

## 6. GNU `info` Pages

GNU projects keep their **full** manuals in Texinfo format. Their man pages often end with: *"The full documentation for tar is maintained as a Texinfo manual… run `info tar`."*

```bash
info coreutils             # manual for ls, cp, mv, rm, chmod, date, sort...
info coreutils 'ls invocation'   # jump to a node
info tar
info bash
info grep
info sed
```

| Key in `info` | Action |
| :--- | :--- |
| `Space` / `Backspace` | Scroll |
| `Enter` | Follow the link (menu entry) under the cursor |
| `n` / `p` / `u` | Next / previous / up node |
| `l` | Back (like a browser) |
| `s` or `/` | Search |
| `q` | Quit |
| `?` | All keys |

`info` is installed by default on Ubuntu; on RHEL, `sudo dnf install info` if it's missing. If you find `info` awkward, `info tar | less` or `pinfo` (if available) are easier. For most day-to-day tasks, `man` is enough; reach for `info` when the man page is too thin.

**Practice:**

- [ ] `info coreutils` (install `info` on RHEL if needed): navigate to `ls invocation`, then quit

---

## 7. Package Documentation: `/usr/share/doc`

Packages install READMEs, sample configs, changelogs, and sometimes complete guides here:

```bash
ls /usr/share/doc/ | less
ls /usr/share/doc/openssh*/            # RHEL: openssh, openssh-server ... / Ubuntu: openssh-server, openssh-client
ls /usr/share/doc/*/examples/          # Ubuntu: many packages ship examples here

# Which documentation files does a package have?
rpm -qd openssh-server                 # RHEL
dpkg -L openssh-server | grep /doc/    # Ubuntu

# Compressed files: read without unpacking
zless /usr/share/doc/rsync/changelog.Debian.gz      # Ubuntu
zcat /usr/share/doc/<pkg>/README.gz | less
```

What to look for:
- **Example configuration files**: copy one as a starting point, instead of writing from scratch
- **`README.Debian`** (Ubuntu): how the distro's packaging differs from upstream (paths, defaults)
- **`NEWS` / changelogs**: what changed between versions (great when an upgrade breaks something)

> [!tip] RHCSA: SELinux help lives in man pages, if you install them
> On RHEL, the detailed SELinux pages for each service (`man httpd_selinux`, `man ftpd_selinux`, `man samba_selinux`, listing the right **booleans, port types, and file labels**) come from the package **`selinux-policy-doc`**:
> ```bash
> sudo dnf install selinux-policy-doc
> sudo mandb
> man -k _selinux | less
> man httpd_selinux          # e.g. which label to use for a non-default web root
> ```
> Combined with `man semanage-fcontext` (it has **EXAMPLES**), this solves most SELinux exam tasks without memorizing anything.

### Man pages worth bookmarking (sysadmin and RHCSA)

| Topic | Pages |
| :--- | :--- |
| systemd | `man systemd.unit`, `man systemd.service`, `man systemd.timer`, `man systemd.exec`, **`man systemd.directives`** (index of **every** directive → which page documents it), `man systemd.special`, `man bootup`, `man journald.conf` |
| Networking (RHEL) | **`man nmcli-examples`**, `man nmcli`, `man nm-settings` |
| Networking (Ubuntu) | `man netplan`, `man netplan-apply` |
| Storage | `man 5 fstab`, `man lvm`, `man lvcreate`, `man mkfs.xfs`, `man xfs_growfs`, `man parted`, `man mount` |
| Users and sudo | `man useradd`, `man usermod`, `man chage`, `man 5 sudoers` (has examples), `man 5 login.defs` |
| SSH | `man 5 sshd_config`, `man 5 ssh_config`, `man ssh-keygen` |
| Scheduling | `man 5 crontab`, `man systemd.timer`, `man at` |
| SELinux | `man semanage-fcontext`, `man semanage-port`, `man restorecon`, `man setsebool`, `man <service>_selinux` |
| Containers | `man podman-run`, `man podman-generate-systemd`, `man quadlet` / `man podman-systemd.unit` (newer releases) |
| Concepts | `man 7 signal`, `man 7 hier`, `man file-hierarchy`, `man 7 regex`, `man 7 capabilities` |

---

> [!lab] Lab `help-find`: Find answers in man, help and /usr/share/doc
> Write `/root/answers/help.txt` with these `key=value` lines, each found on the machine with `man`, `help`, `--help` or `/usr/share/doc`, not from memory or the web: `ls_by_size=` the ls option that sorts by size, `crontab_format_section=` the man section that describes the crontab file format, `read_timeout=` the option of the `read` builtin that sets a timeout, `passwd_fields=` how many fields a line of `/etc/passwd` has, `nginx_changelog=` the full path of nginx's packaged changelog.
>
> ```bash
> lab shell
> lab check help-find
> ```
>
> - [ ] Lab `help-find` passed

**Practice:**

- [ ] `ls /usr/share/doc/` and find a package with example configs
- [ ] `rpm -qd openssh-server` (RHEL) / `dpkg -L openssh-server | grep doc` (Ubuntu)
- [ ] **RHEL:** install `selinux-policy-doc`, run `mandb`, then `man httpd_selinux`; find the label for web content
- [ ] **RHEL:** open `man nmcli-examples` and `man semanage-fcontext`, then jump to EXAMPLES
- [ ] Without internet, use only `man`/`--help`/`/usr/share/doc` to: write an `/etc/fstab` line for an XFS filesystem by UUID; add a cron job that runs at 02:30 on weekdays; find the `useradd` option that sets a user's UID

## 8. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu |
| :--- | :--- | :--- |
| `man` packages | `man-db`, `man-pages` (sections 2, 3, 4, 5, 7) | `man-db`, `manpages` (1, 4, 5, 7), `manpages-dev` (2, 3), `manpages-posix` (1p, 3p) |
| `man cd` | Opens the generic builtins page | "No manual entry for cd". Use `help cd` |
| Rebuild search index | `sudo mandb` | `sudo mandb` |
| Docs stripped in containers / minimal images | `tsflags=nodocs` in `/etc/dnf/dnf.conf` (UBI images) | `/etc/dpkg/dpkg.cfg.d/excludes` (minimized images) |
| Restore docs | Remove `nodocs`, then `sudo dnf reinstall <pkg>` (or `dnf install --setopt=tsflags= <pkg>`) | `sudo unminimize` (on newer releases, `sudo apt install unminimize` first) |
| `info` installed | Often not: `dnf install info` | Yes |
| Package docs list | `rpm -qd pkg` | `dpkg -L pkg \| grep doc` |
| Distro packaging notes | Red Hat documentation (online) | `README.Debian` files in `/usr/share/doc/<pkg>/` |
| SELinux per-service pages | `selinux-policy-doc` | N/A (AppArmor: `man apparmor`, `man aa-status`) |
| "Which package has command X?" | `dnf provides '*/X'` | `apt-file search X` / the command-not-found suggestion |
| `tldr` | Usually via EPEL or `pip`/`npm` | `sudo apt install tldr` (or `tealdeer`) |

**Practice:**

- [ ] If any search is empty, run `sudo mandb` and try again
- [ ] **Containers**: run `podman run --rm -it ubuntu bash` (or docker) and try `man ls`, then check `/etc/dpkg/dpkg.cfg.d/excludes`. On RHEL, `podman run --rm -it registry.access.redhat.com/ubi9/ubi bash` and `grep nodocs /etc/dnf/dnf.conf`

---

## 9. What You Will Run Into at Work (Container & Cloud Quirks)

1. **Missing man pages in minimal cloud and container images**
   - Official Ubuntu/Debian container images and "minimized" Ubuntu Server/cloud images exclude `/usr/share/man/` and `/usr/share/doc/` via `/etc/dpkg/dpkg.cfg.d/excludes`. You'll see `man: command not found`, `No manual entry for ...`, or a notice that "this system has been minimized".
   - RHEL UBI container images set **`tsflags=nodocs`** in `/etc/dnf/dnf.conf` for the same reason.
   - On a jump host or workstation where you need them, use `sudo unminimize` (Ubuntu), or remove `nodocs` and reinstall packages (RHEL). In containers, **don't**: read the docs on your workstation instead and keep images small.
2. **systemd man pages are best-in-class documentation.** When writing a unit or timer, `man systemd.service`, `man systemd.timer`, `man systemd.exec`, and **`man systemd.directives`** (look up any directive like `Restart=` or `EnvironmentFile=` and it tells you which page explains it) are faster and more accurate than blog posts.
3. **Man page vs. installed version mismatch.** Online man pages (man7.org, manpages.ubuntu.com) may describe a **newer** version than your server runs. A flag that exists online might not exist on RHEL 9. **The local man page matches the installed tool**, so trust it first.
4. **Vendor and community docs.** Red Hat's product documentation (access.redhat.com/documentation), Ubuntu Server docs, and upstream project docs are excellent when you have internet. Red Hat's knowledge base often requires a (free developer) account.
5. **Community cheat sheets and AI assistants.** `tldr tar`, `tldr rsync`, and `tldr tcpdump` give copy-pasteable examples on workstations and bastion hosts. `cheat.sh` (`curl cheat.sh/tar`) needs internet. AI assistants are handy for explanations, but **they can invent flags**, or give answers for a different distro or version, so check the command against `--help`/`man` on the actual server **before** running it in production.

**Practice:**

- [ ] Use `man systemd.directives` to find which page documents `Restart=`

---

## 10. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Googling first**: the local man page matches your installed version, and it's the only option in the exam.
> 2. **Reading man pages top to bottom.** Search (`/`) for the option or `EXAMPLES`.
> 3. **Wrong section**: `man crontab` when you need the file format (`man 5 crontab`).
> 4. **`man cd` / `man echo`** for builtins. Use `help`.
> 5. **Assuming `-h` means help.**
> 6. **Giving up when `man -k` finds nothing.** Run `sudo mandb`.
> 7. **Ignoring SEE ALSO**: it's how you find the right related tool.
> 8. **Copying commands from the web or an AI without checking `--help`** on the target system.
> 9. **Not knowing how to quit**: `q` for man/less/info; `Ctrl+C` if a command is waiting for input.

**Practice:**

- [ ] Compare what `-h` does in `ls -lh`, `df -h`, and `grep -h`
- [ ] `man -K 'PasswordAuthentication'` (full-text; be patient)

---

## 11. Self-Check Questions

> [!question]- 1. You need help for `cd`. Which command, and why not `man cd`?
> `help cd`. `cd` is a Bash builtin, so there's usually no man page for it (or only a generic builtins page).

> [!question]- 2. What's the difference between `man crontab` and `man 5 crontab`?
> Section 1 documents the `crontab` command; section 5 documents the crontab file format.

> [!question]- 3. Which man sections are most useful to a sysadmin, and what's in them?
> 1 (user commands), 5 (file formats/config files), 7 (concepts/overviews), 8 (admin commands).

> [!question]- 4. How do you find a command when you don't know its name?
> `man -k keyword` (same as `apropos keyword`). Narrow it with `-s 8` or `-a`.

> [!question]- 5. `man -k` says "nothing appropriate" for everything. What do you do?
> Build the index: `sudo mandb`.

> [!question]- 6. Inside a man page, how do you jump to the examples, and move to the next match?
> Type `/EXAMPLES` and press Enter; `n` goes to the next match, `N` to the previous one.

> [!question]- 7. In a SYNOPSIS, what do `[ ]` and `...` mean?
> `[ ]` = optional; `...` = can be repeated.

> [!question]- 8. Why might `man echo` mislead you?
> It documents `/usr/bin/echo`, but your shell runs the **builtin** `echo`, whose options can differ. Use `help echo`.

> [!question]- 9. Why are man pages missing in an Ubuntu container or a UBI image?
> Docs are excluded to save space: `/etc/dpkg/dpkg.cfg.d/excludes` on Ubuntu, `tsflags=nodocs` in `dnf.conf` on UBI.

> [!question]- 10. On RHEL, where do you find which SELinux label and booleans Apache needs?
> `man httpd_selinux`, from the `selinux-policy-doc` package (run `mandb` after installing).

> [!question]- 11. Why should you prefer the local man page over an online one?
> The local page matches the **installed** version; online pages may document options your version doesn't have.

> [!question]- 12. Which man page tells you where any systemd directive is documented?
> `man systemd.directives`.

---

## 12. Advanced (Read After You're Comfortable With Sections 1–12)

> [!info] This section is optional for now
> These are details about how the help system works and how to customize it.

### A1. Where man pages live and how `man` finds them

- Pages are compressed roff files: `/usr/share/man/man1/ls.1.gz`, `/usr/share/man/man5/fstab.5.gz`. Locally installed software uses `/usr/local/share/man/`.
- `man` builds its search path from your **PATH** (each `bin` directory → its sibling `share/man`), plus `/etc/man_db.conf` (RHEL) or `/etc/manpath.config` (Ubuntu). `manpath` prints the result; `MANPATH` overrides it.
- `man -w cmd` shows which file is used; `man -l ./mytool.1` renders a local file (useful for reviewing pages you write).
- Localized pages exist in `/usr/share/man/<lang>/`. `LANG=C man ls` (or `man -L en ls`) forces English.

### A2. Customizing the viewer

```bash
export MANPAGER='less -R'        # pager used by man (e.g. 'less -R', or 'nvim +Man!')
export MANWIDTH=100              # wrap width for readability on wide terminals
man -P cat ls | grep -A3 -- '-S' # print without a pager (handy in scripts or to grep)
man -t ls | ps2pdf - ls.pdf      # print-quality output (needs groff + ghostscript)
```
Colored man pages are just `less` settings (`LESS_TERMCAP_*` variables, or `MANPAGER` tools like `bat`). They're nice on a workstation, but don't bother on servers.

### A3. Writing a man page for your own tool

Internal tools deserve docs too. A minimal page can be written in Markdown and converted with `pandoc -s -t man mytool.md -o mytool.1`, then installed to `/usr/local/share/man/man1/` followed by `sudo mandb`. Teams that ship RPM/DEB packages include pages so `man mytool` works like any system tool.

### A4. Kernel and low-level documentation

- Kernel parameters (`sysctl`) are documented upstream at docs.kernel.org. Offline, RHEL's `kernel-doc` package installs the documentation tree under `/usr/share/doc/kernel-doc-*/`.
- `modinfo <module>` lists a kernel module's parameters and descriptions, which is the quickest local help for drivers.
- `/proc` and `/sys` files: `man 5 proc` and `man 5 sysfs` describe them.
- Section 2 and 3 pages (system calls, libc) help you understand `strace` output: `man 2 openat`, and `man 3 errno` for what `ENOENT`/`EACCES` mean.

### A5. Help for complex CLIs

- Subcommand help: `git help commit` (= `man git-commit`), `podman run --help` / `man podman-run`, `kubectl explain deployment.spec.template --recursive` (built-in API schema docs), `aws s3 cp help`, `terraform plan -help`
- **Shell completion is documentation too**: with `bash-completion` installed (`dnf`/`apt install bash-completion`), pressing `Tab` twice lists valid subcommands and options for `systemctl`, `nmcli`, `firewall-cmd`, `podman`, and more. On the RHCSA this often answers "what was that option called?" faster than any page.

### A6. Offline docs for air-gapped environments

Regulated or isolated environments (banks, government, OT/industrial networks) often mirror documentation internally: a local copy of vendor docs, an internal wiki, or packaged docs installed on a jump host (`unminimize`, `selinux-policy-doc`, `kernel-doc`, `*-doc` packages). Knowing which `-doc` packages exist (`dnf search doc | grep <topic>`, `apt search -- -doc`) is part of preparing such an environment.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| What kind of command is it? | `type -a name` |
| Builtin help | `help name` · list all: `help` |
| Quick options | `cmd --help \| less` · find one: `cmd --help \| grep -- '-x'` |
| Manual page | `man cmd` · specific section: `man 5 fstab` |
| Which sections exist | `man -f name` (`whatis`) |
| Search by keyword | `man -k word` (`apropos`) · admin only: `apropos -s 8 word` |
| Full-text search | `man -K 'text'` |
| Fix empty search | `sudo mandb` |
| In man: search / next / quit | `/word` · `n` · `q` |
| Jump to examples | `/EXAMPLES` |
| GNU full manual | `info coreutils`, `info tar` |
| Package docs | `/usr/share/doc/<pkg>/` · `rpm -qd pkg` / `dpkg -L pkg` |
| Any systemd directive | `man systemd.directives` |
| SELinux per service (RHEL) | `dnf install selinux-policy-doc` → `man httpd_selinux` |
| Version check | `cmd --version` |
| Community examples | `tldr cmd` (verify before production use) |

---

## Connections
- **Parent:** [[03 - Shell and Other Basics]]
- **Sibling Sub-Nodes:** [[Command Path]], [[Environment Variables]], [[Redirects]], [[Super User]]
- **Related Spine Notes:** [[01 - Navigation Basics]], [[09 - Service Management (systemd)]], [[17 - Shell Programming]]
