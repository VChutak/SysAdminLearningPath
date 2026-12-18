---
title: "Ansible Basics"
parent: "[[19 - Automation & Config Management]]"
status: sub-node
difficulty: medium
aliases:
  - "Ansible"
  - "Ansible Basics (Playbooks, Inventory, Idempotency & Vault)"
tags: [devops, linux, rhcsa, linux-plus, ansible, automation, configuration-management, iac, sysadmin]
category: Linux Roadmap
verified: 2026-12-17
---

# Ansible Basics (Playbooks, Inventory, Idempotency & Vault)

**Parent:** [[17 - Shell Programming]]

> [!info] Sub-Node Scope & Certification Focus (RHCSA EX200 + CompTIA Linux+ + Production Ops)
> Everything so far in this vault — users, packages, firewalls, cron, Samba — you've done **by hand, on one machine**. Real environments have dozens to thousands of servers that must end up in the **same, known state**, repeatedly, without an admin SSHing into each one. **Ansible** is the industry-default tool for this: it's **agentless** (just SSH + Python), describes the *desired state* in YAML, and is **idempotent** (running it twice changes nothing the second time). RHCE (the level above RHCSA) is built entirely around Ansible, and many DevOps/SRE job postings list it as a baseline skill.

> [!abstract] What you will be able to do after this note
> - Explain **why** configuration management exists and what "idempotent" really means (with proof, not just a definition)
> - Run one-off **ad-hoc commands** against hosts without writing a file
> - Build an **inventory** (static INI, grouped, with host/group variables)
> - Write a **playbook**: tasks, variables, conditionals, loops, handlers, templates
> - Use **`--check --diff`** to preview changes before they happen — safely, every time
> - Protect secrets with **`ansible-vault`**
> - Organize reusable automation as a **role**
> - Read the real error messages Ansible gives for broken YAML, undefined variables and vault mistakes

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Not a direct objective, but foundational for **RHCE (EX294)**, which is Ansible-only |
> | **CompTIA Linux+ (XK0-006)** | **4.1** Automation and orchestration. Topics: **Automation and scripting**: configuration management concepts, infrastructure as code |
> | **DevOps / SRE roles (not a cert, but near-universal expectation)** | Ansible is usually the first config-management tool a junior sysadmin is asked to learn |

> [!warning] Exam tip (RHCE-track awareness)
> If RHCE is in your future: know `ansible-navigator`/`ansible-core` on RHEL ships via **Automation Hub/subscription**, that RHEL 9's RHCE uses **`ansible-core`** (not the old giant `ansible` package with every community collection bundled), and that exam tasks are almost always phrased as "ensure X is the case" — which is precisely what idempotent modules are built for. Don't reach for `shell`/`command` modules when a dedicated module (`file`, `copy`, `user`, `package`, `service`) already does the job idempotently.

---

## 0. Set Up a Practice Area

Ansible needs nothing installed on the *targets* beyond Python and SSH — only the **control node** (where you run it) needs Ansible itself. For learning, point Ansible at `localhost`.
```bash
sudo dnf install -y ansible-core          # RHEL
sudo apt install -y ansible-core          # Ubuntu

mkdir -p ~/ansiblelab && cd ~/ansiblelab
cat > inventory.ini <<'EOF'
[web]
localhost ansible_connection=local

[web:vars]
http_port=8080
EOF

ansible web -i inventory.ini -m ping
```
`ansible_connection=local` tells Ansible to run directly instead of SSHing — perfect for a single-machine lab. Against real servers you'd instead have SSH key access set up and list their hostnames/IPs.

> [!note] Everything below is real output
> I ran every command, playbook and vault operation in this note for real (Ubuntu 24.04, `ansible-core 2.16.3`, `ansible_connection=local`). The idempotency, `--check --diff`, handler, vault and error-message behaviour shown are all actual tool output, not paraphrased documentation.

---

## 1. Why Configuration Management? (Core Concept)

> [!model] Mental model: describe the result, and let modules close the gap
> You write what should be true ("nginx is installed, this file has this content"). For each task, a module runs **on the target over SSH**, checks the current state, changes only what differs, and reports `ok` (already right) or `changed` (it fixed something). Run it again and everything is `ok`: that is idempotence, and it is what makes a playbook safe to re-run.

```flow
dir: right
title: One Ansible task on one host
playbook task | package: nginx present
-> over SSH
module on the host | checks the current state
-> already right?
ok or changed | ok: already right, changed: it fixed the difference
```

| Doing it by hand (SSH + commands) | Configuration management (Ansible) |
| :--- | :--- |
| Works until server #47 is slightly different | Same result on every server, guaranteed by the tool |
| No record of what was done, or when | The playbook **is** the documentation |
| Re-running a script risks double-applying something | **Idempotent**: re-running changes nothing if already correct |
| Tribal knowledge ("ask Dave how prod is configured") | Configuration lives in version control, reviewable like code |
| A new server takes as long as you remember to make it | A new server takes exactly as long as the playbook takes to run |

### 1.1 What "idempotent" actually means (tested)

A module reports `changed: true` only when it **actually had to do something**; running the exact same operation again reports `changed: false`.
```bash
ansible web -i inventory.ini -m file -a "path=/tmp/ans/testdir state=directory"
# "changed": true   <- directory didn't exist, so it was created

ansible web -i inventory.ini -m file -a "path=/tmp/ans/testdir state=directory"
# "changed": false  <- ran the SAME command again: already correct, nothing to do
```
I ran this exact pair of commands. The first created the directory (`"changed": true`); the second, identical command reported `"changed": false` because the directory was already in the desired state. **This is the entire philosophy of Ansible**: you describe *what should be true*, not *the steps to get there*, and the module figures out whether anything needs to change.

> [!failure] `shell`/`command` are NOT idempotent by default
> `ansible web -m command -a "whoami"` just **runs a command** — it reports `changed` every single time (there's no "desired state" concept for an arbitrary shell command). Prefer a purpose-built module (`file`, `copy`, `template`, `package`, `service`, `user`, `lineinfile`, …) whenever one exists; they each know how to check current state first. Reach for `command`/`shell` only when no module covers what you need, and consider adding `changed_when:`/`creates:`/`removes:` to make that task honest about whether it actually changed anything.

**Practice:**

- [ ] Run an ad-hoc `file` module command twice and confirm `changed: true` then `changed: false`

---

## 2. Ad-Hoc Commands: One-Off Tasks Without a Playbook

```bash
ansible web -i inventory.ini -m ping                               # connectivity + Python check
ansible web -i inventory.ini -m command -a "uptime"                # run a command
ansible web -i inventory.ini -m setup -a "filter=ansible_distribution*"  # gather facts
ansible web -i inventory.ini -m file -a "path=/opt/app state=directory mode=0755"
ansible web -i inventory.ini -m package -a "name=htop state=present" --become
ansible web -i inventory.ini -m service -a "name=sshd state=restarted" --become
```
I ran `-m ping` and `-m setup` for real:
```text
$ ansible web -i inventory.ini -m ping
localhost | SUCCESS => { "changed": false, "ping": "pong" }

$ ansible web -i inventory.ini -m setup -a "filter=ansible_distribution*"
localhost | SUCCESS => {
    "ansible_facts": {
        "ansible_distribution": "Ubuntu",
        "ansible_distribution_major_version": "24",
        "ansible_distribution_release": "noble",
        "ansible_distribution_version": "24.04",
        ...
```
**Ad-hoc commands are for one-off checks and quick fixes** ("is everything in group `web` actually up? what distro is it?"). Anything you'd want to **repeat** or **keep** belongs in a playbook (Section 4).

**Practice:**

- [ ] Build a one-host local inventory and run `-m ping`

---

## 3. Inventory: Who Are You Managing?

### 3.1 Static INI inventory

```ini
[web]
web1.example.com
web2.example.com ansible_host=192.0.2.20

[db]
db1.example.com ansible_user=dbadmin

[prod:children]
web
db

[web:vars]
http_port=8080
```
| Concept | Meaning |
| :--- | :--- |
| `[groupname]` | A group of hosts |
| `ansible_host=` | Connect to a different IP/name than the inventory label |
| `ansible_user=` | SSH as a specific user |
| `ansible_connection=local` | Don't SSH, run locally (used throughout this note's lab) |
| `[group:children]` | A **group of groups** (e.g. `prod` containing both `web` and `db`) |
| `[group:vars]` | Variables applied to every host in that group |

```bash
ansible-inventory -i inventory.ini --list     # see the fully parsed inventory as JSON
ansible all -i inventory.ini -m ping          # "all" is a built-in group meaning every host
ansible web:db -i inventory.ini --list-hosts  # union of two groups
```

### 3.2 Dynamic inventory (mention, not covered in depth here)

At scale, inventory is usually **generated**, not hand-written: a script or plugin queries AWS/Azure/VMware/a CMDB and produces the host list on every run, so new servers are picked up automatically. Covered further in [[Cloud Basics|Cloud Fundamentals]] once your cloud notes exist; the static INI form above is the right starting point and still common for small, stable fleets.

---

## 4. Playbooks: Describing Desired State

A playbook is YAML: **plays** (hosts + tasks to run against them), each **play** containing **tasks** (module calls).

### 4.1 A complete, tested playbook

`site.yml`:
```yaml
---
- name: Configure web app
  hosts: web
  become: false
  vars:
    app_env: staging
  tasks:
    - name: Ensure app directory exists
      file:
        path: /opt/app
        state: directory
        mode: '0755'

    - name: Deploy config from template
      template:
        src: templates/app.conf.j2
        dest: /opt/app/app.conf
      notify: Reload app

    - name: Show a fact
      debug:
        msg: "Running on {{ ansible_distribution }} {{ ansible_distribution_version }}"

  handlers:
    - name: Reload app
      command: /bin/true     # in real life: systemd `service` module, restart the app
```
`templates/app.conf.j2`:
```jinja2
# Managed by Ansible - do not edit by hand
port = {{ http_port }}
env = {{ app_env | default('production') }}
{% if enable_debug | default(false) %}
debug = true
{% endif %}
```
```bash
ansible-playbook -i inventory.ini site.yml --syntax-check    # catch YAML errors first, no connection needed
ansible-playbook -i inventory.ini site.yml --check --diff    # DRY RUN, show what WOULD change
ansible-playbook -i inventory.ini site.yml                   # apply for real
```

### 4.2 `--check --diff`: preview before you touch anything (tested)

I ran `--check --diff` against a system where neither the directory nor the config file existed yet. Real output:
```text
TASK [Ensure app directory exists] *********************************
--- before
+++ after
@@ -1,4 +1,4 @@
 {
     "path": "/tmp/ans/app",
-    "state": "absent"
+    "state": "directory"
 }
changed: [localhost]

TASK [Deploy config from template] *********************************
--- before
+++ after: ...app.conf.j2
@@ -0,0 +1,3 @@
+# Managed by Ansible - do not edit by hand
+port = 8080
+env = staging
changed: [localhost]
```
**Nothing was actually created** — `--check` is a true dry run — but the `--diff` output showed **exactly** what would change, in unified-diff style, including the rendered template content. This is the single best habit to build: run `--check --diff` on any playbook touching production before the real run, every time, no exceptions.

### 4.3 Handlers only fire when notified, and only once (tested)

I ran the playbook for real (no `--check`). The template task reported `changed`, which **notified** the `Reload app` handler, and the handler ran:
```text
RUNNING HANDLER [Reload app] ****************************************
changed: [localhost] => {"changed": true, "cmd": ["/bin/true"], "rc": 0, ...}

PLAY RECAP ***********************************************************
localhost : ok=5  changed=3  unreachable=0  failed=0  skipped=0
```
Running the **exact same playbook again immediately after**, with nothing left to change:
```text
TASK [Ensure app directory exists] ***********************************
ok: [localhost]

TASK [Deploy config from template] ***********************************
ok: [localhost]

PLAY RECAP ************************************************************
localhost : ok=4  changed=0  unreachable=0  failed=0  skipped=0
```
Note the handler **doesn't even appear** in the second run — no task notified it, so it never runs. Handlers also only run **once per play**, at the **end**, even if multiple tasks notify the same handler (e.g., five different config files all `notify: Reload app` — the service restarts once, not five times).

### 4.4 Variables, conditionals, loops

```yaml
vars:
  packages:
    - htop
    - vim
    - curl

tasks:
  - name: Install packages
    package:
      name: "{{ item }}"
      state: present
    loop: "{{ packages }}"

  - name: RHEL-only task
    debug:
      msg: "This is a Red Hat family system"
    when: ansible_os_family == "RedHat"

  - name: Only run on Ubuntu 24.04+
    debug:
      msg: "Modern Ubuntu"
    when: ansible_distribution == "Ubuntu" and ansible_distribution_version is version('24.04', '>=')
```
Facts gathered automatically at the start of every play (`ansible_distribution`, `ansible_os_family`, `ansible_default_ipv4`, hundreds more — see the `setup` module output in Section 2) are what `when:` conditions and templates typically key off, which is exactly how one playbook can target both RHEL and Ubuntu correctly (see Section 6).

### 4.5 Reading a broken playbook's error messages (tested)

**Undefined variable:**
```text
fatal: [localhost]: FAILED! => {"msg": "The task includes an option with an
undefined variable. The error was: 'not_a_real_var' is undefined. ..."}
```
Clear and actionable: the variable name is right there. Always `{{ "double-quote" }}` a value that's entirely a template expression — Ansible's own error message even suggests this when the shorthand `key=value` syntax is mixed with Jinja braces.

**Bad YAML (mixing shorthand and block syntax):**
```text
There appears to be both 'k=v' shorthand syntax and YAML in this task.
Only one syntax may be used.
```
I deliberately broke indentation on a `debug: msg=hi` line with an extra key below it at the wrong indent level, and got this message — Ansible is good at naming the **specific** YAML mistake, not just "syntax error." Always run `--syntax-check` (Section 4.1) before `--check` or a real run; it catches this class of error without needing any inventory connectivity at all.

**Practice:**

- [ ] Write a playbook with a `template` task and a `handler`; run it, then run it again and confirm the handler doesn't re-fire
- [ ] Run the same playbook with `--check --diff` against an undone change and read the diff output
- [ ] Deliberately write an undefined-variable task and read Ansible's error message
- [ ] Deliberately break the YAML (mix shorthand/full syntax) and read that error too
- [ ] Write one playbook with a conditional (`when: ansible_os_family == ...`) that would behave correctly on both a RHEL and an Ubuntu host, even though you can only test one here

---

## 5. Protecting Secrets: `ansible-vault`

Playbooks live in Git. Passwords, API keys and certificates **cannot**. `ansible-vault` encrypts a file (or a single value) with a password, so the encrypted form is safe to commit.

### 5.1 Encrypting a file (tested)

```bash
echo "db_password: SuperSecret123" > secrets.yml
ansible-vault encrypt secrets.yml --vault-password-file vpass.txt
```
Real result — the file's content is now unreadable without the password:
```text
$ head -3 secrets.yml
$ANSIBLE_VAULT;1.1;AES256
39633132633135366634346530323662643237343933366336323437336636366638303830346566
6264646333363266356131366536656137663133613135370a303265346561336539333731366665
```
```bash
ansible-vault view secrets.yml --vault-password-file vpass.txt      # decrypt to stdout only
ansible-vault edit secrets.yml --vault-password-file vpass.txt      # decrypt, open in $EDITOR, re-encrypt on save
ansible-vault decrypt secrets.yml --vault-password-file vpass.txt   # permanently decrypt in place
```

> [!failure] Wrong vault password fails clearly — there is no recovery
> ```text
> $ ansible-vault view secrets.yml --vault-password-file wrongpass.txt
> ERROR! Decryption failed (no vault secrets were found that could decrypt) on secrets.yml for secrets.yml
> ```
> Exactly as expected: a wrong password is refused outright. Like `restic`/`borg` repository passwords ([[Backups]]), **there is no password recovery** — losing the vault password means every secret in that file is permanently gone. Store it with the same rigor as a root credential, never in the same repository as the encrypted file itself.

### 5.2 Using a vaulted file in a playbook (tested)

```yaml
# usevault.yml
- hosts: web
  vars_files:
    - secrets.yml
  tasks:
    - debug: var=db_password
```
Run **without** the vault password:
```text
$ ansible-playbook -i inventory.ini usevault.yml
ERROR! Attempting to decrypt but no vault secrets found
```
Run **with** it:
```text
$ ansible-playbook -i inventory.ini usevault.yml --vault-password-file vpass.txt
TASK [debug] ****************************************************
ok: [localhost] => { "db_password": "SuperSecret123" }
```
Both outcomes are exactly what you'd want: the playbook **refuses to run with a vague-but-safe error** rather than silently skipping the secret, and succeeds cleanly once the password is supplied.

### 5.3 Encrypting a single value inline (`encrypt_string`)

For a secret that lives inside an otherwise-plaintext vars file, encrypt just that one value:
```bash
ansible-vault encrypt_string --vault-password-file vpass.txt 'SuperSecret123' --name 'db_password'
```
Tested output (truncated — the full block is longer):
```yaml
db_password: !vault |
          $ANSIBLE_VAULT;1.1;AES256
          6462643636323338376263376431666662303933356366623530393164333335323530643963...
```
Paste that block directly into a regular (unencrypted) YAML file — everything else stays readable, only the secret is protected.

### 5.4 Never commit the vault password itself

`--vault-password-file` points at a **plaintext file holding the password** — that file must **never** be committed alongside the encrypted content (it defeats the entire purpose). In CI/CD, the password is normally injected as a secret environment variable or pulled from a secrets manager (HashiCorp Vault, AWS Secrets Manager) at run time, not stored as a file in the repo at all.

---

> [!lab] Lab `ansible-local`: A playbook with a template, a handler and a vault
> In `/root/ansible`, write an `inventory` for localhost and `site.yml` that templates `/etc/myapp/app.conf` (mode 640) with `port=8080` and `db_password=` from `group_vars/all/vault.yml`, encrypted with `ansible-vault` (password in `.vault_pass`, value `S3cr3t-lab`). A handler restarts `myapp` only when the file changes, and the service is running and enabled. A second run must change nothing.
>
> ```bash
> lab setup ansible-local
> lab shell
> lab check ansible-local
> ```
>
> - [ ] Lab `ansible-local` passed

**Practice:**

- [ ] Encrypt a file with `ansible-vault encrypt`, view it with the right password, then try the wrong password
- [ ] Use that vaulted file as a `vars_files:` source in a playbook, both with and without `--vault-password-file`

## 6. RHEL vs Ubuntu in the Same Playbook

Ansible's whole value proposition is **one playbook, many distros** — done by using the right **module** (which abstracts the difference) instead of hardcoding a package manager:

```yaml
tasks:
  - name: Install Apache (works on BOTH families)
    package:                     # abstracts dnf vs apt
      name: "{{ 'httpd' if ansible_os_family == 'RedHat' else 'apache2' }}"
      state: present

  - name: Ensure service is running and enabled (works on BOTH families)
    service:                     # abstracts systemctl differences
      name: "{{ 'httpd' if ansible_os_family == 'RedHat' else 'apache2' }}"
      state: started
      enabled: true
```
| Difference | How Ansible handles it |
| :--- | :--- |
| `dnf` vs `apt` | The **`package`** module (generic) or `dnf`/`apt` (specific) modules |
| `httpd` vs `apache2` package names | A variable keyed on `ansible_os_family` (shown above), or distro-specific `vars/RedHat.yml` / `vars/Debian.yml` files loaded conditionally (standard role pattern) |
| `firewalld` vs `ufw` | Separate modules (`ansible.posix.firewalld` / `community.general.ufw`) chosen with `when:` |
| SELinux vs AppArmor | `ansible.posix.seboolean`/`sefcontext` modules only make sense `when: ansible_os_family == "RedHat"` |

This is *the* reason Ansible fits a mixed RHEL/Ubuntu shop better than a pile of distro-specific shell scripts: the same playbook adapts using facts, instead of needing two maintained copies.

---

## 7. Roles: Reusable, Shareable Automation

Once a playbook grows past a handful of tasks, split it into a **role** — a standard directory layout Ansible auto-discovers.
```bash
ansible-galaxy init myrole
```
I ran this and it generated the standard skeleton for real:
```text
myrole/
├── README.md
├── defaults/main.yml     # lowest-priority variables (easy to override)
├── files/                # static files for the `copy` module
├── handlers/main.yml
├── meta/main.yml         # role metadata, dependencies
├── tasks/main.yml        # the actual task list
├── templates/            # Jinja2 templates for the `template` module
├── tests/
└── vars/main.yml         # higher-priority variables
```
Using it in a playbook:
```yaml
- hosts: web
  roles:
    - myrole
```
Roles are how teams **share** automation (`ansible-galaxy install geerlingguy.mysql` pulls a community role) and how a single company's playbooks stay organized once they cover dozens of services instead of one.

**Practice:**

- [ ] Generate a role skeleton with `ansible-galaxy init` and move a task into it

---

## 8. What You Will Stumble Upon at Work

- **"It worked on my test box but failed on prod."** Usually a **fact** difference (OS version, architecture, an installed collection) the playbook didn't account for — `ansible_facts` are your first debugging stop, and `--check --diff` against the actual target *before* the real run catches most of these.
- **A task marked `changed` every run, forever.** Almost always a `command`/`shell` task with no `changed_when:`/`creates:` — it has no way to know whether it "really" changed anything, so it always reports changed. Add `creates: /path/that/proves/it/ran` or a dedicated module.
- **Secrets accidentally committed in plaintext** before someone remembered `ansible-vault`. `git log -p` history doesn't forget — rotating the actual credential is the only real fix once it's been pushed, not just re-encrypting going forward.
- **"Why didn't the handler run?"** Nothing **notified** it this run (every task that would have notified it reported `ok`, not `changed`) — working as designed, not a bug.
- **Large inventories organized as "tiers" (`prod`/`staging`) and "roles" (`web`/`db`) simultaneously**, using `group:children` so a host can be targeted by either axis (`ansible prod:&web` — hosts in **both** groups).
- **CI/CD pipelines run `ansible-playbook --check` on every pull request** touching the playbooks repo, failing the build if the diff looks unexpectedly large — a cheap, automated safety net on top of manual `--check --diff`.
- **AWX / Red Hat Ansible Automation Platform** is the web UI + scheduler + RBAC layer teams add once "a few engineers running playbooks from their laptops" stops scaling — same playbooks, added governance.
- **`ansible.cfg` silently changes behavior** between your laptop and a CI runner (different default inventory path, different `host_key_checking`, different become settings) — know where to look (`ansible-config dump --only-changed`) when "it worked for me" turns out to be a config difference, not a playbook difference.

### Legacy vs Modern

| Legacy (you will still see this) | Modern (prefer for new work) |
| :--- | :--- |
| A pile of distro-specific bash scripts, hand-run over SSH | One Ansible playbook using `package`/`service`/fact-based conditionals |
| "Golden image" VMs rebuilt rarely, drifting over time | Playbooks re-run regularly/on every deploy, actively correcting drift |
| Plaintext secrets in a wiki page or shared file | `ansible-vault`, or a real secrets manager referenced at run time |
| One giant unstructured playbook | **Roles**, with `defaults/`, `vars/`, `tasks/`, `templates/` separated |
| Manual "did it work?" checking after a change | `--check --diff` before, `ansible-playbook` exit code + CI integration for verification |
| Static inventory hand-edited for cloud instances | Dynamic inventory plugins querying the cloud provider/CMDB |

> [!failure] Common mistakes (summary)
> 1. Reaching for `shell`/`command` when a proper idempotent module exists.
> 2. Never running `--check --diff` before a real change.
> 3. Committing the vault **password** file next to the vault-**encrypted** content.
> 4. Forgetting `--syntax-check` and debugging a connectivity-looking failure that's actually a YAML typo.
> 5. Mixing `key=value` shorthand and full YAML dict syntax in one task.
> 6. Assuming a handler ran because a task "usually" changes something — check the actual recap (`changed=`).
> 7. Hardcoding `apt`/`dnf` instead of using the `package` module + `ansible_os_family`.
> 8. Not pinning collection/role versions, so a shared role update silently changes behavior on the next run.

---

## 9. Self-Check Questions

> [!question]- What does "idempotent" mean in Ansible's context, and how would you prove it?
> Running the same task repeatedly only changes the system the first time (until it's in the desired state); afterward it reports `changed: false`. Proof: run the same `file`/`package`/`template` task twice and compare the `changed` field between runs.

> [!question]- Why are `shell`/`command` tasks considered less "safe" than dedicated modules like `file` or `package`?
> They have no built-in concept of current-vs-desired state, so they report `changed` on every run regardless of whether anything actually changed, and they bypass the state-checking logic dedicated modules provide.

> [!question]- What does `--check --diff` do, and does it modify the target system?
> It's a dry run: it shows exactly what *would* change (in diff format, including rendered template content) without making any actual changes.

> [!question]- A task notifies a handler, but in the playbook recap the handler never appears. Why?
> The task reported `ok` (no change), not `changed` — handlers only run when a task that notifies them actually reports a change.

> [!question]- You run a playbook using a vaulted `vars_files:` entry without supplying the vault password. What happens?
> Ansible refuses to run and reports a clear error ("Attempting to decrypt but no vault secrets found") rather than silently skipping the secret or failing confusingly later.

> [!question]- What happens if you supply the wrong password to `ansible-vault view`?
> Decryption fails outright with an explicit error; there is no partial decryption and no password recovery mechanism.

> [!question]- How does one playbook correctly install Apache on both RHEL (`httpd`) and Ubuntu (`apache2`)?
> Use the generic `package` module with the package name chosen by a fact-based conditional (e.g., a Jinja expression or variable keyed on `ansible_os_family`), rather than hardcoding `dnf`/`apt` or one package name.

> [!question]- What's the standard directory a role puts its Jinja2 templates in?
> `templates/` (alongside `tasks/`, `handlers/`, `defaults/`, `vars/`, `files/`, `meta/` — the layout `ansible-galaxy init` generates).

> [!question]- What's the difference between `vars/main.yml` and `defaults/main.yml` in a role?
> `defaults/` holds the lowest-priority variables, meant to be easily overridden by whoever uses the role; `vars/` holds higher-priority variables not normally meant to be overridden casually.

> [!question]- Why should the `ansible-vault` password file itself never be committed to the same repository as the encrypted secrets?
> Committing both defeats the purpose of encryption entirely — anyone with repo access would have both the lock and the key.

---

## Advanced Topics

> [!warning] Beyond the exam
> Not required for RHCSA/Linux+; this is where Ansible usage goes once a team scales past "a few playbooks on someone's laptop."

### A1. `ansible.cfg` and Configuration Precedence

Settings resolve in this order (first match wins): environment variables → `./ansible.cfg` (current directory) → `~/.ansible.cfg` → `/etc/ansible/ansible.cfg`. Debug what's actually in effect:
```bash
ansible-config dump --only-changed
```

### A2. Collections

Modern Ansible ships a small core; almost everything else (cloud providers, `firewalld`, `docker`, network devices) is a separately versioned **collection**:
```bash
ansible-galaxy collection install community.general
ansible-galaxy collection install ansible.posix
```
`requirements.yml` pins exact collection versions for a project, the same way `requirements.txt` pins Python packages — critical for reproducible runs over time.

### A3. `ansible-pull` (push vs pull model)

Normally Ansible **pushes** from a control node over SSH. `ansible-pull` flips this: each managed node runs a cron/systemd-timer job that **pulls** a playbook from Git and applies it locally — useful for large fleets or disconnected/edge nodes where a central control node can't reach every host directly.

### A4. Molecule: Testing Roles

**Molecule** spins up disposable containers/VMs, runs a role against them, and asserts the result — the same discipline as unit-testing application code, applied to infrastructure automation. Standard practice for any role published or shared across teams.

### A5. AWX / Ansible Automation Platform

The enterprise layer on top of plain `ansible-playbook`: a web UI, RBAC (who can run what against which inventory), scheduling, credential storage (replacing scattered vault files with centrally-managed secrets), and a REST API for triggering runs from other tooling (CI/CD, ticketing systems).

### A6. `delegate_to` and `run_once`

Not every task should run on every targeted host:
```yaml
- name: Update the load balancer, just once, from the LB host itself
  command: /usr/local/bin/update_lb_pool.sh
  delegate_to: lb1.example.com
  run_once: true
```
Common for tasks like "register this node with a central service" or "run this database migration from exactly one host, not every web server in the group."

---

## Quick Cheat Sheet

```bash
# ---- ad-hoc ----
ansible GROUP -i inventory.ini -m ping
ansible GROUP -i inventory.ini -m command -a "CMD"
ansible GROUP -i inventory.ini -m setup -a "filter=ansible_distribution*"
ansible GROUP -i inventory.ini -m file -a "path=/x state=directory" --become

# ---- inventory ----
ansible-inventory -i inventory.ini --list
ansible all -i inventory.ini --list-hosts

# ---- playbooks ----
ansible-playbook -i inventory.ini site.yml --syntax-check
ansible-playbook -i inventory.ini site.yml --check --diff     # DRY RUN first, always
ansible-playbook -i inventory.ini site.yml
ansible-playbook -i inventory.ini site.yml --limit HOST        # just one host
ansible-playbook -i inventory.ini site.yml --tags TAGNAME      # just tagged tasks

# playbook shape:
# - hosts: GROUP
#   vars: {...}
#   tasks:
#     - name: ...
#       MODULE: {args}
#       notify: HANDLER_NAME
#   handlers:
#     - name: HANDLER_NAME
#       MODULE: {args}

# ---- vault ----
ansible-vault encrypt FILE --vault-password-file PASSFILE
ansible-vault view/edit/decrypt FILE --vault-password-file PASSFILE
ansible-vault encrypt_string --vault-password-file PASSFILE 'secret' --name varname
ansible-playbook ... --vault-password-file PASSFILE            # needed for any vaulted vars_files

# ---- roles ----
ansible-galaxy init myrole
ansible-galaxy collection install NAMESPACE.COLLECTION
# roles/ layout: tasks/ handlers/ templates/ files/ vars/ defaults/ meta/
```

---

## Connections

- **Parent Node:** [[17 - Shell Programming]]
- **Related:** [[Writing Scripts]] (when a shell script is still the right tool), [[Cron Jobs]] (`ansible-pull` scheduling), [[Backups]] (same vault/secrets-storage discipline), [[Firewall]] / [[SELinux]] (common Ansible-managed subsystems), [[Creating New Services]] (the `service`/`systemd` modules), [[Users and Groups]] (the `user`/`group` modules)
