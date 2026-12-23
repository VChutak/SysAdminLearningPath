# scanner: the tester's machine. nmap for scanning lab hosts, tcpdump for watching
# traffic from the defender's side. Nothing else: no exploit tools.
FROM ubuntu:24.04
RUN apt-get update && apt-get install -y --no-install-recommends nmap tcpdump iproute2 ca-certificates \
    && rm -rf /var/lib/apt/lists/*
CMD ["sleep", "infinity"]
