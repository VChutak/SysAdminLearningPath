---
title: "Cloud Basics"
parent: "[[22 - Cloud & Virtualization]]"
status: sub-node
difficulty: medium
aliases:
  - "Cloud Fundamentals"
tags: [devops, linux, cloud, aws, azure, iam, storage, cloud-basics]
category: Linux Roadmap
verified: 2026-12-14
---

# Cloud Basics: VMs, IAM, Storage (AWS/Azure)

**Parent:** [[22 - Cloud & Virtualization]]

> [!info] Sub-Node
> [[Virtualization: KVM & libvirt|KVM & libvirt]] covered virtualization on a single host you directly manage. This note is the conceptual bridge from that to a **public cloud provider** — AWS and Azure specifically, since those are the two most commonly encountered in real job postings — where the same core idea (a VM running on a hypervisor) is wrapped in a much larger platform of managed services, identity controls, and storage tiers. This is a map of the vocabulary and mental models, not a hands-on walkthrough of either console — the goal is recognizing what something is called and roughly what it's for, so an actual job or a free-tier account becomes navigable rather than overwhelming.

---

## 1. The Core Reframe: Renting Infrastructure Instead of Owning It

> [!model] Mental model: renting infrastructure through an API
> The cloud does not change what servers, disks and networks are; it changes **how you get them**: by API call, in minutes, billed by use. That brings new jobs: identity and access (IAM) decides who may call which API, networks are software you define, and managed services move routine work (patching a database, running a load balancer) to the provider, in exchange for less control and a bill to watch.

Everything covered so far in [[22 - Cloud & Virtualization]] assumes physical hardware a sysadmin can touch, or at minimum, a single host running KVM that they fully control. Public cloud inverts this: the actual physical servers belong to the provider (AWS, Azure, GCP), and what's rented is a slice of that capacity — a VM, some storage, a network — build on **hypervisors functionally very similar to KVM, run by the provider, that the customer never sees or administers directly**. The sysadmin's job shifts from "manage physical machines" to "correctly configure what the provider's platform offers," which is a different, though related, skill set.

| Traditional on-prem | Public cloud |
| :--- | :--- |
| Buy/own physical servers | Rent compute capacity, billed by usage |
| Full control over the hypervisor itself | The hypervisor is the provider's, invisible to you |
| Capacity planning means literally ordering hardware | Capacity is requested and released on demand, in minutes |
| Networking is physical cabling/switches you manage | Networking is software-defined, configured via API/console |

---

## 2. Compute — Virtual Machines by Another Name

| Concept | AWS name | Azure name |
| :--- | :--- | :--- |
| A virtual machine | **EC2 instance** | **Virtual Machine (VM)** |
| The VM's "size" (CPU/RAM combination) | **Instance type** (e.g. `t3.micro`) | **VM size** (e.g. `Standard_B1s`) |
| The disk image an instance boots from | **AMI** (Amazon Machine Image) | **VM Image** |

Conceptually, none of this is new — an EC2 instance or Azure VM is still, under the hood, a VM running on a hypervisor, booting from a disk image, exactly like the KVM VMs already covered, just managed through the provider's API/console rather than `virsh`. The genuinely new vocabulary is mostly just the provider-specific naming on top of ideas already learned.

```bash
# The AWS CLI equivalent of "list my running VMs" — conceptually the same as `virsh list`
aws ec2 describe-instances
```

---

## 3. IAM — Identity and Access Management

**IAM** is the cloud's answer to "who is allowed to do what" — the direct cloud-scale analog of [[Sudoers & PAM]]'s local sudo/PAM model, just applied to an entire cloud account's resources (launching VMs, reading storage, deleting a database) rather than to commands on one single Linux host.

- **Users**: an individual identity (a person, or a specific application) that can authenticate.
- **Roles**: a set of permissions that can be *assumed* temporarily — critically, a VM itself can be assigned a role, letting an application running on it access other cloud resources (reading from storage, for instance) **without ever needing a long-lived, hardcoded credential stored on the VM itself**.
- **Policies**: the actual, explicit, usually JSON-formatted documents defining exactly which actions are allowed or denied on which resources.

```json
{
  "Effect": "Allow",
  "Action": "s3:GetObject",
  "Resource": "arn:aws:s3:::my-backup-bucket/*"
}
```

> [!warning] The single most important real IAM principle: least privilege, and never hardcoded long-lived credentials on a server
> This is the direct cloud-scale restatement of the same "scoped sudo, never blanket `NOPASSWD: ALL`" argument already made in [[Sudoers & PAM]] — granting a VM or application only the exact specific permissions it actually needs (read access to one specific storage location, say) rather than broad administrative access "to be safe," and using **roles assumed by the VM itself** rather than embedding a long-lived access key directly in application code or a config file on disk, is the standard, expected real-world practice. A leaked hardcoded cloud credential in a public code repository is one of the most common, well-documented real security incident categories in cloud environments — almost always traceable directly back to this exact IAM anti-pattern.

### 3.1 Modern practice: identities for people and for machines

| Who | Old way | Current practice |
| :--- | :--- | :--- |
| **People** (you, your team) | An IAM user each, with a password and long-lived access keys in `~/.aws/credentials` | **Single sign-on**: AWS IAM Identity Center or Microsoft Entra ID, MFA, temporary credentials (`aws configure sso`, then `aws sso login`; `az login`) |
| **Servers** (VMs) | Access keys copied onto the VM | An **instance role** (AWS) or **managed identity** (Azure); the SDK picks up short-lived credentials automatically |
| **Pipelines** (CI/CD) | Keys stored as CI secrets | **OIDC federation**: the CI job exchanges its own signed token for a short-lived role session (GitHub Actions, GitLab CI) |
| **Root / global admin** | Used for daily work | Locked away with MFA, used only for the few tasks that need it |

```bash
aws sts get-caller-identity          # "who am I right now?": the first command on any unfamiliar account
```

**Instance metadata (IMDS)** is how a VM learns its identity and gets its role credentials, at `169.254.169.254`. Require **IMDSv2** (session tokens), which blocks the classic attack where a vulnerable web app is tricked into fetching credentials from that address (SSRF):
```bash
# On the instance: IMDSv2 needs a token first
TOKEN=$(curl -sX PUT http://169.254.169.254/latest/api/token -H "X-aws-ec2-metadata-token-ttl-seconds: 300")
curl -s -H "X-aws-ec2-metadata-token: $TOKEN" http://169.254.169.254/latest/meta-data/instance-id
# From your laptop: make tokens mandatory on an existing instance (new launch templates should set it)
aws ec2 modify-instance-metadata-options --instance-id i-0123456789abcdef0 --http-tokens required
```

**Practice:**

- [ ] Create a free-tier account on AWS or Azure and launch a single small VM, connecting to it the same way you would any other Linux server
- [ ] Create an IAM role with a narrowly-scoped policy (read-only access to one specific storage location) and attach it to that VM, rather than using a hardcoded access key
- [ ] Log in to the CLI with SSO (`aws configure sso` / `az login`) instead of access keys, and run `aws sts get-caller-identity`
- [ ] On the VM, read the instance ID through IMDSv2 with a token, then set `--http-tokens required` and show that a request without a token fails

---

## 4. Storage — Several Genuinely Different Tiers, Not Interchangeable

Cloud storage isn't one single thing — it's several distinct services, each suited to a different access pattern, and confusing them is a common real mistake:

| Type | AWS name | Azure name | What it's actually for |
| :--- | :--- | :--- | :--- |
| **Block storage** | EBS (Elastic Block Store) | Managed Disks | A virtual hard drive attached to one specific VM — exactly analogous to the qcow2 disks already covered in [[Virtualization: KVM & libvirt]], just provider-managed instead of a local file |
| **Object storage** | S3 (Simple Storage Service) | Blob Storage | Storing files/objects accessed over HTTP(S), not mounted as a filesystem at all — backups, static website assets, large datasets; conceptually closer to a key-value store of files than a traditional disk |
| **File storage** | EFS (Elastic File System) | Azure Files | A network filesystem (NFS/SMB) that can be mounted by multiple VMs simultaneously — for genuinely shared file access across several instances at once |

> [!tip] The practical test: "does this need to be mounted as a disk by one VM, shared across many VMs, or just fetched/stored over HTTP?"
> This single question resolves most real confusion about which storage tier to reach for. An application's own root OS disk is always block storage (EBS/Managed Disks). Static assets, backups, and large datasets accessed by key rather than mounted as a filesystem path belong in object storage (S3/Blob). A shared directory that multiple separate VMs all need to read/write simultaneously belongs in file storage (EFS/Azure Files) — reaching for block storage for that last case specifically doesn't work, since a traditional block-storage volume is designed to be attached to exactly one VM at a time.

**Practice:**

- [ ] Create one object-storage bucket/container and one block-storage volume, and articulate in your own words why each is suited to a different use case

---

## 5. Networking — The Software-Defined Equivalent of a Physical Network

| Concept | AWS name | Azure name | Directly analogous to |
| :--- | :--- | :--- | :--- |
| An isolated private network | **VPC** (Virtual Private Cloud) | **VNet** (Virtual Network) | A subnet/network segment, same concepts as [[Subnetting]]/[[IP Routing]] |
| A subdivision within it | **Subnet** | **Subnet** | Exactly the same subnetting concepts already covered, CIDR notation and all |
| A firewall applied to instances | **Security Group** | **Network Security Group (NSG)** | Conceptually similar to `iptables`/`firewalld` rules, just applied at the cloud platform level rather than inside the guest OS |

The genuinely reassuring point here: the actual networking *concepts* — subnets, CIDR ranges, routing, firewall rules — are **identical** to what's already been covered in [[Subnetting]], [[IP Routing]], and [[Ethernet & ARP/RARP|Ethernet and ARP]]. A VPC/VNet is still fundamentally a subnet with a CIDR range; a Security Group is still fundamentally an allow/deny firewall rule set. What's new is purely the management interface (API/console instead of `ip`/`iptables` commands) and the specific provider vocabulary layered on top — not a different set of underlying principles to learn from scratch.

### 5.1 Reaching instances: from public SSH to identity-based access

Giving every VM a public IP with port 22 open to `0.0.0.0/0` is the pattern to avoid; internet-wide scanners find a new SSH port within minutes. In order of increasing modernity:

| Approach | What you do | Notes |
| :--- | :--- | :--- |
| **Bastion host** | One small public instance; private instances accept SSH only from its security group; `ssh -J bastion private-host` | Still common; harden it as in [[SSH & Tunneling]] Section 4.1 |
| **Mesh VPN** | Instances join Tailscale/NetBird; no public SSH at all | [[VPN & Overlay Networking]] Section 2.6 |
| **AWS Systems Manager Session Manager** | SSM agent on the instance + role `AmazonSSMManagedInstanceCore`; `aws ssm start-session --target i-0123…` (needs the session-manager plugin locally) | **No inbound port**, no SSH keys, sessions logged to CloudWatch/S3; can also tunnel SSH and ports |
| **EC2 Instance Connect Endpoint** | `aws ec2-instance-connect ssh --instance-id i-0123… --connection-type eice` | SSH to private instances through an AWS-managed endpoint, controlled by IAM |
| **Azure Bastion / Google IAP** | Azure Bastion service; `gcloud compute ssh VM --tunnel-through-iap` | The same idea on the other clouds |

The common thread: access is granted by **identity and policy** (IAM, SSO, MFA) and every session is logged, instead of by "who holds a key and can reach port 22".

**Practice:**

- [ ] Create a VPC/VNet with a subnet and a Security Group/NSG, and map each concept back explicitly to the matching term from [[Subnetting]] and [[IP Routing]]
- [ ] Connect to the VM with Session Manager (or Azure Bastion / IAP) and then remove the inbound port 22 rule from its security group

---

## 6. Managed Services — The Thing Cloud Actually Adds Beyond "Someone Else's VMs"

Beyond simply renting VMs (which is really just KVM-at-scale with a different interface), the genuinely distinctive value cloud providers add is **managed services** — a database, a load balancer, a message queue — where the provider handles patching, scaling, and failover automatically, and the customer interacts with it as a service rather than administering the underlying server(s) running it at all.

- **RDS** (AWS) / **Azure SQL Database**: a managed relational database — patching ([[Patch Management]]'s whole concern), backups, and failover are handled by the provider, removing an entire category of ongoing sysadmin work for that specific database.
- **Load Balancers** (AWS ELB / Azure Load Balancer): the managed-service equivalent of [[Web Servers & Reverse Proxy]]'s HAProxy, just operated by the provider rather than a server the customer patches and maintains themselves.
- **Managed Kubernetes** (EKS / AKS): exactly the [[Kubernetes Basics]] control plane already covered, with the provider operating the control plane specifically, leaving the customer responsible mainly for worker-node-level and application-level concerns, not etcd/API-server administration.

This is the real, substantive tradeoff worth understanding clearly: a managed service costs more directly in billing than self-hosting the equivalent on a raw VM, in exchange for genuinely removing operational burden (patching, high-availability failover, backup management) that would otherwise fall on the sysadmin's own time and attention.

---

> [!lab] Lab `cloud-imds`: Talk to instance metadata the IMDSv2 way, and write a least-privilege policy
> This machine has a stand-in for the cloud metadata service on `169.254.169.254`. It requires IMDSv2, so a request without a token gets 401. Write `/usr/local/bin/instance-info` to fetch a token and print `instance-id=…`, `region=…` and `role=…` (the attached IAM role's name), never its keys. Then write `/root/cloud/reports-read.json`, an IAM policy that only lets the role list the bucket `lab-reports` and read its objects.
>
> ```bash
> lab setup cloud-imds
> lab shell
> lab check cloud-imds
> ```
>
> - [ ] Lab `cloud-imds` passed

## 7. What You Will Actually Encounter at Work

- **Being handed access to an existing AWS/Azure account** with no documentation, and needing to understand what's actually running — `aws ec2 describe-instances` / the Azure equivalent, combined with checking IAM roles actually attached to each resource, is the practical first-orientation step, directly analogous to running `virsh list --all` on an unfamiliar KVM host.
- **A leaked or overly broad IAM credential** causing a real security incident — reviewing least-privilege scoping (Section 3) on existing roles/policies is a routine, recurring security-hardening task, not a one-time initial setup step.
- **Choosing the wrong storage tier for a task** — mounting what should be shared file storage as several separate block volumes with manual sync scripts between them, for instance, instead of simply using EFS/Azure Files as designed for exactly that access pattern.
- **An unexpectedly large cloud bill**, often traced to forgotten/unused running instances, over-provisioned storage, or a managed service's convenience cost not being weighed against actual usage — cost awareness is a genuinely routine, ongoing part of real cloud sysadmin work, not a one-time budgeting exercise.
- **Translating on-prem KVM/libvirt experience directly into cloud terminology** during an interview or a new job — recognizing that an EC2 instance, a VPC, and a Security Group are the exact same underlying concepts as a KVM VM, a subnet, and a firewall rule set, just renamed and exposed through a different management interface, is often the single fastest way to feel oriented in an unfamiliar cloud console.

**Practice:**

- [ ] Review the provider's billing dashboard for your free-tier account and identify what, if anything, would actually cost money at a larger scale

---

## 8. Advanced / Troubleshooting

- **Multi-cloud and cloud-agnostic tooling**: [[Terraform Intro|Infrastructure as Code: Terraform Intro]]'s provider model is precisely what makes managing AWS, Azure, and on-prem KVM through one consistent workflow genuinely practical, rather than learning each provider's own bespoke CLI/console in isolation for every single task.
- **Spot/preemptible instances**: significantly discounted compute capacity the provider can reclaim with little notice when it's needed elsewhere — suitable for fault-tolerant, interruptible workloads (batch processing, some CI/CD runners), but a real operational mismatch if mistakenly used for something that genuinely needs to stay running continuously.
- **Reserved/committed-use pricing**: committing in advance to a certain amount of usage over a period (a year, typically) in exchange for a substantial discount versus on-demand pricing — a cost-optimization lever specifically worth knowing exists for genuinely steady-state, predictable workloads.
- **Cross-account/cross-subscription IAM boundaries**: larger organizations commonly split workloads across multiple separate AWS accounts/Azure subscriptions specifically as a security and billing isolation boundary, with IAM roles then explicitly granting access *across* those boundaries where genuinely needed — a more advanced IAM pattern than the single-account model this note otherwise focuses on.
- **The shared responsibility model**: cloud providers are explicitly responsible for security *of* the cloud (physical security, hypervisor isolation) while the customer remains responsible for security *in* the cloud (IAM configuration, OS-level patching inside their own VMs, application security) — a foundational concept worth internalizing early, since it directly clarifies which hardening/patching responsibilities from earlier in this roadmap ([[CIS Baselines & OpenSCAP]], [[Patch Management]]) don't simply disappear just because a workload moved to the cloud.

---

## Self-Check Questions

> [!question]- 1. What does the cloud change about servers, and what does it leave the same?
> It changes how you get them: by API call, in minutes, billed by use, on a hypervisor you never see. A VM, a disk image, a subnet and a firewall rule are the same concepts you already know.

> [!question]- 2. Give the AWS and Azure names for a VM, its size and the image it boots from.
> AWS: EC2 instance, instance type (e.g. `t3.micro`), AMI. Azure: Virtual Machine, VM size (e.g. `Standard_B1s`), VM image.

> [!question]- 3. In IAM, what is the difference between a user, a role and a policy?
> A user is a lasting identity that signs in. A role is a set of permissions assumed temporarily, by a person or by a VM. A policy is the (usually JSON) document that allows or denies specific actions on specific resources.

> [!question]- 4. An application on a VM needs to read one storage bucket. How should it get credentials?
> Through an instance role (AWS) or managed identity (Azure) that allows only that read on that bucket. The SDK picks up short-lived credentials automatically, so no access key is ever copied onto the server.

> [!question]- 5. How do people and CI pipelines sign in under current practice?
> People: single sign-on with MFA and temporary credentials (`aws sso login`). Pipelines: OIDC federation, where the CI job swaps its own signed token for a short-lived role session. No long-lived keys in either case.

> [!question]- 6. What is the first command to run on an unfamiliar AWS account?
> `aws sts get-caller-identity`: it shows which identity and account your credentials belong to.

> [!question]- 7. What is IMDS, and why require IMDSv2?
> The instance metadata service at `169.254.169.254`, where a VM learns its identity and fetches its role credentials. IMDSv2 requires a session token obtained with a PUT, which blocks the attack where a vulnerable web app is tricked into fetching the credentials for an attacker.

> [!question]- 8. Block, object or file storage: which one for a VM's root disk, for backups, and for a directory several VMs share?
> Root disk: block (EBS / Managed Disks). Backups and static assets: object (S3 / Blob Storage), fetched over HTTPS by key. Shared directory: file (EFS / Azure Files), mounted over NFS or SMB by many VMs.

> [!question]- 9. What are a VPC and a security group, in terms you already know?
> A VPC (Azure VNet) is an isolated network with subnets and routes, the same CIDR maths as on premises. A security group (Azure NSG) is a firewall applied by the platform to instances, like firewalld rules outside the guest.

> [!question]- 10. Why avoid a public IP with port 22 open to `0.0.0.0/0`, and what replaces it?
> Scanners find it within minutes. Use a bastion host (`ssh -J`), a mesh VPN, or identity-based access with no inbound port: AWS Session Manager, EC2 Instance Connect Endpoint, Azure Bastion or Google IAP.

> [!question]- 11. What is the real trade-off of a managed service such as RDS?
> You pay more on the bill, and in return the provider does the patching, backups and failover. You still own the schema, the queries, the access rules and the cost.

> [!question]- 12. In managed Kubernetes (EKS, AKS), what does the provider run and what is still yours?
> The provider runs the control plane. The worker nodes (unless you use a serverless node option), the workloads and their configuration are still yours.

---

## Quick Cheat Sheet

| Concept | AWS | Azure |
| :--- | :--- | :--- |
| VM / size / image | EC2 instance / instance type / AMI | VM / VM size / VM image |
| Private network / firewall | VPC + subnets / security group | VNet + subnets / NSG |
| Block / object / file storage | EBS / S3 / EFS | Managed Disks / Blob Storage / Azure Files |
| Machine identity | instance role | managed identity |
| People sign-in | IAM Identity Center (`aws sso login`) | Entra ID (`az login`) |
| Managed DB / LB / Kubernetes | RDS / ELB / EKS | Azure SQL / Load Balancer / AKS |
| No-port shell access | Session Manager (`aws ssm start-session --target ID`) | Azure Bastion |

| Task | Command |
| :--- | :--- |
| Who am I | `aws sts get-caller-identity` |
| List instances | `aws ec2 describe-instances` |
| IMDSv2 token | `TOKEN=$(curl -sX PUT http://169.254.169.254/latest/api/token -H "X-aws-ec2-metadata-token-ttl-seconds: 300")` |
| Metadata with token | `curl -s -H "X-aws-ec2-metadata-token: $TOKEN" http://169.254.169.254/latest/meta-data/instance-id` |
| Require IMDSv2 | `aws ec2 modify-instance-metadata-options --instance-id ID --http-tokens required` |

---

## Connections
- **Parent Node:** [[22 - Cloud & Virtualization]]
- **Related Notes:** [[Virtualization: KVM & libvirt]], [[Terraform Intro|Infrastructure as Code: Terraform Intro]], [[Sudoers & PAM]], [[Subnetting]], [[IP Routing]], [[Kubernetes Basics]], [[Web Servers & Reverse Proxy]], [[Patch Management]], [[CIS Baselines & OpenSCAP]]
