---
title: "Vim"
parent: "[[02 - Editing Files]]"
status: sub-node
aliases:
  - "Vim (and vi)"
tags: [devops, linux, vim, vi, editors, cli, sysadmin, yaml]
category: Linux Roadmap
verified: 2026-12-14
---

# Vim (and `vi`)

**Parent:** [[02 - Editing Files]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> **`vi`** is on virtually every Unix and Linux system ever installed: servers, rescue shells, recovery mode, minimal containers. **Vim** (*Vi IMproved*) is its much better descendant and the editor most admins reach for. You don't need to make Vim an IDE. You need to be able to **open a file, find the right place, change it precisely, save, quit, and not break anything**, over a slow SSH connection, on a machine that may only have a stripped-down `vi`. The skill that pays off most is knowing the **safe workflow** around the editor: use `sudoedit`, take a backup, **validate the config before reloading** (`nginx -t`, `sshd -t`, `visudo -c`), and keep a second session open when you edit anything that can lock you out.

> [!abstract] What you will be able to do after this note
> - **Open, edit, save, and quit** in Vim (including the famous "how do I exit?"), and understand the modes
> - Move quickly (words, lines, search, jump to a line number) and edit with the **operator + motion** grammar
> - Copy, paste, undo, redo, repeat, search and replace, and comment out blocks
> - Edit **root-owned files** safely (`sudoedit`, `:w !sudo tee`), recover from **swap files** and crashes
> - Avoid the classic traps: pasted-YAML staircase, tabs in YAML, Windows line endings, frozen terminal (`Ctrl+s`)
> - Know the differences between **`vi` / `vim-minimal` / `vim.tiny` / full `vim` / BusyBox `vi` / Neovim**, and set up a sane `~/.vimrc`
> - Validate edits and use Vim inside other tools (`crontab -e`, `visudo`, `systemctl edit`, `git`, `kubectl edit`)

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | **Create and edit text files** (explicit objective): every task on the exam involves editing configuration files; `vi`/`vim` are the standard tools (see [[Nano]] for the alternative) |
> | **CompTIA Linux+ (XK0-006)** | **1.5** Shell operations. Topics: System Management / Scripting: editing files with `vi`/`vim` and `nano`; setting `EDITOR`; configuration file editing in troubleshooting scenarios |
> | **LPIC-1 (v5.0)** | **103.8** Basic file editing. Topics: `vi` editing: `i`, `o`, `a`, `c`, `d`, `p`, `y`, `dd`, `yy`, `/`, `?`, `h j k l`, `ZZ`, `:w!`, `:q!`, `:e!` |
> | **LFCS** | Not a listed competency in the current curriculum; assumed background for its hands-on tasks |

> [!warning] Exam tip
> Learn the **plain `vi` basics** so well they're automatic, because on a rescue shell or a minimal system you may get **`vi` only** (no syntax colors, no visual mode, maybe no undo beyond one level). Know exactly: **`Esc`**, **`i` / `a` / `o`**, **`dd` / `yy` / `p`**, **`u`**, **`/text`** then **`n`**, **`:w`**, **`:q!`**, **`:wq`** / **`ZZ`**, **`:set nu`**, **`:123`** (go to line). Save time on the exam by editing **small, exact lines**; after every change run the relevant test (`sshd -t`, `visudo -c`, `mount -a`, `systemctl daemon-reload`).

---

## 0. Set Up a Practice Area

```bash
# Which vi/vim do you actually have? This matters (Section 7).
readlink -f "$(command -v vi)"            # /usr/bin/vim.tiny? /usr/libexec/vi (vim-minimal)? /usr/bin/vim?
vim --version | head -n 3                 # version; look at features: +syntax? +visual? +clipboard?
vim --version | grep -oE '[-+](syntax|visual|eval|clipboard)\b' | sort -u

sudo dnf install -y vim-enhanced          # RHEL: gives 'vim', 'vimtutor', syntax files (EPEL not needed)
sudo apt install -y vim                   # Ubuntu: replaces vim-tiny's limits; includes vimtutor

mkdir -p ~/lab-vim && cd ~/lab-vim
cp /etc/ssh/sshd_config ./sshd_config.practice        # practice on COPIES, never on live configs
cat > app.yaml <<'EOF'
server:
  host: 10.0.1.10
  port: 8080
  workers: 4
database:
  url: "postgres://app:secret@10.0.1.20:5432/appdb"
  pool: 10
EOF
vimtutor                                  # a 30-minute interactive lesson: do it once, today
```

---

## 1. Modes: How Vim Works

Vim is **modal**: the same key does different things depending on the **mode**. That's the part that confuses beginners, and it's the source of Vim's power.

```
                     ┌───────────────────────────┐
           ┌────────►│       NORMAL MODE         │◄────────┐
           │         │  (Default: Move, Delete,  │         │
      Esc or Ctrl+[  │   Yank, Undo, Search)     │   Esc or Ctrl+[
           │         └───┬───────────────────┬───┘         │
           │             │ i, a, o, I, A, O  │ v, V, Ctrl+v│
           │             ▼                   ▼             │
  ┌──────────────────────────┐           ┌──────────────────────────┐
  │       INSERT MODE        │           │       VISUAL MODE        │
  │ (Typing inserts literal  │           │ (Highlight Char, Line,   │
  │  text into buffer)       │           │  or Vertical Block)      │
  └──────────────────────────┘           └──────────────────────────┘
                         │                   │
                         └─────────┬─────────┘
                                   │ : (from Normal Mode)
                                   ▼
                     ┌───────────────────────────┐
                     │     COMMAND-LINE MODE     │
                     │ (:w, :q!, :%s/a/b/g, :set)│
                     └───────────────────────────┘
```

| Mode | How you get there | What it's for | Status line shows |
| :--- | :--- | :--- | :--- |
| **Normal** | `Esc` (or `Ctrl+[`) from anywhere | Moving, deleting, copying, searching: **keys are commands** | (nothing) |
| **Insert** | `i`, `a`, `o`, `I`, `A`, `O`, `cw`… | Typing text | `-- INSERT --` |
| **Visual** | `v` (characters), `V` (lines), `Ctrl+v` (block) | Select text, then apply an operator | `-- VISUAL --` |
| **Command-line** | `:` (also `/` and `?` for search) | Save, quit, replace, settings, run shell commands | `:` at the bottom |
| **Replace** | `R` | Type over existing characters | `-- REPLACE --` |

> [!note] Modal editing is powerful, not "safe"
> The common claim that Vim "can't corrupt a file on accidental keystrokes" is **wrong in practice**: in Normal mode every key is a command, so leaning on the keyboard or **pasting while in Normal mode** can delete, change, or rearrange text. What *does* protect you: **nothing is written until you `:w`**, **`u` undoes** nearly anything, and `:q!` throws all changes away. When in doubt, press **`Esc`** (twice is harmless) and look at the bottom-left for the mode.

### The survival kit: get in, get out
| Goal | Keys |
| :--- | :--- |
| Open a file | `vim file` · `vim +142 file` (at line 142) · `vim +/pattern file` (at first match) · `vim -R file` or `view file` (read-only) |
| Start typing | `i` (before cursor) · `a` (after) · `o` (new line below) |
| Stop typing | **`Esc`** |
| **Save** | `:w` |
| **Save and quit** | `:wq` · `:x` (writes only if changed) · **`ZZ`** (same, Normal mode) |
| **Quit** | `:q` (refuses if unsaved changes: `E37`) |
| **Quit and discard** | **`:q!`** · `ZQ` |
| Save as / write a copy | `:w newname` · `:sav newname` |
| Reload file from disk (discard edits) | `:e!` |
| Suspend Vim (to the shell) | `Ctrl+z`, then `fg` to return |

The **`!`** after a command means "force / don't ask" (`:w!`, `:q!`, `:e!`).

---

> [!lab] Lab `vim-first-edit`: Fix a file in Vim
> Open `/root/practice/motd.txt` in Vim. Fix the three typos (Welcom, servr, Mantenance), delete the line `THIS LINE MUST GO`, add a last line `Be kind to the servers.`, then save and quit.
>
> ```bash
> lab setup vim-first-edit
> lab shell
> lab check vim-first-edit
> ```
>
> - [ ] Lab `vim-first-edit` passed

## 2. Production Sysadmin Cheat Sheet (Motions, Operators, Text Objects)

Vim edits follow a composable grammar: **`[Count] + [Operator] + [Motion or Text Object]`**. Learn a few operators and a few motions, and you get dozens of commands for free:
- **Operators:** `d` delete · `c` change (delete + insert) · `y` yank (copy) · `>` indent right · `<` indent left · `=` re-indent · `gu`/`gU` lower/upper case · `!` filter through a command
- **Motions:** `w` word · `b` back · `e` end of word · `$` end of line · `0` start of line · `}` next paragraph · `G` end of file · `/text` search …
- **Examples:** `d3w` delete 3 words · `c$` change to end of line · `y}` copy to next blank line · `dG` delete to end of file · `>}` indent a paragraph · `ci"` change inside double quotes. **Doubling the operator works on the whole line:** `dd`, `yy`, `cc`, `>>`.

### Fast navigation
| Keystroke | Action | Sysadmin scenario |
| :--- | :--- | :--- |
| `h` `j` `k` `l` | Left, down, up, right | Works everywhere, even over a broken terminal where arrow keys print letters |
| **`w` / `b` / `e`** | Next word / previous word / end of word (`W` `B` `E`: space-separated "WORDs") | Stepping across IPs, flags, hostnames |
| **`0` / `^` / `$`** | Start of line / first non-blank / end of line | The end of a long kernel line in `/etc/default/grub` |
| **`gg` / `G` / `42G` / `:42`** | Top / bottom / go to line 42 | Jump to line 142 reported by `nginx -t` or `visudo`: **`:142`** |
| **`Ctrl+d` / `Ctrl+u`** | Half page down / up (`Ctrl+f` / `Ctrl+b` full page) | Scanning long files |
| `{` / `}` | Previous / next blank-line-separated paragraph (a config block) | Moving between `server {}` blocks |
| **`%`** | Jump to the matching `()` `[]` `{}` | Checking nested braces in `nginx.conf` |
| `f,` / `t,` / `;` / `,` | Jump **to** / **before** the next `,` on the line / repeat forward / back | Fast moves inside one line |
| `Ctrl+o` / `Ctrl+i` | Jump back / forward through your jump history | Return after a search or `gg` |
| `H` / `M` / `L` | Top / middle / bottom of the screen | |
| `zz` / `zt` / `zb` | Scroll so the cursor line is centered / top / bottom | |
| `gd` / `*` / `#` | Go to local definition / search word under cursor forward / backward | `*` on a variable name or an IP address |

### Surgical editing and text objects
| Keystroke | Action | Sysadmin scenario |
| :--- | :--- | :--- |
| **`i` / `a` / `o` / `O`** | Insert before / append after / open line below / above | Add a directive inside a block |
| **`I` / `A`** | Insert at start of line / append at end of line | Add an option at the end of a `GRUB_CMDLINE_LINUX` line |
| **`x` / `X`** | Delete character under / before cursor | |
| **`r` + char / `R`** | Replace one character / overwrite mode | Fix a typo (`rX`) |
| **`dd` / `5dd` / `D`** | Delete line / 5 lines / delete to end of line | Remove stale upstream servers |
| **`cw` / `cc` / `C`** | Change word / change line / change to end of line | Change a value |
| **`ciw` / `ci"` / `ci'` / `ci(` / `ci{`** | **C**hange **i**nside word / quotes / parentheses / braces | Replace a connection string without touching quotes |
| `da"` / `dap` / `dit` | Delete **a**round quotes (including them) / a paragraph / inside an HTML/XML tag | |
| **`yy` / `5yy` / `yw`** | Yank (copy) line / 5 lines / word | |
| **`p` / `P`** | Paste after (below) / before (above) the cursor | Duplicate a `location {}` block: `yap` then `p` |
| **`.`** | **Repeat the last change** | Make the same edit on 15 lines: change once, then `n.` (next match, repeat) |
| **`u` / `Ctrl+r`** | Undo / redo (Vim keeps an **undo tree**; `U` undoes changes to the whole line) | Revert a bad edit before `:w` |
| `J` | Join the next line onto this one | |
| `~` | Toggle case of the character | |
| `>>` / `<<` | Indent / outdent the line (uses `shiftwidth`) | YAML nesting |
| **`Ctrl+a` / `Ctrl+x`** | **Increment / decrement the number** under or after the cursor | Bump a port or version (`5 Ctrl+a`). *(Inside GNU `screen` the prefix is `Ctrl+a`: press it twice)* |
| `:set list` | Show tabs (`^I`) and line ends (`$`) | Find tabs hiding in YAML or `/etc/fstab` |

### Registers, marks, and macros (the next level, quickly)
- **Registers:** `"ayy` yanks into register `a`, `"ap` pastes it; `"0` holds the last yank, `"_dd` deletes **without** overwriting your paste buffer. `:reg` lists them. (A plain `dd` replaces the unnamed register, which surprises people who then paste their earlier copy: use `"0p` for the last yank.)
- **Marks:** `ma` sets mark `a`; `` `a `` jumps there; `''` jumps back to where you were.
- **Macros:** `qa` starts recording into `a`, do your edits, `q` stops; `@a` replays, `20@a` replays 20 times, `@@` repeats the last one. Ideal for "do this to every line": `qa` `0` `i# ` `Esc` `j` `q` then `20@a`. *(An accidental `q` starts recording: the status line shows `recording @a`; press `q` again to stop.)*

---

> [!lab] Lab `vim-operators`: Operators and text objects
> In `/root/practice/app.conf`: change the name to `orders-prod` (try `ci"`), delete the whole `[legacy]` section with its nine options in one command, change `debug` to `warning`, and move the `workers` line above `listen` (`dd` then `P`). Use counts and text objects, not the arrow keys.
>
> ```bash
> lab setup vim-operators
> lab shell
> lab check vim-operators
> ```
>
> - [ ] Lab `vim-operators` passed

## 3. Visual Mode and Comment/Uncomment

- **`v`** selects characters, **`V`** whole lines, **`Ctrl+v`** a rectangular **block**. Then apply an operator: `d`, `y`, `>`, `c`, `:s/…`.
- **`gv`** reselects the last selection.

### Commenting 20 lines with visual block (no plugin)
1. Put the cursor on the first character of the first line (`^`).
2. **`Ctrl+v`**, then **`j`** (or `19j`) to select down the lines.
3. **`I`** (capital i), type **`# `**, then **`Esc`**. Vim inserts `# ` on **every** selected line **only after you press `Esc`**.
4. To **uncomment**: `Ctrl+v`, select the `# ` columns (`j`, then `l` for the width), press **`x`**.
- Append at the end of every line (e.g. add `;`): `Ctrl+v`, select, **`$`**, **`A`**, type, `Esc`.

### The same with ex commands (works in any `vi`, including the tiny ones)
```vim
:10,30s/^/# /              " comment lines 10 to 30
:10,30s/^# //              " uncomment them
:10,30s/^\(\s*\)/\1# /     " comment but keep the indentation in front of the #
:.,+9s/^/# /               " comment this line and the next 9
:'<,'>s/^/# /              " on the current visual selection (Vim types '<,'> for you after ':' in Visual mode)
```

---

> [!lab] Lab `vim-comment-block`: Comment out one block, uncomment another
> In `/root/practice/site.conf`, comment out the six `/old` location lines with `#` at the start of each line, and uncomment the four `/new` ones. Do each block in one go (visual block `Ctrl-v`, or a range substitute), not line by line.
>
> ```bash
> lab setup vim-comment-block
> lab shell
> lab check vim-comment-block
> ```
>
> - [ ] Lab `vim-comment-block` passed

## 4. Search, Replace & Global Commands

```vim
/upstream_timeout          " search forward; n = next, N = previous
?error                     " search backward
*   #                      " search the exact word under the cursor, forward / backward
:noh                       " clear the search highlighting
:set ignorecase smartcase  " case-insensitive unless you type a capital letter

" Replace on the whole file (%): s/pattern/replacement/flags
:%s/10\.0\.1\.10/10.0.1.25/g       " every occurrence in the file (\. = literal dot)
:%s/staging/production/gc          " ...asking for confirmation: y = yes, n = no, a = all, q = quit, l = this one then stop
:s/foo/bar/                        " only the current line, first match
:10,20s/foo/bar/g                  " only lines 10 to 20
:%s/\s\+$//e                       " strip trailing whitespace (e = no error if none)
:%s/\r$//e                         " remove Windows carriage returns (^M)
:%s#/var/log#/srv/log#g            " any delimiter works: handy when the pattern contains slashes
```
```vim
" Global command: :g/pattern/command  (run a command on every matching line)
:g/^\s*#/d                 " delete comment lines, including INDENTED comments
:g/^\s*$/d                 " delete blank (and whitespace-only) lines
:g/^\s*\(#\|$\)/d          " both at once: show only the active settings of a noisy config
:v/pattern/d               " keep ONLY lines matching pattern (v = invert)
:g/server_name/normal A;   " run a Normal-mode command on matching lines (append ';')
:g/^/m0                    " reverse the order of all lines (a classic)
```
> [!tip] Reading a noisy config
> Don't mangle the real file to read it: `grep -vE '^\s*(#|$)' /etc/ssh/sshd_config`, `sshd -T` (effective config), or open it read-only (`view`) and use `:g` freely (you can't save by accident).

**Regex notes:** Vim's default "magic" mode needs backslashes for `\+`, `\?`, `\|`, `\(…\)`, `\{n,m\}`. Start a pattern with **`\v`** ("very magic") for normal-looking regex: `:%s/\v(\d+)\.(\d+)/\2.\1/`. Use `\<word\>` for whole words.

### Working with lists and command output
```vim
:sort                      " sort all lines (:sort u = unique; :sort n = numeric)
:%!column -t               " run the buffer through column -t (aligns columns): any filter works
:r !hostname               " insert the OUTPUT of a command below the cursor
:r !date -I
:.!tr 'a-z' 'A-Z'          " replace the current line with the command's output
!!ls -l                    " Normal mode: replace the current line with command output (same as :.!)
:w !sh                     " (careful) run the buffer's text as shell commands
:!systemctl status sshd    " run a command, show output, press Enter to return
```

---

> [!lab] Lab `vim-substitute`: Replace and delete across a long file
> `/root/practice/pools.conf` has 280 lines. Change `db-old` to `db-new` on the `upstream` lines only (the comments must keep saying db-old), and delete every line that starts with `#debug`. Two commands are enough: a `:g` with a substitute, and a `:g` with `d`.
>
> ```bash
> lab setup vim-substitute
> lab shell
> lab check vim-substitute
> ```
>
> - [ ] Lab `vim-substitute` passed

## 5. Windows, Buffers, and Comparing Files

```vim
:e /etc/hosts              " open another file in this window (buffer)
:ls   :b2   :bn   :bp      " list buffers / go to buffer 2 / next / previous (:bd closes)
:split file    :vsplit file    " horizontal / vertical split
Ctrl+w w   Ctrl+w h/j/k/l   " move between windows;  Ctrl+w q = close;  Ctrl+w o = only this one
:tabnew file   gt   gT      " tabs (less used than splits)
```
```bash
vim -d /etc/ssh/sshd_config sshd_config.practice     # or: vimdiff a b  -- side-by-side diff; ]c next change, dp put, do obtain, :diffupdate
vim -O file1 file2                                    # open in vertical splits
vim file1 file2    # then :n and :prev to switch
```
`:DiffOrig` (defined by Vim's default settings on many builds; otherwise see Advanced A4) compares your buffer with the saved file: a great way to **review your own changes** before `:w`.

---

## 6. Pasting, Indentation, and YAML Without Tears

### The paste problem
Pasting multi-line text into Vim over SSH can create **"staircase" indentation**, because `autoindent` re-indents every line you "type". Worse, **if you paste while in Normal mode**, each pasted character is a **command**: the file gets mangled.
1. **Always press `i` first** (Insert mode) before pasting.
2. **Modern Vim (8.0.210+) with a modern terminal** uses **bracketed paste** automatically, so a paste arrives as one block and is safe (also inside tmux if bracketed paste is passed through).
3. **Classic `vi`, vim.tiny, serial consoles, or a terminal that doesn't support it:** run **`:set paste`** → press `i` → paste → `Esc` → **`:set nopaste`**.
4. **Neovim** handles pasting natively; `:set paste` isn't needed there.

### Re-indenting and detecting tabs
```vim
:set list                  " tabs show as ^I, line ends as $: find invisible problems
:set expandtab | retab     " convert existing tabs to spaces (:retab! also converts runs of spaces if noexpandtab)
>} / <}  /  3>>            " shift a block / 3 lines (uses shiftwidth)
gg=G                       " re-indent the WHOLE file by Vim's rules: avoid on production configs (it may change structure)
:set ff?                   " fileformat: unix / dos (Windows line endings show as ^M)
:set ff=unix               " convert dos → unix on save
```

### A recommended minimal `~/.vimrc` for sysadmin/DevOps work
```vim
" ~/.vimrc
set nocompatible              " no vi-compatibility quirks (also makes arrow keys work in Insert mode)
syntax on                     " syntax highlighting (needs full vim, not vim.tiny)
filetype plugin indent on     " file-type specific indentation (YAML, Python, shell, nginx...)

set number                    " line numbers: errors from nginx -t, python, yamllint use them
set ruler showcmd             " cursor position and partial command in the status area
set wildmenu                  " better completion on the : command line
set scrolloff=5               " keep context lines around the cursor

set expandtab                 " Tab key inserts spaces (YAML forbids tab characters for indentation)
set shiftwidth=2              " size of >> and auto-indent
set softtabstop=2             " Tab/Backspace act like 2 spaces
set autoindent                " new lines keep the current indentation

set ignorecase smartcase      " case-insensitive search unless you type a capital
set incsearch hlsearch        " incremental search, highlight matches (:noh to clear)

set list listchars=tab:>-,trail:~     " SHOW tabs and trailing spaces: invisible bugs become visible
set mouse=                    " do NOT grab the mouse: lets you select/copy text in the terminal over SSH
set nomodeline                " ignore 'vim:' lines inside files (security hardening on shared servers)

" Makefiles REQUIRE real tabs; YAML must never have them
autocmd FileType make setlocal noexpandtab
autocmd FileType yaml setlocal ts=2 sts=2 sw=2 expandtab
```
- **Creating a `~/.vimrc` turns off Vim's built-in `defaults.vim`** (which supplies many sane settings, like `mouse=a`, `incsearch`, `ruler`, scrolling). If you want the defaults plus your own lines, start the file with: `source $VIMRUNTIME/defaults.vim`. That's the reason a "minimal vimrc" sometimes makes Vim feel *worse*.
- **`tabstop`** controls how an existing **tab character is displayed**; changing it to 2 for all files makes real tabs in other people's files look wrong. Prefer `softtabstop` + `shiftwidth` + `expandtab` for what you type.
- **Where it lives:** `~/.vimrc` per user (and **`/root/.vimrc`** for root: `sudo vim` may or may not read yours; `sudoedit` always uses **your** config). System-wide: `/etc/vimrc` (RHEL), `/etc/vim/vimrc` (Ubuntu). **The `vi` mode of vim-minimal reads `/etc/virc`.**

---

> [!lab] Lab `vim-yaml`: Repair a YAML file mangled by a paste
> `/root/practice/compose.yaml` was pasted with auto-indent on, and a tab sneaked in. Fix it in Vim so it parses: `web` has `image: nginx:1.27` and a `ports` list with `"8080:80"`; `db` has `image: postgres:17` and `environment` with `POSTGRES_DB: shop`. `:set list` shows tabs; `:retab` and `>`/`<` help.
>
> ```bash
> lab setup vim-yaml
> lab shell
> lab check vim-yaml
> ```
>
> - [ ] Lab `vim-yaml` passed

## 7. Real-World Sysadmin Power Tricks You Will Use at Work

### 7.1 Edit root-owned files the right way: `sudoedit`
```bash
export EDITOR=vim VISUAL=vim            # put in ~/.bashrc; used by sudoedit, crontab -e, git, systemctl edit, visudo (see 7.7)
sudoedit /etc/ssh/sshd_config           # = sudo -e : copies the file to a temp file, runs the editor AS YOU, writes it back as root
sudo -e /etc/hosts
SUDO_EDITOR=vim sudoedit /etc/fstab     # choose the editor for one command
```
**Why it's better than `sudo vim file`:** the editor runs as **your** user with **your** `~/.vimrc` (not as root with plugins/shell escapes), a crash can't leave a root-owned swap file in `/etc`, and it matches how admins are audited (the sudo log shows `sudoedit`, not "root shell"). It refuses to edit files in directories you can write to (a security check).

### 7.2 Already editing, and `:w` says `E45: 'readonly' option is set` or `E212: Can't open file for writing`?
You opened a root-owned file without `sudo`. Don't quit and lose your work: **write the buffer through `sudo tee`**:
```vim
:w !sudo tee % > /dev/null
```
Vim then warns `W12: Warning: File has changed … [O]K, (L)oad File`: press **`L`** to reload (or `:e!`). `tee` writes into the **existing** file (same owner, permissions, SELinux label). Notes: it doesn't work in **Neovim** (no terminal for the sudo password; use `:w suda://%` with a plugin or `sudoedit`), and `sudo` must be able to ask for your password (a cached sudo session helps). If `% > /dev/null` looks scary: `%` is "the current file name", and `> /dev/null` just hides tee's echo.

### 7.3 Swap files (`.swp`) and crash recovery
While you edit, Vim keeps a swap file (`.nginx.conf.swp`, in the **same directory** as the file, so in `/etc/…` too). If your SSH connection drops, or two people edit the same file, you get:
```text
E325: ATTENTION
Found a swap file by the name ".sshd_config.swp"
          owned by: root   dated: Sat Nov 28 19:02:11 2026
         file name: /etc/ssh/sshd_config
          process ID: 21877 (STILL RUNNING)
(O)pen Read-Only, (E)dit anyway, (R)ecover, (D)elete it, (Q)uit, (A)bort:
```
- **`(STILL RUNNING)`** / the PID: someone is editing it **right now** (`ps -p 21877 -o user,etime,cmd`, `who`, `w`). Choose **Q** or **O**pen read-only. **Don't** edit it twice.
- **Not running** = your disconnected session: press **`R`** (Recover), check the result (`:DiffOrig`), save with **`:w`**, then **delete the stale swap file** (Vim offers, or `rm .sshd_config.swp`). Choosing **D** deletes it **without recovering**.
- List recoverable files with `vim -r`; recover one with `vim -r file`.
- **Secrets:** swap files, `~/.viminfo`, and (if enabled) **undo files** store file **contents**. For passwords and keys, edit with `vim -n -i NONE file` (no swap, no viminfo), or use `sudoedit`, and clean up afterwards.

### 7.4 Non-interactive edits in scripts
```bash
# Vim in silent Ex mode (-es); 'silent!' avoids an error if there's no match; 'x' saves and quits
vim -es -u NONE -c 'silent! %s/^PermitRootLogin.*/PermitRootLogin no/' -c 'x' sshd_config.practice

# For a one-line change, sed is simpler and more common:
sed -i.bak -E 's/^#?PermitRootLogin.*/PermitRootLogin no/' sshd_config.practice
```
In real operations prefer **drop-in files** (`/etc/ssh/sshd_config.d/10-hardening.conf`, `systemctl edit`, `/etc/sudoers.d/`) or configuration management (**Ansible** `lineinfile`/`template`, `blockinfile`) over editing the main file by hand, so changes are small, reviewable, and survive package updates.

### 7.5 Which "vi" do I have? (the most common surprise)
| You run `vi` and get… | What it is | Limits | Fix |
| :--- | :--- | :--- | :--- |
| **RHEL:** `vim-minimal` | A small Vim build, reads `/etc/virc`; usually the `vi` binary even if you only typed `vi` | No syntax colors, fewer features. `sudo vi` often uses this even if your login shell has `alias vi=vim` (that alias comes from `vim-enhanced`) | `sudo dnf install vim-enhanced`; use `vim` or `sudoedit` |
| **Ubuntu/Debian minimal, many containers**: `vim.tiny` | Tiny feature set and runs in **vi-compatible mode** | **Arrow keys in Insert mode print `A B C D`**, no syntax, no Visual mode, one-level undo | `sudo apt install vim`; or inside tiny: `:set nocompatible` and use `h j k l` |
| **Alpine, BusyBox**: BusyBox `vi` | A small POSIX-ish clone | No `:set paste`, no undo tree (a single `u`), no `Ctrl+v` block mode, limited regex | Install `vim` (`apk add vim`) or edit outside the container and copy in |
| **Neovim** (`nvim`) | Modern fork: same keys and ex commands | `~/.config/nvim/init.vim` or `init.lua`; no `:set paste`; `:w !sudo tee` doesn't work | Just learn Vim; the muscle memory transfers |
| Rescue/initramfs shell | Often **BusyBox** `vi`, or no editor at all | Minimal | Know the plain `vi` keys; `sed -i` as a fallback |

Check: `vim --version | head -3`, `:version`, `:echo has('syntax')`. Ubuntu: `sudo update-alternatives --config editor` (system default) or `select-editor` (per user; writes `~/.selected_editor`, which `crontab -e` uses). On Ubuntu `crontab -e` may open **nano** the first time: that's the default selection.

### 7.6 Validate before you reload (and keep a safety net)
Editing is the easy part. **Never reload a service on an untested config.**
```bash
sudo cp -a /etc/nginx/nginx.conf /etc/nginx/nginx.conf.bak.$(date +%F_%H%M)   # backup first
sudoedit /etc/nginx/nginx.conf
sudo nginx -t && sudo systemctl reload nginx          # test, THEN reload
sudo sshd -t && sudo systemctl reload sshd            # keep a SECOND SSH session open while testing!
sudo visudo -c                                        # sudoers syntax (and always edit it with visudo / visudo -f)
sudo findmnt --verify && sudo systemctl daemon-reload && sudo mount -a     # fstab (see [[Mounts]])
systemd-analyze verify /etc/systemd/system/myapp.service
python3 -c 'import yaml,sys; yaml.safe_load(open(sys.argv[1]))' app.yaml   # YAML syntax (or yamllint app.yaml)
jq . file.json > /dev/null                            # JSON syntax
sudo httpd -t   # or: apachectl configtest / apache2ctl configtest
named-checkconf; chronyd -p; sysctl -p --dry-run 2>/dev/null   # (examples of other built-in checkers)
diff -u /etc/nginx/nginx.conf.bak.* /etc/nginx/nginx.conf       # review exactly what you changed
```

### 7.7 Vim as the editor inside other tools
Set once: `export EDITOR=vim` and `export VISUAL=vim` in `~/.bashrc` (or `~/.profile`).
| Tool | Opens your editor for… | Notes |
| :--- | :--- | :--- |
| `sudoedit` / `sudo -e` | A root-owned file (7.1) | Uses `SUDO_EDITOR`, `VISUAL`, then `EDITOR` |
| `visudo` | `/etc/sudoers` with syntax check on save | Uses `EDITOR` (and `visudo -f /etc/sudoers.d/name`). On a bad save: `What now? e` (edit again), `x` (exit without saving), `Q` (save anyway: dangerous) |
| `crontab -e` | Your crontab | |
| `systemctl edit UNIT` / `--full` | A drop-in override (or the full unit), then reloads systemd (see [[Creating New Services]]) | Uses `SYSTEMD_EDITOR`, `EDITOR` |
| `vipw` / `vigr` | `/etc/passwd` / `/etc/group` with locking | `-s` for shadow files (see [[Users and Groups]]) |
| `git commit` | The commit message | `git config --global core.editor vim` |
| `kubectl edit` | A live Kubernetes object | `KUBE_EDITOR=vim` |
| `less` | `v` opens the current file in `$VISUAL` | Handy during log reading |
| `fc` / `Ctrl+x Ctrl+e` in bash | Edit the current command line in your editor | Great for long commands |

---

## 8. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu |
| :--- | :--- | :--- |
| `vi` provided by | **`vim-minimal`** (installed); full Vim = **`vim-enhanced`** (`vim`, `vimtutor`) | **`vim-tiny`** on minimal/server images and many containers; full = **`vim`** package |
| `vi` → `vim` alias | `/etc/profile.d/vim.sh` aliases `vi` to `vim` for login shells when `vim-enhanced` is installed (not for `sudo vi`) | via `update-alternatives` (`vi`, `editor` → `vim.basic` once `vim` is installed) |
| Default `EDITOR` | `vi` (if `EDITOR` is unset, most tools use `vi`) | `editor` alternative; `nano` is often the default; set with `sudo update-alternatives --config editor` / `select-editor` |
| System vimrc | `/etc/vimrc` (`/etc/virc` for minimal) | `/etc/vim/vimrc` |
| `nano` | Installed | Installed |
| `vimtutor` | in `vim-enhanced` | in `vim-common`/`vim` |
| `sudoedit` | `sudo -e` (sudo installed) | same |
| SELinux | Edited files keep their label when written in place; **new** files under `/etc` or `/var/www` may need `restorecon -Rv` (see [[File Permissions]]) | AppArmor doesn't restrict the editor |
| Syntax packs for configs (nginx, systemd, ansible) | `vim-enhanced` + `vim-filesystem`; unit syntax included | `vim-runtime`; extras in `vim-addon-manager` (rare) |
| Editing in rescue mode | `vi` (vim-minimal) in the dracut shell/rescue ISO | `vi` (BusyBox) in initramfs; `vim.tiny` in recovery mode |

---

## 9. What You Will Stumble Upon at Work (Real-World Traps)

1. **YAML breaks because of one tab or one space.** YAML forbids tab indentation (`found character '\t' that cannot start any token`). Use `:set list` to see tabs, `:retab` after `:set expandtab`, and validate (`yamllint`, `python3 -c 'import yaml…'`, `kubectl apply --dry-run=client -f`, `ansible-playbook --syntax-check`, `netplan generate`).
2. **Windows line endings (`^M`).** Files from Windows break shell scripts (`bad interpreter: /bin/bash^M`) and `#!` lines. Fix: `:set ff=unix` then `:w`, or `sed -i 's/\r$//' file`, or `dos2unix`.
3. **`E166: Can't open linked file for writing` / "Device or resource busy" on `/etc/hosts` or `/etc/resolv.conf` inside containers (bind mounts) or on symlinked files.** Vim normally saves by writing a new file and **renaming** it, which fails for bind-mounted files and breaks symlinks. Fix: `:set backupcopy=yes` (write in place) and `:w`. On regular hosts, `/etc/resolv.conf` is often a **symlink managed by systemd-resolved/NetworkManager**: editing the target may be pointless (see [[Services Running]]).
4. **Frozen terminal.** **`Ctrl+s`** (flow control XOFF) **freezes the terminal**; **`Ctrl+q`** unfreezes it. People press `Ctrl+s` by habit to save.
5. **`Ctrl+z` suspends Vim.** You see `[1]+ Stopped vim file`; run `fg` to return (see [[Background / Foreground Processes]]). Many "my edit is lost" scares are just a stopped Vim.
6. **A pasted password or key stays in Vim's state.** `~/.viminfo`, swap, backup (`file~`), and undo files can retain contents. Use `sudoedit`/`vim -n -i NONE` for secrets.
7. **Editing log or data files that are GBs large.** Vim loads them into memory; use `less`, `tail`, `grep`, or `vim -u NONE -n --noplugin` + `:set nowrap` (still heavy). Don't open a 5 GB log in Vim on a production host.
8. **Editing a file a program rewrites** (`/etc/resolv.conf` by NetworkManager, `/etc/hosts` by cloud-init, `/etc/passwd` by `useradd`): your edit is overwritten or races with the update. Use `vipw` for passwd files and the owning tool's own configuration for the rest.
9. **No `sudo` password prompt visible** inside `:w !sudo tee`: type your password blind and press Enter, or run `sudo -v` first.
10. **Two admins, one file.** The E325 swap-file warning is the only protection. Coordinate, or use version control/config management so conflicts are visible.
11. **`vi` behaves differently on different servers** (Section 7.5), so a macro or `:set paste` that works on your laptop fails on a minimal container. Keep to **plain-`vi` basics** in your fingers.
12. **Locking yourself out** by editing `sshd_config`, `sudoers`, PAM files, firewall rules, or `fstab`. Always: **backup → keep a second root/SSH session open → validate → reload (not restart) → test from a new session**.

---

## 10. Legacy vs. Modern Patterns You Will Encounter at Work

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| `sudo vim /etc/…` | `sudoedit /etc/…` | Runs the editor as you, no root swap/viminfo, audited |
| `vi` with no syntax or undo on a "full" server | Install `vim-enhanced` / `vim`; set `EDITOR=vim` | Syntax highlighting catches YAML/quoting mistakes |
| Hand-editing `/etc/passwd`, `/etc/sudoers` | `vipw`, `visudo -f /etc/sudoers.d/…`, `useradd`/`usermod` | Locking and syntax checks |
| Editing main config files directly | Drop-ins (`*.d/`), `systemctl edit`, Ansible/Chef/Puppet templates | Small, reviewable, survives upgrades |
| Editing production by hand, no record | Edit in Git → deploy through CI / config management; at least `diff -u` the backup | Audit trail and rollback |
| `set paste` rituals | Bracketed paste (Vim 8+/Neovim), or the habit "press `i` first" | Fewer mistakes |
| 40-plugin `.vimrc` copied from a blog | Small `.vimrc` on servers; fancy setup only on your workstation | Servers are ephemeral and shared |
| Local-only Vim | VS Code Remote-SSH / Neovim on a jump host for large projects | Right tool for big edits; Vim for quick fixes |
| `:w !sudo tee %` | `sudoedit` from the start | Fewer surprises |

---

## 11. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Typing text in Normal mode** (letters become commands) or **not realizing you're in Insert mode** (typing `:wq` into the file). Look at the bottom-left; press **`Esc`**.
> 2. **Pasting in Normal mode**, or pasting without `i` first.
> 3. **Forgetting `:w`** (the file is unchanged on disk), or **`:q!` by habit** that throws away work.
> 4. **Using `Ctrl+s`** to save (freezes the terminal) or **`Ctrl+z`** and thinking Vim exited.
> 5. **Editing live production files without a backup and a validation step.**
> 6. **Tabs in YAML**, or spaces where `Makefile` needs a tab.
> 7. **`sudo vim` for everything**, then wondering why root's `.viminfo` and swap files are everywhere.
> 8. **Ignoring the swap-file warning** (E325) and editing a file someone else is editing.
> 9. **`:%s/old/new/g` without `c`** on a file where `old` appears in unrelated places (check with `/old` first, or use `gc`).
> 10. **`:g/^#/d` on a config you then save**, destroying comments (and indented comments don't match `^#`). Test with `view`, or just don't save.
> 11. **Relying on arrow keys and the mouse** (they fail on vim.tiny, BusyBox, serial consoles, or when mouse mode steals text selection).
> 12. **Using `gg=G` (re-indent everything)** on a file you don't fully understand.
> 13. **Leaving a recording macro on** (`recording @q`) and wondering why keys do strange things.

---

## 12. Hands-On Checklist

**Survive**
- [ ] `vimtutor`: complete lessons 1–7
- [ ] Open `app.yaml`; type something; leave Insert mode; try `:q` (see `E37`), then `:q!`; reopen, change one value, `:wq`
- [ ] Practice `i a o I A O Esc`, `dd yy p P u Ctrl+r .`, `x r cw ciw D C`, `J ~ >>`
- [ ] Jump with `gg G :20 %  { } w b e 0 $ f, ;`; search with `/ ? n N * #`; clear with `:noh`
- [ ] LPIC-1 drill: `:set nu`, `:w!`, `:e!`, `ZZ`, `:q!` on a copy of `/etc/fstab`

**Edit**
- [ ] In `app.yaml`: change `port` with `ciw`; change the URL's host with `ci"`; duplicate the `database:` block (`yap`, `p`)
- [ ] Bump the port by 10: `10 Ctrl+a`; undo with `u`
- [ ] Comment lines with visual block (`Ctrl+v`, `I`, `# `, `Esc`) and with `:3,5s/^/# /`; uncomment both ways
- [ ] `:%s/10\.0\.1\./10.0.2./gc`: answer `y`, `n`, `a`, `q` on different matches
- [ ] On `sshd_config.practice`: `:g/^\s*\(#\|$\)/d` (don't save!), then `:e!`; try `:v/Permit/d` and `u`
- [ ] Record a macro: `qa0i# <Esc>jq`, then `5@a`
- [ ] `:r !hostname`, `:sort`, `:%!column -t`, `:.!date -I`

**Visual and files**
- [ ] `:set list`, find a tab you typed in `app.yaml` (type one with `Ctrl+v Tab`), fix with `:set expandtab | retab`
- [ ] Create a file with Windows endings (`printf 'a\r\nb\r\n' > dos.txt`), open it, see `^M`, fix with `:set ff=unix`
- [ ] `vim -d sshd_config.practice /etc/ssh/sshd_config`; `:vsplit`, `Ctrl+w w`; `:DiffOrig` after making changes

**Root and recovery**
- [ ] `export EDITOR=vim VISUAL=vim` in `~/.bashrc`; `sudoedit /etc/motd`, change it, save, and check `ls -l` and the owner
- [ ] `vim /etc/hosts` (without sudo): edit, `:w` (see the error), then `:w !sudo tee % > /dev/null`, `L`
- [ ] Simulate a crash: in one terminal `vim ~/lab-vim/crash.txt`, type something; in another `kill -9 $(pgrep -n vim)`; reopen and **R**ecover; then delete the swap file
- [ ] Open the same file in two terminals: read the E325 message (`STILL RUNNING`)
- [ ] `Ctrl+s` in Vim (terminal freezes) → `Ctrl+q`; `Ctrl+z` → `fg`

**Environment**
- [ ] Find out what `vi` is on both distros (Section 0); on a minimal system, observe arrow-key behavior in Insert mode, fix with `:set nocompatible`
- [ ] Write the `~/.vimrc` from Section 6; check that `Tab` inserts 2 spaces and `:set list` shows tabs
- [ ] RHEL: install `vim-enhanced` and compare `sudo vi` vs. `sudo vim`; Ubuntu: `update-alternatives --display editor`, `select-editor`
- [ ] `crontab -e`, `sudo visudo`, and `systemctl edit sshd` all open **your** editor: verify; make a harmless change; validate

**The safe-edit routine (do it at least three times)**
- [ ] Backup → `sudoedit` → validate (`nginx -t`/`sshd -t`/`visudo -c`/`mount -a`) → reload → test from a **second** session, on a lab VM with `sshd_config.d`-style drop-in

---

## 13. Self-Check Questions

> [!question]- 1. How do you save and quit in Vim? Quit without saving? Save only if changed?
> `:wq` or `ZZ`; `:q!` (or `ZQ`); `:x`.

> [!question]- 2. What are the main modes and how do you switch?
> Normal (default, `Esc`), Insert (`i a o I A O`), Visual (`v V Ctrl+v`), Command-line (`:`), Replace (`R`).

> [!question]- 3. What does `d3w` do? `ci"`? `5dd`? `.`?
> Delete 3 words; change the text inside double quotes; delete 5 lines; repeat the last change.

> [!question]- 4. How do you jump to line 142?
> `:142` (or `142G`). Start there with `vim +142 file`.

> [!question]- 5. How do you replace a string across the file, asking for confirmation?
> `:%s/old/new/gc`.

> [!question]- 6. How do you delete all comment and blank lines in the buffer, including indented comments?
> `:g/^\s*\(#\|$\)/d` (don't save if you only wanted to read).

> [!question]- 7. How do you comment out lines 10–20 two ways?
> `:10,20s/^/# /`, or `Ctrl+v`, select the lines, `I`, type `# `, `Esc`.

> [!question]- 8. You opened `/etc/nginx/nginx.conf` without sudo and made changes. How do you save?
> `:w !sudo tee % > /dev/null`, then `L` (or `:e!`) to reload. Better next time: `sudoedit`.

> [!question]- 9. Why is `sudoedit` better than `sudo vim`?
> The editor runs as you with your own config; no root-owned swap/viminfo files; it's audited and safer against shell escapes.

> [!question]- 10. What does the E325 swap file warning mean and what do you do?
> Another Vim session is editing the file (check the PID, `STILL RUNNING`), or a previous session crashed. If it's running, quit or open read-only; if it crashed, Recover, review, save, and delete the swap file.

> [!question]- 11. Pasted YAML shows up as a staircase of indentation. Why, and how do you avoid it?
> `autoindent` re-indents pasted lines. Paste in Insert mode with bracketed paste, or `:set paste` … `:set nopaste`.

> [!question]- 12. On a minimal Ubuntu container arrow keys print `A B C D` in Insert mode. Why?
> `vim.tiny` runs in vi-compatible mode. Use `:set nocompatible`, `h j k l`, or install the full `vim`.

> [!question]- 13. The terminal froze while editing. What happened?
> `Ctrl+s` (XOFF). Press `Ctrl+q`.

> [!question]- 14. What do you do before reloading a service after editing its configuration?
> Back up the file, validate with the tool's checker (`nginx -t`, `sshd -t`, `visudo -c`, `mount -a`…), reload (not restart), and test from a second session.

---

## 14. Advanced (Read After You're Comfortable With Sections 1–13)

> [!info] This section is optional for now
> Registers and macros in depth, text-object grammar, plugins, remote editing, undo, and hardening.

### A1. More text objects and motions
| Object | Meaning | Object | Meaning |
| :--- | :--- | :--- | :--- |
| `iw` / `aw` | inner word / a word (with space) | `ip` / `ap` | inner / a paragraph |
| `i"` `a"` `i'` `` i` `` | inside / around quotes | `i(` `ib` `a(` | inside / around `( )` |
| `i{` `iB` `a{` | inside / around `{ }` | `i[` `a[` | `[ ]` |
| `i<` `a<` | `< >` | `it` `at` | XML/HTML tag |
| `is` `as` | sentence | `gn` | the next search match as an object (`cgn` then `.` to change each match) |
`cgn` + `.` is a fast alternative to `:%s///gc`: search with `/old`, press `cgn`, type the new text, `Esc`, then press `.` repeatedly (each `.` changes the next match; `n` skips one).

### A2. Undo tree, time travel, and persistence
```vim
:undolist    :earlier 10m    :later 5m    :earlier 3f    " by time or by number of file writes
g-   g+                                                   " walk the undo TREE (including other branches)
:set undofile undodir=~/.vim/undo                         " persistent undo across sessions (NOT for secrets!)
```

### A3. Registers, macros, and bulk edits
- `:let @a='…'` sets a register; `:put a` pastes it; `"ap`, `"Ayy` (capital **appends** to register `a`); `:reg`.
- Edit a macro as text: `"ap` pastes it, edit, `"ayy` yanks it back.
- Run on many lines: `:%normal @a`, `:g/pattern/normal @a`; on many files: `:args *.conf`, `:argdo %s/old/new/ge | update`; or from the shell `vim -es` / `ex`.

### A4. Plugins, native packages, and quality-of-life
- **Native packages (Vim 8+):** `git clone … ~/.vim/pack/plugins/start/NAME` (no plugin manager needed); optional ones in `…/opt/` loaded with `:packadd`.
- Useful for admins: a linter integration (**ALE**) for YAML/shell/Ansible/Docker, `vim-polyglot` syntaxes, `vim-commentary` (`gcc` toggles comments), `vim-surround`, `fzf.vim`. Keep servers clean: keep plugins on your workstation, sync your dotfiles from Git.
- Define `:DiffOrig` yourself if missing: `command! DiffOrig vert new | set bt=nofile | r ++edit # | 0d_ | diffthis | wincmd p | diffthis`.
- `:set spell`, `:set cursorline`, `:set relativenumber`, `:set colorcolumn=80`.

### A5. Remote and special editing
```bash
vim scp://alice@web01//etc/nginx/nginx.conf       # netrw: edit over scp (note the // for an absolute path); no sudo
vim https://example.com/file.txt                  # read-only fetch (netrw)
vim -                                             # read from a pipe: some_command | vim -
vim -b file.bin                   # binary/hex editing: inside, :%!xxd and back with :%!xxd -r
sshfs user@host:/etc /mnt/remote-etc              # mount remote files and use local Vim (see [[Mounts]] Advanced A3)
```
`:Explore` (netrw) browses directories inside Vim. For **editing as root over SSH**: `ssh -t host sudoedit /etc/file` (the editor runs on the remote host as you).

### A6. Hardening and the Neovim/Vim9 landscape
- **Modelines** (`# vim: set …` comments inside files) have had security bugs in the past; `set nomodeline` (or `set modelines=0`) is a cheap precaution on shared servers. Distribution vimrcs vary.
- **Shell escapes:** `:!cmd`, `:sh`, `:r !cmd`, `:w !cmd` run shell commands with the editor's privileges. That's why `sudo vim` is equivalent to a root shell (and why sudoers rules allowing `vim` are dangerous: GTFOBins-style privilege escalation; `sudoedit` with `NOEXEC`/`restricted` mode is the safe grant: see [[Authentication Logs]]).
- **`rvim` / `vim -Z`** start in restricted mode (no shell). **`vim --clean`** starts with defaults and no plugins (good for debugging `.vimrc` problems), `vim -u NONE` with no config.
- **Vim 9** adds `vim9script`, faster scripting, and many fixes; **Neovim** (Lua config, built-in LSP, Tree-sitter) is popular on workstations. Core editing is identical, so everything in this note carries over.
- Learn the built-in help: `:help`, `:help :w`, `:help text-objects`, `:help i_CTRL-W`, `:helpgrep word`, and `K` on a word.

---

## Quick Cheat Sheet

| Goal | Keys / command |
| :--- | :--- |
| Open | `vim FILE` · `vim +N FILE` · `vim +/pat FILE` · `view FILE` (read-only) |
| Exit | `:wq` · `ZZ` · `:x` · `:q` · **`:q!`** · `ZQ` |
| Modes | `Esc` normal · `i a o I A O` insert · `v V Ctrl+v` visual · `:` command · `R` replace |
| Move | `h j k l` · `w b e` · `0 ^ $` · `gg G :N` · `Ctrl+d/u` · `%` · `{ }` · `f,` `;` · `Ctrl+o` back |
| Edit | `x r cw ciw ci" D C dd yy p P J ~ >> <<` · `Ctrl+a / Ctrl+x` increment/decrement |
| Undo / redo / repeat | `u` · `Ctrl+r` · `.` · `:earlier 10m` |
| Select | `v` chars · `V` lines · `Ctrl+v` block (`I`/`A` then `Esc` to insert on all lines) · `gv` reselect |
| Search | `/x ? n N * #` · `:noh` · `:set ic scs hls is` |
| Replace | `:%s/old/new/gc` · `:10,20s/a/b/g` · `:%s/\s\+$//e` · `:%s/\r$//e` · `\v` very magic |
| Global | `:g/pat/d` · `:v/pat/d` · `:g/^\s*\(#\|$\)/d` · `:g/pat/normal A;` |
| Comment | `:10,30s/^/# /` · `:10,30s/^# //` · visual block `I# Esc` |
| Registers / macros | `"ayy` `"ap` `"0p` `:reg` · `qa … q` · `@a` `20@a` `@@` |
| Splits / diff | `:split :vsplit Ctrl+w w` · `vim -d f1 f2` · `:DiffOrig` |
| Shell | `:!cmd` · `:r !cmd` · `:%!sort` · `:.!cmd` · `Ctrl+z` / `fg` |
| Root edit | `sudoedit FILE` · `:w !sudo tee % > /dev/null` then `L` |
| Swap / recovery | `vim -r` · `vim -r FILE` · E325: `R` recover, then delete the `.swp` · secrets: `vim -n -i NONE FILE` |
| Paste safely | `i` first · `:set paste` / `:set nopaste` |
| Whitespace | `:set list` · `:set expandtab \| retab` · `:set ff=unix` |
| Line numbers | `:set nu` / `:set nonu` · `:set rnu` |
| Frozen terminal | `Ctrl+q` (after `Ctrl+s`) |
| Which vi? | `readlink -f $(command -v vi)` · `vim --version \| head -3` · `:version` |
| Validate | `nginx -t` · `sshd -t` · `visudo -c` · `mount -a` · `systemd-analyze verify` · `yamllint` |
| Set default editor | `export EDITOR=vim VISUAL=vim` · Ubuntu `select-editor` / `update-alternatives --config editor` |
| Learn | `vimtutor` · `:help topic` |

---

## Connections
- **Parent:** [[02 - Editing Files]]
- **Sibling Sub-Node:** [[Nano]]
- **Related Spine Notes:** [[01 - Navigation Basics]], [[03 - Shell and Other Basics]], [[08 - User Management]], [[SSH & Tunneling|SSH]]
