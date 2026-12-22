# web01: a small Ubuntu web server with systemd, SSH, cron, nginx, osquery and
# Velociraptor. The lab plants an attacker's persistence on it and you hunt for it.
FROM ubuntu:24.04 AS build
RUN apt-get update && apt-get install -y --no-install-recommends gcc libc6-dev && rm -rf /var/lib/apt/lists/*
COPY image/preload.c /src/preload.c
# A harmless shared library: it only writes one line to a file when a program loads it.
RUN gcc -shared -fPIC -O2 -o /src/libnss_cache.so.2 /src/preload.c

FROM ubuntu:24.04
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends \
      systemd systemd-sysv dbus openssh-server cron nginx python3 curl procps iproute2 \
      sudo less vim-tiny ca-certificates bpftrace sshpass jq \
    && rm -rf /var/lib/apt/lists/* \
    && systemctl enable ssh cron nginx \
    && systemctl mask systemd-logind getty@tty1 console-getty \
    && sed -i "/listen \[::\]/d" /etc/nginx/sites-available/default \
    && useradd -m -s /bin/bash alice && echo 'alice ALL=(ALL) NOPASSWD:ALL' > /etc/sudoers.d/alice \
    && echo 'alice:Summer2026!' | chpasswd \
    && printf 'PasswordAuthentication yes\n' > /etc/ssh/sshd_config.d/50-lab.conf
COPY tools/osquery.deb /tmp/osquery.deb
COPY tools/velociraptor.gz /tmp/velociraptor.gz
RUN apt-get install -y /tmp/osquery.deb && rm /tmp/osquery.deb \
    && gunzip -c /tmp/velociraptor.gz > /usr/local/bin/velociraptor && chmod 755 /usr/local/bin/velociraptor && rm /tmp/velociraptor.gz
COPY --from=build /src/libnss_cache.so.2 /opt/lab/libnss_cache.so.2
COPY image/osquery.conf /etc/osquery/osquery.conf
COPY image/osquery.flags /etc/osquery/osquery.flags
COPY image/sensor.bt /usr/local/lib/edr/sensor.bt
COPY image/edr-sensor /usr/local/sbin/edr-sensor
COPY image/edr-sensor.service /etc/systemd/system/edr-sensor.service
RUN chmod 755 /usr/local/sbin/edr-sensor && systemctl enable osqueryd edr-sensor && hostnamectl set-hostname web01 2>/dev/null; echo web01 > /etc/hostname
STOPSIGNAL SIGRTMIN+3
CMD ["/sbin/init"]
