# One container holds the whole network: each host, the switch and the router
# live in their own network namespace inside it, so nothing touches your
# computer's network and Docker's own filtering does not get in the way.
FROM ubuntu:24.04
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends \
      iproute2 nftables iputils-ping iputils-arping tcpdump curl netcat-openbsd \
      dnsmasq isc-dhcp-client freeradius freeradius-utils \
      snmpd snmp pmacct nfdump rsyslog ulogd2 openssh-server openssh-client \
      python3 git procps less ca-certificates \
    && rm -rf /var/lib/apt/lists/*
CMD ["sleep", "infinity"]
