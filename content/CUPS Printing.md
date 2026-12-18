---
title: "CUPS Printing"
parent: "[[09 - Service Management (systemd)]]"
status: sub-node
difficulty: easy
priority: later
aliases:
  - "CUPS Printing (lpadmin, lpstat, lp/lpr, Queues & cups-browsed)"
  - "CUPS"
  - "lpstat"
  - "lpadmin"
tags: [devops, linux, lpic-1, cups, printing, ipp, lpadmin, lpstat, lpr, sysadmin]
category: Linux Roadmap
verified: 2026-12-15
---

# CUPS Printing (`lpadmin`, `lpstat`, `lp`/`lpr`, Queues & `cups-browsed`)

**Parent:** [[09 - Service Management (systemd)]]

> [!info] Sub-Node Scope & Certification Focus (LPIC-1 108.4 + Production Ops)
> **CUPS** (Common UNIX Printing System) is the print system on practically every Linux and macOS machine. A daemon, **`cupsd`**, keeps a **queue** for each printer, accepts jobs over **IPP** (Internet Printing Protocol, port **631**), converts documents with filters and sends them to the printer. Servers rarely print, but you will meet CUPS on desktops and print servers, in the LPIC-1 exam, and in security advisories (`cups-browsed` had a serious remote vulnerability in 2024). This note covers managing queues and jobs from the command line, the configuration files, and how to lock CUPS down.

> [!abstract] What you will be able to do after this note
> - Explain what **`cupsd`**, a **queue**, a **filter** and **IPP Everywhere** (driverless printing) are
> - Add, configure, set as default and remove a printer with **`lpadmin`** and **`lpoptions`**
> - Print and manage jobs with **`lp`**/**`lpr`**, **`lpstat`**/**`lpq`**, **`cancel`**/**`lprm`**
> - Tell **disabling** a printer apart from **rejecting** jobs
> - Find the config files and logs, and use the web interface on port 631
> - Disable **`cups-browsed`** and printer sharing on machines that don't need them

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Not an objective |
> | **CompTIA Linux+ (XK0-006)** | **1.2** Device management. Topics: printers as devices, CUPS queues, `lpstat` and `lpadmin` |
> | **LPIC-1 (v5.0)** | **108.4** Manage printers and printing. Topics: CUPS configuration files, tools and utilities; the legacy LPD commands (`lpr`, `lpq`, `lprm`); troubleshooting common printing problems |
> | **LFCS** | Not a listed competency in the current curriculum; assumed background for its hands-on tasks |

> [!warning] Exam tip
> Learn the commands in **pairs**: `lp` / `lpr` (print), `lpstat` / `lpq` (show queue), `cancel` / `lprm` (remove a job). The first of each pair is the System V style, the second the BSD/LPD style; CUPS provides both. Also know **`cupsenable`/`cupsdisable`** (start or stop **printing**) versus **`cupsaccept`/`cupsreject`** (accept or refuse **new jobs**), and that the configuration lives in **`/etc/cups/`**, mainly **`cupsd.conf`** and **`printers.conf`**.

---

## 1. How CUPS Works

> [!model] Mental model: a print job is a file passed down a conveyor belt
> `lp` hands a file to `cupsd`, which puts it in a **queue** for one printer. Filters convert the file into something that printer understands, and a **backend** sends the result over the network (usually IPP) or USB. Each step can stop the job: a disabled queue holds jobs, a rejecting queue refuses new ones, and the error log says which step failed.

```flow
dir: right
title: lp report.pdf
lp or lpr | submits the file
->
cupsd queue | one per printer
->
filters | convert for the printer
->
backend | IPP, USB
->
printer |
```

```
 lp / lpr / application ──IPP──▶ cupsd (port 631, /run/cups/cups.sock)
                                   │  queue: /var/spool/cups
                                   │  filters convert the document (PDF → printer language)
                                   ▼
                          backend sends it to the device:
                          ipp://, ipps://, socket:// (port 9100), lpd://, usb://
```

| Part | What it is |
| :--- | :--- |
| **`cupsd`** | The scheduler daemon; `systemctl status cups`. Socket- and path-activated on systemd (`cups.socket`, `cups.path`) |
| **Queue / destination** | A named printer in CUPS (`labprinter`). Several queues can point at the same device with different defaults |
| **Device URI** | Where the printer is: `ipp://printer.example.com/ipp/print`, `socket://10.0.0.50:9100`, `usb://...` |
| **Filters** | Convert the job into something the printer understands |
| **IPP Everywhere / driverless** | Modern printers describe their own capabilities over IPP, so no driver is needed: `lpadmin ... -m everywhere` |
| **PPD files and drivers** | The older way (a PostScript Printer Description per model). **Deprecated** in CUPS 2.x, still working, and planned for removal in a future CUPS release |
| **`cups-browsed`** | A separate helper (from OpenPrinting) that discovers network printers and creates local queues for them automatically |

CUPS was created by Easy Software Products, maintained by Apple for years, and is now developed by the **OpenPrinting** project.

---

## 2. Install and Start

```bash
# RHEL 9/10
sudo dnf install -y cups
sudo systemctl enable --now cups

# Ubuntu (installed on desktops; on servers only if you ask)
sudo apt install -y cups            # also pulls cups-client, cups-bsd and cups-browsed (recommended)

lpstat -r                           # scheduler is running
```

On Ubuntu, `lp`, `lpstat`, `cancel`, `lpadmin` come from **`cups-client`** and the BSD commands `lpr`, `lpq`, `lprm` from **`cups-bsd`**. On RHEL, both sets are in **`cups-client`**.

**Who may administer printers** is set by `SystemGroup` in `/etc/cups/cups-files.conf`: `lpadmin` (plus `root`) on Ubuntu, `sys root wheel` on RHEL. Members can use `lpadmin` and the web interface's admin pages with their own password.

---

## 3. Adding and Managing Printers with `lpadmin`

```bash
lpinfo -v                        # backends and printers CUPS can see (network lpd, ipps, usb, ...)
driverless                       # list IPP Everywhere printers found on the network (needs Avahi/mDNS)

# A network printer that supports IPP Everywhere (most printers since ~2015)
sudo lpadmin -p labprinter -E \
     -v ipp://printer.example.com/ipp/print \
     -m everywhere \
     -D "Lab printer" -L "Room 101"

sudo lpadmin -d labprinter       # system-wide default destination
lpoptions -d labprinter          # YOUR default (stored in ~/.cups/lpoptions)
lpoptions -p labprinter -o sides=two-sided-long-edge    # set a default option for this queue
lpoptions -p labprinter -l       # list the options the printer supports
sudo lpadmin -x labprinter       # delete the queue
```

| `lpadmin` option | Meaning |
| :--- | :--- |
| `-p NAME` | The queue to create or change |
| `-E` **after** `-p` | **Enable** the queue and accept jobs (same as `cupsenable` + `cupsaccept`) |
| `-v URI` | Device URI |
| `-m everywhere` | Driverless IPP Everywhere (preferred) |
| `-D`, `-L` | Description and location text |
| `-d NAME` | Set the system default destination |
| `-x NAME` | Delete the queue |

> [!warning] Where you put `-E` matters
> `lpadmin -E -p ...` (with `-E` **before** `-p`, `-d` or `-x`) means "use **encryption** to talk to the scheduler", **not** "enable the printer". Write it as `lpadmin -p NAME -E ...`. A queue created without the enable step shows up as disabled and rejecting jobs.

The web interface at **`http://localhost:631`** does the same: add printers, view jobs, read logs. By default it only listens on localhost.

---

## 4. Printing and Managing Jobs

```bash
lp -d labprinter report.pdf               # System V style; prints "request id is labprinter-6"
lp -n 2 -o sides=two-sided-long-edge report.pdf   # 2 copies, duplex, to the default printer
lpr -P labprinter -# 2 report.pdf         # BSD style: -P printer, -# copies

lpstat -t            # EVERYTHING: scheduler, default, device URIs, queue states, jobs
lpstat -p -d         # printers and their state, plus the default
lpstat -a            # which queues accept jobs
lpstat -o            # all pending jobs
lpstat -W completed -o   # finished jobs
lpq -P labprinter    # BSD style queue listing (Rank, Owner, Job, File, Size)

cancel labprinter-7  # cancel one job (System V, uses the request id)
lprm 6               # cancel one job (BSD, uses the job number from lpq)
cancel -a labprinter # cancel all jobs on a queue
sudo lpmove labprinter-8 otherprinter     # move a job to another queue
```

### Disable vs reject

| Command | Queue still **accepts** new jobs? | Queue **prints**? | Use it when |
| :--- | :--- | :--- | :--- |
| `cupsdisable NAME` | Yes, they wait | **No** (paused) | Printer out of paper, jammed, being serviced: hold jobs and resume later |
| `cupsenable NAME` | Yes | Yes | Resume |
| `cupsreject -r "reason" NAME` | **No** (`lp: Destination "NAME" is not accepting jobs.`) | Yes, finishes what's queued | Retiring a printer, or making users pick another |
| `cupsaccept NAME` | Yes | Yes | Undo `cupsreject` |

What CUPS does when the device fails is set by `ErrorPolicy` in `cupsd.conf`. With `stop-printer` (the upstream default) it **disables the queue by itself**; Ubuntu ships `retry-job`, which keeps retrying the job instead (check yours with `cupsctl`). Either way, the queue state in `lpstat -p` is the first thing to check when nothing prints.

---

## 5. Files and Logs

| Path | Contents |
| :--- | :--- |
| `/etc/cups/cupsd.conf` | Scheduler settings: `Listen`, `Browsing`, access control `<Location>` blocks, `LogLevel` |
| `/etc/cups/cups-files.conf` | File paths, `SystemGroup`, `FileDevice` |
| `/etc/cups/printers.conf` | The queues. **Written by `cupsd`**: change queues with `lpadmin`, or stop `cups` before editing by hand |
| `/etc/cups/ppd/` | PPD files of queues that use one |
| `~/.cups/lpoptions` | A user's default printer and options |
| `/var/spool/cups/` | Jobs waiting to print |
| `/var/log/cups/error_log` | Problems (raise detail with `cupsctl --debug-logging`, back with `--no-debug-logging`) |
| `/var/log/cups/access_log` | Every request to the scheduler |
| `/var/log/cups/page_log` | Accounting: who printed how many pages where |

```bash
cupsctl                          # show the main settings (_share_printers=0, _remote_admin=0, ...)
sudo cupsctl --no-share-printers --no-remote-admin
grep -E '^(Listen|Port|Browsing)' /etc/cups/cupsd.conf
# Listen localhost:631
# Listen /run/cups/cups.sock
```

---

## 6. Security: Lock Down What You Don't Use

In **September 2024** researchers published a chain of vulnerabilities in **`cups-browsed`** and related libraries (CVE-2024-47176 and others). `cups-browsed` listened on **UDP port 631 on all interfaces** and trusted printer announcements from anyone, so a remote attacker could add a fake printer whose setup ran commands when someone printed to it. Distributions shipped fixes, but the lesson stays:

- **Servers usually don't need CUPS at all.** If something pulled it in: `sudo systemctl disable --now cups cups-browsed` (or remove the packages)
- **On desktops**, keep the packages updated, and disable `cups-browsed` if you don't want printers to appear automatically
- **Don't expose port 631** (TCP or UDP) to untrusted networks. firewalld has the predefined services `ipp` (for a print server) and `ipp-client` (for printer browsing); keep them out of your zones unless the machine really prints or serves printers
- Check what listens: `sudo ss -tulpn | grep 631`
- Keep **`_share_printers=0`** and **`_remote_admin=0`** unless you run a print server

---

## 7. Troubleshooting Checklist

1. **Is the scheduler running?** `lpstat -r`, `systemctl status cups`
2. **Is the queue enabled and accepting?** `lpstat -p NAME -a NAME`; fix with `cupsenable` / `cupsaccept`
3. **Are jobs stuck?** `lpstat -o`; the job at the top blocks the rest; `cancel` it and retry
4. **Can CUPS reach the device?** `ping` the printer; `lpinfo -v`; for IPP printers `ipptool -tv ipp://HOST/ipp/print get-printer-attributes.test`
5. **What does CUPS say?** `/var/log/cups/error_log` (turn on `cupsctl --debug-logging` for detail)
6. **Wrong default printer?** Check both `lpstat -d` (system) and `~/.cups/lpoptions` (user overrides system)
7. **Permission denied when adding a printer?** Your user isn't in the `SystemGroup` (`lpadmin` on Ubuntu)

---

## 8. Common Beginner Mistakes

> [!failure] Avoid these
> - `lpadmin -E -p ...` instead of `lpadmin -p ... -E` (encryption, not enable)
> - Editing `/etc/cups/printers.conf` while `cupsd` is running: your change is overwritten
> - Confusing `cupsdisable` (jobs wait) with `cupsreject` (jobs refused)
> - Installing a model-specific driver/PPD when the printer supports IPP Everywhere (`-m everywhere`)
> - Leaving `cups-browsed` running and port 631 open on a server that never prints

---

## 9. Hands-On Certification Checklist

- [ ] Install CUPS in a lab VM, start it, and confirm with `lpstat -r` and `ss -tlnp | grep 631`
- [ ] Open `http://localhost:631` and find the Printers, Jobs and Administration pages
- [ ] Add a queue with `lpadmin -p ... -E -v ... -m everywhere` (a real network printer, or a test queue as in the note below), and set it as the default
- [ ] Print with `lp` and `lpr`, list the queue with `lpstat -o` and `lpq`, and cancel jobs with `cancel` and `lprm`
- [ ] Pause a queue with `cupsdisable`, submit a job, show it waiting, then resume with `cupsenable`
- [ ] Reject jobs with `cupsreject -r "maintenance"`, show the error from `lp`, then `cupsaccept`
- [ ] Read `/etc/cups/printers.conf`, `cupsd.conf` and the three logs under `/var/log/cups/`
- [ ] Check whether `cups-browsed` runs on your machines and disable it where it isn't needed
- [ ] Delete the test queue with `lpadmin -x`

> [!note] A test queue without a printer
> To practise the commands with no printer, allow file devices in a **lab VM only**: add `FileDevice Yes` to `/etc/cups/cups-files.conf`, restart `cups`, then `sudo lpadmin -p labprinter -E -v file:///dev/null`. Jobs "print" into `/dev/null`. CUPS warns that raw queues are deprecated; that's expected. Remove the line again afterwards: `FileDevice` lets queues write to any file as root.

---

## 10. Self-Check Questions

> [!question]- 1. What is `cupsd`, and which port does it use?
> The CUPS scheduler daemon. It speaks IPP on TCP port 631 (and a local socket, `/run/cups/cups.sock`).

> [!question]- 2. Give the System V and BSD commands to print, list the queue and remove a job.
> Print: `lp` / `lpr`. List: `lpstat` / `lpq`. Remove: `cancel` / `lprm`.

> [!question]- 3. What's the difference between `cupsdisable` and `cupsreject`?
> `cupsdisable` stops printing but still accepts jobs, which wait. `cupsreject` refuses new jobs but keeps printing what's queued.

> [!question]- 4. Which command shows the complete status of CUPS in one go?
> `lpstat -t`.

> [!question]- 5. Where are the queues stored, and how should you change them?
> In `/etc/cups/printers.conf`, which `cupsd` writes. Change queues with `lpadmin` (or the web UI); stop `cups` before editing the file by hand.

> [!question]- 6. What does `-m everywhere` mean in `lpadmin`?
> Use IPP Everywhere, i.e. driverless printing: CUPS asks the printer for its capabilities instead of using a PPD driver.

> [!question]- 7. Why is `lpadmin -E -p office ...` a mistake?
> `-E` before `-p` means "encrypt the connection to the scheduler". To enable the queue, `-E` must come after `-p`.

> [!question]- 8. How do you set your own default printer without root, and where is it stored?
> `lpoptions -d NAME`; it's stored in `~/.cups/lpoptions`.

> [!question]- 9. Which log shows who printed how many pages?
> `/var/log/cups/page_log`.

> [!question]- 10. Why should you disable `cups-browsed` on servers?
> It listened on UDP 631 and auto-created queues from network announcements; the 2024 vulnerabilities let remote attackers plant printers that run commands. Servers rarely need it.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Is CUPS running? | `lpstat -r` · `systemctl status cups` |
| Everything at once | `lpstat -t` |
| Add a driverless printer | `sudo lpadmin -p NAME -E -v ipp://HOST/ipp/print -m everywhere` |
| Delete a printer | `sudo lpadmin -x NAME` |
| System / user default | `sudo lpadmin -d NAME` · `lpoptions -d NAME` |
| Print | `lp -d NAME file` · `lpr -P NAME file` |
| Copies, duplex | `lp -n 2 -o sides=two-sided-long-edge file` |
| Show jobs | `lpstat -o` · `lpq -P NAME` |
| Cancel | `cancel NAME-ID` · `lprm ID` · `cancel -a NAME` |
| Pause / resume printing | `cupsdisable NAME` · `cupsenable NAME` |
| Refuse / accept new jobs | `cupsreject -r "why" NAME` · `cupsaccept NAME` |
| Move a job | `lpmove NAME-ID OTHER` |
| Devices and drivers | `lpinfo -v` · `lpinfo -m` · `driverless` |
| Settings | `cupsctl` · `/etc/cups/cupsd.conf` · `/etc/cups/cups-files.conf` |
| Logs | `/var/log/cups/error_log` · `access_log` · `page_log` |
| Web UI | `http://localhost:631` |
| Lock down | `systemctl disable --now cups-browsed` · `cupsctl --no-share-printers` |

---

## Connections
- **Parent:** [[09 - Service Management (systemd)]]
- **Sibling Sub-Nodes:** [[Starting / Stopping Services]], [[Checking Service Status]], [[Checking Service Logs]], [[Creating New Services]], [[MTA Basics]]
- **Related Notes:** [[Services Running]], [[Firewall]], [[netstat & ss]], [[Logs Location]]
