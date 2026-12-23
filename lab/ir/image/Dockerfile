# files01: a small company file server (Ubuntu 24.04 with systemd, SSH, cron, rsyslog
# forwarding to a log host, and nightly restic backups to an append-only backup server).
# The same image runs the log host and the attacker's machine.
FROM ubuntu:24.04
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends \
      systemd systemd-sysv dbus openssh-server cron rsyslog restic python3 curl procps \
      iproute2 lsof file sudo less vim-tiny ca-certificates sshpass jq gzip \
    && rm -rf /var/lib/apt/lists/* \
    && systemctl enable ssh cron rsyslog \
    && systemctl mask systemd-logind getty@tty1 console-getty \
    && useradd -m -s /bin/bash -c "Dave, IT admin" dave && usermod -aG sudo dave && echo "dave ALL=(ALL) NOPASSWD:ALL" > /etc/sudoers.d/dave \
    && echo 'dave:Autumn2026!' | chpasswd \
    && useradd -m -s /bin/bash -c "Alice, finance" alice && echo 'alice:Correct-Horse-41' | chpasswd \
    && printf 'PasswordAuthentication yes\n' > /etc/ssh/sshd_config.d/50-lab.conf \
    && printf 'http_proxy=http://proxy:3128\nhttps_proxy=http://proxy:3128\nno_proxy=localhost,backup,loghost\n' >> /etc/environment
COPY image/forward.conf /etc/rsyslog.d/90-forward.conf
COPY image/restic-backup /usr/local/sbin/restic-backup
COPY image/restic-backup.cron /etc/cron.d/restic-backup
COPY image/mkdata.py /opt/lab/mkdata.py
RUN chmod 755 /usr/local/sbin/restic-backup && chmod 644 /etc/cron.d/restic-backup \
    && python3 /opt/lab/mkdata.py /srv/share && chown -R alice:alice /srv/share \
    && echo 'lab-restic-passphrase-change-me' > /root/.restic-pass && chmod 600 /root/.restic-pass
STOPSIGNAL SIGRTMIN+3
CMD ["/sbin/init"]
