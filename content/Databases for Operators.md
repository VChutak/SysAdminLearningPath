---
title: "Databases for Operators"
parent: "[[09 - Service Management (systemd)]]"
status: sub-node
difficulty: medium
aliases:
  - "Databases for Sysadmins"
  - "PostgreSQL Basics"
  - "MariaDB Basics"
  - "MySQL Basics"
  - "pg_dump"
  - "mariadb-dump"
tags: [linux, database, postgresql, mariadb, mysql, backup, pg_dump, mariadb-dump, sysadmin]
category: Linux Roadmap
verified: 2026-12-18
---

# Databases for Operators (PostgreSQL & MariaDB)

**Parent:** [[09 - Service Management (systemd)]]

> [!info] Sub-Node Scope & Certification Focus (Production Ops)
> Developers write the queries; the sysadmin keeps the database **running, reachable, backed up and restorable**. In job ads for junior sysadmins, "basic MySQL/PostgreSQL administration" usually means exactly that: install the server from the distro packages, create a database and a user for an application, control who can connect from where, take a backup you have actually restored, and find out why "the app can't connect". This note does those jobs on the two open-source databases you will meet most: **PostgreSQL** and **MariaDB** (the MySQL fork that RHEL and Ubuntu ship). It is not about writing SQL beyond a few lines, nor about tuning.

> [!abstract] What you will be able to do after this note
> - Install and start **PostgreSQL** and **MariaDB** on RHEL and Ubuntu, and find their data, config and log files
> - Connect as the admin: **peer** / **unix_socket** login through `sudo`, no password
> - Create a **database and an application user** with only the rights it needs
> - Control who may connect from where: **`pg_hba.conf`** and `listen_addresses`; MariaDB **`'user'@'host'`** and `bind-address`
> - Take **logical backups** (`pg_dump`, `mariadb-dump`) and **restore** them; know what a **physical** backup (`pg_basebackup`, `mariadb-backup`) is for
> - Answer the first questions of an incident: is it up, who is connected, how big is it, what do the logs say

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Not an objective. It reuses RHCSA skills: packages, services, opening ports, SELinux port labels |
> | **CompTIA Linux+ (XK0-006)** | Not a separate objective; background for running services on a server |
> | **LPIC-1 (v5.0)** | Not an objective (SQL data management was dropped in version 5.0) |
> | **LFCS** | Not a listed competency; a common real-world task alongside the services competencies |

> [!warning] Why it matters on the job
> The two classic database incidents a sysadmin handles are **"the backups were not restorable"** and **"the disk filled up and the database stopped"**. Both are operations problems, not SQL problems. A backup counts only after you have restored it somewhere and counted the rows; [[Backups]] and [[Snapshots & Restore Testing]] go further.

---

## 1. What a Database Server Is, to an Operator

> [!model] Mental model: a service with its own users, its own permissions and its own files
> A database server is a systemd service like any other: a daemon (`postgres`, `mariadbd`) that owns a data directory and listens on a socket and a TCP port. What makes it different is that it has its **own** users and permissions, separate from Linux accounts, and its data files are useless to copy while it is running. So the operator's job has three parts: run it like any service, manage its users like any access control, and back it up with its **own** tools.

```flow
dir: right
title: How an application reaches its data
app | web app, script
-> TCP 5432 / 3306 or a socket
server | postgres / mariadbd
-> checks
access rules | pg_hba.conf / user@host + GRANT
-> reads/writes
data dir | /var/lib/...
```

| | PostgreSQL | MariaDB (and MySQL) |
| :--- | :--- | :--- |
| Daemon / service | `postgres` · `postgresql` (Ubuntu: `postgresql@16-main`) | `mariadbd` · `mariadb` |
| Port | **5432** | **3306** |
| Admin login | Linux user `postgres`, by **peer** auth: `sudo -u postgres psql` | root, by **unix_socket** auth: `sudo mariadb` |
| Client | `psql` | `mariadb` (also installed as `mysql`) |
| Data | RHEL `/var/lib/pgsql/data` · Ubuntu `/var/lib/postgresql/16/main` | `/var/lib/mysql` |
| Config | RHEL: inside the data dir · Ubuntu `/etc/postgresql/16/main/` | RHEL `/etc/my.cnf.d/` · Ubuntu `/etc/mysql/mariadb.conf.d/` |
| Who may connect | `pg_hba.conf` + `listen_addresses` | `'user'@'host'` accounts + `bind-address` |
| Logical backup | `pg_dump` / `pg_dumpall` | `mariadb-dump` (`mysqldump`) |
| Physical backup | `pg_basebackup` | `mariadb-backup` |

Versions on current releases: Ubuntu 24.04 ships **PostgreSQL 16** and **MariaDB 10.11** (and MySQL 8.0); on RHEL, `dnf info postgresql-server mariadb-server` shows the supported versions. The commands in this note work the same across them.

---

## 2. Install and Start

```bash
# RHEL 9/10: PostgreSQL needs an explicit first initialisation
sudo dnf install -y postgresql-server
sudo postgresql-setup --initdb
sudo systemctl enable --now postgresql

# RHEL 9/10: MariaDB
sudo dnf install -y mariadb-server
sudo systemctl enable --now mariadb
sudo mariadb-secure-installation      # removes the test database and anonymous users

# Ubuntu: the package creates and starts a cluster for you
sudo apt install -y postgresql
pg_lsclusters
# Ver Cluster Port Status Owner    Data directory              Log file
# 16  main    5432 online postgres /var/lib/postgresql/16/main /var/log/postgresql/postgresql-16-main.log
sudo apt install -y mariadb-server
```

Ubuntu can run several PostgreSQL **clusters** (instances) side by side, each with a version and a name; `pg_lsclusters`, `pg_ctlcluster 16 main restart` and the unit `postgresql@16-main` manage one of them. RHEL has one instance per service.

**Is it up?**
```bash
systemctl status postgresql          # or postgresql@16-main on Ubuntu, mariadb
pg_isready
# /var/run/postgresql:5432 - accepting connections      (exit code 0; 2 = no response)
mariadb-admin ping
# mysqld is alive
ss -ltnp | grep -E ':5432|:3306'     # listening where you think?
```

---

## 3. The Admin Login and the First Look

Neither server has an admin password after install. The admin logs in through a local socket, and the server trusts the **Linux** identity on the other end:

```bash
sudo -u postgres psql                # PostgreSQL: Linux user postgres = database role postgres (peer)
sudo mariadb                         # MariaDB: Linux root = database root@localhost (unix_socket)
```

**PostgreSQL in `psql`**: backslash commands are `psql` shortcuts, everything else is SQL ending in `;`.

| `psql` | What it shows |
| :--- | :--- |
| `\l` | databases |
| `\du` | roles (users) |
| `\c shop` | connect to database `shop` |
| `\dt` | tables in the current database |
| `\conninfo` | who and where you are connected as |
| `\q` | quit |

```sql
SELECT version();
SHOW data_directory;      -- /var/lib/postgresql/16/main
SHOW hba_file;            -- /etc/postgresql/16/main/pg_hba.conf
SHOW listen_addresses;    -- localhost
```

**MariaDB**: everything is SQL.
```sql
SHOW DATABASES;
SELECT CURRENT_USER();                         -- root@localhost
SHOW VARIABLES LIKE 'datadir';                 -- /var/lib/mysql/
SHOW VARIABLES WHERE Variable_name IN ('bind_address','port','max_connections');
```

---

## 4. A Database and a User for an Application

The application gets its **own** user that owns or may use **only its own** database. Never give an application the admin account.

**PostgreSQL**
```bash
sudo -u postgres psql -c "CREATE ROLE app LOGIN PASSWORD 'App-pw1'"
sudo -u postgres createdb -O app shop             # database shop, owned by role app
PGPASSWORD=App-pw1 psql -h 127.0.0.1 -U app -d shop \
  -c "CREATE TABLE orders (id serial PRIMARY KEY, item text NOT NULL, qty int NOT NULL)" \
  -c "INSERT INTO orders (item, qty) VALUES ('cable', 3), ('switch', 1)" \
  -c "SELECT * FROM orders"
#  id |  item  | qty
# ----+--------+-----
#   1 | cable  |   3
#   2 | switch |   1
```
`PGPASSWORD` is fine in a lab. For scripts and cron, put the password in **`~/.pgpass`** (`host:port:db:user:password`, mode 0600) instead of the command line, where `ps` would show it.

**MariaDB**
```sql
CREATE DATABASE shop;
CREATE USER 'app'@'localhost' IDENTIFIED BY 'App-pw1';
GRANT ALL PRIVILEGES ON shop.* TO 'app'@'localhost';   -- everything, but only on shop
SHOW GRANTS FOR 'app'@'localhost';
```
```bash
mariadb -u app -p shop        # prompts for the password; -pPASSWORD (no space) would put it in ps and history
```
In MariaDB a user is a **name plus the host it connects from**: `'app'@'localhost'` and `'app'@'10.0.0.%'` are two different accounts with their own passwords and grants. For scripts, put credentials in **`~/.my.cnf`** (`[client]` with `user=` and `password=`, mode 0600).

---

## 5. Who May Connect From Where

Out of the box both servers listen on **localhost only**. Opening them up takes three changes, and forgetting any one gives a different error.

**PostgreSQL: `listen_addresses` + `pg_hba.conf` + the firewall**
```bash
grep -vE '^\s*(#|$)' /etc/postgresql/16/main/pg_hba.conf     # RHEL: /var/lib/pgsql/data/pg_hba.conf
# TYPE  DATABASE  USER      ADDRESS         METHOD
local   all       postgres                  peer
local   all       all                       peer
host    all       all       127.0.0.1/32    scram-sha-256
host    all       all       ::1/128         scram-sha-256
```
`pg_hba.conf` is read **top to bottom, first match wins**: connection type (`local` socket or `host` TCP), database, user, client address, then the method (`peer`: the Linux user name must match; `scram-sha-256`: password; `reject`). To let the app server 10.0.0.20 in:
```bash
# postgresql.conf: listen on the network as well (needs a RESTART, not a reload)
listen_addresses = 'localhost,10.0.0.5'
# pg_hba.conf: one line, as narrow as possible (a reload is enough)
host    shop    app    10.0.0.20/32    scram-sha-256
sudo systemctl restart postgresql            # Ubuntu: postgresql@16-main
sudo firewall-cmd --permanent --add-service=postgresql && sudo firewall-cmd --reload   # RHEL
```
Check what still needs a restart: `SELECT name FROM pg_settings WHERE pending_restart;`. On RHEL, look at the `host` lines right after `postgresql-setup --initdb`: if they say `ident`, TCP password logins fail with "Ident authentication failed"; change them to `scram-sha-256`.

**MariaDB: `bind-address` + an account for that host + the firewall**
```bash
# /etc/mysql/mariadb.conf.d/50-server.cnf (Ubuntu) or /etc/my.cnf.d/mariadb-server.cnf (RHEL)
bind-address = 0.0.0.0          # Ubuntu default 127.0.0.1
sudo systemctl restart mariadb
sudo mariadb -e "CREATE USER 'app'@'10.0.0.20' IDENTIFIED BY 'App-pw1'; GRANT ALL ON shop.* TO 'app'@'10.0.0.20';"
sudo firewall-cmd --permanent --add-service=mysql && sudo firewall-cmd --reload   # RHEL
```
**SELinux** (RHEL) allows the standard ports. A database on a non-standard port also needs `semanage port -a -t postgresql_port_t -p tcp 5433` (or `mysqld_port_t`), see [[SELinux]].

---

## 6. Backups You Have Restored

**Logical backups** are SQL (or a compressed archive of it) that recreate the data. They work while the database is running, can restore one database or one table, and move between versions. They are the backup every sysadmin should know.

**PostgreSQL**
```bash
pg_dump -h 127.0.0.1 -U app -Fc -f shop.dump shop        # -Fc: compressed custom format
pg_restore --list shop.dump | head                        # what is inside
sudo -u postgres dropdb shop && sudo -u postgres createdb -O app shop
pg_restore -h 127.0.0.1 -U app -d shop shop.dump
psql -h 127.0.0.1 -U app -d shop -Atc 'SELECT count(*) FROM orders'     # 2: the restore worked
sudo -u postgres pg_dumpall --globals-only > globals.sql  # roles and their passwords: pg_dump leaves them out
```
`pg_dump` takes a consistent snapshot without blocking the application. Plain format (`pg_dump shop > shop.sql`) is readable SQL you restore with `psql -f`; the custom format restores with `pg_restore` and can pick single tables.

**MariaDB**
```bash
mariadb-dump --single-transaction --routines --triggers shop > shop.sql      # consistent for InnoDB tables
mariadb-dump --all-databases --single-transaction | gzip > all-$(date +%F).sql.gz
sudo mariadb -e "DROP DATABASE shop; CREATE DATABASE shop"
sudo mariadb shop < shop.sql
sudo mariadb -Ne "SELECT COUNT(*) FROM shop.orders"     # 2
```
Without `--single-transaction`, a dump of a busy database can contain tables from different moments.

**Physical backups** copy the data files with the server's help: `pg_basebackup -D /backup/base -Ft -z -P --checkpoint=fast` for PostgreSQL (without `--checkpoint=fast` it first waits for a slow, spread-out checkpoint, which in the lab took a minute and a half), `mariadb-backup --backup --target-dir=/backup/full` (package `mariadb-backup`) for MariaDB. With the write-ahead log (PostgreSQL WAL, MariaDB binlog) archived as well, they allow **point-in-time recovery**: restore to the minute before someone ran the bad `DELETE`. See [[Restore Drills, RTO & Point-in-Time Recovery]].

> [!danger] Never back up a running database by copying its data directory
> `tar` or `rsync` of `/var/lib/postgresql` or `/var/lib/mysql` while the server runs gives files from different moments, and the copy may not start at all. Use the dump tools, a physical backup tool, or stop the service (or take a filesystem snapshot) first.

**Schedule it and prove it.** A nightly dump from cron or a systemd timer, kept for a number of days, copied off the server, and **restored on a test machine** on a schedule. Count rows, not just "the command exited 0".

---

## 7. The First Five Minutes of "The App Can't Connect"

| Error the app (or you) sees | What it means | Look at |
| :--- | :--- | :--- |
| `connection refused` / `pg_isready`: no response | Nothing listens there: service down, wrong port, or listening on localhost only | `systemctl status`, `ss -ltnp`, `listen_addresses` / `bind-address` |
| Timeout | A firewall drops the packets | `firewall-cmd --list-all`, cloud security groups |
| `no pg_hba.conf entry for host "10.0.0.20", user "app", database "shop"` | Reached PostgreSQL, but no rule matches | Add a `host` line, reload |
| `password authentication failed for user "app"` | Wrong password (or a `scram` line for a role with no password) | Reset with `ALTER ROLE app PASSWORD '...'` |
| `Peer authentication failed for user "app"` | Socket login as a Linux user with a different name | Use `-h 127.0.0.1`, or log in as the matching Linux user |
| `database "shp" does not exist` | Typo or wrong database in the app config | `\l` |
| `ERROR 1045 (28000): Access denied for user 'app'@'localhost'` | MariaDB: wrong password, or no account for that user **from that host** | `SELECT user, host FROM mysql.user;` |
| `ERROR 1044 (42000): Access denied ... to database 'other'` | Logged in fine, no rights on that database | `SHOW GRANTS FOR ...` |
| `too many connections` | All `max_connections` slots used (100 / 151 by default) | Who holds them (below); the app's connection pool |
| `No space left on device` in the log | The data disk is full; the database stops writing | `df -h /var/lib/...`, old dumps and logs, WAL piling up |

**Who is connected and what are they doing?**
```sql
-- PostgreSQL
SELECT pid, usename, datname, state, left(query, 30) AS query FROM pg_stat_activity WHERE datname = 'shop';
SELECT pg_terminate_backend(12345);      -- end one session (its client sees "terminating connection due to administrator command")
-- MariaDB
SHOW PROCESSLIST;
KILL 13;
```
**How big is it?**
```sql
SELECT pg_size_pretty(pg_database_size('shop'));                     -- PostgreSQL
SELECT table_schema, ROUND(SUM(data_length + index_length)/1024/1024, 1) AS mb
  FROM information_schema.tables GROUP BY table_schema;              -- MariaDB
```
**Logs**: PostgreSQL on Ubuntu `/var/log/postgresql/postgresql-16-main.log`, on RHEL `/var/lib/pgsql/data/log/`; MariaDB on RHEL `/var/log/mariadb/mariadb.log`, on Ubuntu the journal (`journalctl -u mariadb`). [[Checking Service Logs]] has the `journalctl` options.

---

## 8. Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] Root runs this on the database server. Why does it fail, and what are two fixes?
> ```text
> # psql -U app -d shop
> psql: error: connection to server on socket "/var/run/postgresql/.s.PGSQL.5432" failed: FATAL:  Peer authentication failed for user "app"
> ```
> Without `-h`, `psql` uses the local socket, where `pg_hba.conf` says `peer`: the Linux user (root) must have the same name as the role (app). Connect over TCP with a password (`psql -h 127.0.0.1 -U app -d shop`), or run it as a Linux user named `app`.

> [!output] Is this server healthy?
> ```text
> $ pg_isready
> /var/run/postgresql:5432 - accepting connections
> $ pg_isready -h 127.0.0.1 -p 5433
> 127.0.0.1:5433 - no response
> ```
> The server on the default port 5432 is up. Nothing answers on 5433: either a second cluster is down or the app is configured with the wrong port. `pg_isready` exits 0 for accepting and 2 for no response, so scripts and monitoring can use it.

> [!output] The app logs in, so why does this fail?
> ```text
> ERROR 1044 (42000) at line 1: Access denied for user 'app'@'localhost' to database 'other'
> ```
> Authentication worked (error 1045 would mean it did not). The account `app@localhost` has no privileges on database `other`: its grants cover only `shop.*`. That is least privilege working as intended.

> [!output] Is this backup complete enough to rebuild the server?
> ```text
> $ pg_restore --list shop.dump | grep -v '^;'
> 216; 1259 16387 TABLE public orders app
> 3394; 0 16387 TABLE DATA public orders app
> 3249; 2606 16394 CONSTRAINT public orders orders_pkey app
> ```
> It holds the `shop` database: the table, its rows and its constraints, owned by role `app`. It does **not** hold the role itself or its password: on a fresh server, restore `pg_dumpall --globals-only` first, or create the role, then `pg_restore`.

---

## 9. Hands-On Checklist

- [ ] Install PostgreSQL and MariaDB on a lab VM and find each one's data directory, config files and log
- [ ] Log in as the admin of each without a password (`sudo -u postgres psql`, `sudo mariadb`) and explain why that works
- [ ] Create a database and an application user in each, with rights on that database only, and prove the user cannot touch another database
- [ ] Read the active lines of `pg_hba.conf` and explain each column; trigger a `Peer authentication failed` error on purpose and fix the connection
- [ ] Allow one other host to connect to PostgreSQL: `listen_addresses`, one `pg_hba.conf` line, firewall; restart vs reload
- [ ] Take a `pg_dump -Fc` and a `mariadb-dump --single-transaction` backup, drop the database, restore, and count the rows
- [ ] Dump the PostgreSQL roles with `pg_dumpall --globals-only` and explain why `pg_dump` alone is not enough
- [ ] List the sessions connected to a database, end one of them, and show the database size

---

## 10. Self-Check Questions

> [!question]- 1. How does the admin log in to PostgreSQL and MariaDB right after install, without a password?
> Through the local socket, trusting the Linux user: `sudo -u postgres psql` (peer authentication) and `sudo mariadb` (unix_socket authentication for root).

> [!question]- 2. Which ports do PostgreSQL and MariaDB use, and where do they listen by default?
> 5432 and 3306; both listen on localhost only (`listen_addresses = 'localhost'`, `bind-address = 127.0.0.1` on Ubuntu).

> [!question]- 3. How is `pg_hba.conf` read, and what is in each line?
> Top to bottom, first matching line wins: connection type, database, user, client address, method (`peer`, `scram-sha-256`, `reject`...).

> [!question]- 4. Which PostgreSQL change needs a restart and which only a reload when you open it to another host?
> `listen_addresses` needs a restart; a new `pg_hba.conf` line needs only a reload.

> [!question]- 5. In MariaDB, why can `app` log in from the server itself but not from 10.0.0.20 with the same password?
> Accounts are user plus host: `'app'@'localhost'` exists, `'app'@'10.0.0.20'` (or a matching wildcard) does not. Create it and grant it rights.

> [!question]- 6. What does `mariadb-dump --single-transaction` add?
> A consistent snapshot of InnoDB tables taken in one transaction, without locking the application out while the dump runs.

> [!question]- 7. What does `pg_dump` leave out, and how do you save it?
> Roles (users) and other cluster-wide objects. `pg_dumpall --globals-only`.

> [!question]- 8. Why is copying `/var/lib/mysql` with `rsync` while MariaDB runs a bad backup?
> The files change during the copy, so the copy mixes moments and may not start. Use a dump, a physical backup tool, or stop the service or snapshot first.

> [!question]- 9. What is the difference between a logical and a physical backup?
> Logical: SQL that recreates the data; works per database or table and across versions. Physical: a copy of the data files; faster for big databases and, with archived WAL or binlogs, allows point-in-time recovery.

> [!question]- 10. The app says "too many connections". What do you look at first?
> Who holds the connections (`pg_stat_activity`, `SHOW PROCESSLIST`) against `max_connections`, and whether the app leaks connections or needs a connection pool.

> [!question]- 11. When does a backup count as a backup?
> When it has been restored somewhere and checked (row counts, the app starts against it), on a schedule.

---

## Quick Cheat Sheet

| Goal | PostgreSQL | MariaDB |
| :--- | :--- | :--- |
| Admin shell | `sudo -u postgres psql` | `sudo mariadb` |
| Is it up | `pg_isready` · `systemctl status postgresql` | `mariadb-admin ping` · `systemctl status mariadb` |
| List databases / users | `\l` · `\du` | `SHOW DATABASES;` · `SELECT user, host FROM mysql.user;` |
| New user + database | `CREATE ROLE app LOGIN PASSWORD '...';` · `createdb -O app shop` | `CREATE USER 'app'@'localhost' IDENTIFIED BY '...';` · `GRANT ALL ON shop.* TO 'app'@'localhost';` |
| Connect as the app | `psql -h 127.0.0.1 -U app -d shop` | `mariadb -u app -p shop` |
| Network access | `listen_addresses` (restart) + `pg_hba.conf` (reload) | `bind-address` (restart) + `'user'@'host'` |
| Firewall (RHEL) | `firewall-cmd --add-service=postgresql` | `firewall-cmd --add-service=mysql` |
| Dump / restore one db | `pg_dump -Fc -f shop.dump shop` · `pg_restore -d shop shop.dump` | `mariadb-dump --single-transaction shop > shop.sql` · `mariadb shop < shop.sql` |
| Users and passwords | `pg_dumpall --globals-only` | included in `--all-databases` (the `mysql` schema) |
| Physical backup | `pg_basebackup -D DIR -Ft -z --checkpoint=fast` | `mariadb-backup --backup --target-dir=DIR` |
| Sessions | `pg_stat_activity` · `pg_terminate_backend(pid)` | `SHOW PROCESSLIST;` · `KILL id;` |
| Size | `pg_size_pretty(pg_database_size('shop'))` | `information_schema.tables` sums |
| Credentials for scripts | `~/.pgpass` (0600) | `~/.my.cnf` (0600) |

---

## Connections
- **Parent:** [[09 - Service Management (systemd)]]
- **Sibling Sub-Nodes:** [[Starting / Stopping Services]], [[Checking Service Status]], [[Checking Service Logs]], [[Creating New Services]], [[MTA Basics]]
- **Related Notes:** [[Backups]], [[Snapshots & Restore Testing]], [[Restore Drills, RTO & Point-in-Time Recovery]], [[Firewall]], [[SELinux]], [[Available Memory - Disk]], [[Cron Jobs]]
