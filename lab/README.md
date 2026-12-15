# Lab kit

Two practice machines and the `lab` command that sets up, breaks and checks
them. Everything you do in a lab happens inside the machines, never on your
own computer, and `lab reset` gives you a clean machine in seconds.

| Machine | System | Stands in for |
| --- | --- | --- |
| `ubuntu` | Ubuntu 24.04 LTS | LFCS, Linux+, most of the notes |
| `rhel` | AlmaLinux 10, a free rebuild of RHEL 10 | RHCSA |

Both have systemd, ssh, nginx, cron and the usual admin tools, and a normal
user `student` (password `student`, member of sudo or wheel). You are root
when you open a shell.

## What you need

One of:

- **Docker**: Docker Desktop on Windows or Mac, or Docker Engine on Linux.
- **Podman**: Podman Desktop, or `podman` on Linux.

On Windows, run the `lab` command from WSL (Ubuntu from the Microsoft Store)
or Git Bash.

For the labs marked **[VM]** (disks and LVM, SELinux, fstab and boot,
firewalld) you also need Vagrant and VirtualBox, VMware or Parallels.

## Start

    cd lab
    ./lab up          # the first time builds the images: a few minutes
    ./lab shell       # root shell on lab-ubuntu (./lab shell rhel for the other)
    ./lab list        # every lab and scenario

Put the folder on your PATH, or make an alias (`alias lab=~/lab/lab`), to
type `lab` from anywhere.

## Lesson labs

Notes have **Lab** boxes. Each names an id, for example `basic-commands-which`.

    lab setup basic-commands-which    # prepares the starting state (some labs)
    lab shell                         # do the task
    lab check basic-commands-which    # PASS or FAIL for each part

The last line, such as `LAB basic-commands-which PASS`, goes into the box on
the page. That ticks the lab and records it as practiced.

## Break-fix scenarios

    lab break service-203             # breaks the machine; the ticket is on the Break-fix page
    lab shell                         # find the cause and fix it
    lab hint service-203              # if stuck: the next hint (they are counted)
    lab verify service-203            # prints e.g. BREAKFIX service-203 PASS 14m hints 1

Paste the BREAKFIX line on the Break-fix page to record your time and hints.

## The VMs

    VAGRANT_EXPERIMENTAL=disks vagrant up
    LAB_BACKEND=vagrant ./lab break fstab-emergency

Each VM has two empty 5 GB disks for partitioning and LVM practice. The
storage labs find them by size and wipe them at every `lab setup`, so each
attempt starts from blank disks. If your provider gives other sizes, list the
disks to use, one per line, in `/etc/lab-disks` inside the VM.
`vagrant destroy -f && vagrant up` is the VM version of `lab reset`.

## Housekeeping

    lab status        # what is running
    lab reset         # clean machines (everything you did in them is gone)
    lab down          # stop and remove them; the images stay for next time

To rebuild an image after the kit is updated: `docker rmi lab-ubuntu lab-rhel`,
then `lab up`.

## Writing a lab

A lab is a file `labs/<id>.sh` with a few header lines and two functions:

    # title: Find where a command comes from
    # machine: ubuntu
    setup() { ...optional starting state... }
    check() {
      t "a description" some-command that-succeeds-when-done
    }

A break-fix scenario (`breakfix/<id>.sh`) has `do_break` and `verify`, and
`# hint:` lines in order, the gentlest first. Add `# needs: vm` when it cannot
run in a container. Helpers are in `lib.sh`.
