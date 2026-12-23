# The scanner: nmap for discovery and service detection. Trivy comes from ./tools.
FROM ubuntu:24.04
RUN apt-get update && apt-get install -y --no-install-recommends nmap ca-certificates curl jq \
 && rm -rf /var/lib/apt/lists/*
