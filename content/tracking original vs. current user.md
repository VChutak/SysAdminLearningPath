---
title: "tracking original vs. current user"
parent: "[[Basic Commands]]"
status: sub-node
author: me
tags: [linux]
created: 2026-12-15
---

# tracking original vs. current user

**Parent:** [[Basic Commands]]

# Tracking Original vs. Current User in Bash Prompt (`PS1`)

When working on Linux servers and switching accounts via `sudo` or `su`, your session tracks two distinct identities:

* **Original Login User:** The account used to open the SSH session.
* **Current Active User:** The effective user (`whoami`) determining your active permissions.

> [!NOTE]
> On Linux, the user who originally logged into the session and the user who opened the SSH connection are the same account (unless you ran `su` locally before initiating SSH).

---

## 1. Identity Commands Comparison (`alex` → `sudo su -`)

Understanding how Linux tracks user IDs explains why standard commands behave differently after elevating privileges:

| Command / File | Output After `sudo su -` | What It Inspects | Reliability & Limitations |
| :--- | :--- | :--- | :--- |
| **`whoami`** | `root` | **Effective UID (`euid`)** of the active shell process. | Always accurate for current permissions, but forgets who originally logged in. |
| **`id -run`** | `root` | **Real UID (`ruid`)** of the active shell process. | Overwritten to `root` by `sudo` and `su`. Only differs from `whoami` inside SUID binaries (like `passwd`). |
| **`logname`** | `alex` | **Terminal login record** in `/var/run/utmp`. | Preserves original SSH login across `sudo` and `su`, but fails inside `tmux` or `screen` (no login TTY). |
| **`/proc/self/loginuid`** | `1000` (`alex`) | **Kernel audit login UID** stamped at initial login. | Immutable across `sudo`, `su`, and `tmux`/`screen` (returns `4294967295` if audit is disabled). |

> [!IMPORTANT]
> Because `sudo` and `su` overwrite both the **Real UID** (`id -run`) and **Effective UID** (`id -un` / `whoami`) to `0`, you cannot rely on the `id` command alone to find the original SSH user.

---

## 2. Standard Prompt Setup (Always Show Both Users)

Add the following function and `PS1` export to `~/.bashrc` (and `/root/.bashrc` if you want it to persist after `sudo su -`):

```bash
# Function to reliably find the original SSH login user
get_orig_user() {
    # 1. Try logname first (works across sudo and su)
    local orig=$(logname 2>/dev/null)
    if [ -n "$orig" ]; then
        echo "$orig"
        return
    fi

    # 2. Fallback to kernel loginuid (works inside tmux/screen)
    if [ -r /proc/self/loginuid ]; then
        local luid=$(cat /proc/self/loginuid)
        # 4294967295 means unset
        if [ "$luid" != "4294967295" ]; then
            id -un "$luid" 2>/dev/null
            return
        fi
    fi

    # 3. Final fallback to SUDO_USER or current user
    echo "${SUDO_USER:-$USER}"
}

# Set prompt format: [orig_user -> current_user@hostname:directory]$
export PS1='[$(get_orig_user) -> \u@\h:\w]\$ '
```

### Example Output

* **Initial SSH login as `alex`:**
  ```text
  [alex -> alex@prod-web01:~]$
  ```
* **After running `sudo su -`:**
  ```text
  [alex -> root@prod-web01:~]#
  ```
* **After switching again via `su - www-data`:**
  ```text
  [alex -> www-data@prod-web01:~]\$
  ```

---

## 3. Smart Prompt Setup (Only Highlight When Switched)

If you want a cleaner prompt during normal work and only want the original user displayed when you elevate privileges or switch accounts, use `PROMPT_COMMAND` instead:

```bash
set_smart_prompt() {
    local orig=\$(get_orig_user)
    local curr=\$(whoami)
    if [ "orig" != "curr" ]; then
        PS1="[\[\033[1;33m\]\$orig\[\033[0m\] -> \[\033[1;31m\]\$curr\[\033[0m\]@\h:\w]\$ "
    else
        PS1="[\(\u\)@\h:\w]\$ "
    fi
}
PROMPT_COMMAND=set_smart_prompt
```

> [!TIP]
> The smart prompt keeps your normal shell compact (`[alex@prod-web01:~]$`) and highlights your identity in **yellow** (`orig`) and **red** (`curr`) the moment you switch to `root` or another service account.

---

## 4. Zero-Footprint SSH Injection (For Shared Production Servers)

On shared or locked-down production servers where you should not modify `/root/.bashrc`, you can carry your prompt configuration in memory over SSH without writing any files to the remote disk.

### Step 1: Save Your Prompt Config Locally
Save the `get_orig_user` and `set_smart_prompt` functions into a local file on your workstation (for example, `~/prod_bashrc`).

### Step 2: Connect Using `--rcfile` Over SSH
Use process substitution with `base64` to inject your local config directly into the remote Bash session:

```bash
ssh -t alex@prod-web01 "bash --rcfile <(echo '\$(base64 -w0 ~/prod_bashrc)' | base64 -d)"
```

### Step 3: Preserve Your Prompt When Switching to `root`
Because `sudo su -` resets the environment, use `sudo -E bash` or pass your injected RC file into the root shell:

```bash
sudo bash --rcfile <(echo "\$MY_RC" | base64 -d)
```
*(To make this seamless, add `export MY_RC='$(base64 -w0 ~/prod_bashrc)'` and `alias sroot='sudo bash --rcfile <(echo "$MY_RC" | base64 -d)'` inside your local `~/prod_bashrc` file.)*

> [!WARNING]
> Running `sudo su -` or `su -` starts a login shell that explicitly clears environment variables and loads `/root/.bashrc`. Using `sroot` (or `sudo -s` without `-`) keeps your custom prompt intact without altering shared server files.
