---
title: "Secrets in Git & Kubernetes with SOPS"
parent: "[[D13 - Secrets and Supply-Chain Security]]"
order: 2
status: sub-node
difficulty: hard
aliases:
  - "SOPS"
  - "age encryption"
  - "External Secrets Operator"
  - "Sealed Secrets"
  - "Encryption at rest"
  - "EncryptionConfiguration"
tags: [devops, security, secrets, sops, kubernetes, gitops]
category: DevOps Roadmap
verified: 2026-12-17
---

# Secrets in Git & Kubernetes with SOPS

**Parent:** [[D13 - Secrets and Supply-Chain Security]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> GitOps wants everything in Git, and secrets must never be in Git in plain text. There are two ways out: encrypt the secret in the repository (SOPS), or keep only a reference in Git and let an operator fetch the value from a secrets manager (External Secrets Operator). Either way the value ends up as a Kubernetes Secret, which by default sits unencrypted in etcd. This note encrypts a Secret with SOPS 3.13 and age, shows what tampering does, rotates keys, explains the External Secrets pattern, and turns on encryption at rest on a Kubernetes 1.37 cluster, checking etcd before and after.

> [!abstract] What you will be able to do after this note
> - Encrypt only the values of a Kubernetes manifest with SOPS and age
> - Configure `.sops.yaml` so the right files are encrypted with the right keys
> - Explain the MAC and why an edited encrypted file will not decrypt
> - Add and remove recipients and rotate the data key
> - Choose between SOPS, Sealed Secrets and External Secrets Operator
> - Turn on encryption at rest for Secrets and prove it in etcd

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CKS** | Encrypting Secrets at rest (`EncryptionConfiguration`), handling secrets in manifests |
> | **KCSA** | Secrets and their storage in the cluster |

---

## 0. Set Up a Practice Area

`sops` and `age` are single binaries (`apt install age`; `sops` from its release page or your package manager). For Section 5 you need the kind cluster from [[D09 - Kubernetes]] and `kubectl`.

```bash
mkdir -p ~/sops-lab/secrets && cd ~/sops-lab
age-keygen -o key.txt
```

```text
Public key: age16svm5n0gpxyca8zn4fxmaynungpudh2gqtf70xvhkdlvwjm9jvkqalaa9q
```

`key.txt` is the private key. It must never be committed: add it to `.gitignore` now. The public key can be shared with anyone who should be able to *encrypt*.

---

## 1. Encrypt a Secret with SOPS

> [!model] Mental model: encrypt the values, leave the shape readable
> SOPS encrypts only the **values** in a YAML or JSON file, so keys and structure stay readable and diffs stay useful. Each file has a random data key that encrypts the values; that data key is itself encrypted once for every recipient (an age key, a cloud KMS key). A MAC over the whole file means any edit outside SOPS, even to a plain-text part, makes it refuse to decrypt.

```layers
title: Inside a SOPS-encrypted file
data: password: ENC[AES256_GCM,...] | values encrypted, keys readable
sops: age recipients | the data key, encrypted once per recipient
sops: mac | covers the whole file: edits outside sops break decryption
```

SOPS encrypts the **values** of a YAML, JSON, ENV or INI file and leaves the keys readable, so diffs and reviews still make sense.

```yaml
# .sops.yaml at the repository root
creation_rules:
  - path_regex: secrets/.*\.yaml$
    encrypted_regex: ^(data|stringData)$
    age: age16svm5n0gpxyca8zn4fxmaynungpudh2gqtf70xvhkdlvwjm9jvkqalaa9q
```

```yaml
# secrets/db.yaml before encryption
apiVersion: v1
kind: Secret
metadata:
  name: shop-db
stringData:
  password: s3cr3t-2
```

```bash
sops encrypt -i secrets/db.yaml
```

```yaml
apiVersion: v1
kind: Secret
metadata:
    name: shop-db
stringData:
    password: ENC[AES256_GCM,data:IxjKtox3yn0=,iv:eJ5ab6oLn3tG...,type:str]
sops:
    age:
        - recipient: age16svm5n0gpxyca8zn4fxmaynungpudh2gqtf70xvhkdlvwjm9jvkqalaa9q
          enc: |
            -----BEGIN AGE ENCRYPTED FILE-----
            ...
    encrypted_regex: ^(data|stringData)$
    mac: ENC[AES256_GCM,data:ExgRhOgb...,type:str]
```

`encrypted_regex` limits encryption to `data` and `stringData`, so `kind` and `metadata.name` stay readable for Kubernetes tooling. Without it SOPS encrypts every value.

How it works: SOPS makes a random **data key**, encrypts each value with it (AES-256-GCM), then encrypts the data key once per recipient (here one age key; it can also be AWS KMS, GCP KMS, Azure Key Vault, OpenBao Transit or PGP). Anyone holding any one recipient key can decrypt.

```bash
export SOPS_AGE_KEY_FILE=~/sops-lab/key.txt
sops decrypt secrets/db.yaml          # print
sops edit secrets/db.yaml             # decrypt into $EDITOR, re-encrypt on save
```

Without the key:

```text
Recovery failed because no master key was able to decrypt the file. In
order for SOPS to recover the file, at least one key has to be successful,
but none were.
```

**Practice:**

- [ ] Write a `.sops.yaml`, encrypt a Secret so only `data`/`stringData` are encrypted, and decrypt it with and without the key

---

## 2. The MAC: Plain-Text Parts Are Protected Too

The readable parts are not encrypted, but they are covered by the MAC. Change the Secret's name in the encrypted file and try to decrypt:

```text
MAC mismatch. File has 5FC4071CAA27A910EE551EEA463936B599F09542720B02737A94A5B7645DCEE026179E3ED4B138BCCA51305D9706D5007B6C51120696BE2EC5E4785219262996, computed C2BA05117A78D2D27D57DAEC3BF10B8E6C675C9C8F66BD419F5523985D0F9601D6EE6378FDC2EAFBBA2342128AF478512B40701C9DF01DBFA99D8631DD3B04B9
```

So someone with write access to the repository cannot quietly retarget an encrypted password to another Secret or namespace. The fix for a legitimate change is always `sops edit`, never a text editor on the encrypted file.

This also explains merge conflicts in SOPS files: the MAC line conflicts on almost every concurrent change. Resolve by taking one side, then `sops edit` to reapply the other change.

**Practice:**

- [ ] Change a plain-text field in an encrypted file by hand and read the MAC error

---

## 3. People Join and Leave: Recipients and Rotation

```bash
# add a recipient (a new teammate or the cluster's key) and re-encrypt the data key
sops rotate -i --add-age age1newpersonpublickey... secrets/db.yaml

# after editing the recipients in .sops.yaml, apply them to existing files
sops updatekeys -y secrets/db.yaml
```

`sops rotate` also generates a new data key. Do that when someone leaves: removing their recipient stops them decrypting *new* versions, but they could have kept the old data key, and old commits stay in Git history encrypted to them. **When a person with access leaves, rotate the secrets themselves** (the database password), not only the encryption.

Keep at least two recipients for every file (the team's key and a recovery key, or a cloud KMS key), or one lost laptop locks the secret away for good.

**Practice:**

- [ ] Add a second age recipient with `sops rotate --add-age` and decrypt with the new key only

---

## 4. Getting the Secret into the Cluster

| Approach | What is in Git | Where the key lives | Good for |
| :--- | :--- | :--- | :--- |
| **SOPS + Flux** | Encrypted Secret | Cluster holds an age key or KMS access; Flux decrypts on apply | GitOps with few secrets, no extra service |
| **Sealed Secrets** | `SealedSecret` encrypted to the controller's public key | Only the in-cluster controller | Simple, but tied to one cluster's key |
| **External Secrets Operator** | `ExternalSecret` reference, no value | A secrets manager (OpenBao, AWS Secrets Manager, ...) | Many secrets, rotation, one source of truth |
| **Secrets Store CSI driver** | `SecretProviderClass` reference | A secrets manager; mounted as files, optionally no Secret object at all | Apps that read files, avoiding etcd |

Flux decrypts SOPS natively: give the `Kustomization` a `decryption` block with `provider: sops` and a Secret holding the age key ([[GitOps with Flux]]). Argo CD needs a plugin for SOPS, which is one reason Argo users lean to External Secrets.

External Secrets Operator (not run in this lab: its chart and images are on registries the lab could not reach) keeps only a pointer in Git:

```yaml
apiVersion: external-secrets.io/v1
kind: ExternalSecret
metadata:
  name: shop-db
  namespace: shop
spec:
  refreshInterval: 1h
  secretStoreRef:
    kind: ClusterSecretStore
    name: openbao
  target:
    name: shop-db            # the Kubernetes Secret it creates and keeps in sync
  data:
    - secretKey: password
      remoteRef:
        key: shop/db         # KV path in OpenBao
        property: password
```

The `ClusterSecretStore` says how to reach OpenBao and how to log in, ideally with the Kubernetes auth method so no token is stored. When the value changes in OpenBao, the Secret updates within `refreshInterval`; the app still has to notice (restart on change, or read the file again).

**Practice:**

- [ ] Write an `ExternalSecret` that maps one OpenBao key to a Kubernetes Secret and explain every field

---

## 5. Encryption at Rest for Kubernetes Secrets

All of the above ends with a normal Secret object, and by default the API server writes it to etcd as plain bytes. Reading etcd directly, on the lab cluster:

```bash
kubectl -n shop create secret generic db --from-literal=password=s3cr3t
kubectl -n kube-system exec etcd-sec-control-plane -- etcdctl \
  --cacert /etc/kubernetes/pki/etcd/ca.crt --cert /etc/kubernetes/pki/etcd/server.crt \
  --key /etc/kubernetes/pki/etcd/server.key get /registry/secrets/shop/db | strings | grep s3cr3t
```

```text
s3cr3t
```

Anyone with an etcd backup or disk image has every Secret. Turn on encryption at rest with an `EncryptionConfiguration` on the control-plane node:

```yaml
# /etc/kubernetes/pki/enc.yaml (kind keeps /etc/kubernetes/pki mounted into the API server)
apiVersion: apiserver.config.k8s.io/v1
kind: EncryptionConfiguration
resources:
  - resources: ["secrets"]
    providers:
      - aescbc:
          keys:
            - name: key1
              secret: <32 random bytes, base64: head -c32 /dev/urandom | base64>
      - identity: {}
```

and add `--encryption-provider-config=/etc/kubernetes/pki/enc.yaml` to `/etc/kubernetes/manifests/kube-apiserver.yaml`. The kubelet restarts the API server on its own; wait until `kubectl get --raw /readyz` answers.

The **first provider** encrypts new writes; all listed providers can decrypt. `identity` (no encryption) is last so existing plain Secrets can still be read. Check:

```text
db:  s3cr3t                     (written before the change: still plain)
db2: k8s:enc:aescbc:v1:key1     (written after: encrypted)
```

Old Secrets stay plain until rewritten. Rewrite all of them:

```bash
kubectl get secrets -A -o json | kubectl replace -f -
```

```text
after rewrite db: k8s:enc:aescbc:v1:key1
```

`kubectl get secret` still shows the value: encryption at rest protects the disk and backups, not the API. RBAC protects the API.

In production use a **KMS v2** provider instead of `aescbc`, so the key that protects the data keys lives in a cloud KMS or HSM rather than in a file next to the data. Managed clusters (EKS, GKE, AKS) offer this as a setting. To rotate a key: add the new key first in the list, restart, rewrite all Secrets, then remove the old key.

**Practice:**

- [ ] Find a Secret's value in etcd, enable encryption at rest, rewrite all Secrets, and show the `k8s:enc:aescbc:v1` prefix

---

## 6. What You Will Stumble Upon at Work

- **`key.txt` committed** next to the encrypted files. Rotate everything it protected.
- **A SOPS file edited in a normal editor**, then "corrupted": the MAC caught the edit. Recover from Git and use `sops edit`.
- **Only one recipient**, and that person has left.
- **"Encrypted" Secrets that are only base64.** Base64 is an encoding.
- **Encryption at rest turned on, old Secrets never rewritten.**
- **Secrets in Helm values files** or rendered into ConfigMaps. Search the repository, not only `kind: Secret`.
- **An `ExternalSecret` with `refreshInterval: 0`** (fetch once) and an app that never restarts, so a rotated password breaks it a week later.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] A teammate changed one line in an encrypted file. What happened?
> ```text
> MAC mismatch. File has 5FC4071CAA27A910EE551EEA463936B599F09542720B02737A94A5B7645DCEE026179E3ED4B138BCCA51305D9706D5007B6C51120696BE2EC5E4785219262996, computed C2BA05117A78...
> ```
> The MAC covers the whole file, including the unencrypted parts. Any change made without `sops` (here the Secret's name) makes the stored MAC wrong, and SOPS refuses to decrypt. Restore the file and make the change with `sops edit`.

> [!output] Encryption at rest is on. Why is one Secret still readable in etcd?
> ```text
> db:  s3cr3t
> db2: k8s:enc:aescbc:v1:key1
> ```
> Encryption applies when an object is written. `db` was stored before the configuration changed; `db2` after. Rewrite every Secret with `kubectl get secrets -A -o json | kubectl replace -f -`.

> [!output] Which provider wrote this value, and with which key?
> ```text
> k8s:enc:aescbc:v1:key1
> ```
> The `aescbc` provider, key named `key1`. The prefix tells the API server which provider and key to decrypt with, which is how several keys can coexist during rotation.

---

## Self-Check Questions

> [!question]- 1. Why does SOPS leave the keys of a YAML file readable?
> So that diffs, reviews and tools can still see the structure (which Secret, which keys changed) without access to the values. The MAC protects the readable parts from tampering.

> [!question]- 2. A colleague with access to the SOPS key leaves. What do you do?
> Remove their recipient and rotate the data key (`sops rotate`), and also change the secret values themselves, because they could have decrypted and kept them, and old Git commits stay encrypted to their key.

> [!question]- 3. When would you pick External Secrets Operator over SOPS?
> When secrets already live in a secrets manager, when there are many of them, when they rotate automatically, or when you use Argo CD. SOPS suits a small number of secrets kept with the code and no extra service.

> [!question]- 4. You enabled encryption at rest. Is `kubectl get secret -o yaml` now safe to give to the support team?
> No. Encryption at rest protects etcd's disk and backups. Anyone the API lets read Secrets still sees the values; limit that with RBAC.

---

## Quick Cheat Sheet

| Task | Command |
| :--- | :--- |
| New age key | `age-keygen -o key.txt` |
| Public key from private | `age-keygen -y key.txt` |
| Encrypt in place | `sops encrypt -i file.yaml` |
| Decrypt / edit | `sops decrypt file.yaml` / `sops edit file.yaml` |
| Where is the key | `export SOPS_AGE_KEY_FILE=~/key.txt` |
| Add recipient + new data key | `sops rotate -i --add-age age1... file.yaml` |
| Apply `.sops.yaml` recipients | `sops updatekeys -y file.yaml` |
| Read a Secret from etcd | `etcdctl get /registry/secrets/<ns>/<name>` |
| Rewrite all Secrets | `kubectl get secrets -A -o json \| kubectl replace -f -` |
| API server flag | `--encryption-provider-config=/path/enc.yaml` |

---

## Connections

- **Parent:** [[D13 - Secrets and Supply-Chain Security]]
- **Before this:** [[Secrets Management with OpenBao]]
- **Related:** [[Config, Storage & Pod Security]], [[GitOps with Flux]], [[GitOps Principles & Repository Layout]], [[Signed Commits & Secret Scanning]], [[LUKS Disk Encryption]]
- **Where this leads:** [[Vulnerability Triage & Scan Gates]]
