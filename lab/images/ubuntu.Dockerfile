# Ubuntu 24.04 lab machine: systemd as PID 1, ssh, the usual admin tools, user "student".
ARG BASE=docker.io/library/ubuntu:24.04
FROM ${BASE}
ENV DEBIAN_FRONTEND=noninteractive container=docker
# the Docker image strips man pages and docs; put them back (the labs use man)
RUN apt-get update && apt-get install -y unminimize && yes | unminimize >/dev/null \
 && apt-get install -y --no-install-recommends \
      systemd systemd-sysv dbus openssh-server sudo cron rsyslog logrotate \
      vim nano less man-db file tree curl ca-certificates dnsutils iproute2 iputils-ping \
      procps kmod psmisc lsof strace acl attr tar gzip zip unzip bzip2 xz-utils git \
      nginx python3 python3-yaml bash-completion jq rsync make tmux \
      tcpdump traceroute mtr-tiny netcat-openbsd iputils-tracepath openssl \
      podman busybox-static shellcheck nftables fail2ban apparmor apparmor-utils auditd \
    && rm -rf /var/lib/apt/lists/* \
    && systemctl mask systemd-logind.service getty.target console-getty.service \
    && systemctl disable nginx fail2ban \
    && systemctl mask auditd.service apparmor.service \
    && printf '[storage]\ndriver = "vfs"\nrunroot = "/run/containers/storage"\ngraphroot = "/var/lib/containers/storage"\n' > /etc/containers/storage.conf \
    && echo "umask 022" > /etc/profile.d/00-umask.sh \
    && useradd -m -s /bin/bash -G sudo student && echo 'student:student' | chpasswd \
    && echo lab-ubuntu > /etc/hostname
STOPSIGNAL SIGRTMIN+3
CMD ["/sbin/init"]
