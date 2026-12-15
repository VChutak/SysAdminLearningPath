#!/usr/bin/env bash
# Provisioning for the Vagrant VMs: the same tools and user as the container images.
set -euo pipefail
if command -v apt-get >/dev/null; then
  export DEBIAN_FRONTEND=noninteractive
  apt-get update
  apt-get install -y openssh-server sudo cron rsyslog logrotate vim nano less man-db file tree curl \
    dnsutils iproute2 procps psmisc lsof strace acl attr git nginx python3 python3-yaml jq rsync make tmux lvm2 \
    parted xfsprogs nfs-common ufw mdadm cryptsetup
  systemctl disable --now nginx || true
  id student >/dev/null 2>&1 || useradd -m -s /bin/bash -G sudo student
else
  dnf -y install openssh-server sudo cronie rsyslog logrotate vim-enhanced nano less man-db file tree curl \
    bind-utils iproute procps-ng psmisc lsof strace acl attr git nginx python3 python3-pyyaml jq rsync make tmux lvm2 \
    parted xfsprogs nfs-utils mdadm cryptsetup firewalld policycoreutils-python-utils setroubleshoot-server
  systemctl enable --now firewalld
  id student >/dev/null 2>&1 || useradd -m -s /bin/bash -G wheel student
fi
echo 'student:student' | chpasswd
