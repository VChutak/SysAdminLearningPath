---
title: "Inventories, Variables & Vault at Scale"
parent: "[[D08 - Config Management at Scale]]"
order: 2
status: sub-node
difficulty: medium
aliases:
  - "Ansible inventory"
  - "Dynamic inventory"
  - "Variable precedence"
  - "Ansible Vault"
tags: [devops, ansible, config-management, inventory, secrets]
category: DevOps Roadmap
verified: 2026-12-15
---

# Inventories, Variables & Vault at Scale

**Parent:** [[D08 - Config Management at Scale]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> With three servers you can type the inventory by hand. With three hundred that come and go, the inventory has to come from the platform, variables have to land in the right place, and secrets have to live in the repository without being readable. This note splits the lab project into staging and production, builds an inventory from running containers, works through variable precedence with real output, and encrypts production secrets with Vault IDs.

> [!abstract] What you will be able to do after this note
> - Keep one inventory per environment, with `group_vars` and `host_vars` next to it
> - Build an inventory from a platform with an inventory plugin, and group hosts by labels or tags
> - Predict which value wins when a variable is set in several places
> - Encrypt secrets with Ansible Vault and Vault IDs, and keep encrypted and plain variables apart
> - Inspect inventories and variables with `ansible-inventory`

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCE (EX294)** | Static and dynamic inventories; variables and facts; Ansible Vault |

---

## 0. Set Up a Practice Area

Continue with the project from [[Ansible Roles & Project Layout]]. The lab had four Ubuntu containers labelled `env=staging` or `env=production` and `role=web`, and one Rocky container labelled `role=legacy`.

---

## 1. One Inventory per Environment

> [!model] Mental model: the more specific setting wins
> A variable can be set in many places, and Ansible picks one by precedence. The rule of thumb is that **more specific beats more general**: a host's own variables beat its group's, a child group beats its parent, `all` is weakest, and `-e` extra variables beat everything. Keep each variable in one obvious place, and keep secrets in Vault-encrypted files next to the plain ones.

```yaml
# inventories/production/hosts.yml
all:
  vars:
    ansible_connection: community.docker.docker    # ssh in real life
  children:
    web:
      hosts:
        web-prd-1:
        web-prd-2:
        web-prd-3:
```

```yaml
# inventories/staging/group_vars/all.yml
env_name: staging
web_worker_connections: 512
```

```yaml
# inventories/production/group_vars/all/main.yml
env_name: production
web_worker_connections: 4096
db_password: "{{ vault_db_password }}"
```

Separate directories mean one command can only ever touch one environment, and each environment's variables sit next to its hosts. `group_vars/all/` can be a directory: every file in it is loaded, which is how the encrypted `vault.yml` sits beside `main.yml`.

**Practice:**

- [ ] Split the project into staging and production inventories

---

## 2. Dynamic Inventory

An inventory plugin asks the platform which hosts exist. The lab used the Docker plugin; the AWS, Azure, GCP, VMware and Proxmox plugins work the same way.

```yaml
# inventories/docker.yml  (the file name must end in docker.yml or docker.yaml)
plugin: community.docker.docker_containers
connection_type: docker-cli
filters:
  - include: "'role' in docker_config.Labels"
  - exclude: true
keyed_groups:
  - prefix: env
    key: docker_config.Labels.env
  - prefix: role
    key: docker_config.Labels.role
```

```bash
ansible-inventory -i inventories/docker.yml --graph
```

```text
@all:
  |--@ungrouped:
  |--@env_staging:
  |  |--el-1
  |  |--web-stg-1
  |--@role_legacy:
  |  |--el-1
  |--@env_production:
  |  |--web-prd-3
  |  |--web-prd-2
  |  |--web-prd-1
  |--@role_web:
  |  |--web-prd-3
  |  |--web-prd-2
  |  |--web-prd-1
  |  |--web-stg-1
```

Groups come from labels, so a new container labelled `role=web` joins `role_web` without anyone editing a file. The cloud version uses instance tags:

```yaml
# inventories/aws_ec2.yml
plugin: amazon.aws.aws_ec2
regions: [eu-central-1]
filters:
  tag:managed-by: ansible
keyed_groups:
  - key: tags.env
    prefix: env
  - key: tags.role
    prefix: role
compose:
  ansible_host: private_ip_address
```

> [!warning] Not run in the lab
> The AWS plugin was not run (no cloud account). The Docker plugin output above is real.

Combine a dynamic source with static group variables by pointing `-i` at a directory that holds both, or by passing `-i` twice.

**Practice:**

- [ ] Build an inventory from labels or tags and view it with `--graph`

---

## 3. Variable Precedence

Ansible has 22 precedence levels. The ones you meet daily, lowest to highest:

| Level | Example |
| :--- | :--- |
| Role `defaults/` | `web_worker_connections: 1024` |
| Inventory `group_vars/all` | `512` in staging |
| Inventory `group_vars/<group>` | overrides `all` |
| Inventory `host_vars/<host>` | overrides any group |
| Play `vars:`, `vars_files:` | |
| Role `vars/` | hard to override on purpose |
| `set_fact`, `register` | set while running |
| Extra vars `-e` | always win |

From the lab, the role default is 1024 and staging sets 512:

```bash
ansible web-stg-1 -m ansible.builtin.debug -a var=web_worker_connections
ansible web-stg-1 -m ansible.builtin.debug -a var=web_worker_connections -e web_worker_connections=9999
```

```text
web-stg-1 | SUCCESS => {
    "web_worker_connections": 512
}
web-stg-1 | SUCCESS => {
    "web_worker_connections": "9999"
}
```

Note the quotes: `-e key=value` passes **strings**. Use `-e '{"web_worker_connections": 9999}'` or `-e @file.yml` when the type matters. Keep `-e` for one-off overrides; anything permanent belongs in the inventory where others can see it.

When a value surprises you:

```bash
ansible-inventory -i inventories/production --host web-prd-1 --vars   # variables from the inventory for one host
```

**Practice:**

- [ ] Show the precedence levels with `debug` and `-e`, and notice the string type

---

## 4. Secrets with Ansible Vault

Encrypt a whole variables file, labelled with a Vault ID so different environments can use different passwords:

```bash
echo 'vault_db_password: S3cr3t-db-pass' > plain.yml
ansible-vault encrypt --vault-id prod@~/.vault-pass-prod plain.yml \
  --output inventories/production/group_vars/all/vault.yml
shred -u plain.yml
head -3 inventories/production/group_vars/all/vault.yml
```

```text
$ANSIBLE_VAULT;1.2;AES256;prod
66376231396265633231613464343036323934623735383937646332663930326334396637396130
6563323065626163383063383032666633613463373739360a313839343765363765393062313837
```

The header names the format version, cipher and Vault ID (`prod`). Two conventions keep this maintainable:

- Encrypted names start with `vault_`, and a plain file maps them: `db_password: "{{ vault_db_password }}"`. `grep db_password` then finds where it is used without decrypting anything.
- Each environment gets its own Vault ID and password, so a staging password cannot decrypt production.

Running without the password:

```text
[ERROR]: Attempting to decrypt but no vault secrets found.
```

With it (printing only the length, never the secret):

```bash
ansible web-prd-1 -i inventories/production -m ansible.builtin.debug \
  -a 'msg={{ db_password | length }}' --vault-id prod@~/.vault-pass-prod
```

```text
web-prd-1 | SUCCESS => {
    "msg": 14
}
```

Mixing up options gives an error worth recognising. Passing both a password file and a Vault ID to `encrypt_string`:

```text
[ERROR]: The vault-ids prod,default are available to encrypt. Specify the vault-id to encrypt with --encrypt-vault-id
```

Day-to-day commands: `ansible-vault view`, `edit`, `rekey` (change the password). Mark tasks that handle secrets with `no_log: true` so values never reach logs. In CI, the password comes from the pipeline's secret store, written to a file or read by a script given to `--vault-id prod@script.sh`.

Vault is fine for a handful of secrets. With many teams and rotation requirements, read secrets at run time from a secrets manager instead (HashiCorp Vault, AWS Secrets Manager) with a lookup plugin; see [[D13 - Secrets and Supply-Chain Security]].

**Practice:**

- [ ] Encrypt a vars file with a Vault ID and use it through a `vault_` mapping
- [ ] Run once without the password and read the error

---

## 5. What You Will Stumble Upon at Work

- **One giant inventory file** with every environment and `env=` variables. One wrong `--limit` and production gets the staging config.
- **The same variable defined in five places.** Decide on one level per kind of variable and write it down in the README.
- **A vault password in the repository**, next to the vault. Add the password file to `.gitignore` before the first commit.
- **Decrypted secrets in job logs** because a task printed them. Use `no_log: true`.
- **Stale static inventories** listing servers that were deleted months ago. Use an inventory plugin.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] Why is the first value a number and the second a string?
> ```text
> web-stg-1 | SUCCESS => {
>     "web_worker_connections": 512
> }
> web-stg-1 | SUCCESS => {
>     "web_worker_connections": "9999"
> }
> ```
> The first comes from YAML in `group_vars`, where `512` is an integer. The second was passed as `-e key=value`, which always gives strings. Extra vars win over everything, so the second run uses 9999; pass JSON or YAML with `-e` when the type matters.

> [!output] How was this file encrypted, and what will decrypt it?
> ```text
> $ANSIBLE_VAULT;1.2;AES256;prod
> 66376231396265633231613464343036323934623735383937646332663930326334396637396130
> ```
> It is an Ansible Vault file, format 1.2, AES-256, labelled with Vault ID `prod`. Only the password registered for `prod` (for example `--vault-id prod@file`) decrypts it.

> [!output] Which groups will a new container labelled `role=web` and `env=production` join?
> ```text
>   |--@env_production:
>   |  |--web-prd-3
>   |--@role_web:
>   |  |--web-prd-3
>   |  |--web-stg-1
> ```
> `env_production` and `role_web`. The inventory plugin builds groups from labels with `keyed_groups`, so nobody has to edit an inventory file when hosts appear.

---

## Self-Check Questions

> [!question]- 1. Why prefix encrypted variables with `vault_`?
> So a plain file can map them to their real names. People can find every use with `grep` and see which variables are secret without decrypting the vault.

> [!question]- 2. A value is set in role defaults, `group_vars/all` and `host_vars`. Which wins?
> `host_vars`. Host variables beat group variables, which beat role defaults.

> [!question]- 3. Why use one Vault ID per environment?
> A leaked or shared staging password cannot decrypt production secrets, and passwords can be rotated per environment.

> [!question]- 4. What does an inventory plugin give you over a static file?
> The host list comes from the platform at run time, and groups are built from tags or labels, so the inventory never goes stale.

---

## Quick Cheat Sheet

| Task | Command |
| :--- | :--- |
| Group tree | `ansible-inventory -i inv --graph` |
| One host's variables | `ansible-inventory -i inv --host web-prd-1` |
| Inventory as JSON | `ansible-inventory -i inv --list` |
| Show a variable | `ansible host -m ansible.builtin.debug -a var=name` |
| Encrypt a file | `ansible-vault encrypt --vault-id prod@pass file.yml` |
| Encrypt one value | `ansible-vault encrypt_string --vault-id prod@pass 'value' --name key` |
| Edit, view, rekey | `ansible-vault edit`, `view`, `rekey` |

---

## Connections

- **Parent:** [[D08 - Config Management at Scale]]
- **Before this:** [[Ansible Roles & Project Layout]]
- **Next:** [[Testing Ansible with Lint & Molecule]]
- **Related:** [[Ansible Basics]] (Vault basics), [[Terraform Modules & Environments]] (one directory per environment)
- **Where this leads:** [[D13 - Secrets and Supply-Chain Security]]
