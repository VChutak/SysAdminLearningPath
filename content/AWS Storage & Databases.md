---
title: "AWS Storage & Databases"
parent: "[[D11 - A Cloud Provider (AWS)]]"
order: 4
status: sub-node
difficulty: medium
aliases:
  - "Amazon S3"
  - "S3"
  - "EBS"
  - "Amazon RDS"
  - "AWS Backup"
tags: [devops, aws, s3, ebs, rds, backups]
category: DevOps Roadmap
verified: 2026-12-17
---

# AWS Storage & Databases

**Parent:** [[D11 - A Cloud Provider (AWS)]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> AWS has a storage service for every shape of data: S3 for objects, EBS for an instance's disks, EFS for shared file systems, and managed databases so you do not run PostgreSQL yourself. The operator's job is the same as on Linux: keep data private, encrypted and backed up, and practise restoring it. This note locks down an S3 bucket, deletes a file and gets it back from a previous version, snapshots a volume, and creates a PostgreSQL database that refuses to be deleted.

> [!abstract] What you will be able to do after this note
> - Choose between S3, EBS, EFS and instance storage
> - Create S3 buckets that are private, encrypted and versioned, with lifecycle rules for cost
> - Recover a deleted or overwritten S3 object from its versions
> - Snapshot EBS volumes and RDS databases, and plan backups with AWS Backup
> - Run RDS with encryption, Multi-AZ, automated backups, deletion protection and a managed password

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **AWS Solutions Architect Associate** | Storage and database services, data protection, resilient and cost-optimized design |
> | **AWS CloudOps Engineer Associate** | Reliability and business continuity: backups, snapshots, restores, S3 lifecycle |

---

## 0. Set Up a Practice Area

moto, the AWS CLI and the Terraform project (`storage.tf`) from the earlier notes.

> [!note] Lab detail
> moto stores S3 objects and versions for real, so the versioning test below is a true test of the API. RDS and EBS exist only as records (no database runs, no disk exists), and moto accepted a public bucket policy that real AWS would refuse (see section 2).

---

## 1. Which Storage

> [!model] Mental model: objects, blocks or files: pick by how the data is used
> S3 stores **objects**: whole files read and written over an API, practically without limit, from anywhere. EBS is a **block** disk attached to one instance in one Availability Zone, like a local drive. EFS is a shared **file system** many instances mount at once. Instance storage is fast but disappears with the instance. Choose by how the data is accessed, then protect it: versioning, snapshots, and backups in another account or Region.

| Service | What | Like on Linux | Use for |
| :--- | :--- | :--- | :--- |
| **S3** | Objects (files) by key in buckets, over HTTPS | A web server's document root, at any size | Artifacts, backups, logs, static sites, data lakes |
| **EBS** | Block volumes attached to one instance (in one AZ) | A disk you partition and mount | Root disks, databases on EC2 |
| **Instance store** | Disks physically on the host | A local NVMe that is wiped when the VM moves | Caches, scratch space |
| **EFS** | Managed NFS shared by many instances | An NFS server ([[NFS, autofs & Samba]]) | Shared files for several servers or pods |
| **RDS / Aurora** | Managed relational databases | PostgreSQL or MySQL you no longer patch | Application databases |
| **DynamoDB** | Managed key-value and document database | Nothing built in | High-scale lookups, sessions |

---

## 2. S3 Buckets Done Right

```hcl
resource "aws_s3_bucket" "artifacts" {
  bucket = "shop-${var.environment}-artifacts-123456789012"   # names are global: add account or a suffix
}

resource "aws_s3_bucket_public_access_block" "artifacts" {
  bucket                  = aws_s3_bucket.artifacts.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_versioning" "artifacts" {
  bucket = aws_s3_bucket.artifacts.id
  versioning_configuration { status = "Enabled" }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "artifacts" {
  bucket = aws_s3_bucket.artifacts.id
  rule {
    apply_server_side_encryption_by_default { sse_algorithm = "aws:kms" }
  }
}
```

- **Block Public Access**: all four settings on. New buckets have it on by default, and an account-level setting can enforce it everywhere. Public websites belong behind CloudFront with origin access control, not in a public bucket.
- **Encryption**: all new objects are encrypted with S3-managed keys by default. `aws:kms` uses a KMS key, which adds an audit trail of every decryption and a second permission (`kms:Decrypt`) that an attacker must also have.
- **Versioning**: every overwrite and delete keeps the previous version. It is your protection against mistakes and ransomware, together with **Object Lock** (write-once retention) for backups.
- **Bucket names are global** across all AWS customers and appear in URLs. Do not put secrets or customer names in them.

```text
$ aws s3api get-bucket-versioning --bucket shop-lab-artifacts
{
    "Status": "Enabled"
}
$ aws s3api get-public-access-block --bucket shop-lab-artifacts
{
    "PublicAccessBlockConfiguration": {
        "BlockPublicAcls": true,
        "IgnorePublicAcls": true,
        "BlockPublicPolicy": true,
        "RestrictPublicBuckets": true
    }
}
```

> [!warning] An emulator gap
> With `BlockPublicPolicy` on, moto still accepted a bucket policy granting `s3:GetObject` to `"Principal": "*"`. Real AWS rejects such a policy with `AccessDenied` while the block is on. The setting is exactly what prevents a well-meant "temporary" public policy from exposing data.

Give access to other accounts or services with a bucket policy that names them, and limit by organization (`aws:PrincipalOrgID`) or VPC endpoint (`aws:SourceVpce`). For a one-off download, a **presigned URL** grants access to one object for a limited time:

```text
$ aws s3 presign s3://shop-staging-artifacts-123456789012/config/app.conf --expires-in 300
http://127.0.0.1:5000/shop-staging-artifacts-123456789012/config/app.conf?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=...&X-Amz-Date=20261217T041310Z&X-Amz-Expires=300&X-Amz-SignedHeaders=host&X-Amz-Signature=...
```

Anyone with the URL can download that object for five minutes; it carries the signer's permissions, so treat it like a short-lived password.

**Practice:**

- [ ] Create a bucket with all four public access settings, KMS encryption and versioning

---

## 3. Getting a Deleted File Back

`config/app.conf` was uploaded twice (`config v1`, then `config v2`) and then deleted:

```text
$ aws s3 rm s3://shop-lab-artifacts/config/app.conf
delete: s3://shop-lab-artifacts/config/app.conf
$ aws s3 ls s3://shop-lab-artifacts/config/
(nothing; exit code 1)
$ aws s3api list-object-versions --bucket shop-lab-artifacts --prefix config/app.conf \
    --query '{versions:Versions[].[VersionId,IsLatest,Size],markers:DeleteMarkers[].[VersionId,IsLatest]}'
{
    "versions": [
        ["41c92cb3-98b8-4982-84d4-4578e4da5db3", false, 10],
        ["9976fd40-cc6e-49bb-b893-c24b9b9965e2", false, 10]
    ],
    "markers": [
        ["080219a8-1c57-4a2b-a4c7-358abac5592b", true]
    ]
}
```

(Output reformatted.) With versioning, a delete adds a **delete marker** as the latest version; both earlier versions are still there. Deleting the marker brings the object back:

```text
$ aws s3api delete-object --bucket shop-lab-artifacts --key config/app.conf --version-id 080219a8-1c57-4a2b-a4c7-358abac5592b
$ aws s3 cp s3://shop-lab-artifacts/config/app.conf -
config v2
```

To restore an older version instead, copy it over the current one (`aws s3api copy-object --copy-source bucket/key?versionId=...`). Deleting a specific version ID is permanent: limit `s3:DeleteObjectVersion` to almost nobody, and require MFA delete or Object Lock for backups.

Old versions cost storage. A **lifecycle rule** moves them to cheaper classes and expires them:

```hcl
resource "aws_s3_bucket_lifecycle_configuration" "artifacts" {
  bucket = aws_s3_bucket.artifacts.id
  rule {
    id     = "old-versions"
    status = "Enabled"
    filter {}
    noncurrent_version_transition {
      noncurrent_days = 30
      storage_class   = "STANDARD_IA"
    }
    noncurrent_version_expiration { noncurrent_days = 90 }
  }
}
```

Storage classes from expensive to cheap: Standard, Intelligent-Tiering (moves objects automatically), Standard-IA and One Zone-IA (infrequent access, retrieval fee), Glacier Instant Retrieval, Glacier Flexible Retrieval (minutes to hours), Glacier Deep Archive (hours, cheapest).

**Practice:**

- [ ] Overwrite and delete an object, list its versions, and restore it by removing the delete marker
- [ ] Add a lifecycle rule for noncurrent versions

---

## 4. EBS Volumes and Snapshots

EBS volumes live in one AZ and attach to instances in that AZ. `gp3` is the general-purpose default (baseline performance, raise IOPS and throughput separately); `io2` is for databases that need guaranteed IOPS. Snapshots are incremental copies stored regionally (in S3 behind the scenes), so a volume can be recreated in any AZ:

```text
$ aws ec2 create-snapshot --volume-id vol-b279ff357f813b053 --description 'data before resize'
snap-61593a5af9cae5d28	completed	50	True
```

A 50 GiB encrypted snapshot. Snapshots are crash-consistent, like pulling the power cord: databases recover, but for application consistency stop writes or use the application's own backup (see [[Snapshots & Restore Testing]]). Turn on **EBS encryption by default** per region so no unencrypted volume is ever created. Snapshots that nobody deletes are a quiet cost: lifecycle them with Data Lifecycle Manager or AWS Backup.

**Practice:**

- [ ] Snapshot an EBS volume and explain what crash-consistent means

---

## 5. Managed Databases: RDS

RDS runs PostgreSQL, MySQL, MariaDB, Oracle or SQL Server for you: installation, patching, backups, failover. You still own the schema, queries, parameters, sizing and access.

```hcl
resource "aws_db_instance" "main" {
  identifier                  = "shop-${var.environment}"
  engine                      = "postgres"
  engine_version              = "17"
  instance_class              = "db.t4g.micro"
  allocated_storage           = 20
  storage_encrypted           = true
  username                    = "shop"
  manage_master_user_password = true    # password in Secrets Manager, not in state
  db_subnet_group_name        = aws_db_subnet_group.main.name    # private subnets
  vpc_security_group_ids      = [aws_security_group.db.id]       # 5432 from the app only
  multi_az                    = false   # true in production
  backup_retention_period     = 7
  deletion_protection         = true
  skip_final_snapshot         = false
  final_snapshot_identifier   = "shop-${var.environment}-final"
}
```

```text
$ aws rds describe-db-instances --db-instance-identifier shop-staging \
    --query "DBInstances[0].[Engine,EngineVersion,DBInstanceClass,MultiAZ,StorageEncrypted,BackupRetentionPeriod,DeletionProtection,PubliclyAccessible]" --output text
postgres	17	db.t4g.micro	False	True	7	True	False

$ aws rds delete-db-instance --db-instance-identifier shop-staging --skip-final-snapshot
aws: [ERROR]: An error occurred (InvalidParameterCombination) when calling the DeleteDBInstance operation: Cannot delete protected DB Instance, please disable deletion protection and try again.

$ aws rds create-db-snapshot --db-instance-identifier shop-staging --db-snapshot-identifier shop-staging-before-upgrade
shop-staging-before-upgrade	available	True
```

- **`manage_master_user_password`** stores the password in Secrets Manager and rotates it. If you set `password` in Terraform instead, it sits in plain text in the state file and in the JSON of every plan: the capstone check found exactly that in a test plan (`"password": "Sup3rSecret!"`).
- **Multi-AZ** keeps a synchronous standby in another AZ and fails over in about a minute or two. It is for availability, not for reading; use read replicas to spread reads.
- **Automated backups** plus transaction logs give point-in-time restore to any second in the retention window. A restore always creates a new instance; you then point the app at it.
- **Deletion protection** and a final snapshot protect against `terraform destroy` in the wrong folder.
- **Aurora** is AWS's own PostgreSQL- and MySQL-compatible engine with shared storage across three AZs and faster failover; Aurora Serverless scales capacity automatically.

Major version upgrades need planning (test on a snapshot restore, check extensions); minor versions can be applied in a maintenance window.

> [!warning] Not run in the lab
> Point-in-time restore, Multi-AZ failover, read replicas and connecting to the database were not tested: moto runs no database engine.

**Practice:**

- [ ] Create an RDS instance with a managed password, encryption, backups and deletion protection, then try to delete it
- [ ] Write down your restore steps for the database and estimate how long they take

---

## 6. AWS Backup

AWS Backup puts EBS, RDS, EFS, DynamoDB, S3 and more under one policy: a **backup plan** (schedule, retention, copy to another region or account) applied by tag (`backup=daily`). **Vault Lock** makes backups immutable, even for administrators, which is what protects against an attacker who has taken over the account. Copying backups to a separate account in the organization is the cloud version of an off-site copy ([[Backups]]): 3-2-1 still applies.

And as on Linux: a backup is only real once you have restored from it. Schedule restore tests (AWS Backup has restore testing plans) and time them against your recovery time objective.

> [!warning] Not run in the lab
> AWS Backup plans, vaults and restore testing were not tested.

---

## 7. What You Will Stumble Upon at Work

- **A bucket made public "for a minute"** for a partner. Use a presigned URL or a policy naming their account.
- **`AccessDenied` on an object you are allowed to read**: it is encrypted with a KMS key your role may not use.
- **Unversioned buckets** where a script's bug deleted everything.
- **Database passwords in Terraform state**, which is then readable by everyone with state access.
- **Unattached EBS volumes and years of snapshots** on the bill (the next note finds one).
- **RDS storage full**: turn on storage autoscaling and alarm on free storage space.
- **Restores that nobody has tried** until the incident.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] The file is gone from the listing. Is the data gone?
> ```text
> "versions": [
>     ["41c92cb3-98b8-4982-84d4-4578e4da5db3", false, 10],
>     ["9976fd40-cc6e-49bb-b893-c24b9b9965e2", false, 10]
> ],
> "markers": [
>     ["080219a8-1c57-4a2b-a4c7-358abac5592b", true]
> ]
> ```
> No. The bucket is versioned, so the delete only added a delete marker as the latest version. Both earlier versions remain. Delete the marker (by its version ID) and the newest real version is current again.

> [!output] Why did the delete fail, and is that good?
> ```text
> An error occurred (InvalidParameterCombination) when calling the DeleteDBInstance operation: Cannot delete protected DB Instance, please disable deletion protection and try again.
> ```
> The database has deletion protection. Yes: a stray `terraform destroy` or a mistyped command cannot remove it. Deleting it needs a deliberate change that turns protection off first.

> [!output] Read this database's settings. What would you change for production?
> ```text
> postgres	17	db.t4g.micro	False	True	7	True	False
> ```
> PostgreSQL 17 on a small Graviton class; Multi-AZ off, encrypted, 7 days of backups, deletion protection on, not public. For production turn on Multi-AZ, pick a class sized for the load, and consider longer retention plus copies to another account.

---

## Self-Check Questions

> [!question]- 1. When do you use EBS and when EFS?
> EBS for a disk that belongs to one instance (in one AZ), such as a root volume or a database's data. EFS when several instances or pods need the same files at once.

> [!question]- 2. What does S3 versioning protect against, and what does it not?
> Accidental overwrites and deletes: earlier versions stay. It does not stop someone with `s3:DeleteObjectVersion` from deleting versions permanently; Object Lock and limiting that permission do.

> [!question]- 3. Why use `manage_master_user_password` instead of setting a password in Terraform?
> A password set in Terraform is stored in plain text in the state and in plan files. A managed password lives in Secrets Manager, rotates, and never appears in Terraform.

> [!question]- 4. What is the difference between Multi-AZ and a read replica?
> Multi-AZ is a synchronous standby for automatic failover; it serves no traffic. A read replica is asynchronous and serves reads to spread load.

---

## Quick Cheat Sheet

| Task | Command |
| :--- | :--- |
| Bucket settings | `aws s3api get-bucket-versioning`, `get-public-access-block`, `get-bucket-encryption`, `get-bucket-policy` |
| Object versions | `aws s3api list-object-versions --bucket B --prefix KEY` |
| Undelete | `aws s3api delete-object --bucket B --key KEY --version-id MARKER_ID` |
| Temporary download link | `aws s3 presign s3://B/KEY --expires-in 300` |
| Volume snapshot | `aws ec2 create-snapshot --volume-id VOL --description TEXT` |
| Database snapshot | `aws rds create-db-snapshot --db-instance-identifier DB --db-snapshot-identifier NAME` |
| Point-in-time restore | `aws rds restore-db-instance-to-point-in-time --source-db-instance-identifier DB --target-db-instance-identifier NEW --restore-time TIME` |

---

## Connections

- **Parent:** [[D11 - A Cloud Provider (AWS)]]
- **Before this:** [[EC2, Auto Scaling & Load Balancers]]
- **Next:** [[AWS Managed Services, Cost & Shared Responsibility]]
- **Related:** [[Backups]], [[Snapshots & Restore Testing]], [[NFS, autofs & Samba]], [[Terraform State & Backends]]
