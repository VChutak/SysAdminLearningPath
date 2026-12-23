---
title: "Cloud Audit Logs & Detecting Cloud Attacks"
parent: "[[S09 - Web & Cloud Security]]"
order: 4
status: sub-node
difficulty: hard
aliases:
  - "CloudTrail"
  - "GuardDuty"
  - "Azure Activity Log"
  - "cloud detection"
  - "instance credential exfiltration"
tags: [security, cloud, aws, cloudtrail, guardduty, azure, detection, incident-response]
category: Security Roadmap
verified: 2026-12-23
---

# Cloud Audit Logs & Detecting Cloud Attacks

**Parent:** [[S09 - Web & Cloud Security]] | **Track:** [[Security Roadmap]]

> [!info] Sub-Node
> Every action in a cloud account is an API call, and the provider can record every one: who, what, when, from where and with which tool. That record is the most valuable evidence in cloud security, and it is only as good as what was switched on before the incident. This note reads a real CloudTrail recording of the attack this spine has been building towards: a web server's role credentials, read through a misconfigured proxy, used from a laptop to copy a bucket.

> [!abstract] What you will be able to do after this note
> - Explain what CloudTrail records (management and data events), what is off by default, and how to keep the logs safe
> - Read a CloudTrail event: identity, access key type, source, user agent, request
> - Hunt for stolen instance credentials and data theft in CloudTrail, and know what GuardDuty reports for the same thing
> - Name the equivalent logs in Azure and Google Cloud
> - Respond to stolen cloud credentials in the right order

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA Security+ (SY0-701)** | 4.4 log data and monitoring, 4.8 incident response |
> | **CompTIA CySA+ (CS0-003)** | 1.3 cloud log analysis, 3.2 incident response in the cloud |
> | **AWS Certified Security - Specialty** | Threat detection and incident response, logging and monitoring |

---

## 1. What CloudTrail Records

> [!model] Mental model: the building's badge reader log
> Every door in the building has a badge reader, and every swipe is written down: whose badge, which door, what time. The main doors are logged automatically. The filing cabinets have readers too, but logging them costs extra and is off unless someone switched it on.

- **Management events** (control plane): creating, changing and deleting resources, and sign-ins. `RunInstances`, `CreateUser`, `PutBucketPolicy`, `AssumeRole`, `ConsoleLogin`. Recorded by default; the console's **Event history** keeps 90 days per region.
- **Data events** (data plane): reading and writing the data itself: S3 `GetObject` and `PutObject`, Lambda invocations, DynamoDB items. **Off by default** and billed per event. Without them, you can see that a bucket was listed but not which files were read, which is exactly the question in a breach notification.
- **A trail** stores events in an S3 bucket for as long as you keep them. Best practice: an **organization trail** covering every account and region, writing to a bucket in a separate log archive account that the workload accounts cannot modify, with **log file validation** on (signed digests prove nothing was deleted or changed). Data events at least for buckets with sensitive data.
- **Querying**: CloudTrail Lake (SQL over events), Athena over the S3 bucket, or a SIEM ([[S05 - SIEM & Detection Engineering]]). Events arrive within about five minutes on average.

Attackers know this too: `StopLogging`, `DeleteTrail`, `PutEventSelectors` (removing data events) and deleting the log bucket are classic first moves. Alert on them, and block them with a service control policy.

**Practice:**
- [ ] In the AWS documentation, find which S3 actions are data events and which are management events (`ListBuckets`, `ListObjects`, `GetObject`, `PutBucketPolicy`)
- [ ] Write down where your organisation's (or an imaginary one's) CloudTrail logs are, who can delete them, and how long they are kept

---

## 2. Anatomy of an Event

> [!model] Mental model: a delivery note
> Who signed for it, what was delivered, where it came from, which van brought it, and what was in the box. Each field answers one investigation question.

The fields that matter (`jq` on one event from `cloudtrail/events.jsonl`):

| Field | Question it answers | In the recording |
| :--- | :--- | :--- |
| `eventTime`, `eventSource`, `eventName` | What happened, when, to which service | `GetObject` on `s3.amazonaws.com` |
| `userIdentity.type` | A person, a role, a service? | `IAMUser` (pedro), `AssumedRole` (the web server), `AWSService` (EC2) |
| `userIdentity.arn` | Exactly which identity and session | `assumed-role/...BankingWAFRole.../i-0317f6c6b66ae9c40` |
| `userIdentity.accessKeyId` | Long-lived key (`AKIA`) or temporary (`ASIA`) | `ASIA...`: temporary role credentials |
| `sessionContext.ec2RoleDelivery` | How instance credentials were delivered | `1.0`: IMDSv1 (`2.0` means IMDSv2) |
| `sourceIPAddress` | Where the call came from | Anonymised to `1.2.3.4` in this dataset |
| `userAgent` | Which tool | `aws-cli/1.18.136 ... Darwin/19.5.0` |
| `requestParameters` | What exactly was asked | bucket name, object key |
| `errorCode` | Did it fail? | none: every call succeeded |

Two things make cloud identities readable: the **session name** (for instance roles, the instance ID) and the **user agent**. Real software on an EC2 instance reports the instance's operating system and SDK; a person reports their laptop.

**Practice:**
- [ ] Run `./get-data.sh`, then `jq -c 'select(.eventName=="GetObject")' cloudtrail/events.jsonl | head -1 | jq .` and find every field in the table
- [ ] Explain why `accessKeyId` starting with `ASIA` points you towards a role and `AKIA` towards a user's key

---

## 3. Hunting Stolen Instance Credentials

> [!model] Mental model: a hotel key card used at another hotel
> A key card issued to room 214 should only ever open doors in this hotel. If it is used across town, nobody needs to know how it got there to know something is wrong.

Credentials issued to an EC2 instance should be used from that instance. The checks in `ct.py hunt`, each of which also works as a SIEM rule:

- **H1: instance role used from somewhere else.** The session name is an instance ID (`i-...`), but the user agent says macOS or Windows, or (with real addresses) the source IP is not the instance's address or not in AWS at all. One of the strongest single signals in cloud detection.
- **H2: credentials delivered by IMDSv1.** Not an attack by itself, but it tells you the path was open, and the list of roles with `ec2RoleDelivery: 1.0` is your IMDSv2 migration list.
- **H3: discovery by a machine.** `ListBuckets`, `GetCallerIdentity`, `ListUsers`, `GetAccountAuthorizationDetails` from an application role. Applications know their buckets; they do not list them. People with stolen credentials do: "what can I reach?".
- **H4: object reads by a role**, per bucket and key: what left. This is only possible because data events were on for this bucket.

On real data the source address joins the user agent. GuardDuty reports this pattern as `UnauthorizedAccess:IAMUser/InstanceCredentialExfiltration.OutsideAWS` (credentials used from outside AWS) and `.InsideAWS` (from another AWS account), and S3 Protection adds findings for unusual data access. GuardDuty needs no setup beyond switching it on in every account and region, ideally from a delegated administrator account; send its findings to the SIEM.

**Practice:**
- [ ] Run `python3 ct.py hunt` and match each finding to one step of the attack
- [ ] Write H1 as a SIEM query or Sigma rule (`logsource: product: aws, service: cloudtrail`) and list two legitimate things that could trigger it

---

## 4. Building the Timeline

> [!model] Mental model: the story in the order it happened
> A hunt finds the suspicious moments. A timeline puts every moment in order, including the boring ones before and after, so you can say when it started, what was taken and whether it is still happening.

`python3 ct.py timeline` puts events for one identity in order. The story the recording tells:

1. **00:44 to 00:57**: pedro, a person using the EC2 console with MFA, works on instances. Normal administration.
2. **00:48:30**: EC2 assumes the role `MordorNginxStack-BankingWAFRole` for instance `i-0317f6c6b66ae9c40` as the instance starts. Normal: this is how instance profiles work.
3. **01:00:04**: the same role session, from the AWS CLI on macOS, calls `ListBuckets`. The credentials have left the instance: someone asked the nginx proxy for `http://169.254.169.254/latest/meta-data/iam/security-credentials/...` (first note of this spine) and copied the answer.
4. **01:00 to 01:13**: `ListObjects` on the bank's bucket, `GetObject ring.txt` twice. Data copied.

What the timeline cannot tell you here: the web server's own access log would show the metadata request itself, with the attacker's real address. Join cloud logs with web logs; each fills the other's gaps. The same scenario is a free practice environment (CloudGoat's `cloud_breach_s3`) if you have an AWS sandbox account.

**Practice:**
- [ ] Run `python3 ct.py timeline` (all identities) and mark where normal activity ends and the attack begins
- [ ] Work out how long the credentials were in the attacker's hands before the first call, and what that says about how they were found

---

## 5. Azure and Google Cloud

> [!model] Mental model: the same badge readers, another building
> Every cloud has the same three kinds of record: who changed the building, who signed in, and who opened the filing cabinets. The names differ.

| Question | AWS | Azure | Google Cloud |
| :--- | :--- | :--- | :--- |
| Who changed resources | CloudTrail management events | Activity Log (90 days, export with diagnostic settings) | Admin Activity audit logs (always on) |
| Who signed in | `ConsoleLogin` in CloudTrail; IAM Identity Center | Entra ID sign-in logs (risk, location, MFA, Conditional Access result) | Cloud Identity / Workspace login audit |
| Who read the data | CloudTrail data events (off by default) | Resource logs, e.g. Storage diagnostic logs (off by default) | Data Access audit logs (off by default, except BigQuery) |
| Managed threat detection | GuardDuty | Microsoft Defender for Cloud, Entra ID Protection | Security Command Center |

In Azure, the identity side is usually where attacks show first: sign-ins from new countries, token theft, consent to malicious applications ([[Entra ID & Hybrid Identity]] and [[S03 - Active Directory & Entra ID]]). Send Entra sign-in and audit logs to the SIEM; the defaults keep them only 7 to 30 days depending on the licence.

**Practice:**
- [ ] For each AWS hunt in section 3, write which Azure log you would use instead
- [ ] Find how long your Entra ID tenant (or a free trial one) keeps sign-in logs, and how to keep them longer

---

## 6. Responding to Stolen Cloud Credentials

> [!model] Mental model: a lost master key
> First make the key stop working, then find out which doors it opened, then change the locks it could copy, then find out how it was lost so it does not happen again.

In order, for the recording's case (stolen instance role credentials):

1. **Revoke the role's sessions.** Changing nothing else, stolen instance credentials keep working until they expire, for hours. IAM's "Revoke active sessions" attaches a policy that denies everything for tokens issued before now (`aws:TokenIssueTime`). The instance gets fresh credentials and keeps working.
2. **Close the path**: fix the proxy, require IMDSv2 on the instance. Otherwise the attacker reads the new credentials too.
3. **Scope the damage**: every call by that role in every region since the credentials were first misused: what was listed, read, created or changed. Data events tell you which objects; without them, assume everything the role could read.
4. **Remove persistence**: new users, access keys, roles, trust policy changes, Lambda functions, instances. Attackers with broad rights create their own way back in.
5. **Narrow the role** (least privilege, previous note) and **notify**: if personal data was read, GDPR gives 72 hours to inform the supervisory authority. Bring in the legal and data protection people early.
6. **Preserve evidence** before cleaning up: export the CloudTrail events, snapshot the instance's disk ([[S10 - Incident Response & Forensics]]).

For a leaked long-lived key the first step is deactivating the key instead; the rest is the same.

**Practice:**
- [ ] Write the incident ticket for the recording: summary, timeline, what was taken, steps taken, follow-ups
- [ ] Explain why step 2 must come right after step 1 and not at the end

---

## 7. What You Will Stumble Upon at Work

- **"Do we have CloudTrail?"** Yes, Event history is always on, but only for 90 days, without data events, and only in the regions someone looks at. Check for an organization trail before you need it.
- **Alert floods from GuardDuty** in development accounts: port scans against test instances, unusual API calls by engineers. Tune with suppression rules, not by switching it off.
- **CI pipelines and SaaS tools** with roles that look like attackers: `ListBuckets` from outside AWS every night. Know them, tag them, and document them, so the hunt has fewer false positives.
- **Root account use**: any `ConsoleLogin` by root should page someone. Root needs MFA and no access keys.
- **Cost as a detection**: a sudden bill increase (crypto mining) is often the first sign of a leaked key. Billing alarms are a security control.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] `python3 ct.py hunt`
> ```text
> H1 instance role sessions (named after an instance ID) used from a non-EC2 client
>    i-0317f6c6b66ae9c40  11 calls 01:00:04-01:13:20  from 1.2.3.4  aws-cli/1.18.136 (Darwin/19.5.0)
>                         ListObjects 7, ListBuckets 2, GetObject 2
>
> H2 sessions whose credentials came from IMDSv1
>    MordorNginxStack-BankingWAFRole-9S3E0UAE1MM0/i-0317f6c6b66ae9c40  (11 calls, ec2RoleDelivery 1.0)
>
> H3 discovery calls by machine identities
>    2020-09-14 01:00:04  role MordorNginxStack-BankingWAFRole-9S3E0UAE1MM0/i-0317f6c6b66ae9c40  ListBuckets
>    2020-09-14 01:01:50  role MordorNginxStack-BankingWAFRole-9S3E0UAE1MM0/i-0317f6c6b66ae9c40  ListBuckets
>
> H4 objects read by roles
>    role MordorNginxStack-BankingWAFRole-9S3E0UAE1MM0/i-0317f6c6b66ae9c40  s3://mordors3stack-s3bucket-llp2yingx64a/ring.txt  x2
>
> 5 finding(s)
> ```
> > [!note]- What it means
> > All four checks point at the same session. H1: an instance's credentials used by the AWS CLI on macOS, so they were copied off the instance. H2: they were handed out by IMDSv1, which is how a forwarded request could read them. H3: the role listed all buckets, something an application never needs. H4: one file was read, twice. One session, four independent signals: this is an incident, not a tuning problem. Revoke the role's sessions first.

> [!output] `python3 ct.py timeline BankingWAF` (excerpt)
> ```text
> 2020-09-14 01:00:04  i-0317f6c6b66ae9c40  s3   ListBuckets    s3.amazonaws.com
> 2020-09-14 01:00:33  i-0317f6c6b66ae9c40  s3   ListObjects    mordors3stack-s3bucket-llp2yingx64a
> 2020-09-14 01:02:34  i-0317f6c6b66ae9c40  s3   GetObject      mordors3stack-s3bucket-llp2yingx64a/ring.txt
> 2020-09-14 01:12:40  i-0317f6c6b66ae9c40  s3   ListObjects    mordors3stack-s3bucket-llp2yingx64a
> 2020-09-14 01:13:20  i-0317f6c6b66ae9c40  s3   GetObject      mordors3stack-s3bucket-llp2yingx64a/ring.txt
> ```
> > [!note]- What it means
> > The pattern of a person, not a program: list everything, look inside one bucket, download a file, come back ten minutes later and do it again. Programs call the same few actions at regular intervals; people explore. The first call is about twelve minutes after the instance started, so the attacker found the misconfigured proxy quickly, most likely with an automated scan. The object key tells the data protection officer exactly what was taken, because S3 data events were switched on.

> [!output] `jq .userIdentity` for one of the role's events
> ```text
>   "arn": "arn:aws:sts::123456789123:assumed-role/MordorNginxStack-BankingWAFRole-9S3E0UAE1MM0/i-0317f6c6b66ae9c40",
>   "type": "AssumedRole",
>       "mfaAuthenticated": "false",
>       "creationDate": "2020-09-14T00:48:30Z"
>     "ec2RoleDelivery": "1.0"
>   "accessKeyId": "ASIA5FLZVX4OPVKKVBMX"
> ```
> > [!note]- What it means
> > An assumed role (not a person), whose session name is an EC2 instance ID: these are the instance's own credentials. `ASIA` means temporary credentials, `creationDate` is when the instance received them, and `ec2RoleDelivery: 1.0` says they came from IMDSv1. Nothing in the identity itself is wrong; the stolen credentials are the real ones. That is why detection has to look at how and from where they are used (user agent, source address, unusual actions), not just at who.

> [!output] `python3 ct.py timeline ec2.amazonaws.com`
> ```text
> 2020-09-14 00:48:30  AWSService ec2.amazo sts  AssumeRole     MordorNginxStack-BankingWAFRol -> i-0317f6c6b66ae9c40
> 2020-09-14 00:48:30  AWSService ec2.amazo sts  AssumeRole     MordorNginxStack-BankingWAFRol -> i-0317f6c6b66ae9c40
> 2020-09-14 00:48:30  AWSService ec2.amazo sts  AssumeRole     MordorNginxStack-BankingWAFRol -> i-0317f6c6b66ae9c40
> 2020-09-14 00:50:17  AWSService ec2.amazo sts  AssumeRole     MordorLogCollectorStack-LogCol -> i-044b1baf4c96e1b62
> 2020-09-14 00:50:17  AWSService ec2.amazo sts  AssumeRole     MordorLogCollectorStack-LogCol -> i-044b1baf4c96e1b62
> ```
> > [!note]- What it means
> > The EC2 service itself assuming instance roles when instances start: one for the web proxy, one for a log collector. This is the legitimate start of the credentials' life, and it ties the role session in every later event to one instance. During an investigation it answers "which instance were these credentials issued to?", which tells you which server to fix and which disk to snapshot. The log collector's role never appears again, so its credentials were not misused.

---

## Self-Check Questions

> [!question]- 1. What is the difference between management events and data events?
> Management events record changes to resources and are on by default; data events record reading and writing data (like S3 objects) and are off by default.

> [!question]- 2. Why put CloudTrail logs in a separate account?
> So an attacker who controls a workload account cannot delete or change the evidence.

> [!question]- 3. What does an access key starting with `ASIA` mean?
> Temporary credentials, from a role or session, as opposed to a long-lived `AKIA` user key.

> [!question]- 4. What does `ec2RoleDelivery: 1.0` tell you?
> The instance credentials were obtained through IMDSv1.

> [!question]- 5. What is the strongest signal of stolen instance credentials?
> Instance role credentials used from outside the instance: another address, outside AWS, or a laptop's user agent.

> [!question]- 6. Which GuardDuty finding covers that?
> `UnauthorizedAccess:IAMUser/InstanceCredentialExfiltration.OutsideAWS` (or `.InsideAWS`).

> [!question]- 7. Why is `ListBuckets` by an application role suspicious?
> Applications know their buckets; listing everything is discovery by a person.

> [!question]- 8. Which Azure logs correspond to CloudTrail management events and sign-ins?
> The Azure Activity Log, and Entra ID sign-in logs.

> [!question]- 9. Why are stolen role credentials still dangerous after you notice?
> They work until they expire, for hours, unless you revoke sessions issued before now.

> [!question]- 10. What should come right after revoking the sessions?
> Closing the path (fix the proxy, require IMDSv2), or the attacker reads the new credentials.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Get the recording | `./get-data.sh` |
| Identities in the account | `python3 ct.py who` |
| Run the hunts | `python3 ct.py hunt` |
| Timeline for one identity | `python3 ct.py timeline TEXT` |
| Events of one key | `jq -c 'select(.userIdentity.accessKeyId=="ASIA...")' events.jsonl` |
| Recent events (live AWS) | `aws cloudtrail lookup-events --lookup-attributes AttributeKey=Username,AttributeValue=NAME` |
| Revoke role sessions | IAM console, role, "Revoke active sessions" (deny on `aws:TokenIssueTime`) |
| GuardDuty findings | `aws guardduty list-findings --detector-id ID` |

---

## Connections

- **Parent:** [[S09 - Web & Cloud Security]]
- **Previous:** [[Cloud Identity & Posture]]
- **Related:** [[S05 - SIEM & Detection Engineering]], [[Sigma Detection Rules]], [[S10 - Incident Response & Forensics]], [[Entra ID & Hybrid Identity]], [[AWS Accounts, IAM & Organizations]]
