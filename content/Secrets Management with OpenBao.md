---
title: "Secrets Management with OpenBao"
parent: "[[D13 - Secrets and Supply-Chain Security]]"
order: 1
status: sub-node
difficulty: hard
aliases:
  - "OpenBao"
  - "HashiCorp Vault"
  - "Dynamic secrets"
  - "AppRole"
  - "Secret leases"
tags: [devops, security, secrets, vault, openbao]
category: DevOps Roadmap
verified: 2026-12-17
---

# Secrets Management with OpenBao

**Parent:** [[D13 - Secrets and Supply-Chain Security]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> A secret in an environment file, a CI variable or a wiki page is copied, never rotated, and readable by everyone who ever had access. A secrets manager keeps secrets in one place, gives each application only the ones it needs, logs every read, and can create short-lived credentials on demand so there is nothing long-lived to steal. This note runs OpenBao 2.7 (the open-source fork of HashiCorp Vault, with the same commands and API) next to PostgreSQL 18: versioned key/value secrets, a policy, an application login with AppRole, and database passwords that are created for one hour and then deleted.

> [!abstract] What you will be able to do after this note
> - Explain what a secrets manager adds over files and CI variables
> - Store, version and read key/value secrets
> - Write a least-privilege policy and test that it denies what it should
> - Log an application in with AppRole and explain why its secret ID is single-use
> - Issue dynamic database credentials and revoke them through their lease
> - Explain sealing, unsealing and the audit log

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CKS** | Managing secrets outside the cluster, short-lived credentials |
> | **HashiCorp Vault Associate** | KV v2, policies, auth methods, dynamic secrets, leases (the same concepts apply to OpenBao) |

---

## 0. Set Up a Practice Area

A dev-mode server keeps everything in memory, starts unsealed and prints a root token. Use it to learn, never for real secrets.

```bash
docker network create lab
docker run -d --name bao --network lab --cap-add IPC_LOCK -p 8200:8200 \
  -e BAO_DEV_ROOT_TOKEN_ID=root openbao/openbao server -dev -dev-listen-address=0.0.0.0:8200
docker run -d --name pg --network lab -e POSTGRES_PASSWORD=adminpw postgres:18

# run the CLI inside the container
alias bao='docker exec -i -e BAO_ADDR=http://127.0.0.1:8200 -e BAO_TOKEN=root bao bao'
bao status
```

```text
Seal Type       shamir
Initialized     true
Sealed          false
Version         2.7.3
Storage Type    inmem
```

> [!note] Vault or OpenBao?
> HashiCorp moved Vault to the Business Source License in 2023. OpenBao is the Linux Foundation fork under the MPL. The CLI is `bao` instead of `vault`, variables start with `BAO_` instead of `VAULT_`, and everything in this note works the same way on Vault. Many companies still run Vault; the skills carry over.

---

## 1. Why a Secrets Manager

> [!model] Mental model: prove who you are, get a short-lived key for what you are allowed
> An application never holds a long-lived password. It **logs in** with an identity (AppRole, a Kubernetes service account, a cloud role), receives a **token** limited by a policy, and uses that token to read a secret or to have one **created** for it. Every secret comes with a lease: when it expires or is revoked, the credential stops working, and every step is in the audit log.

```flow
title: An application getting database credentials
application | proves its identity: AppRole role ID + secret ID
-> login
token | short TTL, limited by a policy
-> read database/creds/app
OpenBao creates a database user | valid for one hour
->
lease | expires or is revoked: the user is dropped
```

| Where the secret lives | Who can read it | Rotation | Audit |
| :--- | :--- | :--- | :--- |
| `.env` file in the repository | Everyone with clone access, forever (Git history) | Manual, rarely done | None |
| CI variable | Anyone who can edit a workflow | Manual | Partial |
| Kubernetes Secret | Anyone who can read Secrets in the namespace, and etcd backups | Manual | API audit log if enabled |
| **Secrets manager** | Only identities a policy allows | Automatic for dynamic secrets | Every read logged |

The bigger win is **dynamic secrets**: instead of one database password shared by every instance for years, each instance asks for its own credentials, valid for an hour. A leaked credential expires before anyone can use it, and you know exactly which instance it came from.

**Practice:**

- [ ] Start a dev-mode OpenBao server and read its status

---

## 2. Key/Value Secrets with Versions

The default `secret/` mount in dev mode is KV version 2, which keeps old versions.

```bash
bao kv put secret/shop/db username=shop password='s3cr3t-1'
bao kv put secret/shop/db username=shop password='s3cr3t-2'
bao kv get -field=password secret/shop/db               # s3cr3t-2
bao kv get -version=1 -field=password secret/shop/db    # s3cr3t-1
bao kv metadata get secret/shop/db
```

```text
current_version             2
max_versions                0
oldest_version              0
```

Notice the paths. On the CLI you write `secret/shop/db`, but the API path (and the one in policies) is `secret/data/shop/db` for the values and `secret/metadata/shop/db` for the version history. Forgetting `data/` is the most common reason a policy "does not work".

| Command | Effect |
| :--- | :--- |
| `kv delete` | Soft-deletes the latest version; `kv undelete -versions=2` brings it back |
| `kv destroy -versions=1` | Removes that version's data for good |
| `kv metadata delete` | Removes the secret and all versions |

**Practice:**

- [ ] Write a secret twice, read both versions, then soft-delete and undelete the latest

---

## 3. Policies: Least Privilege

A token can do nothing except what its policies allow. Policies are deny-by default and match API paths.

```hcl
# shop-read.hcl
path "secret/data/shop/*" {
  capabilities = ["read"]
}
```

```bash
bao policy write shop-read - < shop-read.hcl
```

Capabilities: `create`, `read`, `update`, `patch`, `delete`, `list`, `sudo`, `deny`. An explicit `deny` wins over everything. A `+` matches one path segment, `*` matches anything at the end.

Test a policy with a request that **must fail**, as with every security control:

```text
$ bao kv get -field=password secret/shop/db      # with the app token
s3cr3t-2
$ bao kv put secret/shop/db password=x
* permission denied
```

`bao token capabilities` answers "what may this token do on this path?" without trying it:

```text
$ bao token capabilities secret/data/shop/db
read
$ bao token capabilities secret/data/other
deny
```

**Practice:**

- [ ] Write a read-only policy for one path, then prove a write and a read outside the path are both denied

---

## 4. Logging In an Application: AppRole

People log in with OIDC (single sign-on) or LDAP. Machines need a method that fits where they run:

| Where the app runs | Auth method |
| :--- | :--- |
| Kubernetes | `kubernetes` (the pod's service account token) or `jwt` |
| AWS, GCP, Azure | `aws`, `gcp`, `azure` (the cloud identity) |
| CI with OIDC tokens | `jwt` (GitHub Actions, GitLab) |
| Anywhere else | `approle` |

Prefer the platform identity: then there is no secret to deliver at all. AppRole is the fallback, and it shows the problem clearly.

```bash
bao auth enable approle
bao write auth/approle/role/shop token_policies=shop-read token_ttl=15m \
  secret_id_ttl=24h secret_id_num_uses=1

RID=$(bao read -field=role_id auth/approle/role/shop/role-id)
SID=$(bao write -f -field=secret_id auth/approle/role/shop/secret-id)
bao write -field=token auth/approle/login role_id=$RID secret_id=$SID
```

The **role ID** is like a user name; it can sit in the app's config. The **secret ID** is the password, so it must arrive another way, and here it works only once. A second login with it fails:

```text
* invalid role or secret ID
```

The token from the login expires after 15 minutes and carries only `shop-read`:

```text
creation_ttl        15m
policies            [default shop-read]
ttl                 14m58s
```

This is the "secret zero" problem: to fetch secrets, the app needs one secret first. The usual answer is a trusted deliverer (the deploy pipeline creates a wrapped, single-use secret ID just before start) or, better, a platform identity so that secret zero is the workload itself. Workload identity is covered in [[Kubernetes Least Privilege & Admission Policies]].

**Practice:**

- [ ] Create an AppRole with a single-use secret ID, log in, read the allowed secret, and show the second login fails

---

## 5. Dynamic Database Credentials

The database secrets engine logs in to PostgreSQL as an admin and creates a new role for every request.

```bash
bao secrets enable database
bao write database/config/shop plugin_name=postgresql-database-plugin \
  connection_url='postgresql://{{username}}:{{password}}@pg:5432/postgres?sslmode=disable' \
  allowed_roles=app username=postgres password=adminpw

bao write database/roles/app db_name=shop default_ttl=1h max_ttl=24h \
  creation_statements="CREATE ROLE \"{{name}}\" WITH LOGIN PASSWORD '{{password}}' VALID UNTIL '{{expiration}}'; GRANT SELECT ON ALL TABLES IN SCHEMA public TO \"{{name}}\";"

bao read database/creds/app
```

```text
lease_id           database/creds/app/Np2E24tHCeU2YzxbkIxLBZeT
lease_duration     1h
lease_renewable    true
password           7-qSIp43-cAsO8hFbkPJ
username           v-token-app-iZ7cxNMGxB23xUqWXFFw-1797506526
```

PostgreSQL now has that role, valid until the lease ends:

```text
                   rolname                   |     rolvaliduntil
---------------------------------------------+------------------------
 v-token-app-iZ7cxNMGxB23xUqWXFFw-1797506526 | 2026-12-17 12:22:11+00
```

Every dynamic secret has a **lease**. The app renews it while it runs; when the lease expires or is revoked, OpenBao drops the role.

```bash
bao lease revoke database/creds/app/Np2E24tHCeU2YzxbkIxLBZeT
# role count after: 0
bao lease revoke -prefix database/creds/app    # all of them: the "we were breached" button
```

One more step for production: the admin password you gave OpenBao is now stored there, and a human knows it. Rotate it so only OpenBao does:

```bash
bao write -f database/rotate-root/shop
```

(`-f` is needed because the request has no body.) After this, nobody can log in as `postgres` with the old password, so keep a break-glass path to the database.

**Practice:**

- [ ] Issue dynamic PostgreSQL credentials, find the role in `pg_roles`, revoke the lease and watch the role disappear

---

## 6. Running It for Real

Dev mode skips everything that matters in production:

- **Seal and unseal.** Data on disk is encrypted with a key that is itself encrypted. On start, the server is sealed and cannot read anything until it is unsealed with key shares (Shamir, for example 3 of 5 people) or automatically by a cloud KMS or HSM (**auto-unseal**). Auto-unseal is the norm; manual unsealing after every restart is an outage waiting to happen.
- **Storage.** Use the integrated Raft storage with 3 or 5 nodes for high availability.
- **TLS** everywhere, and `BAO_ADDR=https://...`.
- **Audit device.** Every request and response is logged with secret values replaced by an HMAC. OpenBao 2.x refuses to enable audit devices through the API (`cannot enable audit device via API; use declarative, config-based audit device management`), so an attacker with a token cannot add a device that writes secrets somewhere. Declare it in the server config:

  ```hcl
  audit "file" "to-file" {
    options {
      file_path = "/var/log/openbao/audit.log"
    }
  }
  ```

  A read of `secret/shop/db` then logs `{'password': 'hmac-sha256:7fe8d6bd...'}`, never the value. If every audit device fails, OpenBao stops answering rather than run unaudited, so ship the log and watch the disk. (On HashiCorp Vault, `vault audit enable file file_path=...` still works.)
- **No root token in daily use.** Generate one for setup, then `bao token revoke` it. Admins log in with OIDC and an admin policy.
- **Backups.** `bao operator raft snapshot save` and test restoring it ([[Backups]]).

**Practice:**

- [ ] Start a server with an audit device in its config file, read a secret, and find the request in the audit log with the value hashed

---

## 7. What You Will Stumble Upon at Work

- **A policy for `secret/shop/*`** that allows nothing because KV v2 needs `secret/data/shop/*`.
- **Apps that read a secret once at start** and break when it rotates. Re-read on failure, or let an agent (OpenBao Agent, the Kubernetes injector, External Secrets) refresh a file or Secret.
- **Dynamic credentials with a long max TTL** "because renewals failed". Fix the renewal, keep TTLs short.
- **The root token in a CI variable.** Revoke it and give the pipeline its own role.
- **Sealed after a restart** at 3 a.m. because nobody configured auto-unseal.
- **Secrets copied out** into environment files "temporarily". The manager only helps if it is the only copy.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] The app token can read `secret/shop/db`. Why does this fail?
> ```text
> $ bao kv put secret/shop/db password=x
> * permission denied
> ```
> The token's policy grants only `read` on `secret/data/shop/*`. Writing needs `create` or `update`. This is the denial you want to see when testing a least-privilege policy.

> [!output] The same command worked a minute ago. What changed?
> ```text
> $ bao write auth/approle/login role_id=$RID secret_id=$SID
> * invalid role or secret ID
> ```
> The role was created with `secret_id_num_uses=1`. The secret ID was spent on the first login, so it can never be used again, which limits the damage if it leaks from a log or a process list.

> [!output] What does each line tell you, and what happens in an hour?
> ```text
> lease_id           database/creds/app/Np2E24tHCeU2YzxbkIxLBZeT
> lease_duration     1h
> lease_renewable    true
> username           v-token-app-iZ7cxNMGxB23xUqWXFFw-1797506526
> ```
> A new PostgreSQL role was created just for this request. The app may renew the lease (up to `max_ttl`); if it does not, after an hour OpenBao drops the role and the password stops working. The user name shows the auth method (`token`) and role (`app`), so a database log line can be traced back to its lease.

---

## Self-Check Questions

> [!question]- 1. Why are dynamic secrets safer than a strong static password?
> Each consumer gets its own credential that expires on its own, so a leak is short-lived, traceable to one lease, and can be revoked without touching anyone else. A static password is shared, long-lived and rarely rotated.

> [!question]- 2. Your policy allows `read` on `secret/shop/*` and the app gets permission denied. Why?
> KV version 2 stores values under `secret/data/...`. The policy must name `secret/data/shop/*` (and `secret/metadata/shop/*` for listing or version history).

> [!question]- 3. What is "secret zero", and how do you avoid it?
> The first credential an app needs in order to fetch its other secrets. Avoid it by logging in with an identity the platform already gives the workload (Kubernetes service account, cloud instance role, CI OIDC token); otherwise deliver a short-lived, single-use, wrapped secret ID at deploy time.

> [!question]- 4. Why does OpenBao stop serving requests when its audit device fails?
> So that no request goes unlogged. Without an audit trail you could not tell what was read during an incident; it treats "unaudited" as worse than "unavailable".

---

## Quick Cheat Sheet

| Task | Command |
| :--- | :--- |
| Status | `bao status` |
| Write / read a secret | `bao kv put secret/app k=v` / `bao kv get -field=k secret/app` |
| Old version | `bao kv get -version=1 secret/app` |
| Upload a policy | `bao policy write name file.hcl` |
| What can this token do here? | `bao token capabilities secret/data/app` |
| Enable AppRole | `bao auth enable approle` |
| AppRole login | `bao write auth/approle/login role_id=... secret_id=...` |
| Dynamic DB creds | `bao read database/creds/<role>` |
| Revoke one / all | `bao lease revoke <id>` / `bao lease revoke -prefix database/creds/<role>` |
| Rotate the DB admin password | `bao write -f database/rotate-root/<conn>` |
| Audit log | `audit "file" "x" { ... }` in the server config; `bao audit list` |

---

## Connections

- **Parent:** [[D13 - Secrets and Supply-Chain Security]]
- **Before this:** [[Inventories, Variables & Vault at Scale]], [[Securing CI-CD Pipelines]]
- **Related:** [[Config, Storage & Pod Security]], [[AWS Accounts, IAM & Organizations]], [[TLS Certificates]], [[Auditd]]
- **Where this leads:** [[Secrets in Git & Kubernetes with SOPS]]
