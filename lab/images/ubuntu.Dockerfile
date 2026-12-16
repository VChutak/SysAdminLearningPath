# Ubuntu 24.04 lab machine: systemd as PID 1, ssh, the usual admin tools, user "student".
ARG BASE=docker.io/library/ubuntu:24.04
FROM ${BASE}
ENV DEBIAN_FRONTEND=noninteractive container=docker LANG=C.UTF-8
# the Docker image strips man pages and docs; put them back (the labs use man)
RUN apt-get update && apt-get install -y unminimize && yes | unminimize >/dev/null \
 && apt-get install -y --no-install-recommends \
      systemd systemd-sysv dbus openssh-server sudo cron rsyslog logrotate \
      vim nano less man-db file tree curl ca-certificates dnsutils iproute2 iputils-ping \
      procps kmod psmisc lsof strace acl attr tar gzip zip unzip bzip2 xz-utils git \
      nginx python3 python3-yaml bash-completion jq rsync make tmux \
      tcpdump traceroute mtr-tiny netcat-openbsd iputils-tracepath openssl \
      podman busybox-static shellcheck nftables fail2ban apparmor apparmor-utils auditd \
      ansible-core cloud-init prometheus prometheus-node-exporter prometheus-alertmanager sysstat restic \
      libvirt-daemon-system libvirt-clients qemu-system-x86 qemu-utils virtinst cockpit-ws cockpit-system cockpit-bridge \
    && rm -rf /var/lib/apt/lists/* \
    && systemctl mask systemd-logind.service getty.target console-getty.service \
    && systemctl disable nginx fail2ban prometheus prometheus-node-exporter prometheus-alertmanager sysstat \
      cockpit.socket libvirtd.service libvirtd.socket libvirtd-ro.socket libvirtd-admin.socket virtlogd.socket \
    && systemctl mask auditd.service apparmor.service \
    && touch /etc/cloud/cloud-init.disabled \
    && rm -f /etc/libvirt/qemu/networks/autostart/default.xml \
    && echo 'security_driver = "none"' >> /etc/libvirt/qemu.conf \
    && printf '[storage]\ndriver = "vfs"\nrunroot = "/run/containers/storage"\ngraphroot = "/var/lib/containers/storage"\n' > /etc/containers/storage.conf \
    && echo "umask 022" > /etc/profile.d/00-umask.sh \
    && useradd -m -s /bin/bash -G sudo student && echo 'student:student' | chpasswd \
    && echo lab-ubuntu > /etc/hostname
# Terraform and its "local" provider, installed where terraform init finds them
# without the registry (an implied local mirror), for amd64 or arm64.
ARG TF_VERSION=1.17.3 TF_LOCAL_VERSION=2.9.1
RUN arch=$(dpkg --print-architecture) \
 && curl -fsSLo /tmp/tf.zip "https://releases.hashicorp.com/terraform/${TF_VERSION}/terraform_${TF_VERSION}_linux_${arch}.zip" \
 && unzip -q /tmp/tf.zip terraform -d /usr/local/bin \
 && d="/usr/share/terraform/plugins/registry.terraform.io/hashicorp/local/${TF_LOCAL_VERSION}/linux_${arch}" \
 && mkdir -p "$d" \
 && curl -fsSLo /tmp/local.zip "https://releases.hashicorp.com/terraform-provider-local/${TF_LOCAL_VERSION}/terraform-provider-local_${TF_LOCAL_VERSION}_linux_${arch}.zip" \
 && unzip -q /tmp/local.zip -d "$d" && rm -f /tmp/tf.zip /tmp/local.zip
STOPSIGNAL SIGRTMIN+3
CMD ["/sbin/init"]
