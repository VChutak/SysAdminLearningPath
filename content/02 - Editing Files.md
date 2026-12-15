---
title: "02 - Editing Files"
parent: "[[Linux Roadmap]]"
order: 2
status: core-concept
tags: [devops, linux, vim, nano, editors, cli, terminal]
category: Linux Roadmap
verified: 2026-12-14
outcome: "Edit configuration files confidently with Vim and nano over SSH, including searching, replacing and recovering from mistakes."
---

# 02 - Editing Files

**Parent:** [[Linux Roadmap]] | **Previous:** [[01 - Navigation Basics]] | **Next:** [[03 - Shell and Other Basics]] | **Canvas:** [[Linux-Roadmap.canvas|Roadmap]]

> [!info] Core Spine Node
> Over [[SSH & Tunneling|SSH]], inside minimal [[Containers|Docker]] containers, or during emergency recovery boots, GUI editors do not exist. **Vim** (installed nearly everywhere as `vi`/`vim`) and **Nano** are the two essential terminal editors every Linux and DevOps engineer must navigate effortlessly.

---

## Sub-notes in reading order

Every note under this spine, in roadmap order. Work through them top to bottom; indented notes go deeper into the one above.

1. [[Vim]]: **Open, edit, save, and quit** in Vim (including the famous "how do I exit?"), and understand the modes
1. [[Nano]]: Open, edit, **save (`^O`) and exit (`^X`)** confidently, and read Nano's `^` / `M-` shortcut bar

## 1. Vim (Modal Power Editor)

Vim separates **navigating/manipulating text** from **typing text** via modes—making config edits fast once muscle memory clicks:

### The Four Core Modes
- **Normal Mode (`Esc`):** Default mode for cursor movement, deleting, copying, pasting, and searching.
- **Insert Mode (`i`, `a`, `o`):** Typing inserts literal characters (`i` before cursor, `a` after cursor, `o` open new line below).
- **Visual Mode (`v`, `V`, `Ctrl+v`):** Highlight characters (`v`), full lines (`V`), or vertical column blocks (`Ctrl+v` — great for commenting multiple YAML lines at once!).
- **Command-Line Mode (`:`):** Save, quit, search-and-replace, and configure editor options.

### Essential Vim Cheat Sheet
| Action | Keystrokes (in Normal Mode) |
| :--- | :--- |
| **Save / Quit / Force Quit** | `:w` (save), `:wq` or `ZZ` (save & quit), `:q!` (quit without saving) |
| **Movement** | `h j k l` (left/down/up/right), `w` (next word), `0` / `$` (start/end of line), `gg` / `G` (top/bottom of file) |
| **Delete / Cut (`d`)** | `x` (char), `dw` (word), `dd` (entire line), `5dd` (5 lines), `d$` (to end of line) |
| **Yank / Copy (`y`) & Paste (`p`)** | `yy` (copy line), `p` (paste below cursor), `P` (paste above cursor) |
| **Undo & Redo** | `u` (undo), `Ctrl + r` (redo) |
| **Search & Replace** | `/pattern` (`n` next, `N` previous), `:%s/old/new/g` (replace all in file), `:noh` (clear highlight) |
| **Show Line Numbers & Paste Mode** | `:set number`, `:set paste` (prevents auto-indent mangling when pasting YAML!) |

---

## 2. Nano (Beginner-Friendly & Straightforward)

**Nano** works like a standard modeless editor where typing inserts text immediately and keyboard shortcuts are pinned to the bottom bar (`^` = `Ctrl`, `M-` = `Alt`):

| Action | Shortcut |
| :--- | :--- |
| **Save File (`Write Out`)** | `Ctrl + O`, then `Enter` |
| **Exit Nano** | `Ctrl + X` (prompts `Y`/`N` if unsaved changes exist) |
| **Search (`Where Is`)** | `Ctrl + W`, type pattern, `Enter` (`Alt + W` for next match) |
| **Cut Line / Paste Line** | `Ctrl + K` (cut current line), `Ctrl + U` (uncut/paste) |
| **Jump to Line Number** | `Ctrl + _` (`Ctrl + Shift + -`), enter line number |

---

## 3. Setting Your Default Editor (`$EDITOR`)

Tools like `git commit`, `crontab -e`, `kubectl edit`, and `visudo` launch whatever editor is defined in `$EDITOR` or `$VISUAL`:

```bash
# Add to ~/.bashrc or ~/.zshrc
export EDITOR=vim
export VISUAL=vim
```

---


> [!example] RHCSA (RHEL 10): "Create and edit text files"
> Any editor is allowed. With `vim`: `vim /etc/hosts`, `i` to insert, `Esc`, `:wq` to save and quit (`:q!` to discard); `/word` searches, `dd` deletes a line, `u` undoes. `nano` is often installed too (`Ctrl+O` save, `Ctrl+X` exit). For one-line changes, `sed -i 's/^old/new/' file` or `echo 'line' >> file` is faster and harder to get wrong under time pressure.

---

## 4. Hands-On Checklist
- [ ] Run `vimtutor` in your terminal and complete Lessons 1–4
- [ ] Practice pasting multi-line YAML into Vim using `:set paste` without broken indentation
- [ ] Configure `export EDITOR=vim` in `~/.bashrc` and test `crontab -e` or `git commit`

---

## Capstone task

> [!example] Scenario
> A service config has to be fixed on a server that only has `vi` and `nano`, over SSH, with no copy-paste from your workstation.

Work on a test VM. Copy `/etc/ssh/sshd_config` to `~/sshd_config.lab` and edit only the copy.

- [ ] In Vim, jump to the `Port` line with `/Port`, change it to `2222`, and save with `:wq`
- [ ] Comment out lines 10 to 20 in one command (`:10,20s/^/#/`) and undo it with `u`
- [ ] Replace every `yes` with `no` on the `PermitRootLogin` and `PasswordAuthentication` lines only, confirming each one (`:%s/.../.../gc`)
- [ ] Open the same file in `nano`, find `Port` with Ctrl+W, and exit without saving
- [ ] Set `EDITOR=vim` in `~/.bashrc`, open a new shell, and check that `crontab -e` and `sudoedit` use it
- [ ] Recover a file after killing Vim mid-edit (`kill -9` from another terminal, then `vim -r`)

Done when you can do all six without looking at a cheat sheet, in under 10 minutes.

## Connections
- **Parent:** [[Linux Roadmap]]
- **Previous:** [[01 - Navigation Basics]] | **Next:** [[03 - Shell and Other Basics]]
- **Related Notes:** [[17 - Shell Programming]], [[Git for Sysadmins|Git]], [[SSH & Tunneling|SSH]]
