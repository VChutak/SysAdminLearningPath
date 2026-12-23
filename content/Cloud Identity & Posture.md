---
title: "Cloud Identity & Posture"
parent: "[[S09 - Web & Cloud Security]]"
order: 3
status: sub-node
difficulty: hard
aliases:
  - "IMDSv2"
  - "least privilege IAM"
  - "CSPM"
  - "Prowler"
  - "IaC scanning"
tags: [security, cloud, aws, iam, imds, posture, terraform, prowler]
category: Security Roadmap
verified: 2026-12-23
---

# Cloud Identity & Posture

**Parent:** [[S09 - Web & Cloud Security]] | **Track:** [[Security Roadmap]]

> [!info] Sub-Node
> In the cloud there is no network edge to hide behind: every API is on the internet, and anyone holding valid credentials can call it. Most cloud breaches are not clever exploits but a credential in the wrong hands meeting a permission that was too broad, or a resource left public. This note walks through the setup behind this spine's CloudTrail recording, finds its weaknesses with a scanner before deployment, and fixes each one.

> [!abstract] What you will be able to do after this note
> - Explain why identity is the perimeter in the cloud, and where the provider's responsibility ends
> - Write least-privilege policies and spot the dangerous patterns (wildcards, long-lived keys)
> - Explain the instance metadata service, why IMDSv1 enabled the attack in this spine, and how IMDSv2 stops it
> - Keep storage private and respond to a leaked access key
> - Scan infrastructure code before deployment and running accounts afterwards, and judge which findings matter

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA Security+ (SY0-701)** | 3.1 cloud architecture and shared responsibility, 4.6 identity and access management |
> | **CompTIA CySA+ (CS0-003)** | 2.1 cloud vulnerability and configuration assessment |
> | **AWS Certified Security - Specialty** | Identity and access management, infrastructure security |

---

## 1. Identity Is the Perimeter

> [!model] Mental model: a hotel key card
> In an office building, the front door and the guard protect everything inside. In a hotel, every room opens to anyone holding the right card, from any corridor. Cloud APIs are hotel rooms: there is no single front door, so what matters is who holds which cards and which rooms each card opens.

The provider secures the hardware, the hypervisor and the services themselves; you secure what you configure: identities, permissions, network rules, data and the operating systems you run (the shared responsibility model, from [[AWS Managed Services, Cost & Shared Responsibility]]). Year after year, the root causes of cloud incidents are on your side of that line:

- **Stolen or leaked credentials**: access keys in git or in a laptop's `~/.aws/credentials`, instance credentials read through a vulnerable application, phished console passwords without MFA.
- **Over-broad permissions**: `"Action": "*"` or `"s3:*"` on `"Resource": "*"`, so one stolen credential reaches everything.
- **Public resources**: storage buckets, snapshots and databases open to the internet.

The breach in this spine's recording used all three: a web server's role could be read through a misconfigured proxy (stolen credential), the role could read any bucket (broad permission), and nothing alerted when a laptop used it.

**Practice:**
- [ ] Draw the shared responsibility line for an EC2 web server and for an S3 bucket, and put each weakness in `iac/before/main.tf` on one side of it
- [ ] Look up the 2019 Capital One breach and list the three conditions it needed

---

## 2. Least Privilege, for People and Machines

> [!model] Mental model: a cleaner's keys
> The cleaner gets keys to the offices they clean, during the hours they work, not the master key "because it is easier". If those keys are stolen, the damage is limited to what the cleaner could open.

Policy anatomy (effect, action, resource, condition) and roles are in [[AWS Accounts, IAM & Organizations]]. The security view:

- **No long-lived keys for machines.** Workloads use roles: EC2 instance profiles, ECS task roles, Kubernetes service account roles (IRSA, EKS Pod Identity), and OIDC federation for CI pipelines. Their credentials expire within hours.
- **No long-lived keys for people either.** Humans sign in through single sign-on (IAM Identity Center, Entra ID) with MFA and get temporary credentials.
- **Actions and resources as narrow as the job.** The lab's web server writes exports, so `s3:PutObject` on `example-shop-exports/exports/*`, not `s3:*` on `*`. It cannot list buckets, read objects or delete anything.
- **Find what is unused.** IAM Access Analyzer reports unused roles, keys and permissions and can generate a policy from the actions a role actually called in CloudTrail. Last-accessed information shows services never used.
- **Guardrails above the account**: service control policies in AWS Organizations (for example, deny disabling CloudTrail, deny regions you do not use) and permission boundaries for roles that teams create themselves.

Azure has the same ideas with different names: Entra ID for identities, Azure RBAC role assignments at a scope, managed identities instead of keys for workloads, and Privileged Identity Management for time-limited admin rights ([[Entra ID & Hybrid Identity]]).

**Practice:**
- [ ] Compare the `aws_iam_role_policy.web` blocks in `iac/before` and `iac/after` and list every action the old policy allowed that the new one does not need
- [ ] Write the policy for a role that only reads objects under `reports/` in one bucket

---

## 3. The Instance Metadata Service

> [!model] Mental model: a reception desk that hands out keys to anyone who asks from inside
> Every cloud server can ask a local desk (169.254.169.254) "who am I, and what are my temporary keys?". The desk answers anything that comes from the server itself. If the server can be tricked into asking on someone else's behalf, the desk hands the keys to a stranger.

Each EC2 instance can reach the instance metadata service (IMDS) at `169.254.169.254`, which returns its configuration and, if it has a role, temporary credentials for that role. That is how applications on the instance get credentials without keys on disk.

- **IMDSv1** answers a simple GET. Any flaw that makes the server send a request to an address of the attacker's choosing, **server-side request forgery** (SSRF), or a reverse proxy that forwards to whatever `Host` the client names, returns the credentials to the attacker. That is the attack in this spine's recording, and in the Capital One breach.
- **IMDSv2** first requires a PUT request to get a session token, then the token in a header on every GET. A forwarded GET cannot do that, and the token response does not leave the instance when the hop limit is 1 (which also keeps containers on the host away from it).

Enforce it: `http_tokens = "required"` per instance (the lab's `iac/after`), the account-level default for new instances (EC2 "IMDS defaults" settings), an organisation policy that denies launching instances without it, and the CloudTrail field `ec2RoleDelivery` (next note) to find instances still handing out IMDSv1 credentials. Azure and Google Cloud have equivalent metadata services; Azure requires a `Metadata: true` header and Google a `Metadata-Flavor: Google` header, which blocks the simplest forwarded requests.

**Practice:**
- [ ] Explain, step by step, why a reverse proxy that forwards `Host: 169.254.169.254` gets credentials under IMDSv1 and not under IMDSv2
- [ ] Find the AWS CLI command that sets IMDSv2 as required on an existing instance (`aws ec2 modify-instance-metadata-options`)

---

## 4. Public Storage and Leaked Keys

> [!model] Mental model: a filing cabinet in the street
> A filing cabinet made public "for one file" is a filing cabinet in the street: someone will open every drawer. Searching the internet for open cloud storage is automated and constant.

**Storage**: S3 Block Public Access is on by default for new buckets since April 2023, but old buckets and explicit settings like the lab's `iac/before` remain. For sharing one file, use a **presigned URL** that expires (`aws s3 presign`), not a public bucket. Also watch EBS and RDS snapshots shared publicly, and Azure storage containers with anonymous access.

**Leaked keys**: long-lived access keys (`AKIA...`) pushed to a public repository are found by automated scanners within minutes. GitHub's secret scanning notifies AWS, which attaches a quarantine policy to the key, but attackers are often faster. Steps, in order:

1. **Deactivate the key** (do not delete it yet: you need its ID for the investigation).
2. **Check what it did**: CloudTrail by access key ID, in every region (attackers like starting crypto miners in regions you never use).
3. **Remove what the attacker created**: new users, keys, roles, instances, Lambda functions.
4. **Replace the key with a role** if at all possible, then delete the old key.

Removing the key from git history does not help once it was public: it is already copied. See [[Signed Commits & Secret Scanning]] for scanning before the push.

**Practice:**
- [ ] Write the response steps above as a checklist for a ticket, with the CLI command for steps 1 and 2
- [ ] Explain why `iac/after` keeps the bucket private and uses presigned URLs instead

---

## 5. Posture Scanning: Before and After Deployment

> [!model] Mental model: checking the plans and inspecting the building
> An architect's plans are checked before construction (cheap to change), and the finished building is inspected regularly (people make changes without telling the architect). Cloud posture is checked the same two ways.

- **Before deployment: infrastructure-as-code scanning.** Trivy (`trivy config`), Checkov and KICS read Terraform, CloudFormation, Kubernetes and Dockerfiles, and report misconfigurations against hundreds of built-in checks. Run them in the pipeline ([[Testing & Scanning Infrastructure Code]]) and in the editor. The lab's `posture.sh` runs Trivy offline on `iac/before` (13 failed checks) and `iac/after` (0, with two accepted findings marked inline).
- **After deployment: cloud security posture management (CSPM).** Prowler (open source; AWS, Azure, Google Cloud, Kubernetes, Microsoft 365) runs hundreds of checks against a live account, including the CIS benchmarks, using a read-only role. Providers have their own: AWS Security Hub, Microsoft Defender for Cloud, Google Security Command Center. Commercial platforms (Wiz, Orca, Prisma Cloud) add an attack-path view: which public resource can reach which credential and which data.

Judge findings by the attack path, not the scanner's label. In the lab, the only CRITICAL was unrestricted outbound traffic, while the two findings that together made the real breach possible (IMDSv1 and `s3:*`) were rated HIGH, next to "S3 encryption should use customer managed keys", which barely changes risk. Which finding lets a stranger reach what? Fix those first.

**Practice:**
- [ ] Run `./posture.sh iac/before` and order the 13 findings by how much each contributed to the breach in the recording
- [ ] Read the Prowler documentation and write the command that would scan an AWS account with the CIS benchmark, and the permissions its role needs

---

## 6. What You Will Stumble Upon at Work

- **Dozens of AWS accounts or Azure subscriptions** created by teams over the years, some forgotten. Posture tools are useless on accounts nobody connected to them.
- **"We need admin for the pipeline"**: the most common over-privilege. OIDC federation plus a narrow role per pipeline is the answer.
- **IMDSv1 still on old instances and launch templates.** CloudTrail's `ec2RoleDelivery` and the metadata-no-token metric tell you which ones still use it before you enforce v2.
- **Crypto-mining bills** after a leaked key: thousands of euros of GPU instances in a region nobody uses. Billing alerts and SCPs that deny unused regions limit the damage.
- **Posture dashboards with thousands of findings**, mostly low severity. Same lesson as S08: prioritise by exposure and attack path.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] `./posture.sh iac/before`
> ```text
> CRIT  AWS-0104  aws_security_group.web                     A security group rule should not allow unrestricted egress to any 
> HIGH  AWS-0028  aws_instance.web                           aws_instance should activate session tokens for Instance Metadata 
> HIGH  AWS-0086  aws_s3_bucket_public_access_block.exports  S3 Access block should block public ACL
> HIGH  AWS-0087  aws_s3_bucket_public_access_block.exports  S3 Access block should block public policy
> HIGH  AWS-0091  aws_s3_bucket_public_access_block.exports  S3 Access Block should Ignore Public ACL
> HIGH  AWS-0093  aws_s3_bucket_public_access_block.exports  S3 Access block should restrict public bucket to limit access
> HIGH  AWS-0107  aws_security_group.web                     Security groups should not allow unrestricted ingress to SSH or RD
> HIGH  AWS-0131  aws_instance.web                           Instance with unencrypted block device.
> HIGH  AWS-0132  aws_s3_bucket.exports                      S3 encryption should use Customer Managed Keys
> HIGH  AWS-0345  aws_iam_role_policy.web                    Disallow unrestricted S3 IAM Policies
> MEDI  AWS-0090  aws_s3_bucket.exports                      S3 Data should be versioned
> LOW   AWS-0089  aws_s3_bucket.exports                      S3 Bucket Logging
> LOW   AWS-0124  aws_security_group.web                     Missing description for security group rule.
>
> 13 failed checks: CRITICAL=1 HIGH=9 MEDIUM=1 LOW=2
> ```
> > [!note]- What it means
> > Thirteen problems found before anything was deployed. Four are one decision (the public access block turned off) and one is its consequence (the public bucket policy is not even a separate check). The breach path is AWS-0028 (IMDSv1) plus AWS-0345 (`s3:*`): a stolen instance credential that can read every bucket. Both are HIGH, the same label as "use a customer managed key", while the only CRITICAL is outbound traffic. The labels are a starting point; the attack path decides the order.

> [!output] `./posture.sh iac/after`
> ```text
> 0 failed checks: CRITICAL=0 HIGH=0 MEDIUM=0 LOW=0
> accepted inline:
>   iac/after/main.tf:33  AWS-0132
>   iac/after/main.tf:85  AWS-0104
> ```
> > [!note]- What it means
> > Every finding fixed, except two accepted on purpose: default S3 encryption instead of a customer managed key, and HTTPS egress to anywhere because the server needs package updates. Each has a comment above it in the code with the reason, who decided and when to revisit. Listing accepted findings matters: an ignore comment that nobody sees is how a temporary exception becomes permanent.

> [!output] Trivy's detail for AWS-0028 (excerpt)
> ```text
> AWS-0028 (HIGH): Instance does not require IMDS access to require a token.
> IMDS v2 (Instance Metadata Service) introduced session authentication tokens which improve security when talking to IMDS.
> To fully protect IMDS you need to enable session tokens by using <code>metadata_options</code> block and its <code>http_tokens</code> variable set to <code>required</code>.
>   78 ┌ resource "aws_instance" "web" {
>   83 │   # metadata_options not set: IMDSv1 allowed, so a request forwarded by a
>   84 │   # misconfigured proxy can read the role's credentials
>   85 └ }
> ```
> > [!note]- What it means
> > The check fires on what is missing, not on what is there: an `aws_instance` without a `metadata_options` block gets the provider's default, which allows IMDSv1. Three lines in `iac/after` (`http_tokens = "required"`, hop limit 1, endpoint enabled) close the path the attacker used. Defaults matter: much cloud misconfiguration is a setting nobody wrote down.

> [!output] `python3 ct.py who`
> ```text
> user pedro                                            87 events  00:44:20-00:57:44
>     services: ec2 80, elasticloadbalancing 3, monitoring 2, compute-optimizer 2
>     agents:   EC2ConsoleFrontend, console.ec2.amazonaws.com
> role MordorNginxStack-BankingWAFRole-9S3E0UAE1MM0/i-0317f6c6b66ae9c40  11 events  01:00:04-01:13:20
>     services: s3 11
>     agents:   aws-cli/1.18.136 (Darwin/19.5.0)
> AWSService ec2.amazonaws.com                           5 events  00:48:30-00:50:17
>     services: sts 5
>     agents:   ec2.amazonaws.com
> ```
> > [!note]- What it means
> > Three identities in the account. pedro is a person clicking in the EC2 console. EC2 itself assumed two instance roles when instances started. The third is the problem: the web server's role (the session name is the instance ID), whose only activity is 11 S3 calls from the AWS CLI on Darwin, which is macOS. A web proxy in EC2 does not run macOS: someone copied the role's credentials to a laptop. A WAF role with S3 read rights is also a permission it never needed.

---

## Self-Check Questions

> [!question]- 1. What are the three most common root causes of cloud breaches?
> Stolen or leaked credentials, over-broad permissions, and resources left public.

> [!question]- 2. Why should workloads use roles instead of access keys?
> Role credentials are temporary and delivered automatically; keys last until someone rotates them and leak easily.

> [!question]- 3. What does IAM Access Analyzer help with?
> Finding unused roles, keys and permissions, external access, and generating least-privilege policies from CloudTrail activity.

> [!question]- 4. What is the instance metadata service?
> A local endpoint (169.254.169.254) that gives an instance its configuration and its role's temporary credentials.

> [!question]- 5. How does IMDSv2 stop SSRF credential theft?
> It requires a session token from a PUT request first, which a forwarded GET cannot obtain; hop limit 1 keeps the token on the instance.

> [!question]- 6. What is the safe way to share one file from a private bucket?
> A presigned URL that expires.

> [!question]- 7. What is the first step when an access key leaks?
> Deactivate it, then investigate its activity in CloudTrail in every region.

> [!question]- 8. What is the difference between IaC scanning and CSPM?
> IaC scanning checks code before deployment; CSPM checks live accounts for misconfiguration and drift.

> [!question]- 9. Name an open-source CSPM tool.
> Prowler.

> [!question]- 10. Why not fix posture findings in severity order?
> Labels do not know your attack paths; findings that let an outsider reach credentials or data come first.

---

## Quick Cheat Sheet

| Goal | Command or setting |
| :--- | :--- |
| Scan Terraform | `./posture.sh iac/before` or `trivy config DIR` |
| Accept a finding in code | `#trivy:ignore:AWS-0132` directly above the block, with a reason |
| Require IMDSv2 (Terraform) | `metadata_options { http_tokens = "required", http_put_response_hop_limit = 1 }` |
| Require IMDSv2 (CLI) | `aws ec2 modify-instance-metadata-options --instance-id ID --http-tokens required` |
| Share one object | `aws s3 presign s3://BUCKET/KEY --expires-in 3600` |
| Deactivate a key | `aws iam update-access-key --user-name U --access-key-id AKIA... --status Inactive` |
| Scan a live account | `prowler aws --compliance cis_4.0_aws` (check the docs for the current name) |

---

## Connections

- **Parent:** [[S09 - Web & Cloud Security]]
- **Previous:** [[WAF Tuning, Headers & API Security]]
- **Next:** [[Cloud Audit Logs & Detecting Cloud Attacks]]
- **Related:** [[AWS Accounts, IAM & Organizations]], [[AWS Managed Services, Cost & Shared Responsibility]], [[Testing & Scanning Infrastructure Code]], [[Entra ID & Hybrid Identity]], [[Signed Commits & Secret Scanning]]
