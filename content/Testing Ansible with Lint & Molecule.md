---
title: "Testing Ansible with Lint & Molecule"
parent: "[[D08 - Config Management at Scale]]"
order: 3
status: sub-node
difficulty: medium
aliases:
  - "Molecule"
  - "ansible-lint"
  - "Idempotence"
  - "Check mode"
tags: [devops, ansible, config-management, testing, ci-cd]
category: DevOps Roadmap
verified: 2026-12-15
---

# Testing Ansible with Lint & Molecule

**Parent:** [[D08 - Config Management at Scale]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> A role that "worked last time" is not tested. This note adds the checks a shared role needs, cheapest first: syntax check, `ansible-lint`, check mode with diffs, and Molecule, which creates a fresh container, applies the role, applies it again to prove nothing changes, verifies the result and throws the container away. All of it then runs on every pull request.

> [!abstract] What you will be able to do after this note
> - Run `--syntax-check`, `ansible-lint` and `--check --diff`, and know what each one cannot see
> - Fix the lint rules that matter: FQCN, names, free-form syntax, commands that always report changed
> - Write a Molecule scenario: platforms, converge, idempotence and verify
> - Explain idempotence and spot the tasks that break it
> - Run the checks in CI

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCE (EX294)** | Not tested directly; check mode and writing idempotent tasks are |

---

## 0. Set Up a Practice Area

The project from [[Ansible Roles & Project Layout]], with `ansible-lint` and `molecule` installed (the lab used ansible-lint 26.11 and Molecule with the Docker driver from `molecule-plugins`).

---

## 1. The Layers

> [!model] Mental model: a good role runs twice and changes nothing the second time
> Each check catches a different class of mistake: `--syntax-check` and `ansible-lint` read the code, `--check --diff` predicts changes without making them, and Molecule actually runs the role in a throwaway container. Its key test is **idempotence**: a second run must report zero changes, because a role that always "changes" something cannot tell you when a real change happened.

| Check | Catches | Misses |
| :--- | :--- | :--- |
| `ansible-playbook --syntax-check` | YAML and play structure errors | Everything at run time |
| `ansible-lint` | Bad practice: short module names, `shell` instead of a module, missing names, non-idempotent commands | Whether it works |
| `--check --diff` | What would change on real hosts | Tasks that depend on earlier changes (a template for a package not yet installed) |
| Molecule | Does the role work on a clean machine, twice, and produce the right result | Your real environment's quirks |

---

## 2. `ansible-lint`

A playbook written the old way:

```yaml
- hosts: web
  tasks:
    - shell: apt-get install -y htop
    - name: restart
      service: name=nginx state=restarted
```

```bash
ansible-lint playbooks/bad.yml
```

```text
name[play]: All plays should be named.
command-instead-of-module: apt-get used in place of apt-get module
command-instead-of-shell: Use shell only when shell functionality is required.
fqcn[action-core]: Use FQCN for builtin module actions (shell).
name[missing]: All tasks should be named.
no-changed-when: Commands should not change things if nothing needs doing.
name[casing]: All names should start with an uppercase letter.
no-free-form: Avoid using free-form when calling module actions. (service)
fqcn[action-core]: Use FQCN for builtin module actions (service).

Failed: 9 failure(s), 0 warning(s) in 1 files processed of 1 encountered. Last profile that met the validation criteria was 'min'.
```

On the real project:

```text
Passed: 0 failure(s), 0 warning(s) in 20 files processed of 22 encountered. Last profile that met the validation criteria was 'production'.
```

Profiles go from `min` through `basic`, `moderate`, `safety` and `shared` to `production`. Set the target in `.ansible-lint` (`profile: production`) so a legacy project can start lower and climb. Skip a rule on one line with a reason: `# noqa: no-changed-when -- read-only command`.

**Practice:**

- [ ] Lint an old playbook, fix every finding, and reach the `production` profile

---

## 3. Check Mode and Diffs

`--check` asks each module whether it would change anything, without changing it. `--diff` shows how. After raising staging's worker connections from 512 to 768:

```bash
ansible-playbook playbooks/site.yml --check --diff
```

```text
TASK [web : Configure nginx] ***************************************************
--- before: /etc/nginx/nginx.conf
+++ after: /root/.ansible/tmp/ansible-local-15916crbgdxwe/tmp3p6tjyvw/nginx.conf.j2
@@ -5,7 +5,7 @@
 include /etc/nginx/modules-enabled/*.conf;
 
 events {
-    worker_connections 512;
+    worker_connections 768;
 }

changed: [web-stg-1]
...
web-stg-1                  : ok=11   changed=2    unreachable=0    failed=0    skipped=1    rescued=0    ignored=0
```

`changed=2` is the template and the handler it would notify; `skipped=1` is the `uri` health check, which skips in check mode. Read the diff in a pull request before running for real. Tasks that only read (`command: nginx -v`) should have `check_mode: false` and `changed_when: false` so they run and report correctly.

**Practice:**

- [ ] Change a variable and read the `--check --diff` output before applying

---

## 4. Idempotence

An idempotent task changes the system only if it is not already in the desired state. Run twice, the second recap must show `changed=0`. Modules do this for you; `command` and `shell` cannot know, so they always report `changed`.

Ways to keep commands idempotent:

```yaml
- name: Initialise the database once
  ansible.builtin.command: /usr/local/bin/app init
  args:
    creates: /var/lib/app/.initialised      # skip if the file exists

- name: Read the version
  ansible.builtin.command: nginx -v
  register: v
  changed_when: false                        # reading changes nothing
```

**Practice:**

- [ ] Break idempotence on purpose, then fix it with `creates:` or `changed_when:`

---

## 5. Molecule

A scenario lives inside the role:

```text
roles/web/molecule/default/
├── molecule.yml
├── converge.yml
└── verify.yml
```

`molecule.yml`:

```yaml
driver:
  name: docker
platforms:
  - name: web-molecule
    image: lab/ubuntu              # an image with systemd and python3
    pre_build_image: true
    privileged: true
    cgroupns_mode: host
    volumes:
      - /sys/fs/cgroup:/sys/fs/cgroup:rw
    command: /sbin/init
provisioner:
  name: ansible
  env:
    ANSIBLE_ROLES_PATH: ${MOLECULE_PROJECT_DIRECTORY}/..   # so converge finds the role
  inventory:
    group_vars:
      all:
        web_worker_connections: 256
scenario:
  test_sequence: [destroy, create, converge, idempotence, verify, destroy]
```

`converge.yml` applies the role; `verify.yml` checks the result like a user would:

```yaml
- name: Verify
  hosts: all
  gather_facts: false
  tasks:
    - name: Health endpoint answers
      ansible.builtin.uri:
        url: http://127.0.0.1/healthz
        return_content: true
      register: web_health
      failed_when: web_health.content != "ok\n"

    - name: Read the rendered config
      ansible.builtin.slurp:
        src: /etc/nginx/nginx.conf
      register: web_conf

    - name: Worker connections come from the inventory
      ansible.builtin.assert:
        that: "'worker_connections 256;' in (web_conf.content | b64decode)"

    - name: Server version is hidden
      ansible.builtin.uri:
        url: http://127.0.0.1/
      register: web_head
      failed_when: web_head.server is search('nginx/')
```

```bash
cd roles/web && molecule test
```

```text
INFO     [default > discovery] scenario test matrix: destroy, create, converge, idempotence, verify, destroy
INFO     [default > converge] Executing
web-molecule               : ok=7    changed=6    unreachable=0    failed=0    skipped=0    rescued=0    ignored=0
INFO     [default > idempotence] Executing
web-molecule               : ok=6    changed=0    unreachable=0    failed=0    skipped=0    rescued=0    ignored=0
INFO     [default > idempotence] Executed: Successful
INFO     [default > verify] Executed: Successful
INFO     Molecule executed 1 scenario (1 successful)
default                   : actions=6  successful=6  disabled=0  skipped=0  missing=0  failed=0
```

Then a task was added that writes the deploy time with `shell`:

```text
CRITICAL Idempotence test failed because of the following tasks:
*  => web : Record the deploy time
ERROR    [default > idempotence] Executed: Failed
```

Two problems the lab hit on the way. Without `ANSIBLE_ROLES_PATH`, converge failed with `[ERROR]: The role 'web' was not found in: .../roles/web/molecule/default/roles:...`, because Molecule runs from the scenario directory. And `ansible-lint` also lints Molecule files: the first `verify.yml` had registers named `health` and `conf`, which broke `var-naming[no-role-prefix]` (`Variables names from within roles should use web_ as a prefix`), and a `curl` command that broke `command-instead-of-module`.

While developing, use the steps separately: `molecule converge` (apply, keep the container), `molecule login` (look around), `molecule verify`, `molecule destroy`. Add more platforms (Ubuntu and Rocky, for example) to test every OS the role's `meta/main.yml` claims.

**Practice:**

- [ ] Write a Molecule scenario with converge, idempotence and verify

---

## 6. In CI

```yaml
name: ansible
on: [pull_request]
permissions:
  contents: read
jobs:
  lint:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@<sha>     # pin by SHA
      - run: pip install ansible ansible-lint
      - run: ansible-lint
  molecule:
    runs-on: ubuntu-latest
    strategy:
      matrix:
        role: [baseline, web]
    steps:
      - uses: actions/checkout@<sha>
      - run: pip install ansible molecule "molecule-plugins[docker]"
      - run: molecule test
        working-directory: roles/${{ matrix.role }}
```

> [!warning] Not run in the lab
> The workflow is a sketch; its commands were run locally above. Systemd containers need `privileged`, which GitHub-hosted runners allow.

**Practice:**

- [ ] Run lint and Molecule in a CI workflow

---

## 7. What You Will Stumble Upon at Work

- **Thousands of lint findings** on an old repository. Start at profile `min`, fix by rule, and raise the profile in steps.
- **Roles that pass Molecule but fail on real servers** because the test image is cleaner than production. Test on the same base image you deploy.
- **`changed` on every run** from `command` tasks, so nobody notices real changes. Make every task idempotent.
- **Check mode failing** on a template for software that is not installed yet. Expected; check mode cannot predict earlier changes.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] Converge passed. Why did Molecule fail, and how do you fix it?
> ```text
> CRITICAL Idempotence test failed because of the following tasks:
> *  => web : Record the deploy time
> ERROR    [default > idempotence] Executed: Failed
> ```
> Molecule ran the role a second time and that task reported `changed` again. A `shell` task always reports changed. Make it idempotent (`creates:`, `changed_when:`), or replace it with a module; a timestamp that changes every run does not belong in configuration management.

> [!output] Check mode says two changes and one skip. What are they?
> ```text
> -    worker_connections 512;
> +    worker_connections 768;
> changed: [web-stg-1]
> web-stg-1                  : ok=11   changed=2    unreachable=0    failed=0    skipped=1
> ```
> The template would change (`changed`), and the handler it notifies would reload nginx (the second change). The `uri` health check is skipped because it does not run in check mode. Nothing was actually changed.

> [!output] What is the single biggest problem among these findings?
> ```text
> command-instead-of-module: apt-get used in place of apt-get module
> no-changed-when: Commands should not change things if nothing needs doing.
> fqcn[action-core]: Use FQCN for builtin module actions (shell).
> ```
> Installing packages with `shell: apt-get ...`. It reports changed on every run, cannot run in check mode, and hides failures in shell output. Use `ansible.builtin.apt` (or `package`), which fixes all three findings at once.

---

## Self-Check Questions

> [!question]- 1. What does the idempotence step in Molecule do?
> It runs the role a second time on the same container and fails if any task reports `changed`.

> [!question]- 2. Why does `--check` sometimes fail on a fresh host?
> Later tasks depend on earlier changes that check mode did not make, such as a template for a package that is not installed yet.

> [!question]- 3. Why test the rendered result in `verify.yml` instead of only "the role ran"?
> A role can succeed and still produce the wrong configuration. Verify checks what users depend on: the endpoint answers, the setting is rendered, the version is hidden.

> [!question]- 4. How do you make `command: nginx -v` play well with check mode and recaps?
> `changed_when: false` and `check_mode: false`: it runs even in check mode and never reports a change.

---

## Quick Cheat Sheet

| Task | Command |
| :--- | :--- |
| Syntax only | `ansible-playbook site.yml --syntax-check` |
| Lint | `ansible-lint` (profile in `.ansible-lint`) |
| Dry run with diffs | `ansible-playbook site.yml --check --diff` |
| Full test | `molecule test` |
| Develop | `molecule converge`, `molecule login`, `molecule verify`, `molecule destroy` |
| Start a scenario | `molecule init scenario` |

---

## Connections

- **Parent:** [[D08 - Config Management at Scale]]
- **Before this:** [[Inventories, Variables & Vault at Scale]]
- **Next:** [[Rolling Updates & Running Ansible at Scale]]
- **Related:** [[Testing & Scanning Infrastructure Code]] (the same layers for Terraform), [[GitHub Actions Workflows]]
- **Where this leads:** [[D10 - GitOps and Deployment Strategies]]
