# The Wi-Fi lab's tools. The radios themselves come from the host kernel
# (mac80211_hwsim); up.sh moves them into this container.
FROM ubuntu:24.04
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends \
      hostapd wpasupplicant iw wireless-regdb tcpdump dnsmasq-base busybox \
      iproute2 nftables iputils-ping openssl procps less \
    && rm -rf /var/lib/apt/lists/*
CMD ["sleep", "infinity"]
