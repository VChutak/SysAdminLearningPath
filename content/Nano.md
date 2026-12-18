---
title: "Nano"
parent: "[[02 - Editing Files]]"
status: sub-node
difficulty: easy
priority: later
aliases:
  - "Nano (GNU nano)"
tags: [devops, linux, nano, editors, cli, sysadmin, ubuntu, debian]
category: Linux Roadmap
verified: 2026-12-14
---

# Nano (GNU `nano`)

**Parent:** [[02 - Editing Files]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> **GNU `nano`** is a modeless, beginner-friendly terminal editor: you just type, and the available commands are printed at the bottom of the screen. On Ubuntu/Debian systems it is the **default editor** that tools such as `crontab -e`, `visudo` and `systemctl edit` fall back to when you haven't chosen one. Even experienced Vim users use Nano for quick edits, when screen-sharing with teammates who don't use modal editors, or when pasting a block of text. It is **not** a replacement for knowing [[Vim]]: on minimal systems and rescue shells you may only have `vi`. The habits that matter most are the same as for any editor: **back up, edit precisely, validate before reloading, test from a second session**.

> [!abstract] What you will be able to do after this note
> - Open, edit, **save (`^O`) and exit (`^X`)** confidently, and read Nano's `^` / `M-` shortcut bar
> - Search, replace, cut, copy, paste, undo, mark blocks, jump to a line, and comment lines
> - Launch Nano with the **right flags** (line numbers, read-only, backup, no hard-wrap) and set up a sane `~/.nanorc`
> - Edit **root-owned files** safely (`sudoedit`) and recover your work if you forgot `sudo`
> - Avoid the classic traps: hard-wrapped long lines, YAML tabs, auto-indent staircase on paste, Alt key not working over SSH
> - Choose which editor `crontab -e`, `visudo`, `systemctl edit`, and `git` open, on both Ubuntu and RHEL
> - Know when to use **Nano vs Vim**

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | **Create and edit text files** (explicit objective). **Any editor is allowed.** Nano is normally installed on RHEL 9/10, but confirm with `which nano` and know `vi` as a fallback (see [[Vim]]) |
> | **CompTIA Linux+ (XK0-006)** | **1.5** Shell operations. Topics: Text editing in system management and scripting scenarios; expect both `vi`/`vim` and `nano` to be familiar |
> | **LPIC-1 (v5.0)** | **103.8** Basic file editing. Topics: The objective tests `vi`; it names nano only as an alternative editor, so don't skip [[Vim]] |
> | **LFCS** | Not a listed competency in the current curriculum; assumed background for its hands-on tasks |

> [!warning] Exam tip
> The editor is a tool, not the goal. On an exam, choose the editor you can use **without thinking**, and spend your effort on **validating** the result (`mount -a`, `sshd -t`, `systemctl daemon-reload`, `visudo -c`). If you pick Nano, practice until `^O`, `Enter`, `^X` is automatic, and make sure `nano` exists on the exam machine before you rely on it. `vi` is always there.

---

## 0. Set Up a Practice Area

```bash
nano --version | head -n 1                      # which version? features differ a lot (Section 5)
which nano || command -v nano                   # is it even installed?

sudo apt install -y nano                        # Ubuntu
sudo dnf install -y nano                        # RHEL (normally already present)

mkdir -p ~/lab-nano && cd ~/lab-nano
cp /etc/ssh/sshd_config ./sshd_config.practice  # practice on COPIES, never on live configs
cat > app.yaml <<'EOF'
server:
  host: 10.0.1.10
  port: 8080
  workers: 4
database:
  url: "postgres://app:secret@10.0.1.20:5432/appdb"
  pool: 10
EOF
nano app.yaml                                   # edit, then ^O Enter, ^X
```

---

## 1. Reading Nano's Shortcut Bar (`^` and `M-`)

> [!model] Mental model: what you see is the file, and the bottom two lines are the menu
> Nano has no modes: typing always types. Every command is a chord shown in the shortcut bar, where `^` means **Ctrl** and `M-` means **Alt** (or Esc then the key). Nothing touches the disk until you save with `^O`; `^X` asks before throwing changes away.

Nano displays its most useful shortcuts across the **bottom two rows** of the terminal:
- **`^` (caret) = `Ctrl`**. `^O` means `Ctrl+O`, `^X` means `Ctrl+X`.
- **`M-` (Meta) = `Alt`**. `M-U` means `Alt+U`. If `Alt` doesn't work (common in **macOS Terminal**, some web consoles, and some SSH clients), press **`Esc`**, release it, then press the letter. In macOS Terminal you can also enable "Use Option as Meta key".
- Uppercase letters in the help are just labels: you don't need `Shift`.
- **`^G`** (or `F1`) opens the full built-in help. **`^C`** shows your cursor position, and **cancels** whatever prompt you are in.
- A message in brackets, like `[ Wrote 12 lines ]`, appears at the bottom after actions. Always read it.

> [!note] Bottom-bar labels vary by version
> Older versions (2.x) show `^_ Go To Line` and `^T To Spell`. Newer ones (5.x+) show `^/ Go To Line` and `^T Execute`. The keys below work on both unless noted.

**Practice:**

- [ ] Read the bottom bar; press `^G` to see the help; press `^C` to see your position
- [ ] Jump to a line: `nano +20 sshd_config.practice`, then `M-G` / `^_`
- [ ] Indent a block with `M-}`, unindent with `M-{`

---

## 2. Essential Nano Operations Cheat Sheet

### Save, exit, and files
| Shortcut | Action | Sysadmin scenario |
| :--- | :--- | :--- |
| **`^O`** (Write Out) | Save. It asks for a file name: press **`Enter`** to confirm (keep the same name) | Saving `/etc/netplan/01-netcfg.yaml` |
| **`^X`** (Exit) | Exit. If unsaved: `Save modified buffer?` **`Y`** save / **`N`** discard / **`^C`** cancel; then confirm the file name with `Enter` | Leaving cleanly after a change |
| **`^R`** (Read File) | Insert another file's contents at the cursor. In the prompt, **`M-F`** toggles "insert into a **new buffer**" instead | Appending a teammate's public key to `~/.ssh/authorized_keys` |
| In the `^O` prompt: **`M-D`** / **`M-M`** | Save with DOS / Mac line endings (pressing again returns to Unix) | Needed rarely; fix Windows line endings (Section 8) |
| In the `^O` prompt: **`M-B`** | Make a one-time backup `file~` | |
| `^G` | Help | |

### Moving around
| Shortcut | Action |
| :--- | :--- |
| Arrow keys, `Home`, `End`, `PgUp`, `PgDn` | Work as expected on a normal terminal |
| **`^A` / `^E`** | Start / end of the line |
| **`^Y` / `^V`** | Page up / page down |
| **`^_`** or **`M-G`** (newer: **`^/`**) | **Go to line** (`line,column`). Easier: launch with **`nano +142 file`** |
| **`M-\`** / **`M-/`** | First line / last line of the file |
| **`^Space` / `M-Space`** | Next / previous word *(`^Space` is often taken by the desktop or terminal; arrows with `Ctrl` also work)* |
| **`M-]`** | Jump to the matching bracket |
| **`^C`** | Show line, column, and character position |

### Search and replace
| Shortcut | Action | Sysadmin scenario |
| :--- | :--- | :--- |
| **`^W`** (Where Is) | Search forward. **`M-W`** repeats the last search. Inside the prompt, **`M-C`** toggles case sensitivity, **`M-R`** regex, **`^R`** switches to Replace, **`M-B`** searches backward | Finding `PermitRootLogin` |
| **`^\`** or **`M-R`** (Replace) | Search and replace: asks for the pattern, then the replacement, then per match: **`Y`** yes · **`N`** skip · **`A`** all · **`^C`** cancel | Changing an IP across a config |

### Cut, copy, paste, undo, select
| Shortcut | Action | Sysadmin scenario |
| :--- | :--- | :--- |
| **`^K`** (Cut) | Cut the **current line**, or the marked selection, into the cut buffer. **Pressing `^K` repeatedly stacks lines** into one buffer | Delete or move directives |
| **`^U`** (Paste/Uncut) | Paste the cut buffer at the cursor | Moving a block |
| **`M-6`** (Copy) | Copy the line/selection **without** removing it | Duplicating a `location {}` block |
| **`M-A`** (Set Mark) | Start (and stop) selecting: move the cursor to extend the highlight, then `^K` or `M-6`. *(`^6` on old versions)* | Selecting a multi-line stanza |
| **`M-T`** | Cut from the cursor to the end of the file | Truncating the rest of a file |
| **`M-U` / `M-E`** | **Undo / Redo** | Reverting a bad delete before saving |
| **`M-}` / `M-{`** | **Indent / unindent** the line or selection | YAML nesting |
| **`M-3`** | **Comment / uncomment** the line or selection (newer versions: see Section 5) | Disabling a config block |
| **`^J`** | Justify (re-wrap) the paragraph. **Don't use on configs** | Text/docs only |
| **`M-V`** | **Verbatim input**: the next key is inserted literally (e.g. a real **Tab**) | Makefiles, or a literal control character |

### Toggles and extras (handy over SSH)
| Shortcut | Action |
| :--- | :--- |
| **`M-N`** | Toggle **line numbers** |
| **`M-P`** | Show **whitespace** (tabs and spaces): finds the tab hiding in your YAML |
| **`M-S`** | Toggle **soft wrapping** of long lines (display only; nothing is inserted into the file) |
| **`M-I`** | Toggle **auto-indent** (turn it **off before pasting**, Section 6) |
| **`M-O`** | Toggle converting typed tabs to spaces |
| **`M-Y`** | Toggle syntax highlighting |
| **`M-D`** | Word / line / character count |
| **`M-X`** | Hide the help bars for more room (toggle) |
| **`M-<` / `M->`** | Switch between open buffers (if you opened several files) |
| **`^L`** | Redraw the screen (after a messed-up terminal) |
| **`^T`** | Newer versions: **Execute** a command (insert its output). Older: spell-check |

---

## 3. Launch Flags and `~/.nanorc`

### Flags you'll actually use
```bash
nano +142 /etc/nginx/nginx.conf             # open at line 142 (jump to an error reported by 'nginx -t')
nano +142,10 file                           # line 142, column 10
nano -l /etc/hosts                          # show line numbers (--linenumbers)
nano -S file                                # soft-wrap long lines for display (--softwrap; old versions used -$)
nano -v /etc/postgresql/16/main/postgresql.conf   # VIEW mode: read-only, edits impossible (like 'view' in Vim)
nano -B /etc/fstab                          # keep a backup 'fstab~' when saving (--backup)
nano -w /etc/fstab                          # NO hard-wrapping (needed on OLD nano, Section 8)
nano -E -T 2 -i app.yaml                    # tabs converted to spaces (-E), tab size 2 (-T 2), auto-indent (-i)
nano -c -m file                             # always show cursor position (-c), enable mouse (-m)
nano -G file                                # lock files to warn about concurrent edits (--locking)
rnano file                                  # restricted mode: no shell, no other files (Advanced A4)
```

### A recommended `~/.nanorc` for YAML and sysadmin work
```nanorc
# ~/.nanorc  (or ~/.config/nano/nanorc on newer versions)
set linenumbers          # line numbers (errors from nginx -t, yamllint, python use them)
set tabsize 2            # a tab character is displayed 2 columns wide
set tabstospaces         # typed Tab becomes spaces: YAML and netplan forbid tab indentation
set constantshow         # always show line/column in the bottom bar
set softwrap             # wrap long lines visually, without inserting newlines
set whitespace "»·"      # characters shown when you toggle whitespace display (M-P)
set mouse                # optional: click to move the cursor (breaks easy terminal text selection)
# set autoindent         # see the paste warning in Section 6 before enabling
include "/usr/share/nano/*.nanorc"    # syntax highlighting: usually ALREADY included by /etc/nanorc
```
- **Do not copy settings your nano version doesn't know.** An unknown option makes Nano print `Error in ~/.nanorc … Unknown option` at startup and wait for Enter (or ignore the rest). Check `nano --version` and `man nanorc` on that machine.
- **System-wide config:** `/etc/nanorc` (both RHEL and Ubuntu). Per user: `~/.nanorc` (newer versions also read `~/.config/nano/nanorc`). `sudo nano` reads **root's** config, which may differ from yours; `sudoedit` uses **yours**.
- **`set tabstospaces` is global.** That's right for YAML but wrong for **Makefiles**, which need real tabs: use `M-V` then `Tab`, or toggle with `M-O`.

**Practice:**

- [ ] Open the file read-only with `nano -v sshd_config.practice`; try to type (you can't)
- [ ] Toggle line numbers (`M-N`), whitespace (`M-P`), soft-wrap (`M-S`), auto-indent (`M-I`)
- [ ] Insert a real tab into a file with `M-V` then `Tab`; see it with `M-P`
- [ ] Write the `~/.nanorc` from Section 3 and check that `Tab` inserts spaces

---

## 4. Editing System Files Safely with Nano

### 4.1 Edit root-owned files with `sudoedit`
```bash
export EDITOR=nano VISUAL=nano            # in ~/.bashrc: used by sudoedit, git, crontab, systemctl edit...
sudoedit /etc/ssh/sshd_config             # = sudo -e: the editor runs AS YOU on a temp copy, then root writes it back
SUDO_EDITOR=nano sudoedit /etc/hosts      # choose the editor for one command
sudo EDITOR=nano visudo                   # one-off editor for visudo
```
`sudo nano file` also works and is what most people type. `sudoedit` is the better habit: the editor runs unprivileged with **your** `~/.nanorc`, and a crash doesn't leave a root-owned `.save` file in `/etc`. Note: `sudo nano` as an allowed command in sudoers is effectively a root shell (Advanced A4).

### 4.2 You forgot `sudo` and Nano says "unwritable" or "Permission denied"
Nano warns `[ File '…' is unwritable ]` when you open it, and `Error writing …: Permission denied` when you save. **Don't quit and lose your edits.**
1. Press **`^O`** and save to a writable path instead: `/tmp/hosts.new` (or `~/hosts.new`).
2. Exit, then copy it into place with the right owner and mode:
   ```bash
   sudo install -m 644 -o root -g root /tmp/hosts.new /etc/hosts
   # or: sudo cp /tmp/hosts.new /etc/hosts   (then check ownership and, on RHEL, run: sudo restorecon -v /etc/hosts)
   ```
3. Next time, use `sudoedit`.

### 4.3 The safe-edit routine (works the same in any editor)
```bash
sudo cp -a /etc/ssh/sshd_config /etc/ssh/sshd_config.bak.$(date +%F_%H%M)   # 1. backup
sudoedit /etc/ssh/sshd_config                                               # 2. edit
sudo sshd -t && sudo systemctl reload sshd                                  # 3. VALIDATE, then reload (keep a 2nd SSH session open)
diff -u /etc/ssh/sshd_config.bak.* /etc/ssh/sshd_config                     # 4. review what changed
```
| File | Validate with |
| :--- | :--- |
| `sshd_config` | `sshd -t` |
| nginx / Apache | `nginx -t` · `apachectl configtest` (`apache2ctl` on Ubuntu) |
| sudoers | `visudo -c` (and **edit it only with `visudo`**) |
| `/etc/fstab` | `findmnt --verify` · `mount -a` (see [[Mounts]]) |
| systemd units | `systemd-analyze verify unit.service` · then `systemctl daemon-reload` |
| Netplan (Ubuntu) | `netplan generate`, then **`sudo netplan try`** (auto-rollback after 120 s if you lose connectivity). Netplan warns if the file is readable by others: `sudo chmod 600 /etc/netplan/*.yaml` |
| YAML in general | `yamllint file.yaml` · `python3 -c 'import yaml,sys; yaml.safe_load(open(sys.argv[1]))' file.yaml` |
| JSON | `jq . file.json > /dev/null` |

### 4.4 Nano as the editor inside other tools
| Tool | What it opens | Notes |
| :--- | :--- | :--- |
| `visudo` | `/etc/sudoers` (then checks syntax on exit) | Save with `^O Enter`, exit with `^X`. On an error: `What now?` → **`e`** edit again, **`x`** exit without saving, **`Q`** save anyway (dangerous) |
| `crontab -e` | Your crontab | Ubuntu asks once which editor (`select-editor`); RHEL uses `VISUAL`, then `EDITOR`, then `vi` |
| `systemctl edit UNIT` | A drop-in override file | Uses `SYSTEMD_EDITOR`, `EDITOR`, `VISUAL`, then falls back through a list of editors (often Nano before `vi`) |
| `git commit` | The commit message | `git config --global core.editor nano` |
| `sudoedit` | A root-owned file | Uses `SUDO_EDITOR`, `VISUAL`, then `EDITOR` |
| `vipw` / `vigr` | `/etc/passwd` / `/etc/group` with locking | Uses `EDITOR`; see [[Users and Groups]] |
| `less` | Press `v` to edit the file | Uses `VISUAL`/`EDITOR` |
| Bash | `Ctrl+x Ctrl+e` edits the current command line | Uses `VISUAL`/`EDITOR` |

---

> [!lab] Lab `nano-sshd-dropin`: A safe sshd change with a drop-in file
> With Nano, create `/etc/ssh/sshd_config.d/10-lab.conf` so that sshd refuses password logins and allows 3 authentication attempts, without touching the main `sshd_config`. Validate with `sshd -t`, and confirm the effective values with `sshd -T`.
>
> ```bash
> lab setup nano-sshd-dropin
> lab shell
> lab check nano-sshd-dropin
> ```
>
> - [ ] Lab `nano-sshd-dropin` passed

**Practice:**

- [ ] Verify `visudo`, `crontab -e`, `systemctl edit sshd`, and `git commit` open the editor you expect
- [ ] `sudoedit /etc/motd`: change it, save, check ownership with `ls -l`
- [ ] Open `/etc/hosts` **without** `sudo`, edit, and save elsewhere (`^O` → `/tmp/hosts.new`), then install it with `sudo install`
- [ ] Practice the safe-edit routine from 4.3 on `sshd_config` on a lab VM: backup → edit → `sshd -t` → reload → test from a second SSH session
- [ ] On Ubuntu, edit a Netplan file and test with `netplan try`

## 5. Versions: Why Nano Behaves Differently on Different Servers

Nano changed a lot over the years. **Check `nano --version` on any unfamiliar server** before you trust a shortcut.

| Distribution | Typical nano version (approx.) | What it means |
| :--- | :--- | :--- |
| CentOS 7 | 2.3.x | Hard-wraps long lines **by default** (use `-w`); fewer features |
| Ubuntu 18.04 / Debian 10 | 2.9 / 3.2 | Same hard-wrap default; older syntax and keys |
| **RHEL 8** | **2.9.x** | Hard-wrap default (use `-w`); **no** `M-3` comment toggle |
| Ubuntu 20.04 | 4.8 | No default hard-wrap; undo/redo; `-S` is soft-wrap |
| Debian 11 | 5.4 | Newer keys; comment toggle available |
| **RHEL 9** | **5.6.x** | Modern behavior |
| **Ubuntu 22.04 / 24.04, Debian 12** | **6.2 / 7.2 / 7.2** | Current: bracketed paste, `^/` for goto, minibar option |

*Rule of thumb:* **2.x** = assume hard-wrap, use `-w`; **4.x+** = no hard-wrap by default. In nanorc, old versions used `set nowrap`; newer ones use `set breaklonglines` to **enable** wrapping (off by default). Features I mention as "newer" (comment toggle `M-3`, bracketed paste, `^/`, `^T Execute`) may be missing on older systems: check `^G` help.

**Practice:**

- [ ] Comment and uncomment a block with `M-3` (if your version has it), or by hand
- [ ] Check `nano --version` on your Ubuntu and RHEL VMs; note the differences

---

## 6. Pasting into Nano (Without Making a Mess)

- **Auto-indent off (Nano's default):** pasting indented YAML works fine.
- **If you enabled `set autoindent`** (or launched with `-i`), pasted multi-line text can create the **same "staircase" indentation** you see in Vim. Press **`M-I`** to turn auto-indent **off**, paste, then turn it back on. Newer Nano versions with a modern terminal use **bracketed paste** and handle this automatically.
- **Typed Tabs** become spaces when `tabstospaces` is on. That includes **pasted** tab characters, which will corrupt a Makefile. Insert a real tab with `M-V` then `Tab`.
- **Big pastes over slow SSH or in tmux** can arrive in pieces: wait for the cursor to stop moving before pressing anything.
- **Never paste into a file you can't undo.** `M-U` undoes the paste on most versions, but only before you save. Take a backup first.
- **Passwords and keys:** Nano does not write swap files, but **`-B` backups (`file~`)**, emergency `.save` files, and your terminal scrollback can all retain secrets. Delete them afterwards.

---

> [!lab] Lab `nano-paste`: Paste a script without wrecking its indentation
> Copy the script below from this page and paste it into `nano /root/practice/diskwarn.py` on the lab machine. Depending on the Nano version and your settings, auto-indent can add extra spaces to every pasted line: check the result, fix it, and run it with `python3 /root/practice/diskwarn.py`.
>
> ```python
> import shutil
>
> for mount in ["/", "/var", "/home"]:
>     try:
>         usage = shutil.disk_usage(mount)
>     except FileNotFoundError:
>         continue
>     pct = usage.used * 100 // usage.total
>     if pct >= 0:
>         if pct >= 90:
>             print(f"{mount} {pct}% WARNING")
>         else:
>             print(f"{mount} {pct}%")
> ```
>
> ```bash
> lab setup nano-paste
> lab shell
> lab check nano-paste
> ```
>
> - [ ] Lab `nano-paste` passed

**Practice:**

- [ ] Launch with `-B` and confirm `file~` appears; delete it afterwards
- [ ] Simulate a crash: edit a file, `kill -HUP` the nano process from another terminal, and find the `.save` file

## 7. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu / Debian |
| :--- | :--- | :--- |
| Is `nano` installed? | **Usually yes** on RHEL 8/9 server installs. **Not** in minimal containers (UBI-minimal), some cloud images, or rescue shells. `sudo dnf install nano` | **Yes**, pre-installed (desktop and standard server) |
| Default editor when `EDITOR`/`VISUAL` are unset | **`vi`** (`vim-minimal`) | **`nano`**, via the `editor` alternative |
| Change your personal default | `export EDITOR=nano VISUAL=nano` in `~/.bashrc` | **`select-editor`** (writes `~/.selected_editor`) or the same exports |
| Change the system default | `export` in `/etc/profile.d/editor.sh` (an admin-created file) | `sudo update-alternatives --config editor` |
| Config file | `/etc/nanorc`, `~/.nanorc` | `/etc/nanorc`, `~/.nanorc` |
| Syntax files | `/usr/share/nano/*.nanorc` (included by `/etc/nanorc`) | `/usr/share/nano/*.nanorc` (check that `/etc/nanorc` includes them) |
| Rescue / initramfs shell | `vi` only, usually no Nano | BusyBox `vi`, usually no Nano |
| After saving a **new** file in a labelled directory | **SELinux:** run `restorecon -Rv path` if the label is wrong (see [[File Permissions]]) | AppArmor does not label files |

**Practice:**

- [ ] Ubuntu: run `select-editor`, then `update-alternatives --display editor`. RHEL: `echo $EDITOR`, then set `EDITOR=nano` and test `crontab -e`

---

## 8. What You Will Stumble Upon at Work (Real-World Traps)

1. **Hard-wrapped long lines on old Nano.** On Nano 2.x/3.x a long line is **split with a real newline** as you type unless you launch with **`nano -w`**. That silently breaks `/etc/fstab`, `/etc/sudoers`, `~/.ssh/authorized_keys` (a key split across two lines is a broken key), long `ExecStart=` lines, and kernel command lines. Habit on unfamiliar or legacy servers: **`nano -w`**, and `sshd -t` / `visudo -c` / `mount -a` afterwards.
2. **Nano not installed.** Minimal RHEL containers, Alpine, and rescue modes have `vi` (or BusyBox `vi`) only. Don't rely on Nano alone. Learn [[Vim]]'s basics.
3. **Alt/Meta shortcuts don't work.** Over SSH from macOS Terminal, web consoles, or some terminal multiplexers, `Alt` isn't sent as Meta. Press **`Esc`**, release, then the key. Or enable "Option as Meta".
4. **Different `^_`/`^/` keys.** Go-to-line is awkward on many keyboards. Use **`M-G`**, or launch with `nano +LINE file`.
5. **Windows line endings.** A file edited on Windows shows `[ Read 20 lines (Converted from DOS format) ]` at the bottom. That message is **normal**: Nano converts on load, and **saves back as DOS** (use `M-D` in the `^O` prompt to turn it off). Shell scripts with `\r` fail with `bad interpreter: /bin/bash^M`. Fix with `dos2unix` or `sed -i 's/\r$//' file`.
6. **Lines that look wrapped but aren't.** With soft-wrap (`-S` / `M-S`) a long line looks like several lines. Line numbers show what is really one line. Without it, long lines scroll sideways.
7. **No lock files by default.** Unlike Vim's swap files, Nano **does not warn** if two admins edit the same file; the last save wins. `nano -G` / `set locking` adds vim-style lock files (`.file.swp`). A crashed or killed Nano may leave **`file.save`** (emergency save) in the current directory: check for it.
8. **Backups in the wrong place.** `-B` creates `file~` **in the same directory**. In directories where every file is loaded (`/etc/cron.d`, `/etc/profile.d`, some `*.d/` directories) a stray backup can be read as live config. Delete it, or keep backups in `/root/backups/`.
9. **Unsaved work lost.** `^X` then **`N`** discards everything. `^C` at that prompt cancels the exit. The `Modified` flag in the top bar shows unsaved changes.
10. **Wrong file name on save.** If you opened `/etc/hosts` and then edited the name in the `^O` prompt, you saved a *different* file. Always press **`Enter` on the name you see**, unless you intend to save elsewhere.
11. **YAML broken by tabs or inconsistent spaces.** Turn on `M-P` (whitespace display), keep `tabstospaces`, and validate (`yamllint`, `netplan generate`, `ansible-playbook --syntax-check`, `kubectl apply --dry-run=client`).
12. **Locking yourself out.** Editing `sshd_config`, PAM, firewall rules, or Netplan over SSH: **backup → keep a second session open → validate → reload (not restart) → test from a new session.** Use `netplan try` on Ubuntu.
13. **Huge files.** Nano loads the whole file into memory and is slow on multi-GB logs. Use `less`, `tail`, and `grep` for logs.

---

## 9. Legacy vs. Modern Patterns You Will Encounter at Work

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| `sudo nano /etc/…` | `sudoedit /etc/…` | Editor runs as you, safer, audited |
| `nano -w` everywhere "just in case" | Not needed on Nano 4.0+ (no hard-wrap by default) | Still a smart reflex on CentOS 7 / RHEL 8 era hosts |
| `^T` spell-check in older versions | `^T` is **Execute** in newer versions; spelling and linting are optional features | Check the bottom bar |
| `^6` to set the mark | `M-A` | Newer keybinding (both mean "set mark") |
| Editing main config files by hand | Drop-in files (`/etc/ssh/sshd_config.d/`, `systemctl edit`), or Ansible `lineinfile` / `template` | Small, reviewable, survives package upgrades |
| Hand-edited production file, no record | Edit in Git and deploy via CI / config management; at least `diff -u` against the backup | Audit trail and rollback |
| Plain `crontab` edits | Ubuntu `select-editor` once; or `systemd` timers | Fewer surprises |
| Heavy per-user `.nanorc` | Keep it minimal on servers; extra setup only on your workstation | Servers are shared and ephemeral |

**Practice:**

- [ ] Mark a block with `M-A`, copy with `M-6`, paste with `^U`, undo with `M-U`, redo with `M-E`

---

## 10. Vim vs. Nano: When Sysadmins Use Each

| Scenario | Best choice | Why |
| :--- | :--- | :--- |
| **Minimal RHEL host, Alpine container, rescue shell** | **[[Vim]] (`vi`)** | Nano may not exist; `vi` always does |
| **Bulk edits** (regex replace across a file, columns, jumping braces, macros) | **[[Vim]]** | `:%s///gc`, `Ctrl+v`, `%`, `:g` are far faster |
| **Quick one-line edit on Ubuntu/Debian**, or screen-sharing with someone new | **Nano** | No modes; the commands are on screen |
| **Pasting a block of text** | **Either**, if you handle auto-indent | Nano: `M-I` off. Vim: press `i` first (or bracketed paste). See [[Vim]] Section 6 |
| **Exam** (RHCSA, LFCS) | **The one you know best** | Speed and validation matter more than the editor |
| **Editing over a flaky connection** | **Either**; edit a local copy and copy it back for big changes | Fewer round-trips |

**Practice:**

- [ ] Search with `^W`, repeat with `M-W`; replace with `^\` and answer `Y`, `N`, and `A`

---

## 11. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Expecting `^S` to behave like other editors.** Use **`^O`** to save. (Newer versions also accept `^S`, but don't count on it.)
> 2. **Confusing `^K` with delete.** It **cuts** (so `^U` pastes it back), and repeated `^K` stacks lines into the cut buffer. A later `^K` of something else starts a fresh buffer.
> 3. **Pressing `^X` and `N`** by habit, discarding all changes.
> 4. **Hard-wrap on old Nano** (no `-w`), splitting a long line in `fstab`, `sudoers`, or an SSH key.
> 5. **Editing live production files without a backup and without validating** (`sshd -t`, `visudo -c`, `nginx -t`, `mount -a`).
> 6. **Using `sudo nano` on files owned by the system, then wondering why root-owned backups and `.save` files appear.** Prefer `sudoedit`.
> 7. **Relying on Nano alone** and getting stranded on a host that only has `vi`.
> 8. **Alt shortcuts silently failing** over SSH: use `Esc` then the key.
> 9. **Letting `tabstospaces` break a Makefile.**
> 10. **Pasting with `autoindent` on**, ending with staircase YAML.
> 11. **Using `^J` (justify) on a config file**, which re-wraps paragraphs.
> 12. **Saving to a different file name by accident** in the `^O` prompt.
> 13. **Leaving the `file~` backup** in a directory whose files are all loaded.
> 14. **Using Nano's search for text with special characters in regex mode** (`M-R` toggled on) without escaping: `.` matches anything.

**Practice:**

- [ ] Open `app.yaml`, change a value, save with `^O` `Enter`, exit with `^X`
- [ ] Make a change and exit with `^X` → `N`; confirm the file is unchanged
- [ ] Cut a line (`^K`), paste it elsewhere (`^U`); cut three lines with three `^K`s and paste them together

---

## 12. Self-Check Questions

> [!question]- 1. How do you save and exit in Nano? Exit and discard changes?
> `^O`, `Enter`, then `^X`. For discard: `^X`, then **`N`**.

> [!question]- 2. What does `^` mean in Nano's bottom bar? What does `M-`?
> `^` is `Ctrl`; `M-` is `Alt` (Meta). If Alt doesn't work, press `Esc` then the letter.

> [!question]- 3. How do you jump to line 142 in Nano?
> Launch with `nano +142 file`, or press `M-G` / `^_` (newer versions: `^/`) and type `142`.

> [!question]- 4. How do you copy three lines and paste them elsewhere?
> `M-A` to set the mark, move down to select, `M-6` to copy, move, then `^U` to paste.

> [!question]- 5. What does `^K` do?
> Cuts the current line (or selection) into the cut buffer; `^U` pastes it. Repeated `^K` stacks lines.

> [!question]- 6. How do you replace a string and approve each change?
> `^\` (or `M-R`): enter the search text, the replacement, then press `Y`/`N` per match, or `A` for all.

> [!question]- 7. Why can an old Nano break `/etc/fstab` or an SSH key, and how do you prevent it?
> Nano 2.x/3.x hard-wraps long lines by inserting a real newline. Launch with `nano -w` (and validate with `mount -a` / `sshd -t`).

> [!question]- 8. You edited `/etc/hosts` without `sudo`. How do you not lose your work?
> `^O`, save to `/tmp/hosts.new`, exit, then `sudo install -m 644 -o root -g root /tmp/hosts.new /etc/hosts`. Use `sudoedit` next time.

> [!question]- 9. How do you make `crontab -e` open Nano on Ubuntu? On RHEL?
> Ubuntu: `select-editor`. RHEL: `export EDITOR=nano VISUAL=nano` (since the default is `vi`).

> [!question]- 10. Why is `sudoedit` better than `sudo nano`?
> The editor runs as you with your own config, no root-owned stray files, and the action is logged as `sudoedit`.

> [!question]- 11. A pasted YAML block shows up as a staircase. Why, and what do you do?
> Auto-indent is on and re-indents each pasted line. Toggle it off with `M-I` before pasting.

> [!question]- 12. What do you do before reloading a service after editing its config?
> Back up the file, validate with the service's checker (`nginx -t`, `sshd -t`, `visudo -c`, `mount -a`…), reload (not restart), and test from a second session.

> [!question]- 13. When is Vim a better choice than Nano?
> On minimal systems and rescue shells where only `vi` exists, and for bulk edits (regex replace, block edits, macros).

---

## 13. Advanced (Read After You're Comfortable With Sections 1–13)

> [!info] This section is optional for now
> Customization, macros, linters, multiple buffers, and security.

### A1. Multiple buffers and quick file work
```bash
nano file1 file2        # open both; switch with M-< and M->  (or Alt+, / Alt+.)
nano -F file            # enable multibuffer mode (Ctrl+R reads into a new buffer by default)
```
`^R` then `M-F` reads a file into a new buffer. `^X` closes only the current buffer when several are open.

### A2. Macros, bookmarks, and positions
- **Macros (newer versions):** `M-:` starts/stops recording, `M-;` replays. Handy for repeating an edit on a few lines.
- `set positionlog` remembers where you were in each file; `set historylog` remembers searches.
- `set linenumbers`, `set stateflags`, `set minibar` (newer) make the status line more informative.

### A3. Custom syntax and key bindings in `~/.nanorc`
```nanorc
bind ^S savefile main                    # Ctrl+S saves (some versions already do)
bind ^Z undo main                        # example: remap a key (be careful with terminal conventions)
extendsyntax sh color brightgreen "\<sudo\>"     # highlight an extra word in shell scripts
syntax "log" "\.log$"                    # define a tiny syntax for .log files
color brightred "\<(ERROR\|FATAL)\>"
```
Per-file-type tab behavior: use `extendsyntax makefile tabgives "	"` (a literal tab) so Makefiles keep real tabs while YAML gets spaces. Check `man nanorc` for your version, because directive names have changed.

### A4. Security: Nano and privilege escalation
- Nano can run shell commands (**`^T` Execute**, and `^R` followed by the execute key) and read arbitrary files. **If a sudoers rule lets a user run `nano` as root, that user effectively has root** (GTFOBins-style). Grant **`sudoedit /path/file`** for a specific file instead.
- **`rnano`** / `nano -R` starts in **restricted mode**: no command execution, no reading other files, no saving under a different name. It's a mitigation, not a sandbox. Combine with the least privilege principle.
- **Backups, `.save` files, and shell history** can leak secrets: set `umask 077` and clean up after editing credentials. Don't paste passwords into files you don't need to.
- Keep the editor in `EDITOR` consistent between interactive use and automation (cron jobs and CI have no `EDITOR`; use `sed`, `tee`, or templates).

### A5. Scripting instead of editing
Prefer non-interactive tools when automating:
```bash
sudo sed -i.bak -E 's/^#?PermitRootLogin.*/PermitRootLogin no/' /etc/ssh/sshd_config.d/10-hardening.conf
echo 'PermitRootLogin no' | sudo tee /etc/ssh/sshd_config.d/10-hardening.conf >/dev/null
sudo sshd -t && sudo systemctl reload sshd        # always validate
```
In real environments use **Ansible** (`lineinfile`, `blockinfile`, `template`) so the change is repeatable and reviewable.

**Practice:**

- [ ] Insert another file with `^R`; then with `M-F` into a new buffer, and switch with `M-<` / `M->`

---

## Quick Cheat Sheet

| Goal | Keys / command |
| :--- | :--- |
| Open | `nano FILE` · `nano +N FILE` · `nano -l FILE` · `nano -v FILE` (read-only) · `nano -w FILE` (no hard-wrap, old versions) · `nano -B FILE` (backup) |
| Save | **`^O`**, then `Enter` |
| Exit | **`^X`** (then `Y` / `N` / `^C`) |
| Cancel a prompt | `^C` |
| Help | `^G` |
| Go to line | `M-G` or `^_` (`^/` on newer) |
| Search / next / replace | `^W` · `M-W` · `^\` or `M-R` |
| Cut / copy / paste | `^K` · `M-6` · `^U` |
| Select | `M-A`, then move |
| Undo / redo | `M-U` / `M-E` |
| Indent / unindent / comment | `M-}` / `M-{` / `M-3` (newer) |
| Insert a file / run a command | `^R` · `^T` (newer) |
| Toggle numbers / whitespace / wrap / auto-indent | `M-N` · `M-P` · `M-S` · `M-I` |
| Literal key (e.g. Tab) | `M-V` |
| Alt doesn't work | `Esc`, release, then the key |
| Root-owned file | `sudoedit FILE` · if forgotten: `^O` → `/tmp/x`, then `sudo install` |
| Default editor | Ubuntu: `select-editor` · system: `sudo update-alternatives --config editor` · any distro: `export EDITOR=nano VISUAL=nano` |
| Which version? | `nano --version` |
| Validate | `sshd -t` · `nginx -t` · `visudo -c` · `mount -a` · `systemd-analyze verify` · `netplan try` · `yamllint` |

---

## Connections
- **Parent:** [[02 - Editing Files]]
- **Sibling Sub-Node:** [[Vim]]
- **Related Spine Notes:** [[01 - Navigation Basics]], [[03 - Shell and Other Basics]]
