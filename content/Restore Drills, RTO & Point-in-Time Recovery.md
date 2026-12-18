---
title: "Restore Drills, RTO & Point-in-Time Recovery"
parent: "[[D14 - Reliability and Incident Response]]"
order: 5
status: sub-node
difficulty: medium
aliases:
  - "Point-in-time recovery"
  - "PITR"
  - "WAL archiving"
  - "RTO and RPO"
  - "Restore drill"
  - "pg_basebackup"
tags: [devops, sre, backup, disaster-recovery, postgresql]
category: DevOps Roadmap
verified: 2026-12-17
---

# Restore Drills, RTO & Point-in-Time Recovery

**Parent:** [[D14 - Reliability and Incident Response]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> Nobody needs backups; everybody needs restores. The most common way backups fail is silently: the job stopped, the files are incomplete, or nobody knows how to restore them under pressure. This note sets up PostgreSQL 18 with a base backup and continuous WAL archiving, runs the classic disaster (someone deletes every row in a table), restores the database to the second before the delete into a new server, measures how long it took and how much data was lost, and then breaks the archiving to see what a silent backup failure looks like and how to alert on it.

> [!abstract] What you will be able to do after this note
> - Define RPO and RTO and turn them into backup and drill requirements
> - Explain base backups, WAL archiving and point-in-time recovery
> - Restore PostgreSQL to a moment just before a destructive change
> - Measure RTO and RPO in a drill instead of guessing
> - Detect failing WAL archiving before you need it
> - Protect backups from the same mistake, attacker or region failure that hits production

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **No dedicated exam** | SRE interview material: RTO/RPO, "how do you know your backups work?" |
> | **AWS Solutions Architect** | Backup and disaster recovery strategies (the concepts in Sections 1 and 6) |

File-level backups, the 3-2-1 rule and snapshots for a Linux host are in [[Backups]], [[Disaster Recovery]] and [[Snapshots & Restore Testing]]. This note is about databases and drills.

---

## 0. Set Up a Practice Area

Two Docker volumes stand in for backup storage: one for base backups, one for the WAL archive. In production these are object storage in another account and region.

```bash
docker volume create walarchive; docker volume create pgbase
docker run -d --name pg1 -e POSTGRES_PASSWORD=pw \
  -v walarchive:/archive -v pgbase:/backup postgres:18 \
  -c wal_level=replica -c archive_mode=on -c archive_timeout=60 \
  -c archive_command='test ! -f /archive/%f && cp %p /archive/%f'
docker exec pg1 chown postgres /archive /backup
```

`archive_command` runs for every finished WAL segment (16 MB of changes); `test ! -f` refuses to overwrite an existing file, so a misconfiguration cannot destroy the archive. Real setups use a tool that does this robustly (pgBackRest, WAL-G, Barman) and uploads to object storage; the principles are the same.

---

## 1. RPO and RTO

> [!model] Mental model: RPO is how much you lose, RTO is how long you are down
> The **recovery point objective** is how much data you can afford to lose, measured backwards from the failure: it decides how often you back up. The **recovery time objective** is how long you can be down, measured forwards: it decides how fast your restore must be. PostgreSQL point-in-time recovery restores a base backup and then replays archived WAL up to just before the mistake.

```flow
title: Restoring to just before a bad DELETE
base backup | Sunday 02:00
-> replay archived WAL
recovery_target_time | 14:31:59, just before the DELETE
-> stop there
database restored | data loss: the RPO
->
service back | elapsed time: the RTO
```

| Term | Question | Set by | Lab example |
| :--- | :--- | :--- | :--- |
| **RPO** (recovery point objective) | How much data may we lose? | How often data leaves the system: backup interval, WAL archive frequency, replication lag | At most 60 seconds (`archive_timeout=60` forces a segment out at least every minute) |
| **RTO** (recovery time objective) | How long may we be down? | How fast you can get backups, restore them, replay, verify and switch traffic | Measured in the drill below |

Both are business decisions with costs: an RPO of zero needs synchronous replication, an RTO of minutes needs a warm standby. Agree on them first, then design backups to meet them, then **prove** them with drills.

Replication is not a backup. A replica copies a `DELETE FROM orders` to every replica within milliseconds. You need a way back to a point **before** the mistake.

**Practice:**

- [ ] Write the RPO and RTO for a service you know, and what each costs to achieve

---

## 2. A Base Backup Plus the WAL

PostgreSQL writes every change to the write-ahead log (WAL) before the data files. A **base backup** is a consistent copy of the data files at one moment; the **archived WAL** after it is every change since. Base backup plus WAL replays the database to any moment in between: **point-in-time recovery (PITR)**.

Some data, then a base backup:

```bash
P(){ docker exec -i pg1 psql -U postgres -qtA "$@"; }
P -c "create table orders(id serial primary key, item text, created timestamptz default now())"
P -c "insert into orders(item) select 'old-'||g from generate_series(1,1000) g"

docker exec -u postgres pg1 pg_basebackup -D /backup/base -Ft -z -X stream -c fast -l nightly
docker exec pg1 ls -la /backup/base
```

```text
-rw------- 1 postgres postgres  138651 Dec 17 12:01 backup_manifest
-rw------- 1 postgres postgres 3168528 Dec 17 12:01 base.tar.gz
-rw------- 1 postgres postgres   17091 Dec 17 12:01 pg_wal.tar.gz
```

`-Ft -z` makes compressed tar files, `-X stream` includes the WAL needed to make the backup consistent on its own, and `backup_manifest` lets `pg_verifybackup` check the files later. For tar backups it needs `-n`, because it cannot read WAL inside tar files (`pg_waldump cannot read tar files`): `pg_verifybackup -n /backup/base` prints `backup successfully verified`.

**Practice:**

- [ ] Enable WAL archiving, take a base backup with `pg_basebackup`, and confirm archived segments appear

---

## 3. The Disaster

More orders arrive after the backup. Then someone runs a delete in the wrong window:

```bash
P -c "insert into orders(item) select 'new-'||g from generate_series(1,500) g"
P -c "select now()"            # 2026-12-17 12:01:43.956014+00   (the last good moment)
P -c "delete from orders"      # count = 0
P -c "select pg_switch_wal()"  # close the current segment so it is archived now
P -c "select archived_count, last_archived_wal, failed_count from pg_stat_archiver"
```

```text
4|000000010000000000000003|0
```

The 500 new orders exist only in the WAL archive; the base backup has the 1,000 old ones. The goal: all 1,500 back, the delete not replayed. Find the target time from evidence: the application's last successful write, the audit log, or the timestamp of the bad statement in the database log. Picking a time a few seconds early loses those seconds; picking it after the delete restores the empty table.

**Practice:**

- [ ] Insert data after the base backup, note the time, delete everything, and force the WAL segment to the archive

---

## 4. Restore to a Point in Time

Restore into a **new** server, never on top of the damaged one: you may need its state for the investigation, and if the restore is wrong you can try again.

```bash
docker volume create pgrestore
docker run --rm -u root -v pgbase:/backup -v pgrestore:/var/lib/postgresql postgres:18 sh -ec '
  D=/var/lib/postgresql/18/docker
  mkdir -p $D
  tar xzf /backup/base/base.tar.gz -C $D
  rm -rf $D/pg_wal/*; tar xzf /backup/base/pg_wal.tar.gz -C $D/pg_wal
  chown -R postgres:postgres /var/lib/postgresql; chmod 700 $D
  touch $D/recovery.signal'

docker run -d --name pg2 -v pgrestore:/var/lib/postgresql -v walarchive:/archive:ro postgres:18 \
  -c restore_command='cp /archive/%f %p' \
  -c recovery_target_time='2026-12-17 12:01:43.956014+00' \
  -c recovery_target_action=promote
```

The official `postgres:18` image keeps its data in `/var/lib/postgresql/18/docker` (version 18 changed this from `/var/lib/postgresql/data`; mount `/var/lib/postgresql`). `recovery.signal` tells PostgreSQL to start in recovery, `restore_command` fetches archived WAL, and `recovery_target_action=promote` makes the server writable when it reaches the target. The archive is mounted read-only, so the restore cannot damage it.

```text
LOG:  starting point-in-time recovery to 2026-12-17 12:01:43.956014+00
LOG:  restored log file "000000010000000000000002" from archive
LOG:  restored log file "000000010000000000000003" from archive
LOG:  recovery stopping before commit of transaction 756, time 2026-12-17 12:01:46.097526+00
LOG:  selected new timeline ID: 2
LOG:  archive recovery complete
```

```text
$ psql -tAc "select count(*), count(*) filter (where item like 'new-%'), max(created) from orders"
1500|500|2026-12-17 12:01:42.821355+00
```

All 1,500 rows are back. PostgreSQL stopped **before the commit of transaction 756**, the delete. It then started **timeline 2**: a new history branching off at that point, so WAL from the old timeline (with the delete) is never replayed into the restored server by mistake.

**RTO of this drill: 2 seconds** from starting the restore to a writable server. That is a toy number: 4 MB of data from a local volume. A real drill measures downloading hundreds of gigabytes from object storage, replaying hours of WAL, checking the data, pointing the application at the new server, and the time people need to decide to restore. That total, measured, is your RTO. **RPO of this drill: zero**, because the WAL up to the delete had been archived; without `pg_switch_wal()` it would have been up to `archive_timeout` (60 seconds).

**Practice:**

- [ ] Restore the base backup into a new server with `recovery_target_time` just before the delete, confirm the row counts, and find the "recovery stopping before commit" line
- [ ] Time the restore from start to a writable server and write down the RTO and RPO of your drill

---

## 5. When Backups Fail Silently

Make the archive unwritable, the way a full disk, an expired cloud credential or a permissions change would:

```bash
docker exec pg1 chmod 500 /archive
P -c "insert into orders(item) select 'x' from generate_series(1,100)" -c "select pg_switch_wal()"
P -c "select archived_count, failed_count, last_failed_wal from pg_stat_archiver"
```

```text
4|3|000000010000000000000004
LOG:  archive command failed with exit code 1
cp: cannot create regular file '/archive/000000010000000000000004': Permission denied
```

```text
$ ls pg_wal/archive_status
000000010000000000000003.done
000000010000000000000004.ready
```

The database keeps running and accepting writes. Nothing fails for users. But from this moment no change reaches the backup, so the RPO is growing every second. And PostgreSQL will not delete WAL segments that are not archived (`.ready`), so `pg_wal` grows until **the database disk fills up and production stops**. A broken backup becomes an outage, days later, for an apparently unrelated reason.

Alert on it ([[SLOs & Alerting That Matters]]):

- `pg_stat_archiver.failed_count` increasing, or `last_archived_time` older than a few minutes (the postgres exporter exposes both).
- Number of `.ready` files in `pg_wal/archive_status` above a handful.
- Age of the newest base backup above the schedule (25 hours for a daily job).
- The last restore drill older than the agreed interval.

**Practice:**

- [ ] Break WAL archiving, read `pg_stat_archiver` and the log, find the `.ready` file, fix it and watch the segment archive

---

## 6. Backups That Survive the Disaster

| Threat | Protection |
| :--- | :--- |
| Someone deletes data | Point-in-time recovery, retention of at least a few weeks |
| Someone (or ransomware) deletes the backups | Backups in a **separate account** the production credentials cannot write to; **immutable** storage (S3 Object Lock, retention locks) |
| A region fails | Copies in another region ([[AWS Storage & Databases]]) |
| The backup is corrupt | `pg_verifybackup` on the manifest, and regular **test restores** |
| Nobody knows how to restore | A runbook, and drills run by different people each time |
| The restore is too slow | Measure RTO in drills; keep a warm standby if the RTO demands it |

Kubernetes clusters need the same thinking: Velero backs up resources and volumes, but for databases inside the cluster, use the database's own PITR (operators such as CloudNativePG configure WAL archiving to object storage). For Git-managed clusters, the cluster definition is already in Git ([[GitOps Principles & Repository Layout]]); the data is what needs backups.

**A restore drill**, monthly or quarterly:

1. Pick a random backup and a random target time.
2. Restore into an isolated environment, following the runbook exactly, timing each step.
3. Check the data: row counts, the latest records, an application smoke test.
4. Record RTO and RPO achieved against the objectives, and anything in the runbook that was wrong.
5. Turn gaps into action items, as for any incident.

> [!tip] Using AI here
> An assistant can draft the restore runbook from your backup configuration and explain unfamiliar recovery log lines. During a real restore, check every suggested command against the runbook before running it: a wrong path in `rm` or a restore over the live data directory turns an incident into a disaster.

**Practice:**

- [ ] Write a restore runbook for the lab from your notes, then have someone else (or you, a week later) follow it exactly and time it

---

## 7. What You Will Stumble Upon at Work

- **Backups that have not run for months**, discovered during the incident that needs them.
- **Only nightly dumps**, so the RPO is "up to 24 hours" and nobody agreed to that.
- **Restoring over the damaged database** and losing the evidence and the second chance.
- **A recovery target after the bad transaction**, restoring the problem.
- **`pg_wal` filling the disk** because archiving broke a week ago.
- **Backups in the same account** that the attacker's stolen credentials also deleted.
- **An RTO on paper** that no one has measured.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] Did the restore include the delete?
> ```text
> LOG:  starting point-in-time recovery to 2026-12-17 12:01:43.956014+00
> LOG:  recovery stopping before commit of transaction 756, time 2026-12-17 12:01:46.097526+00
> LOG:  selected new timeline ID: 2
> ```
> No. Recovery replayed WAL up to the target time and stopped before the next commit after it, the delete (transaction 756, committed at 12:01:46). The new timeline keeps the restored server from ever replaying the old history with the delete.

> [!output] The database is running fine. What is wrong, and what will happen?
> ```text
> archived_count | failed_count | last_failed_wal
> 4              | 3            | 000000010000000000000004
> 000000010000000000000004.ready
> ```
> WAL archiving is failing: segment 4 is waiting (`.ready`) and three attempts failed. Backups stopped at segment 3, so the RPO grows every second, and unarchived WAL stays in `pg_wal` until the disk fills and the database stops.

> [!output] Is this a good RTO?
> ```text
> RTO for this drill: 2s
> 1500|500|2026-12-17 12:01:42.821355+00
> ```
> It is correct for this drill (4 MB from a local disk), not for production. A real RTO includes fetching the backup from remote storage, replaying a day of WAL, verifying data, switching the application, and people deciding to restore. Measure it with production-sized data.

---

## Self-Check Questions

> [!question]- 1. Why is a replica not a backup?
> A replica copies every change, including a mistaken `DELETE` or corruption, within moments. A backup lets you go back to a point before the change.

> [!question]- 2. What determines the RPO when you use WAL archiving?
> How often WAL segments leave the server: when a segment fills, or at the latest after `archive_timeout`. Data in the current, unarchived segment is lost if the server is lost.

> [!question]- 3. Why restore into a new server instead of the damaged one?
> To keep the damaged state for investigation, and to be able to try again (with a different target time) if the first restore is wrong.

> [!question]- 4. How can a failed backup job cause a production outage?
> PostgreSQL keeps WAL segments until they are archived. If archiving fails, `pg_wal` grows until the disk is full and the database stops accepting writes.

---

## Quick Cheat Sheet

| Task | Command |
| :--- | :--- |
| Enable archiving | `wal_level=replica`, `archive_mode=on`, `archive_command='...'`, `archive_timeout=60` |
| Base backup | `pg_basebackup -D /backup/base -Ft -z -X stream -c fast` |
| Verify a backup | `pg_verifybackup /backup/base`; tar format needs `-n` (skip WAL parsing) |
| Close the current segment | `select pg_switch_wal();` |
| Archiver status | `select * from pg_stat_archiver;` |
| Start recovery | `touch $PGDATA/recovery.signal` |
| Fetch WAL during recovery | `restore_command='cp /archive/%f %p'` |
| Target a moment | `recovery_target_time='...'`, `recovery_target_action=promote` |
| Still in recovery? | `select pg_is_in_recovery();` |
| Data dir in `postgres:18` | `/var/lib/postgresql/18/docker` (mount `/var/lib/postgresql`) |

---

## Connections

- **Parent:** [[D14 - Reliability and Incident Response]]
- **Before this:** [[Chaos Engineering & Resilience Patterns]], [[Backups]], [[Disaster Recovery]]
- **Related:** [[Snapshots & Restore Testing]], [[AWS Storage & Databases]], [[21 - Backup & Recovery]], [[SLOs & Alerting That Matters]]
- **Where this leads:** [[DevOps Roadmap]]
