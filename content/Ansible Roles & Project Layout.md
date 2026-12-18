---
title: "Ansible Roles & Project Layout"
parent: "[[D08 - Config Management at Scale]]"
order: 1
status: sub-node
difficulty: medium
aliases:
  - "Ansible roles"
  - "Ansible collections"
  - "Ansible project structure"
tags: [devops, ansible, config-management, roles]
category: DevOps Roadmap
verified: 2026-12-15
---

# Ansible Roles & Project Layout

**Parent:** [[D08 - Config Management at Scale]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> [[Ansible Basics]] ends where most real projects begin: one playbook has grown to 300 lines, and a second team wants half of it. This note builds the project the rest of the spine uses: an `ansible.cfg`, one inventory per environment, a `baseline` role and a `web` role (nginx), and a site playbook. It runs against systemd containers, and shows the two failures that taught the most.

> [!abstract] What you will be able to do after this note
> - Lay out an Ansible project that a team can share: `ansible.cfg`, inventories, roles, playbooks
> - Write roles with defaults, vars, templates, handlers and metadata, and know which variables belong where
> - Use fully qualified module names and pin collections with `requirements.yml`
> - Validate generated files before they replace the live ones
> - Handle more than one OS family in one role

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCE (EX294)** | Create and use roles; use templates; use handlers; install content collections |
> | **LFCS** | Config management basics |

---

## 0. Set Up a Practice Area

```bash
python3 -m venv ~/ansible && . ~/ansible/bin/activate
pip install ansible ansible-lint molecule "molecule-plugins[docker]"   # the lab: ansible-core 2.22, collections included
```

The `ansible` package bundles the common collections (`community.docker`, `community.general`, `ansible.posix`), which is useful when `galaxy.ansible.com` is unreachable, as it was in the lab. For targets, the lab used Ubuntu 24.04 containers that run systemd, so services behave as on a VM:

```bash
docker run -d --name web-stg-1 --hostname web-stg-1 -l env=staging -l role=web \
  --privileged --cgroupns=host -v /sys/fs/cgroup:/sys/fs/cgroup:rw lab/ubuntu    # an image with python3, sudo and systemd
```

Ansible reaches them with the `community.docker.docker` connection instead of SSH. Everything else is the same as with real servers.

---

## 1. The Project Layout

> [!model] Mental model: a role is a self-contained package for one job
> A role bundles everything for one job (say, "nginx"): tasks, handlers, templates, files, and two kinds of variables: `defaults` that users are expected to override, and `vars` that should not change. Playbooks then just map groups of hosts to roles. A shared project layout (`ansible.cfg`, inventories per environment, `roles/`, `requirements.yml`) means anyone on the team can find anything.

```layers
title: Inside one role: roles/nginx/
tasks/main.yml | what to do ;; handlers/main.yml | restart or reload on change
templates/ | nginx.conf.j2 ;; files/ | static files
defaults/main.yml | values meant to be overridden ;; vars/main.yml | values that should stay fixed
meta/main.yml | platforms, dependencies
```

```text
site/
├── ansible.cfg
├── inventories/
│   ├── staging/
│   │   ├── hosts.yml
│   │   └── group_vars/all.yml
│   └── production/
│       ├── hosts.yml
│       └── group_vars/all/{main.yml,vault.yml}
├── roles/
│   ├── baseline/        # users, sudo, motd: every host
│   └── web/             # nginx: web hosts
├── playbooks/
│   └── site.yml
└── requirements.yml     # collections and external roles, pinned
```

`ansible.cfg` at the project root is picked up when you run from that directory:

```ini
[defaults]
inventory = inventories/staging      # the safe default: never production
roles_path = roles
forks = 10
interpreter_python = auto_silent

[ssh_connection]
pipelining = True
```

Making staging the default means production needs an explicit `-i inventories/production`, which is the kind of friction you want.

**Practice:**

- [ ] Create the layout with `ansible.cfg`, two inventories and two roles
- [ ] Write `requirements.yml` with pinned versions

---

## 2. Anatomy of a Role

```text
roles/web/
├── defaults/main.yml     # settings users are meant to change (lowest precedence)
├── vars/main.yml         # internal constants (high precedence: hard to override)
├── tasks/main.yml
├── handlers/main.yml
├── templates/            # Jinja2: nginx.conf.j2, site.conf.j2
├── files/
├── meta/main.yml         # platforms, minimum Ansible version, dependencies
└── molecule/default/     # tests (see [[Testing Ansible with Lint & Molecule]])
```

`roles/web/defaults/main.yml`, every knob with a sensible value, prefixed with the role name so names never collide:

```yaml
web_port: 80
web_worker_connections: 1024
web_server_name: "{{ inventory_hostname }}"
web_index_text: "Hello from {{ inventory_hostname }}"
```

`roles/web/tasks/main.yml`:

```yaml
- name: Install nginx
  ansible.builtin.apt:
    name: nginx
    state: present
    update_cache: true
    cache_valid_time: 3600

- name: Deploy the site
  ansible.builtin.template:
    src: site.conf.j2
    dest: /etc/nginx/sites-available/default
    mode: "0644"
  notify: Reload nginx

- name: Configure nginx
  ansible.builtin.template:
    src: nginx.conf.j2
    dest: /etc/nginx/nginx.conf
    mode: "0644"
    validate: nginx -t -c %s        # test the new file before it replaces the old one
  notify: Reload nginx

- name: Write the index page
  ansible.builtin.copy:
    dest: /var/www/html/index.html
    content: "{{ web_index_text }}\n"
    mode: "0644"

- name: Start nginx and enable it at boot
  ansible.builtin.systemd_service:
    name: nginx
    state: started
    enabled: true
```

`handlers/main.yml` runs once at the end of the play, however many tasks notified it, and only if something changed:

```yaml
- name: Reload nginx
  ansible.builtin.systemd_service:
    name: nginx
    state: reloaded
```

Templates start with `# {{ ansible_managed }}` so anyone opening the file on a server knows not to edit it by hand.

The site playbook only wires roles to groups:

```yaml
- name: Baseline for every host
  hosts: all
  roles:
    - baseline

- name: Web servers
  hosts: web
  roles:
    - web
  post_tasks:
    - name: Check the health endpoint
      ansible.builtin.uri:
        url: "http://127.0.0.1:{{ web_port }}/healthz"
        return_content: true
      register: health
      failed_when: health.content != "ok\n"
```

The first run on staging ended with:

```text
PLAY RECAP *********************************************************************
web-stg-1                  : ok=12   changed=5    unreachable=0    failed=0    skipped=0    rescued=0    ignored=0
```

and the second run with `changed=0`: nothing to do, which is what idempotent means.

**Practice:**

- [ ] Run the site playbook twice; the second recap shows `changed=0`

---

## 3. `validate`: The Failure That Saved Production

The first version deployed `nginx.conf` before the site file. The run failed:

```text
TASK [web : Configure nginx] ***************************************************
fatal: [web-stg-1]: FAILED! => {"changed": false, ... "msg": "failed to validate", "stderr":
"nginx: the configuration file /root/.ansible/tmp/.../.source.conf syntax is ok\n
2026/12/16 04:01:34 [emerg] 1194#1194: socket() [::]:80 failed (97: Address family not supported by protocol)\n
nginx: configuration file /root/.ansible/tmp/.../.source.conf test failed\n"}
```

The new `nginx.conf` includes `sites-enabled/*`, which still held Ubuntu's stock site listening on IPv6 (`[::]:80`), and the host had no IPv6. Because of `validate`, the broken file was never written: the live config stayed intact. Deploying the site file first fixed the order. Use `validate` with every config that has a checker: `visudo -cf %s`, `sshd -t -f %s`, `nginx -t -c %s`, `named-checkconf %s`.

**Practice:**

- [ ] Write a template with `validate`, break it, and see the live file survive

---

## 4. Variables in Roles: `defaults` vs. `vars`

| Put it in | When | Example |
| :--- | :--- | :--- |
| `defaults/main.yml` | Users of the role may change it | `web_port`, `web_worker_connections` |
| `vars/main.yml` | A fact about the OS or the role, not a setting | the sudo group per OS family |
| `group_vars/` in the inventory | It differs per environment or group | worker connections: 512 in staging, 4096 in production |

The `baseline` role uses `vars/` for an OS fact:

```yaml
# roles/baseline/vars/main.yml
baseline_sudo_group:
  Debian: sudo
  RedHat: wheel
```

```yaml
# roles/baseline/tasks/main.yml (part)
- name: Create admin users
  ansible.builtin.user:
    name: "{{ item.name }}"
    groups: "{{ baseline_sudo_group[ansible_facts['os_family']] }}"
    append: true
  loop: "{{ baseline_admins }}"
  loop_control:
    label: "{{ item.name }}"

- name: Allow admins to use sudo without a password
  ansible.builtin.copy:
    dest: /etc/sudoers.d/90-admins
    content: |
      {% for a in baseline_admins %}
      {{ a.name }} ALL=(ALL) NOPASSWD: ALL
      {% endfor %}
    mode: "0440"
    validate: /usr/sbin/visudo -cf %s
```

---

## 5. More Than One OS Family

A Rocky Linux 9 node in the lab reported these facts:

```text
"ansible_distribution": "Rocky",
"ansible_distribution_major_version": "9",
"ansible_os_family": "RedHat",
"ansible_pkg_mgr": "dnf",
"discovered_interpreter_python": "/usr/bin/python3.9"
```

The baseline role then failed on it:

```text
fatal: [el-1]: FAILED! => {"changed": false, ... "msg": "Destination directory /etc/sudoers.d does not exist"}
```

The minimal container image had no `sudo` package, so there was no `/etc/sudoers.d`. The fix is a task that installs `sudo` first with `ansible.builtin.package` (which picks `apt` or `dnf` itself). For per-OS package names and paths, load a vars file per family:

```yaml
- name: Load OS-specific variables
  ansible.builtin.include_vars: "{{ ansible_facts['os_family'] }}.yml"   # vars/Debian.yml, vars/RedHat.yml
```

> [!warning] Not run in the lab
> Rocky's package mirrors were blocked in the lab, so package installs on the Rocky node were not run. Its facts, and the failure above, are real.

**Practice:**

- [ ] Add a vars file per OS family

---

## 6. Collections and Dependencies

Always write module names fully qualified (`ansible.builtin.template`, `community.docker.docker_container`): short names can resolve to a different collection's module. Pin what the project needs:

```yaml
# requirements.yml
collections:
  - name: community.general
    version: ">=10.0.0,<11.0.0"
  - name: ansible.posix
    version: "2.2.2"
roles:
  - name: geerlingguy.postgresql
    version: "4.0.1"
```

```bash
ansible-galaxy install -r requirements.yml -p roles/ --collections-path collections/
```

> [!warning] Not run in the lab
> `galaxy.ansible.com` was blocked; the lab used the collections bundled with the `ansible` pip package.

Role dependencies in `meta/main.yml` run the dependency first. The lab's first version had `web` depend on `baseline` while the site playbook also ran `baseline` on all hosts, so it ran twice per web host. Pick one: dependencies for roles that cannot work without another, the playbook for everything else.

---

## 7. What You Will Stumble Upon at Work

- **A role named `common`** with 80 unrelated tasks. Split by responsibility.
- **Unprefixed variables** (`port`, `user`) that collide between roles. Prefix with the role name.
- **`shell` and `command` everywhere**, copied from a runbook. Use modules; they know whether a change is needed.
- **Config files edited by hand** on servers that Ansible also manages; the next run reverts them. The `ansible_managed` header warns people.
- **Short module names** in old code. `ansible-lint` flags them.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] The syntax is ok, so why did the task fail, and was nginx.conf changed?
> ```text
> fatal: [web-stg-1]: FAILED! => {"msg": "failed to validate", "stderr":
> "nginx: the configuration file /root/.ansible/tmp/.../.source.conf syntax is ok\n
> [emerg] socket() [::]:80 failed (97: Address family not supported by protocol)\n
> nginx: configuration file /root/.ansible/tmp/.../.source.conf test failed\n"}
> ```
> `nginx -t` checks more than syntax: it opens the listening sockets of every included site. An included site listens on IPv6, which the host lacks. `validate` ran against the temporary file, so the live `/etc/nginx/nginx.conf` was left untouched.

> [!output] Same role, two hosts. Why does the Rocky host fail?
> ```text
> fatal: [el-1]: FAILED! => {"changed": false, "msg": "Destination directory /etc/sudoers.d does not exist"}
> ```
> The `sudo` package is not installed on that host, so its directory does not exist. Install `sudo` with `ansible.builtin.package` before writing the drop-in, and do not assume a minimal image has what a full server has.

---

## Self-Check Questions

> [!question]- 1. A colleague wants to change the nginx port for staging only. Where should they set it?
> In `inventories/staging/group_vars/`, not in the role. The role's `defaults/` holds the default; inventory variables override it.

> [!question]- 2. Why are handlers better than a task that restarts the service?
> They run only when a notifying task changed something, and once at the end of the play, however many tasks notified them.

> [!question]- 3. What does `validate: visudo -cf %s` protect you from?
> A broken sudoers file locking everyone out of sudo. The new content is written to a temporary file and checked; only a valid file replaces the old one.

> [!question]- 4. Why write `ansible.builtin.copy` instead of `copy`?
> A short name can resolve to a module from another installed collection. The full name is unambiguous and is what `ansible-lint` expects.

---

## Quick Cheat Sheet

| Task | Command |
| :--- | :--- |
| New role skeleton | `ansible-galaxy role init roles/web` |
| Install pinned content | `ansible-galaxy install -r requirements.yml` |
| See effective settings | `ansible-config dump --only-changed` |
| List tasks without running | `ansible-playbook playbooks/site.yml --list-tasks` |
| Show facts | `ansible host -m ansible.builtin.setup -a 'filter=ansible_os_family'` |
| Module docs | `ansible-doc ansible.builtin.template` |

---

## Connections

- **Parent:** [[D08 - Config Management at Scale]]
- **Before this:** [[Ansible Basics]]
- **Next:** [[Inventories, Variables & Vault at Scale]]
- **Related:** [[Sudoers & PAM]], [[nginx Configuration in Depth]], [[Terraform Modules & Environments]] (the same idea for infrastructure)
- **Where this leads:** [[Testing Ansible with Lint & Molecule]]
