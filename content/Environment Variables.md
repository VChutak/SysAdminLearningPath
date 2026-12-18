---
title: "Environment Variables"
parent: "[[03 - Shell and Other Basics]]"
status: sub-node
difficulty: medium
tags: [devops, linux, environment-variables, env, bash, systemd, twelve-factor, sysadmin]
category: Linux Roadmap
verified: 2026-12-14
---

# Environment Variables

**Parent:** [[03 - Shell and Other Basics]]

> [!info] Sub-Node Scope & Modern Sysadmin Philosophy
> **Environment variables** are named text values (`KEY=value`) that every process carries and **passes down to the processes it starts**. They configure shells (`PATH`, `EDITOR`, `LANG`), tools (`HTTP_PROXY`, `AWS_PROFILE`), and modern applications (`DATABASE_URL`, `LOG_LEVEL`, the **12-Factor App** approach). Knowing the difference between shell-only and exported variables, which startup file runs when, how `sudo`/`cron`/`systemd` change the environment, and why variables are a poor place for secrets prevents a whole class of "works for me, fails in production" bugs and credential leaks.

> [!abstract] What you will be able to do after this note
> - Create, read, change, export, and remove variables correctly
> - Explain **shell variables vs. environment variables**, and why a child process can't change its parent's
> - Choose the right startup file (`/etc/environment`, `/etc/profile.d/`, `~/.bash_profile`, `~/.profile`, `~/.bashrc`) on **RHEL and Ubuntu**
> - Give variables to **systemd services, cron jobs, sudo, SSH sessions, and containers**
> - Configure **proxy** and **locale** variables, two of the most common day-to-day issues
> - Handle secrets safely

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | *Create simple shell scripts* (variables, `$?`, arguments); *access a shell prompt*; environment of `sudo`/`su -`; services and scheduled jobs; `localectl`/`timedatectl` settings |
> | **CompTIA Linux+ (XK0-006)** | **1.5** Shell operations; **4.2** Shell scripting. Topics: System Management (environment variables, shell profiles) and Scripting (variables) |
> | **LPIC-1 (v5.0)** | **103.1** Work on the command line; **105.1** Customize and use the shell environment. Topics: `env`, `export`, `set`, `unset`; `/etc/profile`, `~/.bashrc`, `~/.bash_profile` |
> | **LFCS** | Users and Groups: Manage personal and system-wide environment profiles |

---

## 0. Set Up a Practice Area

```bash
mkdir -p ~/lab/env && cd ~/lab/env
cat > showvar.sh <<'EOF'
#!/bin/bash
echo "Inside the script: GREETING='${GREETING}'  APP_ENV='${APP_ENV}'"
EOF
chmod +x showvar.sh
```

---

## 1. Variables Basics

> [!model] Mental model: children get a copy, and copies never flow back
> A shell variable lives only in that shell. `export` marks it to be **copied** into every program the shell starts. The child can change its copy, but nothing it does reaches the parent: that is why a script cannot change your prompt's directory or variables unless you `source` it. Services, cron and `sudo` start from their own, much smaller environment, which is why a command that works in your terminal can fail there.

```flow
title: How an exported variable travels
your shell | export APP_ENV=prod
-> starts a program
child process | gets a copy: APP_ENV=prod
-> child sets APP_ENV=test and exits
your shell | still APP_ENV=prod
```

### 1.1 Create, read, change, remove

```bash
GREETING="Hello"           # create (NO spaces around =)
echo "$GREETING"           # read: $NAME
echo "${GREETING}, world"  # ${NAME} when text follows directly
GREETING="Hi"              # change
unset GREETING             # remove
echo "[$GREETING]"         # [] (empty)
```

> [!danger] The #1 beginner mistake: spaces around `=`
> ```bash
> GREETING = "Hello"
> # bash: GREETING: command not found
> ```
> With spaces, Bash thinks `GREETING` is a **command** and `=` and `"Hello"` are its arguments. Always write `NAME=value`.

Rules:
- Names: letters, digits, underscore; must not start with a digit. **Case-sensitive** (`app` ≠ `APP`).
- Convention: **UPPERCASE** for environment variables (`APP_ENV`), **lowercase** for local script variables (`count`, `file`). This avoids accidentally overwriting system variables like `PATH` or `USER`.
- Values with spaces need quotes: `MSG="two words"`.
- **Always quote when reading**: `"$VAR"`. Unquoted variables get split on spaces and globbed (see [[17 - Shell Programming]]).
- Single vs. double quotes: `"$HOME"` expands to `/home/deploy`; `'$HOME'` prints the literal text `$HOME`.

### 1.2 Default values (very useful in scripts)

```bash
echo "${APP_ENV:-development}"   # use 'development' if APP_ENV is unset/empty (APP_ENV unchanged)
: "${APP_ENV:=development}"      # ASSIGN 'development' if unset/empty
echo "${DB_HOST:?DB_HOST must be set}"   # STOP the script with this error if unset/empty
echo "${#GREETING}"              # length of the value
```

### 1.3 Command output into a variable

```bash
TODAY=$(date +%F)          # command substitution → 2026-11-27
KERNEL=$(uname -r)
echo "Backup for $TODAY on kernel $KERNEL"
```

**Practice:**

Do these in `~/lab/env` on **both** VMs.

- [ ] Create, print, change, and `unset` a variable. Then try `VAR = x` and read the error
- [ ] Practice `${VAR:-default}`, `${VAR:=default}`, `${VAR:?msg}`, and `${#VAR}`
- [ ] Compare `echo "$HOME"` with `echo '$HOME'`
- [ ] Create `/etc/profile.d/lab.sh` with `export ORG_VAR=hello`, log in again, and check it. Remove it afterwards

---

## 2. Shell Variables vs. Exported Environment Variables

```text
  [ Parent Bash shell ]
   ├── LOCAL_VAR="hello"          (Shell variable: NOT visible to child processes)
   └── export APP_ENV="prod"      (Environment variable: COPIED into every child process)
          │
          ├──► [ python3 app.py ] (sees APP_ENV="prod", does NOT see LOCAL_VAR)
          └──► [ ./script.sh ]    (sees APP_ENV="prod", does NOT see LOCAL_VAR)
```

```bash
cd ~/lab/env
GREETING="Hello"            # shell variable only
APP_ENV="prod"
export APP_ENV              # now an ENVIRONMENT variable (or in one step: export APP_ENV="prod")
./showvar.sh
# Inside the script: GREETING=''  APP_ENV='prod'
```

| Action | Command |
| :--- | :--- |
| Make a variable visible to child processes | `export NAME=value` or `export NAME` |
| Stop exporting it (keep as shell var) | `export -n NAME` |
| Remove completely | `unset NAME` |
| Set **only for one command** (doesn't touch your shell) | `LOG_LEVEL=debug AWS_PROFILE=staging ./deploy.sh` |
| Run a command with a **clean** environment | `env -i bash --noprofile --norc` |
| Run a command **without** one variable | `env -u HTTP_PROXY curl https://example.com` |

### Inspecting variables

| Command | Shows |
| :--- | :--- |
| `env` or `printenv` | **Exported** environment variables only |
| `printenv HOME` | One variable's value (exit code 1 if not set, so it's handy in scripts) |
| `set` | **Everything**: shell variables + environment variables + functions (long!) |
| `declare -p NAME` | How a variable is defined (`declare -x` = exported) |
| `export -p` | All exported variables, as re-usable `declare -x` lines |

```bash
env | sort | less
env | grep -i proxy
set | grep '^GREETING='
```

### The child cannot change the parent

A process gets a **copy** of its parent's environment. Changes in the child **never flow back** to the parent.

```bash
cat > setvar.sh <<'EOF'
#!/bin/bash
export APP_ENV="staging"
echo "In script: $APP_ENV"
EOF
chmod +x setvar.sh

./setvar.sh          # In script: staging
echo "$APP_ENV"      # still: prod   ← your shell is unchanged

source ./setvar.sh   # runs the file IN your current shell (same as: . ./setvar.sh)
echo "$APP_ENV"      # staging
```

> [!important] `./script` vs. `source script`
> - `./script.sh` runs in a **new child process**. Its variables disappear when it ends.
> - `source script.sh` (or `. script.sh`) runs it **inside your current shell**, so its variables and `cd`s stay.
>
> That's why you run `source ~/.bashrc` after editing it, and `source venv/bin/activate` for Python virtualenvs.

**Practice:**

- [ ] Run `./showvar.sh` with `GREETING` unexported, then exported. Compare the output
- [ ] Run `GREETING=Inline ./showvar.sh`, then `echo "$GREETING"` (unchanged)
- [ ] Run `./setvar.sh` vs. `source ./setvar.sh`, and check `$APP_ENV` after each
- [ ] Run `env -i bash --noprofile --norc`, then `env` inside it (almost empty). Type `exit`

---

## 3. Variables Every Admin Should Know

### 3.1 Environment variables

| Variable | Role & operational impact |
| :--- | :--- |
| **`PATH`** | Colon-separated program search directories (see [[Command Path]]) |
| **`HOME`** | Your home directory (`~` expands to this) |
| **`USER` / `LOGNAME`** | Your username |
| **`SHELL`** | Your configured login shell (`/bin/bash`, `/bin/zsh`; `/sbin/nologin` or `/usr/sbin/nologin` for service accounts). **Not** necessarily the shell you're running right now (`echo $0` shows that) |
| **`PWD` / `OLDPWD`** | Current and previous directory (`cd -` uses `OLDPWD`) |
| **`EDITOR` / `VISUAL`** | Editor opened by `crontab -e`, `git commit`, `kubectl edit`, `systemctl edit`, `visudo` (visudo checks `SUDO_EDITOR`, `VISUAL`, `EDITOR`) |
| **`LANG` / `LC_*` / `LC_ALL`** | Locale: language, character encoding, date and number formats (section 7) |
| **`TZ`** | Time zone for one process: `TZ=Europe/Berlin date` |
| **`TERM`** | Terminal type; wrong values break `vim`, `top`, colors ("unknown terminal type") |
| **`HTTP_PROXY` / `HTTPS_PROXY` / `NO_PROXY`** | Outbound proxy for `curl`, `wget`, SDKs, CLIs (section 6) |
| **`TMPDIR`** | Where programs create temp files (respected by `mktemp -t`) |
| **`MAIL`** | Location of your local mailbox |
| **`SSH_CONNECTION` / `SSH_CLIENT` / `SSH_TTY`** | Set when logged in via SSH: client IP and port, server IP and port. Useful in scripts and audits |
| **`SSH_AUTH_SOCK`** | Path to your SSH agent socket (agent forwarding) |
| **`XDG_*`** | Per-user config, data, and runtime dirs (see [[Directory Hierarchy Overview]]) |

### 3.2 Bash-only (shell) variables and special parameters

These are **not exported**, so child programs don't see them unless you export them:

| Variable | Meaning |
| :--- | :--- |
| `PS1` | Your prompt format (e.g. `[\u@\h \W]\$ ` on RHEL) |
| `HISTSIZE`, `HISTFILESIZE`, `HISTCONTROL`, `HISTTIMEFORMAT` | Command history behavior (`HISTTIMEFORMAT='%F %T '` adds timestamps to `history`) |
| `UID`, `EUID` | Your numeric user ID / effective user ID (read-only) |
| `HOSTNAME` | Host name (exported by `/etc/profile` on RHEL, a plain shell variable on Ubuntu) |
| `RANDOM`, `SECONDS`, `LINENO` | Random number, seconds since shell start, current script line |
| `$?` | Exit code of the last command (0 = success) |
| `$$` | PID of the current shell |
| `$!` | PID of the last background job |
| `$0`, `$1`…`$9`, `$#`, `$@` | Script name, arguments, argument count, all arguments (scripting notes) |

**Practice:**

- [ ] Store `$(date +%F)` and `$(hostname)` in variables and print a sentence with them

---

## 4. Making Variables Permanent: Shell Startup Files

A classic headache: you put `export JAVA_HOME=...` in one file, it works over SSH, then fails in a new terminal tab, in `cron`, in Docker, or in a service. The cause is **which files run when**.

### 4.1 Two kinds of interactive shell

| Shell type | You get one when… | Reads |
| :--- | :--- | :--- |
| **Login shell** | SSH login, console login, `su - user`, `sudo -i`, `bash -l` | System profile, then **the first one found** of `~/.bash_profile`, `~/.bash_login`, `~/.profile` |
| **Non-login interactive shell** | A new terminal tab on a desktop, a `tmux` pane, typing `bash` | `~/.bashrc` (plus the system bashrc) |
| **Non-interactive shell** | Scripts, `cron`, `ssh host 'command'`, Ansible, CI | Usually **none** of these (see Advanced A2) |

Check your current shell: `shopt -q login_shell && echo login || echo non-login`.

### 4.2 The files, and where to put what

| Startup file | When it runs | Best practice |
| :--- | :--- | :--- |
| **`/etc/environment`** | At login, via **PAM** (`pam_env`): for SSH, console, GUI logins, and `su -`. It's **not a shell script**: only `KEY=VALUE` lines; no `export`, no `$VAR` expansion, no commands | System-wide **static** values such as `HTTP_PROXY`/`NO_PROXY`. **Ubuntu** stores its default `PATH` here; on RHEL it's empty by default |
| **`/etc/profile` + `/etc/profile.d/*.sh`** | All **login** shells (Bash and other POSIX shells) | **Drop a small `*.sh` file into `/etc/profile.d/`** for org-wide defaults. Don't edit `/etc/profile` itself (upgrades may replace it) |
| **`/etc/bashrc`** (RHEL) / **`/etc/bash.bashrc`** (Ubuntu) | System-wide settings for interactive Bash shells | Leave it alone; vendor-managed |
| **`~/.bash_profile`** (RHEL) / **`~/.profile`** (Ubuntu) | **Your login** shell. In Bash, if `~/.bash_profile` exists, `~/.profile` is **ignored** | Environment variables (`export ...`). The default versions already source `~/.bashrc` so login and non-login shells match |
| **`~/.bashrc`** | **Your interactive non-login** shells (and, through the line above, login shells too) | Aliases, functions, prompt (`PS1`), PATH additions, completions. RHEL 9+ also loads every file in **`~/.bashrc.d/`**, a tidy place for your own snippets |
| **`~/.bash_logout`** | When a login shell exits | Cleanup (rarely needed) |

```bash
# Typical: make your variable permanent
echo 'export EDITOR=vim' >> ~/.bashrc
source ~/.bashrc                   # apply now to the current shell

# Org-wide: for every user's next login
echo 'export TZ=Europe/Chisinau' | sudo tee /etc/profile.d/company-tz.sh
```

> [!warning] Ubuntu gotcha: creating `~/.bash_profile` breaks `~/.profile`
> Ubuntu puts its login setup (including adding `~/.local/bin` to PATH and sourcing `~/.bashrc`) in **`~/.profile`**. If you create a `~/.bash_profile` (because a tutorial written for RHEL said so), Bash reads **only** that file. `~/.profile` is skipped, and things silently stop working. Either add to `~/.profile`, or make your `~/.bash_profile` start with `[ -f ~/.profile ] && . ~/.profile`.

> [!tip] Single quotes when writing to startup files
> `echo 'export PATH="$HOME/bin:$PATH"' >> ~/.bashrc` writes the line **literally**, so it's expanded at each login. With double quotes, today's values would be frozen into the file.

---

> [!lab] Lab `env-permanent`: Make variables permanent for a user
> For `student` only, make every new shell have `EDITOR=vim` (exported, so programs like `crontab -e` see it), `HISTSIZE=5000`, and a `HISTTIMEFORMAT` so `history` shows when each command ran. Put them in the right startup file in student's home, not in `/etc`.
>
> ```bash
> lab shell
> lab check env-permanent
> ```
>
> - [ ] Lab `env-permanent` passed

**Practice:**

- [ ] Add `export LAB_VAR=from_bashrc` to `~/.bashrc`. Check it in the current shell (missing), after `source` (present), in a new SSH login (present), and with `ssh localhost 'echo $LAB_VAR'`
- [ ] Run `shopt -q login_shell && echo login || echo non-login` in an SSH session and in a `bash` subshell

## 5. Variables Outside Your Shell: systemd, cron, sudo, SSH, Containers

**Every one of these ignores your `~/.bashrc`.** This is the root of most "works in my terminal" bugs.

### 5.1 systemd services

systemd services **do not read** `/etc/profile`, `~/.bashrc`, or (for system services) `/etc/environment`. Configure their environment in the unit, with `sudo systemctl edit myapp`:

```ini
[Service]
Environment="APP_ENV=prod" "LOG_LEVEL=info"
# KEY=value lines; a leading '-' makes it optional: -/etc/...
EnvironmentFile=/etc/myapp/myapp.env
```
```bash
# /etc/myapp/myapp.env  (root-owned, chmod 0640 or 0600)
APP_ENV=prod
DB_HOST=db01.internal
```
```bash
sudo systemctl daemon-reload && sudo systemctl restart myapp
systemctl show myapp -p Environment            # what the unit defines
sudo cat /proc/$(systemctl show -p MainPID --value myapp)/environ | tr '\0' '\n'   # what the process really got
```

> [!note] Distro convention: where service env files live
> Packages often ship an env file that their unit loads via `EnvironmentFile=`: **`/etc/sysconfig/<service>`** on RHEL, **`/etc/default/<service>`** on Ubuntu. Look there first when a vendor service has "options". See [[09 - Service Management (systemd)]].

### 5.2 cron

Cron jobs get a **tiny** environment (`HOME`, `LOGNAME`, `SHELL=/bin/sh`, `PATH=/usr/bin:/bin`). You can set variables at the top of a crontab:
```bash
# crontab -e
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin
MAILTO=ops@example.com
APP_ENV=prod
0 2 * * * /usr/local/bin/backup.sh >> /var/log/backup.log 2>&1
```
Or, more robustly, set what you need **inside the script** (or `source` a trusted env file there). See [[Command Path]].

### 5.3 sudo resets the environment (`env_reset`)

By default, `sudo` starts commands with a **minimal, cleaned environment** (`Defaults env_reset` in `/etc/sudoers`). Most of your variables, including `HTTP_PROXY`, `AWS_PROFILE`, and your custom `PATH`, are dropped.

```bash
export DEMO=123
sudo printenv DEMO        # (nothing)
sudo DEMO=123 printenv DEMO    # pass one variable explicitly → 123 (if sudoers allows it)
sudo -E printenv DEMO     # preserve your environment → 123 (if sudoers allows it; PATH still replaced)
```

To permanently allow specific variables (e.g. proxies) through sudo, use a drop-in edited with `visudo`:
```bash
sudo visudo -f /etc/sudoers.d/proxy
# Defaults env_keep += "HTTP_PROXY HTTPS_PROXY NO_PROXY http_proxy https_proxy no_proxy"
```

| | Environment you get as root |
| :--- | :--- |
| `sudo cmd` | Cleaned environment, `secure_path`, a few kept variables |
| `sudo -E cmd` | Your variables (if allowed), but PATH still from `secure_path` |
| `sudo -i` | **root's login** environment (root's profile files) |
| `su -` | **root's login** environment (recommended over plain `su`) |
| `su` (no dash) | Mostly **your** environment, which is confusing and unsafe. Avoid it |

More in [[Super User]].

### 5.4 SSH sessions

- An SSH login is a **login shell**, so your profile files run.
- `ssh host 'command'` is **non-interactive**: profile files usually **don't** run, so variables you set there may be missing.
- The client can **send** some variables (`SendEnv` in `~/.ssh/config`), and the server accepts only those listed in `AcceptEnv` in `/etc/ssh/sshd_config`. Both RHEL and Ubuntu accept `LANG` and `LC_*` by default, which causes the locale warnings in section 7.

### 5.5 Containers

```bash
podman run -e APP_ENV=prod -e LOG_LEVEL=debug myimage          # (docker: same flags)
podman run --env-file ./app.env myimage
podman inspect <container> --format '{{.Config.Env}}'          # (!) anyone who can inspect sees them
```
- In a Dockerfile/Containerfile, `ENV` sets variables **baked into the image** (visible to anyone with the image), while `ARG` exists only at build time (but can still leak into image history).
- Kubernetes sets env vars from **ConfigMaps** (config) and **Secrets**. Prefer mounting Secrets as **files** (see section 8). See [[16 - Containerization]].

---

> [!lab] Lab `env-systemd`: Give a service an environment variable
> The `greeter` service writes `$GREETING` to `/var/lib/greeter/out` every 2 seconds, and nobody has set it. Give the service `GREETING=hello-lab` without editing its unit file under `/usr/lib/systemd/system` (`systemctl edit` makes a drop-in), and restart it.
>
> ```bash
> lab setup env-systemd
> lab shell
> lab check env-systemd
> ```
>
> - [ ] Lab `env-systemd` passed

**Practice:**

- [ ] Run `export DEMO=1; sudo printenv DEMO; sudo -E printenv DEMO; sudo DEMO=1 printenv DEMO`
- [ ] Create a test service that prints its environment:
  `sudo systemd-run --unit=envtest -p Environment=APP_ENV=prod /usr/bin/env`, then `journalctl -u envtest --no-pager`

## 6. Proxy Variables (Corporate and Enterprise Networks)

In many companies, servers reach the internet only through a proxy. You'll configure this constantly.

```bash
export http_proxy="http://proxy.corp.example:3128"
export https_proxy="http://proxy.corp.example:3128"
export no_proxy="localhost,127.0.0.1,::1,.corp.example,10.0.0.0/8,169.254.169.254"
# Set the UPPERCASE versions too; different tools read different ones:
export HTTP_PROXY="$http_proxy" HTTPS_PROXY="$https_proxy" NO_PROXY="$no_proxy"
```

> [!warning] Proxy gotchas you will hit
> 1. **Lowercase vs. uppercase.** `curl` ignores uppercase `HTTP_PROXY` for plain HTTP (a security measure against the "httpoxy" attack) but reads `https_proxy`/`HTTPS_PROXY`. Other tools prefer uppercase. **Set both.**
> 2. **`NO_PROXY` format differs by tool.** Domain suffixes (`.corp.example`) work almost everywhere. **CIDR ranges** (`10.0.0.0/8`) work in newer `curl`, Go, and Python tools but **not** in `wget` and some older software. List important internal IPs explicitly if unsure.
> 3. **Always exclude** `localhost`, `127.0.0.1`, internal domains, and the **cloud metadata IP `169.254.169.254`**. Otherwise AWS/GCP/Azure instance credentials and metadata calls go to the proxy and fail.
> 4. **Package managers and daemons don't use your shell variables:**
>
> | Tool | Where to set the proxy |
> | :--- | :--- |
> | `dnf` (RHEL) | `proxy=http://proxy.corp.example:3128` in `/etc/dnf/dnf.conf` |
> | `apt` (Ubuntu) | `/etc/apt/apt.conf.d/95proxy`: `Acquire::http::Proxy "http://proxy.corp.example:3128";` (and `Acquire::https::Proxy`) |
> | Docker daemon | systemd drop-in: `sudo systemctl edit docker`, then `Environment="HTTPS_PROXY=..." "NO_PROXY=..."` |
> | Podman | Uses the environment of the user running it; also `containers.conf` |
> | `sudo` commands | `env_keep` (section 5.3), or the tool's own config |
> | systemd services | `Environment=` / `EnvironmentFile=` per unit |
>
> 5. **Credentials in proxy URLs** (`http://user:pass@proxy:3128`) end up in history, `env`, and `/proc`. Prefer proxies that authenticate by IP or Kerberos, or keep the URL in a root-only file.

**Practice:**

- [ ] Set `http_proxy` to a bogus address and run `curl -I http://example.com` (it fails), then `env -u http_proxy curl -I http://example.com`. Unset it afterwards
- [ ] Write a correct `NO_PROXY` value for your environment, including `169.254.169.254`

---

## 7. Locale Variables (`LANG`, `LC_*`) and the Famous SSH Warning

Locale variables control **language, character encoding (UTF-8), sorting, and date/number formats**.

```bash
locale                     # current settings
locale -a                  # locales installed on this system
LANG=C date                # one command in the plain "C" (English, ASCII) locale
LC_ALL=C sort file.txt     # predictable byte-order sorting (and often much faster)
```

Precedence: **`LC_ALL`** overrides everything → then individual **`LC_*`** (e.g. `LC_TIME`, `LC_NUMERIC`) → then **`LANG`** as the default.

> [!example] Day-to-day: the SSH locale warning
> You SSH into a server (often from a Mac or a machine with a different locale) and see:
> ```text
> -bash: warning: setlocale: LC_ALL: cannot change locale (en_GB.UTF-8)
> ```
> **Why:** your SSH client sent `LC_*`/`LANG` (via `SendEnv`), the server accepted it (`AcceptEnv`), but that locale **isn't installed** on the server. **Fixes:**
> - Install the locale. **RHEL:** `sudo dnf install glibc-langpack-en` (or `glibc-all-langpacks`). **Ubuntu:** `sudo locale-gen en_GB.UTF-8`
> - Or stop sending it from your client: remove `SendEnv LANG LC_*` from `/etc/ssh/ssh_config` (client side)

### Setting the system locale and time zone persistently

| Task | RHEL | Ubuntu |
| :--- | :--- | :--- |
| Show / set system locale | `localectl` / `sudo localectl set-locale LANG=en_US.UTF-8` | same `localectl` commands, or `sudo update-locale LANG=en_US.UTF-8` |
| Stored in | `/etc/locale.conf` | `/etc/default/locale` |
| Show / set time zone | `timedatectl` / `sudo timedatectl set-timezone Europe/Chisinau` | same |

Use **`timedatectl`** for the system time zone (an RHCSA-relevant tool). The `TZ` variable is only for overriding it per process or per user.

> [!tip] Scripts: pin the locale
> Output of `sort`, `ls`, `date`, decimal separators (`3.14` vs. `3,14`), and some error messages **change with the locale**. Scripts that parse command output should start with `export LC_ALL=C` (or `C.UTF-8` if you need Unicode) to behave the same on every server.

**Practice:**

- [ ] Run `locale`, `locale -a | head`, `LANG=C date`, and `TZ=Asia/Tokyo date`
- [ ] Run `localectl` and `timedatectl` and find where each distro stores the locale

---

## 8. Security & Production Gotchas

### 8.1 Environment variables are NOT a safe place for secrets

- **Same user or root can read them**: `tr '\0' '\n' < /proc/<PID>/environ`, `ps eww <PID>`
- **Inherited by every child process**, including third-party tools, plugins, and anything your app shells out to
- **Leaked by tooling**: crash reports, debug pages and `/env` endpoints, `docker inspect`/`podman inspect`, `systemctl show`, CI logs that print the environment, error trackers
- **Typed secrets end up in shell history**: `export DB_PASSWORD=hunter2` is saved in `~/.bash_history`

**Modern practice:**
- Non-sensitive config (`APP_ENV`, `DB_HOST`, `LOG_LEVEL`) → environment variables are fine
- Secrets (`DB_PASSWORD`, API tokens, private keys) → **files** with `0400`/`0600` permissions, ideally on **tmpfs** (`/run/secrets/...`), delivered by [[Vault]] Agent, Kubernetes Secret volumes, Podman/Docker secrets, or **systemd credentials** (`LoadCredential=`/`LoadCredentialEncrypted=`; the app reads them from `$CREDENTIALS_DIRECTORY`)
- If you must type a secret interactively, don't echo it into history:
  ```bash
  read -rs DB_PASSWORD && export DB_PASSWORD     # -s: hidden input
  # or prefix a command with a SPACE (works when HISTCONTROL contains ignorespace/ignoreboth)
  ```

### 8.2 Loading `.env` files safely

`source .env` **executes** the file as shell code: `$(...)`, backticks, and `;` all run. Only source files you **trust and control** (root-owned, `0600`):

```bash
set -a                       # automatically export every variable defined from now on
source /etc/myapp/prod.env   # ONLY trusted, root-owned, 0600 files
set +a                       # stop auto-exporting
```

For files you **don't** fully trust, parse them as data instead of executing them:
```bash
while IFS='=' read -r key value; do
  [[ -z "$key" || "$key" == \#* ]] && continue          # skip blank lines and comments
  [[ "$key" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] || continue  # skip invalid names
  value="${value%\"}"; value="${value#\"}"              # strip surrounding double quotes
  export "$key=$value"
done < ./app.env
```
systemd's `EnvironmentFile=` and `--env-file` in Podman/Docker also treat the file as **data** (no command execution), but each has slightly different quoting rules. Keep env files simple: `KEY=value`, no spaces around `=`, and no shell syntax.

### 8.3 Other gotchas

- **Stale values:** changing a startup file doesn't affect shells that are **already open**, or services already running. `source` the file, log in again, or restart the service.
- **`/etc/environment` changes need a new login**, and they don't apply to system services.
- **Variables that change program behavior unexpectedly:** `LD_PRELOAD`, `LD_LIBRARY_PATH` (library loading), `PYTHONPATH`, `GIT_*`, `AWS_*`, `KUBECONFIG`. A leftover `AWS_PROFILE=prod` in your shell is how people accidentally deploy to production.

**Practice:**

- [ ] Inspect `/proc/$$/environ` with `tr '\0' '\n' < /proc/$$/environ`
- [ ] Use `read -rs SECRET_DEMO` to set a value without it appearing in history. Then check with `history | tail`

---

## 9. RHEL vs. Ubuntu Quick Reference (for this topic)

| Topic | RHEL / Alma / Rocky | Ubuntu |
| :--- | :--- | :--- |
| User login file | `~/.bash_profile` (sources `~/.bashrc`) | `~/.profile` (sources `~/.bashrc`) |
| System bashrc | `/etc/bashrc` | `/etc/bash.bashrc` |
| User snippets dir | `~/.bashrc.d/` (RHEL 9+) | None by default |
| `/etc/environment` | Present but empty | Holds the default `PATH` |
| Default `PATH` built in | `/etc/profile` (`pathmunge`) | `/etc/environment` |
| `HOSTNAME` exported | Yes (`/etc/profile`) | No (shell variable only) |
| Default editor for `crontab -e`, `visudo` | `vi` | Asks you on first `crontab -e` (`select-editor`, saved in `~/.selected_editor`); system default via `sudo update-alternatives --config editor` (often `nano`) |
| Service env files | `/etc/sysconfig/<service>` | `/etc/default/<service>` |
| System locale file | `/etc/locale.conf` | `/etc/default/locale` |
| Install a missing locale | `dnf install glibc-langpack-xx` | `locale-gen xx_XX.UTF-8` |
| `sudo` default `env_keep` | Keeps a list (`LANG`, `LC_*`, `DISPLAY`, `HOSTNAME`, …) | Minimal |
| Root shell | `su -` or `sudo -i` | `sudo -i` (root locked by default) |

**Practice:**

- [ ] Read `~/.bash_profile` (RHEL) and `~/.profile` (Ubuntu), and find the line that sources `~/.bashrc`
- [ ] Compare `sudo -i env | wc -l`, `su - -c env | wc -l` (RHEL), and `env | wc -l`
- [ ] Add `* * * * * env > /tmp/cron-env.txt` with `crontab -e`, wait a minute, read the file, then **remove the job**

---

## 10. Legacy vs. Modern Patterns You Will Encounter at Work

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| Everything in one giant `~/.bashrc` or `/etc/profile` edit | Small files in `/etc/profile.d/` and `~/.bashrc.d/` | Modular, upgrade-safe, automation-friendly |
| `export JAVA_HOME=...` in `/etc/profile` for a service | `Environment=` / `EnvironmentFile=` in the systemd unit | Services don't read profiles |
| Init scripts sourcing `/etc/sysconfig/app` | systemd `EnvironmentFile=/etc/sysconfig/app` | Same file, loaded as data, no shell execution |
| Passwords in env vars or `.env` files committed to Git | Secret managers (Vault, cloud secret managers), mounted secret **files**, systemd credentials | Env vars leak; Git history is forever |
| `~/.pam_environment` (per-user PAM env file) | `~/.config/environment.d/*.conf` (systemd user sessions) or `~/.profile` | `~/.pam_environment` reading is deprecated in newer PAM versions |
| Config only in files | **12-Factor** config: the same image or binary, configured by env per environment (dev/stage/prod) | Standard in containers and Kubernetes |
| `printenv` debugging in CI logs | Masked or protected variables in CI (GitHub Actions secrets, GitLab masked variables) | Prevents leaking tokens into logs |
| `ifconfig`-era proxies set by hand per user | Central proxy config: `/etc/profile.d/proxy.sh` + `dnf.conf` / `apt.conf.d` + systemd drop-ins (managed with Ansible) | Consistent across shells, package managers, and daemons |

**Practice:**

- [ ] Use the safe `.env` parser from section 8.2 on a test file containing `EVIL=$(echo pwned)`, and confirm the command was **not** executed

---

## 11. Common Beginner Mistakes

> [!failure] Avoid these
> 1. **Spaces around `=`** (`VAR = value`).
> 2. **Forgetting `export`**: the variable works in your shell but your script or program doesn't see it.
> 3. **Expecting `./script.sh` to change your shell's variables**: use `source`.
> 4. **Editing `~/.bashrc` and not running `source ~/.bashrc`** (or not opening a new shell).
> 5. **Creating `~/.bash_profile` on Ubuntu** and silently disabling `~/.profile`.
> 6. **Expecting cron, systemd, or sudo to see variables from `~/.bashrc`.**
> 7. **Unquoted variables**: `cd $DIR` breaks on spaces. Use `cd "$DIR"`.
> 8. **Using lowercase names that clash, or overwriting `PATH`, `HOME`, or `USER`** by accident in scripts.
> 9. **Putting `export` or `$VARS` in `/etc/environment`**: it's not a shell script.
> 10. **Storing passwords in environment variables** or typing them into history.

---

## 12. Self-Check Questions

> [!question]- 1. What's the difference between a shell variable and an environment variable?
> A shell variable exists only in the current shell. An environment variable (one that has been `export`ed) is copied into every child process that shell starts.

> [!question]- 2. Why does `NAME = value` fail?
> With spaces, Bash treats `NAME` as a command to run. Assignments must have no spaces: `NAME=value`.

> [!question]- 3. A script exports `APP_ENV=staging`, but after running it your shell still shows the old value. Why, and how do you get the change?
> The script ran in a child process, and children can't modify the parent's environment. Use `source script.sh` (or `. script.sh`).

> [!question]- 4. How do you set a variable for just one command?
> Put it in front of the command: `LOG_LEVEL=debug ./deploy.sh`.

> [!question]- 5. What's the difference between `env` and `set`?
> `env` shows exported environment variables only. `set` shows all shell variables, environment variables, and functions.

> [!question]- 6. Which file runs for an SSH login on RHEL? On Ubuntu? Which runs for a new terminal tab?
> SSH login is a login shell: `~/.bash_profile` on RHEL, `~/.profile` on Ubuntu (both then source `~/.bashrc`). A new terminal tab is a non-login shell: `~/.bashrc`.

> [!question]- 7. What's special about `/etc/environment`?
> It's read by PAM at login, not by the shell: only `KEY=VALUE` lines, with no `export`, variable expansion, or commands. It doesn't apply to system services.

> [!question]- 8. How do you give a variable to a systemd service?
> `Environment=` or `EnvironmentFile=` in the unit (via `systemctl edit`), then `daemon-reload` and restart.

> [!question]- 9. Why doesn't `sudo` see your `HTTP_PROXY`, and how can you fix it permanently?
> `env_reset` cleans the environment. Add `Defaults env_keep += "HTTP_PROXY HTTPS_PROXY NO_PROXY ..."` in a file under `/etc/sudoers.d/` using `visudo`.

> [!question]- 10. Why should `NO_PROXY` include `169.254.169.254`?
> It's the cloud instance metadata address. Calls to it must not go through the proxy, or instance credentials and metadata lookups fail.

> [!question]- 11. Why are environment variables a poor place for passwords?
> They're readable via `/proc/<PID>/environ` by the same user or root, inherited by every child process, and frequently leaked by inspect commands, crash reports, and logs. Use secret files or a secret manager instead.

> [!question]- 12. What does `LC_ALL=C` do, and why use it in scripts?
> It forces the plain C locale (ASCII byte-order sorting, English messages, `.` as the decimal separator), so output is predictable on every server, and sorting/grep is often faster.

> [!question]- 13. You see `setlocale: LC_ALL: cannot change locale` after SSH login. What's going on?
> Your client sent a locale that isn't installed on the server. Install it (`glibc-langpack-*` on RHEL, `locale-gen` on Ubuntu), or stop sending it from the client (`SendEnv`).

---

## 13. Advanced (Read After You're Comfortable With Sections 1–13)

> [!info] This section is optional for now
> These are the internals and edge cases behind environment handling.

### A1. How the environment really works

- When a process starts a program (`execve()`), it passes an array of `KEY=value` strings: the **environment block**. The new program can read and modify **its own copy**; nobody else's changes.
- `/proc/<PID>/environ` shows that block **as it was at program start**. If the program later changes its environment internally, `/proc` may not reflect it.
- Bash keeps its own variable table. `export` simply marks variables to be copied into the block for children. That's also why exported **functions** (`export -f myfunc`) work only for child **Bash** processes.
- Size limits: the environment and the arguments together share the kernel's `ARG_MAX` limit (`getconf ARG_MAX`). An enormous environment can cause "Argument list too long".

### A2. Non-interactive shells and `BASH_ENV`

- Scripts don't read `~/.bashrc`. If `BASH_ENV` is set to a file path, non-interactive Bash **sources** it first (handy in CI, dangerous if attacker-controlled).
- `ssh host 'cmd'`: Bash has a special rule that it may read `~/.bashrc` when started by `sshd` (compile-time dependent; behavior differs between distros). Many default `~/.bashrc` files then `return` early for non-interactive shells (`[[ $- != *i* ]] && return`), so variables set **below** that line are skipped. Put variables needed by `ssh host cmd` **above** it, or use full paths and explicit settings.
- Check whether the shell is interactive: `[[ $- == *i* ]]`.

### A3. Variable attributes with `declare`

```bash
declare -x NAME=value     # export (same as export)
declare -r CONST=42       # readonly (also: readonly CONST=42); cannot be changed or unset
declare -i COUNT=5        # integer: COUNT+=1 does arithmetic
declare -l lower="ABC"    # forces lowercase → abc ; -u forces uppercase
declare -a arr=(a b c)    # indexed array ; -A for associative arrays (bash 4+)
local name="x"            # inside functions: variable scoped to the function
```
Arrays **can't be exported** to child processes; only plain strings can.

### A4. systemd environment in depth

| Mechanism | Scope |
| :--- | :--- |
| `Environment=`, `EnvironmentFile=` | One unit |
| `PassEnvironment=VAR` | Pass a variable from the service manager's own environment into the unit |
| `UnsetEnvironment=` | Remove a variable for this unit |
| `DefaultEnvironment=` in `/etc/systemd/system.conf` | All system services (rarely appropriate) |
| `systemctl set-environment VAR=x` | Service manager's environment until reboot (affects later starts) |
| `~/.config/environment.d/*.conf` | User session (systemd `--user` services and, on many desktops, GUI apps) |
| `LoadCredential=name:/path`, `LoadCredentialEncrypted=` (+ `systemd-creds encrypt`) | Secrets as **files** in `$CREDENTIALS_DIRECTORY`, readable only by the service; encrypted credentials can be bound to the machine's TPM |

`EnvironmentFile=` syntax: `KEY=value` lines, `#` comments, optional quotes. **No variable expansion and no commands.** Later files and `Environment=` lines override earlier ones. Inspect the final result with `systemctl show <unit> -p Environment` and the process's `/proc/PID/environ`.

### A5. PAM and `/etc/environment` / `/etc/security/pam_env.conf`

- `pam_env` reads `/etc/environment` (simple `KEY=VALUE`) and `/etc/security/pam_env.conf` (richer syntax with `DEFAULT=` and `OVERRIDE=`, plus `@{HOME}`-style references).
- Because it runs in PAM, it applies to logins that go through PAM (SSH, console, `su -`, GUI, `sudo -i` depending on config), but **not** to systemd system services or cron jobs on all distros. This varies, so don't rely on it for services.

### A6. `sudo` environment policy details

- `env_reset` keeps only a small set (`TERM`, `PATH` from `secure_path`, `HOME`, `MAIL`, `SHELL`, `LOGNAME`, `USER`, plus `env_keep`).
- `env_check` and `env_delete` lists strip dangerous variables (`LD_PRELOAD`, `PERL5LIB`, `PYTHONPATH`, …), which would otherwise let a user inject code into root commands.
- `sudo -E` requires the `setenv` tag or `Defaults setenv`. Even then, `env_delete` variables are removed.
- `sudo VAR=value cmd` is allowed only for variables that pass the policy (or with `SETENV:` in the rule).
- `sudo -i` / `sudo -s` start a shell, so the shell's startup files then shape the environment.

### A7. Secrets: more ways they leak

- `ps -ef` shows **arguments** to everyone. Never pass secrets as command-line arguments (`mysql -pSECRET`); arguments are even more visible than environment variables.
- Core dumps contain the full memory, including the environment. Restrict them: `ulimit -c 0`, and `systemd-coredump` storage permissions.
- Child processes inherit secrets. Unset them after use (`unset DB_PASSWORD`), or start children with `env -u DB_PASSWORD ...`.
- `set -x` (debug tracing in scripts) prints expanded variables, including secrets, into logs. Turn tracing off around sensitive lines.
- Container images: secrets set via `ENV` or in `ARG` can stay in image layers/history (`podman history`). Use build secrets (`--secret`) instead.

### A8. Variable precedence puzzle: who wins?

For a typical SSH login on Ubuntu, later sources override earlier ones:
`/etc/environment` (PAM) → `/etc/profile` → `/etc/profile.d/*.sh` → `~/.profile` → `~/.bashrc` → whatever you `export` interactively → per-command `VAR=x cmd`.
On RHEL, it's the same idea, with `~/.bash_profile` instead of `~/.profile`, and `/etc/bashrc` + `~/.bashrc.d/` within the `~/.bashrc` step. When debugging "where does this value come from?":
```bash
grep -rn 'MYVAR' /etc/environment /etc/profile /etc/profile.d/ /etc/bashrc /etc/bash.bashrc \
  ~/.bash_profile ~/.profile ~/.bashrc ~/.bashrc.d/ 2>/dev/null
bash -lixc exit 2>&1 | grep MYVAR      # trace a login shell's startup and look for the assignment
```

**Practice:**

- [ ] Compare `env | wc -l` with `set | wc -l`. Find your variable in `set` but not in `env`
- [ ] List the startup files in your home: `ls -la ~ | grep -E 'bash|profile'`. Which exist on RHEL vs. Ubuntu?

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Set / read / remove | `NAME=value` · `echo "$NAME"` · `unset NAME` |
| Export to children | `export NAME=value` |
| One-command variable | `NAME=value cmd` |
| Default if unset | `"${NAME:-default}"` · required: `"${NAME:?msg}"` |
| List environment | `env \| sort` · one var: `printenv NAME` |
| List everything (incl. shell vars) | `set` |
| Run a file in the current shell | `source file` / `. file` |
| Permanent for you | `~/.bashrc` (+ `source ~/.bashrc`) |
| Permanent for all users | file in `/etc/profile.d/*.sh` |
| Static, PAM-wide | `/etc/environment` (`KEY=VALUE` only) |
| systemd service | `systemctl edit svc` → `Environment=` / `EnvironmentFile=` |
| cron | `KEY=value` lines at the top of the crontab |
| Keep vars through sudo | `sudo -E` / `env_keep` in `/etc/sudoers.d/` |
| Clean environment | `env -i ...` · without one var: `env -u VAR cmd` |
| Process environment | `tr '\0' '\n' < /proc/PID/environ` |
| Locale / time zone | `localectl` · `timedatectl` · per command: `LC_ALL=C cmd`, `TZ=... cmd` |
| Hidden input for secrets | `read -rs VAR` |

---

## Connections
- **Parent:** [[03 - Shell and Other Basics]]
- **Sibling Sub-Nodes:** [[Command Path]], [[Command Help]], [[Redirects]], [[Super User]]
- **Related Spine Notes:** [[02 - Editing Files]], [[09 - Service Management (systemd)]], [[17 - Shell Programming]], [[Vault]]
