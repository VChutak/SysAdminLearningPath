---
title: "AWS Accounts, IAM & Organizations"
parent: "[[D11 - A Cloud Provider (AWS)]]"
order: 1
status: sub-node
difficulty: hard
aliases:
  - "AWS IAM"
  - "IAM roles"
  - "IAM policies"
  - "AWS Organizations"
  - "IAM Identity Center"
  - "Least privilege"
tags: [devops, aws, iam, security]
category: DevOps Roadmap
verified: 2026-12-17
---

# AWS Accounts, IAM & Organizations

**Parent:** [[D11 - A Cloud Provider (AWS)]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> Everything in AWS is an API call, and every call is checked by IAM: who is calling, and is this action on this resource allowed? Most cloud security incidents come down to identity: leaked access keys, roles that can do far too much, a bucket policy open to everyone. This note sets up the CLI, explains users, roles and policies, assumes a role to get short-lived credentials, watches least privilege and an explicit deny refuse calls, and describes how companies split work across many accounts.

> [!abstract] What you will be able to do after this note
> - Explain the account, the root user, IAM users, roles and policies, and why roles with short-lived credentials beat access keys
> - Read and write identity-based policies, and predict the result with the evaluation rules (explicit deny wins)
> - Assume a role with STS and check who you are with `sts get-caller-identity`
> - Sign in people with IAM Identity Center and give CI pipelines roles through OIDC instead of keys
> - Describe a multi-account setup with AWS Organizations and service control policies

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **AWS Solutions Architect Associate** | Design secure architectures: IAM, roles, multi-account strategy |
> | **AWS CloudOps Engineer Associate** | Security and compliance: IAM policies, access troubleshooting |
> | **AWS AI Practitioner** | Security for AI services (IAM for Bedrock) |

---

## 0. Set Up a Practice Area

All notes in this spine were tested with AWS CLI v2 (2.44) and Terraform 1.17 with the AWS provider 6.75, against **moto 5.2**, an open-source emulator of the AWS APIs. No real AWS account was used.

```bash
python3 -m venv ~/moto && ~/moto/bin/pip install "moto[server]"
~/moto/bin/moto_server -p 5000 &

# Point the CLI and Terraform at the emulator (unset these to use real AWS)
export AWS_ENDPOINT_URL=http://127.0.0.1:5000
export AWS_ACCESS_KEY_ID=testing AWS_SECRET_ACCESS_KEY=testing AWS_DEFAULT_REGION=eu-central-1
aws sts get-caller-identity
```

> [!warning] What an emulator can and cannot show
> moto answers the same API calls with the same shapes, so commands, Terraform code and most error codes are real. It does not run real machines or networks, does not bill, and enforces IAM only when started with `INITIAL_NO_AUTH_ACTION_COUNT` (used for this note), and then not for every action. Where moto behaved differently from AWS, the notes say so. With a real account, use the Free Tier, set a budget alert first (see [[AWS Managed Services, Cost & Shared Responsibility]]), and delete everything when done.

On a real account, sign in with `aws configure sso` (IAM Identity Center) or `aws login`, never with the root user's keys.

---

## 1. Accounts and Identities

> [!model] Mental model: allowed only if something allows it and nothing denies it
> Every AWS request starts as **denied**. It is allowed only if some policy grants it, and no policy anywhere explicitly denies it, because an explicit deny always wins. Service control policies in AWS Organizations set the ceiling for a whole account: they never grant anything, they only limit what the account's own policies can.

```flow
title: How AWS decides one request
explicit Deny in any policy? | identity, resource, SCP, boundary
-> no
allowed by every limit? | SCP, permissions boundary
-> yes
an Allow in a policy? | identity or resource policy
-> yes
ALLOWED | any "no" above means denied
```

| Identity | What it is | Use it for |
| :--- | :--- | :--- |
| **Root user** | The email address that created the account; can do everything, including closing it | Almost nothing. Turn on MFA, lock away the credentials, create no access keys |
| **IAM user** | A long-lived identity with a password and/or access keys | Rare today: break-glass access, old tools that cannot use roles |
| **IAM role** | An identity with no credentials of its own; someone assumes it and gets temporary credentials | Applications (EC2, Lambda, pods), CI pipelines, people signing in through Identity Center, access from another account |
| **IAM Identity Center** | Central sign-in for people (from Entra ID, Okta, Google or its own directory), mapped to roles in many accounts | Every human user |

The rule that follows: **people sign in through Identity Center, workloads use roles, nobody has long-lived access keys.** A leaked access key works until someone deletes it; temporary credentials expire on their own (15 minutes to 12 hours).

---

## 2. Policies

A policy is JSON listing statements. Each statement allows or denies actions on resources, optionally under conditions:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {"Sid": "ListArtifacts", "Effect": "Allow", "Action": "s3:ListBucket",
     "Resource": "arn:aws:s3:::shop-artifacts"},
    {"Sid": "ReadWriteArtifacts", "Effect": "Allow", "Action": ["s3:GetObject", "s3:PutObject"],
     "Resource": "arn:aws:s3:::shop-artifacts/*"}
  ]
}
```

- **Action** is `service:Operation`. `s3:ListBucket` acts on the bucket (`arn:aws:s3:::shop-artifacts`); `s3:GetObject` acts on objects (`arn:aws:s3:::shop-artifacts/*`). Mixing these up is the most common reason an S3 policy "does not work".
- **Resource** is an ARN: `arn:partition:service:region:account:resource`.
- **Condition** narrows further: source IP, MFA present, tags on the resource, the organization the caller belongs to.

Kinds of policies:

| Kind | Attached to | Purpose |
| :--- | :--- | :--- |
| Identity-based | User, group, role | What this identity may do |
| Resource-based | Bucket, KMS key, queue, role (its trust policy) | Who may use this resource, including other accounts |
| Permission boundary | User or role | The most an identity may ever get, whatever its policies say |
| Service control policy (SCP) | Account or OU in an organization | The most anyone in those accounts may do |
| Session policy | One assumed-role session | Narrows a session further |

**Evaluation:** everything starts denied. An explicit `Deny` anywhere wins. Otherwise the call needs an `Allow`, and must not be blocked by an SCP, a permission boundary or a session policy. Across accounts, both sides must allow it: the caller's identity policy and the resource's policy.

AWS managed policies (`AmazonS3FullAccess`, `AdministratorAccess`) are convenient and broad. Write your own for production, scoped to the resources you use.

**Practice:**

- [ ] Write a policy that allows reading one bucket's objects, with the right ARNs for list and get

---

## 3. A Role for a Pipeline

The lab built the usual pattern: a user `ci` that can do nothing except assume a role `deployer`, and the role that can read and write one bucket. The role's **trust policy** says who may assume it:

```json
{"Version": "2012-10-17", "Statement": [{"Effect": "Allow",
  "Principal": {"AWS": "arn:aws:iam::123456789012:user/ci"}, "Action": "sts:AssumeRole"}]}
```

```bash
aws iam create-role --role-name deployer --assume-role-policy-document file://trust.json --max-session-duration 3600
aws iam put-role-policy --role-name deployer --policy-name artifacts --policy-document file://deployer.json
aws iam put-user-policy --user-name ci --policy-name assume-deployer --policy-document file://ci-assume.json
```

As `ci`:

```text
$ aws sts get-caller-identity
{
    "UserId": "0pwih086fen135odiyrx",
    "Account": "123456789012",
    "Arn": "arn:aws:iam::123456789012:user/ci"
}
$ aws sts assume-role --role-arn arn:aws:iam::123456789012:role/deployer --role-session-name ci-run-418 --duration-seconds 900
{
    "Credentials": {
        "AccessKeyId": "ASIARZPUZDIKAE7IGIL7",
        "SecretAccessKey": "(hidden)",
        "SessionToken": "FQoGZXIvYXdz...(long)",
        "Expiration": "2026-12-17T04:07:44.401214+00:00"
    },
    "AssumedRoleUser": {
        "AssumedRoleId": "AROARZPUZDIKA32RNAO7C:ci-run-418",
        "Arn": "arn:aws:sts::123456789012:assumed-role/deployer/ci-run-418"
    }
}
```

Temporary keys start with `ASIA` (long-lived ones with `AKIA`), come with a session token, and expire, here after 15 minutes. The session name `ci-run-418` appears in CloudTrail, so every action can be traced to one pipeline run.

With the role's credentials exported (`AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_SESSION_TOKEN`):

```text
$ aws sts get-caller-identity
    "Arn": "arn:aws:sts::123456789012:assumed-role/deployer/ci-run-418"
$ aws s3 cp artifact.txt s3://shop-artifacts/releases/1.2.0/artifact.txt
upload: ./artifact.txt to s3://shop-artifacts/releases/1.2.0/artifact.txt
$ aws s3 rm s3://shop-artifacts/releases/1.2.0/artifact.txt
delete failed: s3://shop-artifacts/releases/1.2.0/artifact.txt An error occurred (AccessDenied) when calling the DeleteObject operation: Access Denied
$ aws s3 cp artifact.txt s3://shop-backups/artifact.txt
upload failed: ./artifact.txt to s3://shop-backups/artifact.txt An error occurred (AccessDenied) when calling the PutObject operation: Access Denied
$ aws iam create-user --user-name backdoor
aws: [ERROR]: An error occurred (AccessDenied) when calling the CreateUser operation: User: arn:aws:sts::123456789012:assumed-role/deployer/ci-run-418 is not authorized to perform: iam:CreateUser
```

Exactly what the policy allows and nothing more: upload yes, delete no, another bucket no, IAM no. If these credentials leak from a build log, the damage is limited to writing into one bucket for at most 15 minutes.

On AWS, `AccessDenied` messages usually name the caller, the action, the resource, and which kind of policy failed to allow it (for example that no identity-based policy allows the action). Read the whole message: it tells you which policy to change.

> [!warning] An emulator gap
> As `ci`, before assuming the role, `aws s3 ls s3://shop-artifacts` succeeded in moto. `ci` has no `s3:ListBucket` permission, so real AWS would refuse it. Test permissions that matter on a real account (or with the policy simulator) before relying on them.

**Practice:**

- [ ] Set up the CLI against moto (or a sandbox account) and run `aws sts get-caller-identity`
- [ ] Create a role with a trust policy, assume it, and confirm the `ASIA` key and the expiry
- [ ] Trigger an `AccessDenied` and explain from the message which policy is missing

---

## 4. Explicit Deny Wins

A second policy on the same role denies writes under `prod/`:

```json
{"Version": "2012-10-17", "Statement": [{"Sid": "NoProdWrites", "Effect": "Deny",
  "Action": "s3:PutObject", "Resource": "arn:aws:s3:::shop-artifacts/prod/*"}]}
```

```text
$ aws s3 cp artifact.txt s3://shop-artifacts/prod/artifact.txt
upload failed: ./artifact.txt to s3://shop-artifacts/prod/artifact.txt An error occurred (AccessDenied) when calling the PutObject operation: Access Denied
$ aws s3 cp artifact.txt s3://shop-artifacts/releases/1.3.0/artifact.txt
upload: ./artifact.txt to s3://shop-artifacts/releases/1.3.0/artifact.txt
```

`shop-artifacts/*` still allows `PutObject`, but the deny matches `prod/*` and wins. Guardrails are written this way: broad allows for the team, narrow denies for what must never happen.

To check a policy before using it, AWS offers the **IAM policy simulator** (`aws iam simulate-principal-policy`) and **IAM Access Analyzer**, which validates policies, finds resources shared outside your account or organization, and can generate a least-privilege policy from the actions a role actually used in CloudTrail.

> [!warning] Not run in the lab
> The policy simulator returned an internal error in moto, and Access Analyzer is not emulated. Neither was tested.

**Practice:**

- [ ] Add an explicit deny and show that it overrides an allow

---

## 5. Roles for Workloads and Pipelines

Nobody should paste keys into an application or a CI system. Each runtime has a way to receive a role:

| Where the code runs | How it gets credentials |
| :--- | :--- |
| EC2 instance | Instance profile; the SDK reads temporary credentials from the metadata service (use IMDSv2) |
| Lambda | Execution role |
| EKS pod | EKS Pod Identity or IAM Roles for Service Accounts (IRSA) |
| ECS task | Task role |
| GitHub Actions, GitLab CI | OIDC: the CI provider signs a token, the role's trust policy accepts tokens for one repository and branch |
| Your laptop | `aws configure sso` / `aws login`: short-lived credentials from Identity Center |

A trust policy for GitHub Actions accepts only one repository's `main` branch:

```json
{
  "Effect": "Allow",
  "Principal": {"Federated": "arn:aws:iam::123456789012:oidc-provider/token.actions.githubusercontent.com"},
  "Action": "sts:AssumeRoleWithWebIdentity",
  "Condition": {
    "StringEquals": {"token.actions.githubusercontent.com:aud": "sts.amazonaws.com"},
    "StringLike": {"token.actions.githubusercontent.com:sub": "repo:example-org/shop:ref:refs/heads/main"}
  }
}
```

In the workflow, `aws-actions/configure-aws-credentials` with `role-to-assume` does the exchange. No secret is stored in GitHub (see [[GitHub Actions Workflows]]). Without the `sub` condition, any repository on GitHub could assume the role: always restrict it.

> [!warning] Not run in the lab
> OIDC federation from GitHub Actions and IAM Identity Center sign-in need a real account and identity provider; they were not tested.

---

## 6. Many Accounts: Organizations

An AWS account is the strongest boundary there is: separate resources, separate limits, separate bills, and a blast radius that stops at its edge. Companies therefore use many accounts, grouped with **AWS Organizations**:

```text
Management account          billing, Organizations, nothing else
├── OU Security
│   ├── log-archive         CloudTrail and Config logs from every account, write-once
│   └── security-tooling    GuardDuty, Security Hub administrator
├── OU Infrastructure
│   └── shared-network      Transit Gateway, DNS
├── OU Workloads
│   ├── shop-staging
│   └── shop-production
└── OU Sandbox              individual experiments, strict budgets
```

**Service control policies** set the maximum for every principal in an account, including its administrators (but not the management account):

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {"Sid": "OnlyEURegions", "Effect": "Deny", "NotAction": ["iam:*", "sts:*", "organizations:*", "support:*"],
     "Resource": "*", "Condition": {"StringNotEquals": {"aws:RequestedRegion": ["eu-central-1", "eu-west-1"]}}},
    {"Sid": "KeepCloudTrailOn", "Effect": "Deny",
     "Action": ["cloudtrail:StopLogging", "cloudtrail:DeleteTrail"], "Resource": "*"}
  ]
}
```

An SCP never grants anything; it only limits. **AWS Control Tower** sets up this structure with a landing zone, guardrails and account vending; many companies start there.

> [!warning] Not run in the lab
> Organizations, SCP enforcement and Control Tower were not tested.

**Practice:**

- [ ] Draw the account structure you would use for a small company with staging and production

---

## 7. What You Will Stumble Upon at Work

- **Access keys in old CI systems, scripts and `.env` files.** Find them with the credential report (`aws iam generate-credential-report`) and replace them with roles.
- **`AccessDenied` that names an SCP or a permission boundary.** Your role's policy is fine; the limit is above it. Ask whoever owns the organization.
- **"It works in the console but not in the pipeline":** different identities. Compare `sts get-caller-identity` in both.
- **A role trust policy that trusts a whole account** (`arn:aws:iam::123456789012:root`) or every GitHub repository.
- **S3 policies that mix bucket and object ARNs.**
- **CloudTrail as the answer to "who did this?":** every API call, with the identity and session name.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] What kind of credentials are these, and how long do they work?
> ```text
> "AccessKeyId": "ASIARZPUZDIKAE7IGIL7",
> "SessionToken": "FQoGZXIvYXdz...(long)",
> "Expiration": "2026-12-17T04:07:44.401214+00:00"
> "Arn": "arn:aws:sts::123456789012:assumed-role/deployer/ci-run-418"
> ```
> Temporary credentials from `sts:AssumeRole`: the `ASIA` prefix, the session token, and an expiry 15 minutes after issue. They act as role `deployer`, and the session name `ci-run-418` shows up in CloudTrail for every call made with them.

> [!output] The upload worked. Why does the delete fail?
> ```text
> upload: ./artifact.txt to s3://shop-artifacts/releases/1.2.0/artifact.txt
> delete failed: s3://shop-artifacts/releases/1.2.0/artifact.txt An error occurred (AccessDenied) when calling the DeleteObject operation: Access Denied
> ```
> The role's policy allows `s3:GetObject` and `s3:PutObject` on the bucket's objects, but not `s3:DeleteObject`. Least privilege: add the action only if the pipeline really must delete.

> [!output] Who is denied, and what action did they try?
> ```text
> An error occurred (AccessDenied) when calling the CreateUser operation: User: arn:aws:sts::123456789012:assumed-role/deployer/ci-run-418 is not authorized to perform: iam:CreateUser
> ```
> The session `ci-run-418` of role `deployer` tried `iam:CreateUser`. Nothing in its policies allows IAM actions, so a pipeline that is compromised cannot create itself a permanent backdoor user.

---

## Self-Check Questions

> [!question]- 1. Why are roles with temporary credentials safer than IAM users with access keys?
> Temporary credentials expire on their own (minutes to hours) and are issued per session, so a leak has a short life and can be traced to a session. Access keys work until someone deletes them.

> [!question]- 2. A policy allows `s3:PutObject` on `bucket/*` and denies it on `bucket/prod/*`. Can the role write `bucket/prod/x`?
> No. An explicit deny always wins over an allow.

> [!question]- 3. What does a service control policy do, and what can it not do?
> It sets the maximum permissions for everyone in the accounts it applies to, including administrators. It never grants anything: identities still need their own allows.

> [!question]- 4. How does a GitHub Actions workflow deploy to AWS without a stored secret?
> Through OIDC: GitHub issues a signed token for the run, and a role's trust policy accepts tokens from that repository and branch via `sts:AssumeRoleWithWebIdentity`, returning temporary credentials.

---

## Quick Cheat Sheet

| Task | Command |
| :--- | :--- |
| Who am I | `aws sts get-caller-identity` |
| Assume a role | `aws sts assume-role --role-arn ARN --role-session-name NAME` |
| Profile that assumes a role | `role_arn` and `source_profile` in `~/.aws/config`, then `--profile NAME` |
| Sign in through Identity Center | `aws configure sso`, then `aws sso login --profile NAME` |
| Policies of a role | `aws iam list-role-policies --role-name R`, `aws iam list-attached-role-policies --role-name R` |
| Find old access keys | `aws iam generate-credential-report`, `aws iam get-credential-report` |
| Test a policy | `aws iam simulate-principal-policy --policy-source-arn ARN --action-names ACTION` |

---

## Connections

- **Parent:** [[D11 - A Cloud Provider (AWS)]]
- **Next:** [[VPC Networking on AWS]]
- **Related:** [[Cloud Basics]], [[Sudoers & PAM]] (least privilege on one machine), [[GitHub Actions Workflows]], [[Terraform State & Backends]]
- **Where this leads:** [[D13 - Secrets and Supply-Chain Security]]
