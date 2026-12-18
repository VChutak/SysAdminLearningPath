---
title: "AppArmor"
parent: "[[18 - Security Hardening]]"
status: sub-node
difficulty: medium
priority: later
tags: [devops, linux, rhcsa, linux-plus, apparmor, mac, mandatory-access-control, ubuntu, security, sysadmin]
category: Linux Roadmap
verified: 2026-12-14
---

# AppArmor (Path-Based Mandatory Access Control on Ubuntu/Debian)

**Parent:** [[18 - Security Hardening]]

> [!info] Sub-Node Scope & Certification Focus (RHCSA EX200 + CompTIA Linux+ + Production Ops)
> [[SELinux]] covers RHEL's mandatory access control (MAC) system in depth, including a comparison table pointing here. **AppArmor** is the **Ubuntu/Debian default** — a different MAC implementation of the same core idea: even a process running as root, or a compromised web server, is confined to **only what its profile explicitly allows**, regardless of normal Unix permissions. Where SELinux labels *files* with a security type, AppArmor attaches a profile to a *program path* and lists what that program may touch. Since you'll primarily work on Ubuntu day to day and need RHEL (SELinux) for certification, understanding **both** — and translating between them — is exactly what a working sysadmin needs.

> [!abstract] What you will be able to do after this note
> - Explain what AppArmor actually confines, and how it differs from classic Unix permissions **and** from SELinux
> - Read `aa-status` output and tell confined from unconfined processes
> - Read and write a basic **profile**: paths, permissions, `deny` rules, capabilities, includes
> - Use **complain mode** to learn what a program needs before enforcing it — safely, without breaking it first
> - Validate a profile's **syntax** before ever loading it (`apparmor_parser -Q`) and read the real parser errors
> - Find and interpret AppArmor **denials** in the kernel log
> - Know how Snap and container confinement **depend on** AppArmor under the hood

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Not tested directly (RHEL uses SELinux) — but "explain MAC concepts" interview/real-world questions assume you know both |
> | **CompTIA Linux+ (XK0-006)** | **3.3** OS hardening. Topics: explicitly lists **both** SELinux and AppArmor: modes, profiles, `aa-status`, `aa-complain`, `aa-enforce` |
> | **LPIC-1 (v5.0)** | Not tested: the 101/102 objectives contain no mandatory access control (SELinux and AppArmor are LPIC-3 Security material) |
> | **LFCS** | Not a listed competency in the current curriculum; assumed background for its hands-on tasks |

> [!warning] Exam tip
> Linux+ wants you to know the **mode names are different words for the same concept** as SELinux: AppArmor's **enforce** = SELinux's **enforcing**; AppArmor's **complain** = SELinux's **permissive**. Know the four status-equivalent commands cold: `aa-status` (↔ `sestatus`), `aa-complain`/`aa-enforce` (↔ `setenforce` on one program vs the whole system — AppArmor's modes are **per-profile**, SELinux's are **system-wide by default**, a genuinely important difference, Section 5). Also know AppArmor profiles are **plain text files** you can read in any editor — no binary policy compilation step like SELinux's loaded policy module.

---

## 0. Set Up a Practice Area

```bash
sudo apt install -y apparmor apparmor-utils apparmor-profiles      # Ubuntu — usually already installed
sudo systemctl status apparmor
cat /sys/module/apparmor/parameters/enabled      # Y if the running kernel has it compiled in and active
sudo aa-status
```

> [!note] Distribution defaults changed recently
> Ubuntu and Debian still ship AppArmor enabled. SUSE moved the other way: SLES 16 and new openSUSE Tumbleweed installs default to SELinux, so "SUSE uses AppArmor" is only true for SLES 15 and older systems.
>
> Ubuntu 24.04 also uses AppArmor to restrict **unprivileged user namespaces** (`kernel.apparmor_restrict_unprivileged_userns = 1`). If a sandboxed app (some browsers, rootless container tools, AppImages) fails with a namespace or permission error on 24.04, check `journalctl -k | grep apparmor` before blaming the app.

> [!note] What I tested, and the one real limitation
> My sandbox kernel was **not built with AppArmor support** (`/sys/module/apparmor/parameters/enabled` doesn't exist; `aa-status` correctly reports **`apparmor not present`**, exit code 1 — itself the real, correct behavior of that command on an unsupported kernel). This also means the packaged Python admin tools (`aa-enforce`, `aa-complain`, `aa-unconfined`, `aa-genprof`) fail with an unrelated `LibAppArmor` binding import error in this specific package build, separate from the kernel issue. What I **could** and did test for real, which doesn't require the kernel module: **`apparmor_parser -Q`**, the **syntax validator**, against a profile I wrote myself — confirming a valid profile parses cleanly, then deliberately breaking it two different ways and capturing the **real, exact parser error messages** (including the line number). I also inspected the genuine shipped profile files, `tunables/`, and `abstractions/` structure Ubuntu installs by default. Everywhere else, this note is explicit about describing standard, well-documented AppArmor behavior rather than claiming it as locally verified.

---

## 1. What AppArmor Actually Does

> [!model] Mental model: a per-program list of allowed paths
> AppArmor confines individual programs with a **profile**: a list of the files (by path), capabilities and network access that program may use. Anything not listed is denied, even for root, while unconfined programs are untouched. SELinux labels every object instead; AppArmor's path-based rules are easier to read but follow names, so a hard link or bind mount can present the same file under a path the profile does not mention.

Classic Unix permissions ([[File Permissions]], [[Managing Permissions]]) answer "can **this user** read/write/execute this file?" MAC systems add a second, independent layer: "**regardless of Unix permissions**, is **this specific program** allowed to do this action at all?" A root-owned web server process with every Unix permission in the world can **still** be blocked from reading `/etc/shadow`, because its **profile** simply never grants that — even root running that confined program doesn't get to override the profile from inside it.

| | Classic Unix permissions | AppArmor |
| :--- | :--- | :--- |
| Granularity | Per user/group/other | Per **program**, independent of who's running it |
| What's restricted by default | Only what `rwx` bits say | **Nothing**, unless a profile exists and is loaded for that program |
| Root's power | Root bypasses almost everything | Root running a **confined** program is still bound by that program's profile |
| Identifies the subject by | UID/GID | The program's **file path** |

### 1.1 How it's different from SELinux (full comparison lives in [[SELinux]] Section 12)

| | AppArmor | SELinux |
| :--- | :--- | :--- |
| Identifies objects by | **Path** (`/var/www/html/**`) | **Label** stored as an extended attribute on the file itself |
| Confines | Only programs **with a loaded profile** — everything else runs unconfined | **Everything** is labeled; the whole system is under policy |
| Policy format | Plain text, human-readable, in `/etc/apparmor.d/` | Compiled binary policy modules |
| Effect of moving a file | A renamed/moved file may **no longer match** the path rules in its profile | The label **travels with the inode** (if copied correctly) — survives a rename |
| Typical complexity | Lower; easier to hand-read and hand-write | Higher; far more granular, steeper learning curve |

**Neither is "better"** — they're different design trade-offs. AppArmor's path-based approach is easier to reason about for "here's the one binary I'm worried about"; SELinux's label-based approach is more thorough but harder to read at a glance. Ubuntu ships AppArmor as default; RHEL ships SELinux as default; you'll meet both in a mixed-OS career.

---

## 2. Reading Status: `aa-status`

```bash
sudo aa-status
```
On a working system (standard output, documented — not independently runnable in this sandbox):
```text
apparmor module is loaded.
50 profiles are loaded.
38 profiles are in enforce mode.
   /usr/sbin/sshd
   /usr/sbin/tcpdump
   ...
12 profiles are in complain mode.
   /usr/bin/man
   ...
15 processes have profiles defined.
10 processes are in enforce mode.
5 processes are in complain mode.
0 processes are unconfined but have a profile defined.
```
I ran the actual command here and confirmed the **unsupported-kernel path**:
```text
$ sudo aa-status
apparmor not present.
```
That exact message, and the nonzero exit code, is itself the correct, documented behavior when the running kernel lacks AppArmor support — distinguishing "AppArmor isn't doing anything because the kernel can't run it" from "AppArmor is loaded and simply has zero profiles," which would instead report `0 profiles are loaded.`

| Line in `aa-status` output | Meaning |
| :--- | :--- |
| `N profiles are loaded` | Total profiles AppArmor knows about |
| `N profiles are in enforce mode` | Actually **blocking** disallowed actions |
| `N profiles are in complain mode` | **Logging only** — nothing is blocked (Section 5) |
| `N processes are unconfined but have a profile defined` | A profile **exists** for that binary but **isn't loaded/applied** to the running process — usually means the service needs restarting after the profile was installed/changed |

```bash
sudo aa-unconfined          # list listening network processes that have NO profile at all — a real attack-surface audit
```

**Practice:**

- [ ] Run `aa-status` (or, on an unsupported kernel, confirm the exact `apparmor not present` behavior) and identify enforce vs complain counts
- [ ] Run `aa-unconfined` and discuss what an unconfined listening process means for your attack surface

---

## 3. Anatomy of a Profile

Profiles live in **`/etc/apparmor.d/`**, named after the confined binary's path with slashes replaced by dots (`/usr/sbin/sshd` → `usr.sbin.sshd`). A real shipped example, `/etc/apparmor.d/bin.ping` (inspected directly on this machine):
```text
abi <abi/4.0>,
include <tunables/global>

profile ping /{usr/,}bin/{,iputils-}ping {
  include <abstractions/base>
  include <abstractions/consoles>
  include <abstractions/nameservice>

  capability net_raw,
  capability setuid,
  network inet raw,
  network inet6 raw,

  /{,usr/}bin/{,iputils-}ping mixr,
  /etc/modules.conf r,

  include if exists <local/bin.ping>
}
```
| Piece | Meaning |
| :--- | :--- |
| `abi <abi/4.0>,` | Which AppArmor policy-language ABI version this profile targets |
| `include <tunables/global>` | Pulls in shared variables (`@{HOME}`, etc.) from `/etc/apparmor.d/tunables/` |
| `profile ping /path/{,alt-name} { ... }` | The confined program's path (brace-expansion lets one profile cover a few path variants) |
| `include <abstractions/base>` | A **reusable rule bundle** — "base" grants the bare minimum any program needs (basic libs, `/etc/ld.so.cache`, etc.) |
| `capability net_raw,` | Grants a specific **Linux capability** (raw sockets), not a blanket root-equivalent grant |
| `network inet raw,` | Network access rule: this address family + socket type only |
| `/path mixr,` | A **file rule**: this path, with these access modes |
| `include if exists <local/bin.ping>` | Loads a **local override** file if present — the standard, upgrade-safe way to customize a packaged profile (Section 6) |

### 3.1 File access mode letters

| Letter | Grants |
| :--- | :--- |
| `r` | read |
| `w` | write |
| `a` | append-only (subset of write) |
| `x` | execute |
| `m` | map into memory (mmap with `PROT_EXEC`) — needed for shared libraries |
| `i` | execute and **i**nherit the current profile (child keeps the parent's confinement) |
| `p`/`u`/`P`/`U` | execute under a **different** profile (transition), with/without environment cleaning |
| `k` | lock |
| `l` | link |

A rule like `/{,usr/}bin/{,iputils-}ping mixr,` grants **m**map, **i**nherit-on-exec, e**x**ecute, and **r**ead, all on that one path pattern.

### 3.2 Path globbing

| Pattern | Matches |
| :--- | :--- |
| `*` | Any characters, **not** crossing a `/` |
| `**` | Any characters, **including** `/` (crosses directories) |
| `{a,b}` | Either literal `a` or `b` (brace expansion) |
| `?` | Exactly one character |

### 3.3 `deny` rules

```text
deny /etc/shadow r,
deny network,
```
Explicit **denials** are evaluated with the highest priority and override any broader `allow`-style rule elsewhere (including from an included abstraction) — the standard way to carve out a specific exception from an otherwise-permissive included bundle.

**Practice:**

- [ ] Read a real shipped profile (`/etc/apparmor.d/bin.ping` or similar) and identify every piece: `abi`, `include`, `capability`, file rules, access-mode letters
- [ ] Write your own minimal profile for a fictional program, including at least one `deny` rule
- [ ] Add a `local/` override to a packaged profile rather than editing it directly

---

## 4. Writing and Validating a Profile (Tested)

```bash
sudo vim /etc/apparmor.d/usr.local.bin.myapp
```
I wrote this profile for a fictional application:
```text
abi <abi/4.0>,
include <tunables/global>

/usr/local/bin/myapp {
  include <abstractions/base>

  /usr/local/bin/myapp mr,
  /etc/myapp/** r,
  /var/log/myapp/*.log w,
  /tmp/myapp-*.tmp rw,

  deny /etc/shadow r,
  deny network,
}
```
### 4.1 Validating syntax WITHOUT needing the kernel module (tested)

`apparmor_parser -Q` parses and checks a profile's **syntax** without loading it into the kernel — this works even on a system where AppArmor itself can't run, which is exactly what let me test this for real:
```bash
apparmor_parser -Q usr.local.bin.myapp
```
My genuine, correctly-written profile above parsed with **no error** (exit code 0). Then I deliberately broke it two different ways:

**Missing a trailing comma** (a single, extremely common typo):
```text
$ apparmor_parser -Q broken.profile
AppArmor parser error for broken.profile in profile broken.profile at line 9:
missing an end of line character? (entry: /etc/myapp/**)
```
**Malformed braces:**
```text
$ apparmor_parser -Q broken2.profile
AppArmor parser error for broken2.profile in profile broken2.profile at line 16:
syntax error, unexpected end of file, expecting TOK_ID or TOK_MODE or TOK_SET_VAR
```
Both are **real, exact parser output** — genuinely useful, line-numbered errors, not paraphrased documentation. **Always run `apparmor_parser -Q` on a hand-edited profile before loading it** — exactly the same discipline as `nginx -t`, `sshd -t`, or `visudo`'s built-in syntax check, and it works even in environments (containers, some cloud images) where the kernel module itself isn't available, making it a safe first check anywhere.

### 4.2 Loading a profile for real (documented; blocked here by the missing kernel module)

```bash
sudo apparmor_parser -r /etc/apparmor.d/usr.local.bin.myapp   # -r = replace/reload
sudo aa-status | grep myapp                                   # confirm it's loaded and in which mode
```
On this sandbox, actually loading (as opposed to `-Q` syntax-checking) correctly failed with the real, honest reason:
```text
Cache read/write disabled: interface file missing. (Kernel needs AppArmor 2.4 compatibility patch.)
Warning: unable to find a suitable fs in /proc/mounts, is it mounted?
```
This is the parser telling you plainly that the **securityfs/AppArmor kernel interface isn't present** — the correct diagnostic message for this exact situation, and a useful one to recognize if you ever meet it on a minimal/custom kernel or a container that disabled the LSM.

---

> [!lab] Lab `apparmor-profile`: Write and validate an AppArmor profile
> Write `/etc/apparmor.d/usr.local.bin.reportgen` for the script `/usr/local/bin/reportgen`: the base and bash abstractions, read access to `/srv/reports/`, write access to `/var/lib/reportgen/`, an explicit `deny` for `/etc/shadow`, and a hook for local changes. It must pass `apparmor_parser -Q -T`. Containers cannot enforce it; on a VM with AppArmor, load it too.
>
> ```bash
> lab setup apparmor-profile
> lab shell
> lab check apparmor-profile
> ```
>
> - [ ] Lab `apparmor-profile` passed

**Practice:**

- [ ] Validate it with `apparmor_parser -Q`, confirm it's clean, then deliberately introduce a syntax error and read the real parser message

## 5. Complain Mode: Learn Before You Block (The Safe Workflow)

This is AppArmor's single most important practical habit, and it's the **same philosophy** as SELinux's permissive mode ([[SELinux]] Section 6) — just applied **per-profile** instead of system-wide.

| Mode | Behavior |
| :--- | :--- |
| **enforce** | Disallowed actions are **blocked**, and logged |
| **complain** | Disallowed actions are **only logged**, nothing is blocked |

```bash
sudo aa-complain /etc/apparmor.d/usr.local.bin.myapp    # switch ONE profile to complain mode
# ... run the application normally, exercise every feature ...
sudo journalctl -k | grep -i 'apparmor=\"ALLOWED\"'       # complain-mode denials are logged as ALLOWED (not blocked, but noted)
# ... add the rules the log reveals are actually needed ...
sudo aa-enforce /etc/apparmor.d/usr.local.bin.myapp      # switch back to enforce once satisfied
```
> [!tip] This is dramatically safer than "write the profile once and hope"
> Putting a **brand-new** profile straight into enforce mode on a production application is how you find out, the hard way, about every file path the application touches that you didn't think to include. **complain** mode runs the application completely normally while silently recording every action that **would** have been denied — turn those log lines into profile rules, iterate, and only switch to enforce once a realistic workload has run clean.

### 5.1 Why "per-profile" mode matters (a genuine AppArmor vs SELinux distinction)

SELinux's `setenforce 0`/`1` is a **single, system-wide** switch (permissive or enforcing for literally everything at once — a blunt instrument, deliberately so, Section 6 of [[SELinux]]). AppArmor's `aa-complain`/`aa-enforce` operate on **one profile at a time**. This means you can safely put **one single risky, newly-written profile** into complain mode while every **other** already-trusted profile on the same system stays in full enforce mode — a materially finer-grained and lower-risk rollout than SELinux's all-or-nothing toggle. This is a real, meaningful operational difference worth knowing, not just a command-name difference.

### 5.2 `aa-genprof`: guided profile creation (documented)

For a program with **no** existing profile at all, `aa-genprof` automates the complain-mode-then-review workflow interactively: it puts the target in complain mode, waits while you exercise it, then **shows you each logged event** and asks whether to add it, scan it into an abstraction, glob it, or ignore it — producing a first-draft profile without hand-writing every rule from scratch. `aa-logprof` does the same **review-and-refine** step against an **existing** profile's complain-mode log, for tightening one you already have.

**Practice:**

- [ ] (On a system with kernel support) Put a profile in complain mode, exercise the program, and read the resulting `apparmor="ALLOWED"` log lines
- [ ] Explain, out loud, why AppArmor's complain/enforce modes are per-profile while SELinux's permissive/enforcing is system-wide, and why that's a genuine design trade-off, not just different naming

---

## 6. Customizing a Packaged Profile Without Losing It on Upgrade

Never hand-edit a distro-shipped profile file directly — a package upgrade will **overwrite your changes**. Every well-formed shipped profile ends with exactly the pattern seen in `bin.ping` above:
```text
include if exists <local/bin.ping>
```
Put your **additions** in the referenced local file instead:
```bash
sudo vim /etc/apparmor.d/local/bin.ping
```
```text
# local additions — survives package upgrades
/home/*/myspecialfile rw,
```
```bash
sudo apparmor_parser -r /etc/apparmor.d/bin.ping    # reload the MAIN profile; it picks up the local include automatically
```
This mirrors exactly the same discipline you'd use for `sshd_config.d/*.conf` drop-ins or `sudoers.d/` files — never edit the package-owned file, always add alongside it in the place the package explicitly reserved for customization.

---

## 7. Finding and Reading Denials

```bash
sudo journalctl -k | grep -i 'apparmor="DENIED"'
# or, if auditd is running instead of relying on the kernel ring buffer:
sudo ausearch -m apparmor
```
A real denial line looks like:
```text
audit: type=1400 audit(...): apparmor="DENIED" operation="open" profile="/usr/local/bin/myapp"
name="/etc/secret.conf" pid=1234 comm="myapp" requested_mask="r" denied_mask="r" fsuid=1000 ouid=0
```
| Field | Meaning |
| :--- | :--- |
| `apparmor="DENIED"` | This was actually **blocked** (enforce mode). In complain mode you'd see `apparmor="ALLOWED"` for the same event, with the action logged but not stopped |
| `operation="open"` | What syscall-level action was attempted |
| `profile="..."` | Which confined program's profile did the blocking |
| `name="..."` | The specific path that was denied |
| `requested_mask`/`denied_mask` | What access was asked for vs. what was refused |

**The fix is always the same shape**: add the specific path and the specific mode actually needed to the profile (or its `local/` override), re-parse, reload, and re-test — never a blanket "allow everything" rule, which defeats the entire purpose of confinement.

**Practice:**

- [ ] (On a system with kernel support) Switch that profile to enforce and provoke a real `apparmor="DENIED"` entry

---

## 8. Snap, Docker and LXD: AppArmor Underneath

- **Snap packages** are confined by AppArmor profiles **auto-generated per-snap** at install time, based on the permissions ("interfaces") the snap declares it needs (network, home, camera, etc.) — this is a large part of how Snap's sandboxing model actually works under the hood, not a separate mechanism.
- **Docker** ships a default profile (commonly `docker-default`) applied to every container unless overridden, restricting what a containerized process can do to the **host** even if it's root *inside* the container.
- **LXD** similarly confines its containers via generated AppArmor profiles.

This is why `aa-status` on a real Ubuntu server often shows profiles you never wrote yourself — Snap and container runtimes are quietly managing their own.

---

## 9. What You Will Stumble Upon at Work

- **"I installed an app and it can't read its own config file."** Almost always a missing path rule in its profile. Check `journalctl -k | grep apparmor` **before** assuming it's a classic Unix-permissions problem — the file can be perfectly readable by that Unix user and still blocked by AppArmor.
- **A profile that "worked yesterday" breaks after moving the application.** AppArmor is path-based (Section 1.1) — relocating the binary or its data directory means the **old** profile's path rules simply no longer match. Update the profile (or write a new one for the new path) rather than assuming confinement will "follow" the program the way SELinux labels follow an inode.
- **"Just disable AppArmor" as a quick fix.** The same bad advice pattern as "just disable SELinux" ([[SELinux]] Section "What You Will Stumble Upon at Work"). The correct move is **complain mode on the one affected profile**, read the log, add exactly what's needed, re-enforce.
- **Editing a packaged profile directly, then losing the change on the next `apt upgrade`.** Use the `local/` override pattern (Section 6) from the start.
- **A service that logs AppArmor denials but the admin never looks, because logging "looks fine."** Complain-mode `ALLOWED` log lines and enforce-mode `DENIED` log lines look superficially similar in a busy log stream — know which mode a profile is actually in (`aa-status`) before interpreting what you're reading.
- **Container/Snap weirdness traced back to AppArmor, not the container runtime itself.** A Docker container behaving oddly around a bind-mounted path, or a Snap unable to reach a file outside its sandbox, is frequently the **host's** AppArmor profile for that runtime, not a bug in the application.
- **Mixed-OS shops translating a security requirement between RHEL and Ubuntu fleets.** "This process must not read `/etc/shadow`" is a `deny /etc/shadow r,` line in an AppArmor profile and a type-enforcement rule (or simply the absence of a `semanage fcontext` grant) in SELinux — same intent, genuinely different mechanism, and knowing both lets you write one security policy document that's accurate for either OS.

### Legacy vs Modern

| Legacy (you will still see this) | Modern (prefer for new work) |
| :--- | :--- |
| "Disable AppArmor" as the fix for any denial | **complain** mode on the specific profile, then targeted rules, then **enforce** |
| Hand-editing a package-shipped profile directly | A `local/` override include, surviving package upgrades |
| Writing a profile from scratch by guessing every path | `aa-genprof`/`aa-logprof`-assisted, log-driven profile creation |
| Loading an edited profile straight away | `apparmor_parser -Q` syntax validation first, every time |
| Assuming "no profile = safe" | `aa-unconfined` to actively audit which listening processes have **no** confinement at all |

> [!failure] Common mistakes (summary)
> 1. Disabling AppArmor wholesale to fix one application's denial.
> 2. Editing a distro-shipped profile directly instead of using its `local/` include.
> 3. Loading an edited profile without `apparmor_parser -Q` first.
> 4. Forgetting that AppArmor is path-based: moving a confined binary/data directory breaks its profile matching.
> 5. Writing an overly broad rule (e.g., granting `rw` on `/**`) instead of the narrowest path/mode actually needed.
> 6. Not checking `aa-status` to confirm whether a profile is in complain or enforce mode before reasoning about a log entry.
> 7. Assuming a program with no profile is somehow "fine" — it's simply unconfined, not audited (`aa-unconfined` exists precisely to surface this).

---

## 10. Self-Check Questions

> [!question]- What does AppArmor confine that classic Unix permissions don't?
> It restricts what a **specific program** may do, independent of which user (including root) is running it — a profile's rules apply even to a root-owned confined process, which Unix permissions alone can't express.

> [!question]- How does AppArmor identify what to confine, and how is that different from SELinux?
> By the program's **file path**. SELinux instead labels the files/objects themselves with a security context stored as an extended attribute — so moving a file breaks AppArmor's path match but (if copied correctly) preserves SELinux's label.

> [!question]- What's the AppArmor equivalent of SELinux's permissive mode, and what's one genuine functional difference between them?
> **complain** mode. The key difference: SELinux's permissive/enforcing toggle is normally system-wide (`setenforce`), while AppArmor's complain/enforce setting is **per-profile** (`aa-complain`/`aa-enforce` on one specific profile) — a materially finer-grained rollout control.

> [!question]- What does `apparmor_parser -Q` do, and why is it useful even on a system where AppArmor itself can't run?
> It validates a profile's **syntax** without loading it into the kernel, so it works even when the kernel module/interface is unavailable — making it a safe first check in any environment, including containers or minimal kernels.

> [!question]- Why should you never edit a distro-shipped AppArmor profile file directly?
> A package upgrade will overwrite it, silently discarding your changes. Add customizations to the profile's `local/` include file instead, which survives upgrades.

> [!question]- In a kernel log line, what's the difference between `apparmor="DENIED"` and `apparmor="ALLOWED"`?
> `DENIED` means the action was actually blocked (the profile is in enforce mode). `ALLOWED` on a logged-but-unusual action generally indicates complain mode — the action was permitted but still recorded as something that would have been denied under enforce.

> [!question]- What does the file-rule mode letter `m` grant, and why does it matter for shared libraries?
> Permission to `mmap` the file with executable memory protection — required for loading shared libraries (`.so` files) into the confined program's address space; without it, the program can often read the library file but fail to actually execute code from it.

> [!question]- What is `aa-unconfined` for?
> Listing listening network processes that have **no** AppArmor profile loaded at all — a direct audit of unconfined attack surface on a system.

> [!question]- How do Snap packages and Docker containers relate to AppArmor on Ubuntu?
> Snap auto-generates a confining AppArmor profile per installed snap based on its declared interfaces; Docker applies a default profile (e.g., `docker-default`) to every container unless overridden. Both depend on the same underlying AppArmor mechanism documented in this note, not a separate sandboxing system.

> [!question]- What should you do before switching a brand-new profile straight to enforce mode in production?
> Run it in **complain** mode first, exercise realistic usage, review the resulting log entries, add the specific rules actually needed, and only then switch to enforce — avoiding an application outage from an incomplete profile.

---

## Advanced Topics

> [!warning] Beyond the exam
> Not required for RHCSA/Linux+; useful once you're writing or auditing AppArmor profiles seriously.

### A1. Profile Transitions (`px`, `cx`, `ux`)

Beyond plain `x` (execute, inherit the current profile), AppArmor supports **transitions** to a different, specifically-named profile on exec:
```text
/usr/bin/some-helper px,     # execute under some-helper's OWN profile, discard parent's
/usr/bin/some-helper cx,     # execute under a CHILD profile (profile#child)
/usr/bin/some-helper ux,     # execute UNCONFINED (rarely appropriate — use sparingly, if ever)
```
Capitalized variants (`Px`, `Cx`, `Ux`) additionally **scrub the environment** on transition, relevant for setuid-style helpers.

### A2. Namespaces and `change_profile`

AppArmor supports **namespaces** (isolated sets of profiles, used heavily by container runtimes so each container's confinement doesn't collide with the host's profile names) and a `change_profile` rule letting a running process explicitly switch to a different profile mid-execution, under controlled conditions.

### A3. Network Mediation Detail

Modern AppArmor (the version in this note, ABI 4.0+) supports granular network rules beyond the older coarse `network,` keyword:
```text
network inet stream,
network inet6 dgram,
network unix,
```
Restricting by address family and socket type, not just "networking yes/no."

### A4. `audit` and `owner` Qualifiers

```text
audit /var/log/myapp/*.log w,     # force logging of this rule even when ALLOWED, for extra visibility
owner /home/*/.myapp/** rw,       # only grant access when the accessing process's owner matches the file's owner
```
`owner` is a useful tightening for any rule involving user home directories, preventing one user's confined process from reading another user's files under a path pattern that would otherwise match broadly.

### A5. Full Custom-Profile Lifecycle With `aa-genprof`

The documented, guided flow for a program with zero existing profile:
```bash
sudo aa-genprof /usr/local/bin/myapp
# (in another terminal) exercise every feature of myapp realistically
# back in aa-genprof: step through each logged event, choosing Allow/Deny/Glob/Scan per prompt
# finish: writes /etc/apparmor.d/usr.local.bin.myapp and loads it
```
This produces a far more complete first draft than hand-writing rules from guesswork, because it's driven entirely by what the program **actually did** during a real run.

---

## Quick Cheat Sheet

```bash
# ---- status ----
sudo aa-status                          # loaded profiles, modes, confined processes
cat /sys/module/apparmor/parameters/enabled    # Y if kernel support is active
sudo aa-unconfined                      # listening processes with NO profile at all

# ---- profile validation (works even without kernel support) ----
apparmor_parser -Q /etc/apparmor.d/PROFILE      # syntax check ONLY, no load
sudo apparmor_parser -r /etc/apparmor.d/PROFILE # (re)load into the kernel

# ---- modes (PER-PROFILE, unlike SELinux's system-wide toggle) ----
sudo aa-complain /etc/apparmor.d/PROFILE    # log only, don't block — use while developing
sudo aa-enforce  /etc/apparmor.d/PROFILE    # block disallowed actions

# ---- guided profile creation / refinement ----
sudo aa-genprof /path/to/binary         # interactive: builds a profile from observed behavior
sudo aa-logprof                         # reviews complain-mode log, refines EXISTING profiles

# ---- denials ----
sudo journalctl -k | grep -i 'apparmor="DENIED"'     # enforce mode: actually blocked
sudo journalctl -k | grep -i 'apparmor="ALLOWED"'    # complain mode: would have been blocked
sudo ausearch -m apparmor                             # if auditd is running

# ---- profile syntax quick reference ----
# file modes:  r w a x m i k l   (+ Pp/Uu/Cc for exec transitions)
# path globs:  *  (no /)   **  (crosses /)   {a,b}   ?
# deny PATH MODE,          <- explicit deny, highest priority
# include <abstractions/NAME>
# include if exists <local/PROFILENAME>     <- upgrade-safe customization point

sudo systemctl reload apparmor          # reload all profiles after editing several
```

---

## Connections

- **Parent Node:** [[18 - Security Hardening]]
- **Related:** [[SELinux]] (the RHEL-family equivalent; Section 12 there is this note's mirror image), [[Firewall]] (the other half of host hardening), [[File Permissions]] / [[Managing Permissions]] / [[ACLs, umask & Special Permissions]] (the classic layer AppArmor sits on top of), [[Podman]] (container confinement), [[Reading & Filtering Logs]] / [[System Logging|System Logging (rsyslog & journald)]] (finding denials), [[Creating New Services]] (profiles for custom daemons)
