---
title: "Shared Libraries"
parent: "[[10 - Package Management]]"
status: sub-node
difficulty: hard
priority: later
aliases:
  - "Shared Libraries (ldd, ldconfig, ld.so.conf & LD_LIBRARY_PATH)"
  - "ldconfig"
  - "ldd"
  - "LD_LIBRARY_PATH"
tags: [devops, linux, lpic-1, shared-libraries, ldd, ldconfig, ld-so, dynamic-linker, packages, sysadmin]
category: Linux Roadmap
verified: 2026-12-15
---

# Shared Libraries (`ldd`, `ldconfig`, `/etc/ld.so.conf` & `LD_LIBRARY_PATH`)

**Parent:** [[10 - Package Management]]

> [!info] Sub-Node Scope & Certification Focus (LPIC-1 102.3 + Production Ops)
> Almost every program on a Linux system is **dynamically linked**: the binary holds only its own code and a list of **shared libraries** (`.so` files) it needs. When it starts, the **dynamic linker** (`ld-linux-x86-64.so.2`) finds those libraries and loads them. When that lookup fails you get one of the most common errors after a manual install: `error while loading shared libraries: libfoo.so.1: cannot open shared object file`. This note teaches how the lookup works and how to fix it properly.

> [!abstract] What you will be able to do after this note
> - Explain **static vs dynamic** linking and what a **soname** is
> - List a program's libraries with **`ldd`**, and read them safely from an untrusted binary with **`readelf`/`objdump`**
> - Explain the **search order**: RPATH/RUNPATH, `LD_LIBRARY_PATH`, `/etc/ld.so.cache`, default directories
> - Add a library directory **permanently** with `/etc/ld.so.conf.d/` + **`ldconfig`**, and know why `LD_LIBRARY_PATH` is only a stopgap
> - Find **which package** provides a missing library on RHEL and Ubuntu

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Not an objective; useful when software you install from a tarball or third-party RPM won't start |
> | **CompTIA Linux+ (XK0-006)** | **2.4** Software; **5.2** Hardware, storage and OS issues. Topics: library dependencies of installed software; "cannot open shared object file" errors |
> | **LPIC-1 (v5.0)** | **102.3** Manage shared libraries. Topics: `ldd`, `ldconfig`, `/etc/ld.so.conf`, `LD_LIBRARY_PATH`, sonames |
> | **LFCS** | Operations Deployment: Search for, install, validate, and maintain software packages or repositories |

> [!warning] Exam tip
> LPIC-1 102.3 is small (weight 1) but very predictable. Know four things: **`ldd`** lists a program's libraries; **`/etc/ld.so.conf`** (and its `include /etc/ld.so.conf.d/*.conf`) lists extra directories; **`ldconfig`** rebuilds **`/etc/ld.so.cache`** and must be run after you change those files; **`LD_LIBRARY_PATH`** adds directories for one shell or one command only.

---

## 1. Static vs Dynamic Linking

> [!model] Mental model: a program carries a shopping list, the dynamic linker does the shopping
> A dynamically linked program does not contain its libraries; it lists the **sonames** it needs (`libssl.so.3`). At every start, the dynamic linker `ld.so` searches for each name in a fixed order and loads the first match. "cannot open shared object file" means the search came up empty; the fix is to put the directory into the search order permanently (`/etc/ld.so.conf.d/` + `ldconfig`), not to export `LD_LIBRARY_PATH` everywhere.

```flow
title: Where ld.so looks for libssl.so.3
RPATH in the binary | only if it has no RUNPATH
-> not found
LD_LIBRARY_PATH | environment variable, ignored for setuid programs
-> not found
RUNPATH in the binary | set at build time
-> not found
/etc/ld.so.cache | built by ldconfig from /etc/ld.so.conf.d/
-> not found
/lib64, /usr/lib64 (or the multiarch dirs) | the defaults
```

| | Static (`.a`) | Dynamic / shared (`.so`) |
| :--- | :--- | :--- |
| **Where the library code lives** | Copied **into** the binary at build time | In a separate `.so` file, loaded at run time |
| **Binary size** | Large | Small |
| **Security update of the library** | Every program must be **rebuilt** | Update the library package once; programs pick it up at their **next start** |
| **Memory** | Each process has its own copy | One copy in RAM, shared by all processes |
| **`file` says** | `statically linked` | `dynamically linked, interpreter /lib64/ld-linux-x86-64.so.2` |
| **`ldd` says** | `not a dynamic executable` | The list of libraries |

```bash
file /bin/ls
# /bin/ls: ELF 64-bit LSB pie executable, x86-64, ..., dynamically linked, interpreter /lib64/ld-linux-x86-64.so.2, ...
```

The "interpreter" is the **dynamic linker/loader** (`ld.so`, on x86-64 `ld-linux-x86-64.so.2`). The kernel starts it first, and it loads the libraries before `main()` runs.

> [!note] "Programs pick it up at their next start"
> After a library update (for example OpenSSL or glibc), processes that are **already running** still use the old copy in memory. That's why you restart services after patching: `dnf needs-restarting -s` (RHEL) or `needrestart` (Ubuntu) tells you which ones. See [[Patch Management]].

---

## 2. Library Names: Real Name, Soname and Linker Name

One library usually appears as **three** names. This is the part people skip, and it causes real failures (see the lab in section 5):

| Name | Example | What it is | Who uses it |
| :--- | :--- | :--- | :--- |
| **Real name** | `libz.so.1.3` | The actual file, with the full version | The file on disk |
| **Soname** | `libz.so.1` | Symlink → real name; the number changes only when the library breaks compatibility | **The dynamic linker at run time** (it's what programs record as `NEEDED`) |
| **Linker name** | `libz.so` | Symlink used by `gcc -lz` when **building** | Developers; shipped in **`-devel`** (RHEL) or **`-dev`** (Ubuntu) packages |

```bash
ls -l /usr/lib/x86_64-linux-gnu/libz.so*     # Ubuntu (RHEL: /usr/lib64/libz.so*)
# libz.so -> libz.so.1.3      (only if zlib1g-dev / zlib-devel is installed)
# libz.so.1 -> libz.so.1.3
# libz.so.1.3
```

A binary stores the **soname** it was built against:
```bash
readelf -d /bin/ls | grep NEEDED
#  (NEEDED)  Shared library: [libselinux.so.1]
#  (NEEDED)  Shared library: [libc.so.6]
```

`ldconfig` creates the **soname symlinks** automatically from each library's internal `SONAME` field. It does **not** create the linker-name (`libfoo.so`) link; that one comes from the `-devel`/`-dev` package.

---

## 3. Where Libraries Live

| Distro | 64-bit libraries | Notes |
| :--- | :--- | :--- |
| **RHEL 9/10 and derivatives** | `/usr/lib64` | `/usr/lib` holds 32-bit and architecture-independent files |
| **Ubuntu** | `/usr/lib/x86_64-linux-gnu` | "Multiarch" layout: one directory per architecture |
| **Both** | `/lib` → `usr/lib`, `/lib64` → `usr/lib64` | Symlinks ("merged `/usr`"); old paths still work |
| **Locally built software** | `/usr/local/lib` (or `/opt/<app>/lib`) | See the RHEL trap below |

> [!warning] RHEL does not search `/usr/local/lib` by default
> On Ubuntu, `/etc/ld.so.conf.d/libc.conf` adds `/usr/local/lib`, so a `make install` there usually just works. On **RHEL**, the default search directories are only `/lib64` and `/usr/lib64`. Software installed into `/usr/local/lib` or `/usr/local/lib64` fails with "cannot open shared object file" until you add that directory to `/etc/ld.so.conf.d/` and run `ldconfig`.

---

## 4. How the Dynamic Linker Searches

For every `NEEDED` library, `ld.so` looks in this order and stops at the first match:

1. **`DT_RPATH`** in the binary (only if it has no `DT_RUNPATH`; legacy)
2. **`LD_LIBRARY_PATH`** (ignored for SUID/SGID programs, for security)
3. **`DT_RUNPATH`** in the binary (set at build time with `-Wl,-rpath,...`; `$ORIGIN` means "the binary's own directory")
4. **`/etc/ld.so.cache`**, the index that `ldconfig` builds from `/etc/ld.so.conf` and `/etc/ld.so.conf.d/*.conf`
5. The **default directories** (`/lib64`, `/usr/lib64` on RHEL; the multiarch directories on Ubuntu)

```bash
cat /etc/ld.so.conf
# include /etc/ld.so.conf.d/*.conf
ls /etc/ld.so.conf.d/                  # one file per package or application, one directory per line
ldconfig -p | head                     # print the cache: "766 libs found in cache `/etc/ld.so.cache'"
ldconfig -p | grep libssl              # is this library known to the linker?
```

To watch the search happen, use `LD_DEBUG`:
```bash
LD_DEBUG=libs ./app 2>&1 | head
#  find library=libgreet.so.1 [0]; searching
#   search cache=/etc/ld.so.cache
#   search path=/lib/x86_64-linux-gnu/...:/usr/lib/x86_64-linux-gnu:...   (system search path)
#    trying file=/lib/x86_64-linux-gnu/libgreet.so.1
```

---

## 5. Lab: Build a Library, Break It, Fix It Three Ways

This needs `gcc` (`dnf install gcc` / `apt install gcc`). Everything happens in a scratch directory; only step 4 touches the system, and it is undone at the end.

```bash
mkdir -p ~/libtest/lib && cd ~/libtest

cat > greet.c <<'EOF'
#include <stdio.h>
void greet(const char *n){ printf("hello, %s\n", n); }
EOF
cat > app.c <<'EOF'
void greet(const char *n);
int main(void){ greet("world"); return 0; }
EOF

# 1. Build a shared library with real name libgreet.so.1.0.0 and soname libgreet.so.1
gcc -fPIC -shared -Wl,-soname,libgreet.so.1 -o lib/libgreet.so.1.0.0 greet.c
ln -s libgreet.so.1.0.0 lib/libgreet.so          # linker name, for building
gcc -o app app.c -Llib -lgreet                    # link the program against it

# 2. Run it: it fails, because lib/ is not in any search path
./app
# ./app: error while loading shared libraries: libgreet.so.1: cannot open shared object file: No such file or directory
ldd ./app | grep greet
#	libgreet.so.1 => not found
```

**Fix A: `LD_LIBRARY_PATH` (temporary, one command or one shell)**
```bash
LD_LIBRARY_PATH=$PWD/lib ./app
# STILL fails: libgreet.so.1 cannot open shared object file
ls lib/        # libgreet.so  libgreet.so.1.0.0   <- there is no file called libgreet.so.1
ldconfig -n lib                 # -n: only create soname links in this directory, don't touch the cache
ls -l lib/     # libgreet.so.1 -> libgreet.so.1.0.0 now exists
LD_LIBRARY_PATH=$PWD/lib ./app
# hello, world
```
This is the soname lesson from section 2: the program asks for **`libgreet.so.1`**, so that exact name must exist.

**Fix B: RUNPATH baked into the binary (good for self-contained apps under `/opt`)**
```bash
gcc -o app-rp app.c -Llib -lgreet -Wl,-rpath,'$ORIGIN/lib'
./app-rp                         # hello, world  (no environment variable needed)
readelf -d app-rp | grep RUNPATH
#  (RUNPATH)  Library runpath: [$ORIGIN/lib]
```

**Fix C: system-wide with `/etc/ld.so.conf.d/` + `ldconfig` (the proper way for a server)**
```bash
sudo mkdir -p /opt/greet/lib
sudo cp -a lib/* /opt/greet/lib/
echo /opt/greet/lib | sudo tee /etc/ld.so.conf.d/greet.conf
sudo ldconfig                                    # rebuild /etc/ld.so.cache
ldconfig -p | grep greet
#	libgreet.so.1 (libc6,x86-64) => /opt/greet/lib/libgreet.so.1
./app                                            # hello, world, from any shell, for any user
ldd ./app | grep greet
#	libgreet.so.1 => /opt/greet/lib/libgreet.so.1 (0x...)

# Undo
sudo rm /etc/ld.so.conf.d/greet.conf && sudo rm -rf /opt/greet && sudo ldconfig
./app            # fails again, as expected
rm -rf ~/libtest
```

> [!example] Where you will see which fix
> - **`LD_LIBRARY_PATH`**: quick tests, wrapper scripts of vendor software (`/opt/vendor/bin/run.sh` exporting it), CI jobs
> - **RUNPATH `$ORIGIN`**: self-contained application bundles (browsers, IDEs, games, many tarball releases)
> - **`/etc/ld.so.conf.d/`**: libraries meant for the whole system, e.g. a database client library in `/opt/oracle/instantclient`

---

## 6. Inspecting a Program's Libraries Safely

```bash
ldd /usr/bin/curl                    # resolved paths, using the real search order
objdump -p /usr/bin/curl | grep NEEDED   # only what the binary asks for, nothing is run
readelf -d /usr/bin/curl | grep -E 'NEEDED|RUNPATH|RPATH'
```

> [!warning] Don't run `ldd` on untrusted binaries
> The `ldd` man page warns that in some cases `ldd` **executes the program** to get its answer. For a file you downloaded and don't trust, use `objdump -p` or `readelf -d`, which only read the file.

---

## 7. Fixing "cannot open shared object file" on a Real System

1. **Which library is missing?** `ldd /path/to/program | grep "not found"`
2. **Is it installed somewhere?** `find / -name 'libfoo.so*' 2>/dev/null`
3. **If it's installed in a directory the linker doesn't search**: add that directory to `/etc/ld.so.conf.d/<app>.conf`, then run `sudo ldconfig`
4. **If it's not installed**, find the package that provides it:
   ```bash
   # RHEL
   dnf provides '*/libfoo.so.1'
   # Ubuntu (needs: sudo apt install apt-file && sudo apt-file update)
   apt-file search libfoo.so.1
   dpkg -S libz.so.1                   # which INSTALLED package owns a file
   rpm -qf /usr/lib64/libz.so.1        # same on RHEL
   ```
5. **Never** fix it by copying a random `.so` from another machine into `/usr/lib64`, or by making a symlink from a different major version (`libssl.so.3 -> libssl.so.1.1`). A different soname means the library is **not compatible**; the program may crash later instead of failing at start.

> [!note] Package managers run `ldconfig` for you
> When you install a library package, the cache is updated automatically. Ubuntu shows it as `Processing triggers for libc-bin ...` at the end of `apt install`; on RHEL, glibc's RPM file triggers do the same. You only run `ldconfig` yourself for libraries installed **outside** the package manager.

---

## 8. `LD_PRELOAD` (Awareness)

`LD_PRELOAD=/path/libx.so program` loads a library **before** all others, so its functions override the normal ones. It's used for debugging and tools (for example `libfaketime`, memory allocators like `jemalloc`), and abused by malware. `/etc/ld.so.preload` does the same system-wide. An unexpected entry in `/etc/ld.so.preload` on a server is a sign of compromise (a common rootkit technique).

---

## 9. Common Beginner Mistakes

> [!failure] Avoid these
> - Editing `/etc/ld.so.conf.d/` and **forgetting `ldconfig`**: the cache is what the linker reads
> - Putting `export LD_LIBRARY_PATH=...` in `/etc/profile` "to fix it everywhere": it doesn't apply to services started by systemd, it's ignored for SUID programs, and it can make other programs load the wrong library
> - Creating only `libfoo.so` (the linker name) and expecting programs to find `libfoo.so.1`
> - Symlinking a different major version to silence the error
> - Running `ldd` on an untrusted download
> - Forgetting that RHEL doesn't search `/usr/local/lib`

---

## 10. Hands-On Certification Checklist

- [ ] Run `file` and `ldd` on `/bin/ls`, and identify the dynamic linker and `libc.so.6`
- [ ] Compare `ldd /usr/bin/ssh` with `objdump -p /usr/bin/ssh | grep NEEDED` and explain the difference
- [ ] Show the real name, soname and linker name of `libz` on your system (`ls -l` in the library directory)
- [ ] Read `/etc/ld.so.conf` and every file in `/etc/ld.so.conf.d/`, and say which directories are added
- [ ] Count the libraries in the cache with `ldconfig -p | head -1`
- [ ] Do the section 5 lab: reproduce the error, then fix it with `LD_LIBRARY_PATH`, with RUNPATH and with `/etc/ld.so.conf.d/` + `ldconfig`, then undo
- [ ] Use `LD_DEBUG=libs` to watch the linker search for a library
- [ ] Find which package provides `libz.so.1` with `rpm -qf`/`dnf provides` or `dpkg -S`

---

## 11. Self-Check Questions

> [!question]- 1. What does `ldd` show, and when should you not use it?
> The shared libraries a program needs and where the linker would find them. Don't use it on untrusted binaries, because it may execute the program; use `objdump -p` or `readelf -d` instead.

> [!question]- 2. What does `ldconfig` do?
> It rebuilds `/etc/ld.so.cache` from `/etc/ld.so.conf` and `/etc/ld.so.conf.d/*.conf`, and creates the soname symlinks in those directories.

> [!question]- 3. You added `/opt/app/lib` to `/etc/ld.so.conf.d/app.conf` but the program still can't find its library. What did you forget?
> To run `sudo ldconfig`. The dynamic linker reads the cache, not the configuration files.

> [!question]- 4. What is a soname, and why does it matter?
> The name a library declares for compatibility, e.g. `libz.so.1`. Programs record it as `NEEDED`, so a file or symlink with exactly that name must exist in a searched directory.

> [!question]- 5. What is the difference between `libfoo.so`, `libfoo.so.1` and `libfoo.so.1.2.3`?
> Linker name (used when building, from the `-devel`/`-dev` package), soname (used at run time) and real name (the actual file).

> [!question]- 6. Why is `LD_LIBRARY_PATH` a poor permanent fix?
> It only applies to the shell or command that sets it, is not seen by systemd services, is ignored for SUID/SGID programs, and can make unrelated programs load the wrong library.

> [!question]- 7. Where are 64-bit libraries on RHEL and on Ubuntu?
> RHEL: `/usr/lib64`. Ubuntu: `/usr/lib/x86_64-linux-gnu` (multiarch). `/lib` and `/lib64` are symlinks into `/usr`.

> [!question]- 8. A program installed with `make install` into `/usr/local` works on Ubuntu but not on RHEL. Why?
> Ubuntu adds `/usr/local/lib` to the linker path in `/etc/ld.so.conf.d/libc.conf`; RHEL doesn't. Add the directory in `/etc/ld.so.conf.d/` and run `ldconfig`.

> [!question]- 9. How does a statically linked binary differ for patching?
> The library code is inside the binary, so a library security fix requires rebuilding the program; `ldd` reports "not a dynamic executable".

> [!question]- 10. What is `/etc/ld.so.preload`, and why would you check it on a suspicious server?
> A list of libraries loaded into every program before all others. Rootkits use it to hide files and processes, so an unexpected entry is a red flag.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Libraries a program needs | `ldd /path/prog` |
| Same, without running anything | `objdump -p prog \| grep NEEDED` · `readelf -d prog` |
| Static or dynamic? | `file prog` |
| Show the linker cache | `ldconfig -p` · `ldconfig -p \| grep libssl` |
| Rebuild the cache after a config change | `sudo ldconfig` |
| Add a directory permanently | `echo /opt/app/lib \| sudo tee /etc/ld.so.conf.d/app.conf && sudo ldconfig` |
| Create soname links in one directory only | `ldconfig -n /path/lib` |
| Add a directory for one command | `LD_LIBRARY_PATH=/opt/app/lib prog` |
| Watch the search | `LD_DEBUG=libs prog` |
| Which package provides a missing library | `dnf provides '*/libfoo.so.1'` · `apt-file search libfoo.so.1` |
| Which installed package owns a library | `rpm -qf FILE` · `dpkg -S FILE` |
| Services still using an old library | `dnf needs-restarting -s` · `needrestart` |

---

## Connections
- **Parent:** [[10 - Package Management]]
- **Sibling Sub-Nodes:** [[Install / Remove / Upgrade Packages]], [[Listing Installed Packages & Auditing Package Contents]], [[Package Repositories]], [[Patch Management]]
- **Related Notes:** [[Directory Hierarchy Overview]], [[Command Path]], [[Soft Links - Hard Links]], [[Environment Variables]]
