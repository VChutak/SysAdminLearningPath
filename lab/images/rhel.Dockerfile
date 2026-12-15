# AlmaLinux 10 lab machine (a free rebuild of RHEL 10): systemd, ssh, admin tools, user "student".
ARG BASE=docker.io/library/almalinux:10
FROM ${BASE}
ENV container=docker
RUN dnf -y install --setopt=install_weak_deps=False \
      systemd openssh-server sudo cronie rsyslog logrotate \
      vim-enhanced nano less man-db file tree curl ca-certificates bind-utils iproute iputils \
      procps-ng psmisc lsof strace acl attr tar gzip zip unzip bzip2 xz git \
      nginx python3 python3-pyyaml bash-completion jq rsync passwd findutils which hostname \
    && dnf clean all \
    && systemctl mask systemd-logind.service getty.target console-getty.service \
    && echo "umask 022" > /etc/profile.d/00-umask.sh \
    && useradd -m -s /bin/bash -G wheel student && echo 'student:student' | chpasswd
STOPSIGNAL SIGRTMIN+3
CMD ["/sbin/init"]
