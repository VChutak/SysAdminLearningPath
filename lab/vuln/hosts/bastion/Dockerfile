# SSH jump host. Password logins left on "temporarily" during a migration.
FROM ubuntu:24.04
RUN apt-get update && apt-get install -y --no-install-recommends openssh-server sudo \
 && rm -rf /var/lib/apt/lists/* && mkdir -p /run/sshd \
 && useradd -m -s /bin/bash carol && echo 'carol:Autumn2026!' | chpasswd \
 && printf 'PasswordAuthentication yes\nPermitRootLogin no\n' > /etc/ssh/sshd_config.d/50-migration.conf
CMD ["/usr/sbin/sshd", "-D", "-e"]
