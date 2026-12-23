# Tools for the config lab: FRRouting (the routers), OpenSSH (how automation
# reaches them), and a Python environment with ciscoconfparse2, Netmiko and Ansible.
FROM ubuntu:24.04
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends \
      frr openssh-server openssh-client iproute2 iputils-ping git python3 python3-venv \
      procps less diffutils ca-certificates \
    && rm -rf /var/lib/apt/lists/*
RUN python3 -m venv /opt/netops \
    && /opt/netops/bin/pip install --no-cache-dir ciscoconfparse2 netmiko ansible
ENV PATH=/opt/netops/bin:$PATH
CMD ["sleep", "infinity"]
