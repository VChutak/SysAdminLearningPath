# AlmaLinux 10 lab machine (a free rebuild of RHEL 10): systemd, ssh, admin tools, user "student".
ARG BASE=docker.io/library/almalinux:10
FROM ${BASE}
ENV container=docker
# the container image installs without docs; allow them and restore the base packages' man pages
RUN sed -i '/^tsflags=nodocs/d' /etc/dnf/dnf.conf \
 && dnf -y reinstall coreutils bash util-linux shadow-utils findutils grep sed gawk procps-ng || true \
 && dnf -y install --setopt=install_weak_deps=False \
      systemd openssh-server sudo cronie rsyslog logrotate \
      vim-enhanced nano less man-db file tree curl ca-certificates bind-utils iproute iputils \
      procps-ng kmod psmisc lsof strace acl attr tar gzip zip unzip bzip2 xz git \
      nginx python3 python3-pyyaml bash-completion jq rsync make tmux passwd findutils which hostname \
      tcpdump traceroute mtr nmap-ncat openssl \
    && dnf clean all \
    && systemctl mask systemd-logind.service getty.target console-getty.service \
    && echo "umask 022" > /etc/profile.d/00-umask.sh \
    && useradd -m -s /bin/bash -G wheel student && echo 'student:student' | chpasswd
STOPSIGNAL SIGRTMIN+3
CMD ["/sbin/init"]
