---
title: "Container Networking, Service Meshes & Zero Trust"
parent: "[[D03 - Networking for DevOps]]"
order: 5
status: sub-node
difficulty: hard
aliases:
  - "Container networking"
  - "Service mesh"
  - "Zero trust"
  - "kube-proxy"
  - "CNI"
tags: [devops, networking, containers, kubernetes, cni, service-mesh, zero-trust, nftables]
category: DevOps Roadmap
verified: 2026-12-15
---

# Container Networking, Service Meshes & Zero Trust

**Parent:** [[D03 - Networking for DevOps]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> Containers and Kubernetes look like magic networking until you build the pieces yourself. They are ordinary Linux features: network namespaces, veth pairs, a bridge, routes, and NAT rules. [[VPN & Overlay Networking]] built namespaces, bridges and VXLAN. This note uses them to build two "pods" and a Kubernetes-style **Service** virtual IP with nftables, then hits, and fixes, a real problem Kubernetes had to solve. It ends with the layers built on top: CNI plugins, service meshes (and when not to use one), and zero-trust access as the replacement for a flat VPN.

> [!abstract] What you will be able to do after this note
> - Explain how a container gets its own IP address: namespace, veth pair, bridge, default route, NAT
> - Build a Service virtual IP that load-balances with DNAT, and read the connection-tracking table
> - Explain the hairpin problem and why Kubernetes masquerades traffic a pod sends to its own Service
> - Describe what a CNI plugin does, and compare common ones (Flannel, Calico, Cilium) and network policies
> - Explain what a service mesh adds (mTLS, retries, traffic shifting, telemetry), what it costs, and when you do not need one
> - Explain zero-trust access and how it differs from a network VPN

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA Linux+ (XK0-006)** | **1.4** Network concepts: bridges, namespaces, container networking; **3.x** firewalls (nftables) |
> | **CKA** | Services and networking: Services, kube-proxy, CNI, NetworkPolicy, CoreDNS |
> | **CKS** | Network policies, mTLS, restricting access between workloads |
> | **DevOps and platform roles** | "The pod cannot reach the service" is one of the most common Kubernetes tickets |

---

## 0. Set Up a Practice Area

You need root on a Linux VM (not a container), `iproute2`, `nftables` and `conntrack`:

```bash
sudo apt install -y nftables conntrack          # RHEL: sudo dnf install nftables conntrack-tools
mkdir -p ~/lab-pods && cd ~/lab-pods
```

Reuse `backend.py` from [[Load Balancing, Health Checks & CDNs]]: it takes the listen address as its third argument.

---

## 1. Build Two Pods and a Service

> [!model] Mental model: a container is a namespace with a virtual cable to a bridge
> A container gets its own network namespace: its own interfaces, routes and ports. A **veth pair** is a virtual cable with one end inside the namespace (`eth0`) and the other on the host, plugged into a **bridge**. The bridge is the container's default gateway, and the host masquerades (NATs) traffic going out. Kubernetes Services and CNI plugins build on the same pieces, adding DNAT and routes between nodes.

```flow
dir: right
title: A packet from a container to the internet
container eth0 | 10.88.0.5
-> veth pair
bridge | cni0 or docker0
-> host routing
masquerade | source becomes the host IP
->
outside network |
```

`pods.sh`:

```bash
#!/usr/bin/env bash
# Two "pods" on a bridge, plus a "Service" virtual IP that load-balances to them.
set -euo pipefail
ip link add br0 type bridge
ip addr add 10.244.0.1/24 dev br0
ip link set br0 up
for i in 1 2; do
  ip netns add "pod$i"
  ip link add "veth-pod$i" type veth peer name eth0 netns "pod$i"
  ip link set "veth-pod$i" master br0 up
  ip link set "veth-pod$i" type bridge_slave hairpin on   # a pod may reach itself via the Service
  ip -n "pod$i" addr add "10.244.0.1$i/24" dev eth0
  ip -n "pod$i" link set eth0 up
  ip -n "pod$i" link set lo up
  ip -n "pod$i" route add default via 10.244.0.1
done
sysctl -qw net.ipv4.ip_forward=1

# The Service: 10.96.0.10:80 exists on no interface. nftables rewrites it to a pod.
nft -f - <<'NFT'
table ip svc {
  map backends { type mark : ipv4_addr; elements = { 0 : 10.244.0.11, 1 : 10.244.0.12 } }
  chain prerouting {
    type nat hook prerouting priority dstnat;
    ip daddr 10.96.0.10 tcp dport 80 dnat to numgen random mod 2 map @backends : 8080
  }
  chain output {
    type nat hook output priority dstnat;
    ip daddr 10.96.0.10 tcp dport 80 dnat to numgen random mod 2 map @backends : 8080
  }
  chain postrouting {
    type nat hook postrouting priority srcnat;
    ip saddr 10.244.0.0/24 ct status dnat masquerade       # replies must come back through us
    ip saddr 10.244.0.0/24 oifname != "br0" masquerade     # pods reaching the outside world
  }
}
NFT
```

```bash
sudo bash pods.sh
for i in 1 2; do sudo ip netns exec pod$i python3 backend.py pod$i 8080 0.0.0.0 & done
```

What each part corresponds to in Docker or Kubernetes:

| Lab | Real system |
| :--- | :--- |
| `ip netns add pod1` | Each container (or each Kubernetes pod) gets its own network namespace: its own interfaces, routes and ports |
| veth pair, one end `eth0` in the pod | The pod's `eth0`; the host end shows up as `veth...` in `ip link` |
| `br0` with `10.244.0.1` | `docker0`, or the bridge a CNI plugin such as `bridge` or Flannel creates on each node |
| Default route via `10.244.0.1` | Pod traffic leaves through the host |
| `masquerade` to the outside | Pods reaching the internet appear as the node's IP |
| The `svc` table | **kube-proxy**: it writes rules like these (iptables, nftables or IPVS) for every Service |

Look at it from inside a pod:

```bash
sudo ip -n pod1 -br addr        # lo 127.0.0.1/8, eth0@if6 10.244.0.11/24
sudo ip -n pod1 route           # default via 10.244.0.1 dev eth0
bridge link                     # veth-pod1 and veth-pod2 attached to br0
sudo ip netns exec pod1 curl -s 10.244.0.12:8080/      # pod to pod, directly: pod2 xff=None
```

**Practice:**

- [ ] Build the two pods with `pods.sh` and reach pod2 from pod1 by its IP
- [ ] On a kind or minikube cluster: find kube-proxy's rules for a Service (`nft list ruleset` or `iptables-save | grep KUBE-SVC`)

---

## 2. The Service Virtual IP

Nothing listens on `10.96.0.10`, and no interface has it. It works anyway:

```bash
for i in $(seq 8); do curl -s 10.96.0.10/; done | sort | uniq -c
#   4 pod1 xff=None
#   4 pod2 xff=None
```

The `dnat` rule rewrites the **destination** of the first packet of each connection to one of the pods, chosen at random. The kernel's **connection tracking** remembers the choice, so the rest of that connection's packets go to the same pod and the replies are rewritten back:

```bash
sudo ip netns exec pod1 curl -s 10.96.0.10/ >/dev/null
sudo conntrack -L -d 10.96.0.10
# tcp 6 119 TIME_WAIT src=10.244.0.11 dst=10.96.0.10 sport=34384 dport=80
#                     src=10.244.0.12 dst=10.244.0.1 sport=8080 dport=34384 [ASSURED] ...
```

Read the entry as two halves: the original direction (pod1 asked for the Service) and the reply direction (pod2 answered, to the bridge address). The destination was changed (DNAT) and so was the source (the masquerade), and conntrack undoes both for the replies. This is why "Service IPs do not respond to ping": only TCP port 80 is translated; there is nothing else there.

Kubernetes Service types, in these terms:

| Type | What is added |
| :--- | :--- |
| `ClusterIP` | Exactly the lab: a virtual IP reachable inside the cluster |
| `NodePort` | The same DNAT also on a port of every node's own IP |
| `LoadBalancer` | A cloud load balancer in front of the NodePorts (or of the pods directly) |
| Headless (`clusterIP: None`) | No virtual IP at all: DNS returns the pod IPs ([[DNS for Services & Service Discovery]]) |

**Practice:**

- [ ] Reach the Service IP from the host and from a pod; read one `conntrack` entry and name both halves
- [ ] `ping 10.96.0.10` and explain why it fails while `curl` works
- [ ] Add a third pod and a third map element; check the spread with `uniq -c`

---

## 3. The Hairpin Problem

What happens when a pod calls its **own** Service and the random choice picks the pod itself? Remove the two lines marked "a pod may reach itself" and "replies must come back through us" and test from `pod1`:

```text
      3 pod2 xff=None
      5 timeout          (your numbers differ: the choice is random)
```

Every request that was sent back to `pod1` itself timed out. The packet left `pod1` for `10.96.0.10`, was rewritten to `10.244.0.11` (pod1), and pod1 answered **directly to itself** from its own address. The client side was waiting for an answer from `10.96.0.10`, so it dropped the reply. The same thing goes wrong between two pods on one bridge, because the reply can skip the host that did the translation.

The fix needs both parts, and the lab shows each alone is not enough:

| Setting | What it does |
| :--- | :--- |
| `hairpin on` on the bridge port | Lets the bridge send a frame back out of the port it came in on |
| `ct status dnat masquerade` | Rewrites the **source** to the bridge address, so the reply returns to the host, where conntrack translates it back |

Kubernetes has the same two settings: the kubelet's `hairpinMode` and kube-proxy's masquerade rule (`--masquerade-all`, or masquerading of traffic from a pod to a Service). You will not configure them by hand, but now you know what the "hairpin" in an error report means.

Clean up when done:

```bash
sudo pkill -f "backend.py pod"
sudo ip netns del pod1; sudo ip netns del pod2
sudo ip link del br0; sudo nft delete table ip svc
```

**Practice:**

- [ ] Remove the hairpin and masquerade lines, rebuild, and reproduce the timeouts from `pod1`; put them back

---

## 4. CNI: Networking Between Nodes

One node with a bridge is easy. In a cluster, every pod on every node must reach every other pod by its IP, without NAT (Kubernetes requires this). **CNI** (Container Network Interface) plugins do it: the container runtime calls the plugin to wire up each new pod, as `pods.sh` did by hand.

| Plugin | How pods on different nodes reach each other | Known for |
| :--- | :--- | :--- |
| **Flannel** | VXLAN overlay ([[VPN & Overlay Networking]]) | Simple; no network policies by itself |
| **Calico** | Plain routing with BGP, or an overlay | Network policies, scale, used in many managed clusters |
| **Cilium** | eBPF programs in the kernel instead of iptables; overlay or native routing | Policies by identity and HTTP path, kube-proxy replacement, deep observability (Hubble) |
| Cloud CNIs (AWS VPC CNI, Azure CNI) | Pods get real addresses from the cloud network | Pods directly reachable from the VPC; address planning matters |

**NetworkPolicy** is the Kubernetes firewall between pods. By default every pod can reach every other pod; a policy selects pods by label and lists what may connect to them. Policies only work if the CNI plugin enforces them (Flannel alone does not).

> [!warning] Overlays and MTU
> VXLAN adds 50 bytes to every packet. If the pod interface's MTU is not reduced to match, large packets are dropped while small ones work: SSH connects but hangs on output, `curl` works for small pages and stalls on big ones. See the MTU trap in [[VPN & Overlay Networking]].

---

## 5. Service Meshes

A **service mesh** puts a proxy next to every workload (a sidecar such as Envoy, or a per-node proxy, or eBPF in the kernel) and controls all traffic between services from a central control plane.

| A mesh gives you | How |
| :--- | :--- |
| **mTLS everywhere** with automatic certificate rotation | The proxies get short-lived certificates (SPIFFE identities) and encrypt every connection ([[TLS Automation, ACME & mTLS]]) |
| Authorization by service identity | "Only `billing` may call `payments` on `POST /charge`" |
| Retries, timeouts, circuit breaking | Configured centrally instead of in every application |
| Traffic shifting | Send 5% of requests to the new version (canary), mirror traffic |
| Uniform telemetry | Request rates, errors and latency for every service pair, without code changes |

Common meshes: **Istio** (now also in "ambient" mode without sidecars), **Linkerd** (smaller and simpler), **Cilium** service mesh, Consul.

The costs are real: more moving parts to upgrade and debug, extra latency and memory per request or per node, and a new class of failure ("is it the app or the mesh?"). A short decision guide:

| You probably need a mesh when | You probably do not when |
| :--- | :--- |
| Dozens of services in several languages, and you must encrypt and authorize every call (compliance, zero trust) | A handful of services, one team |
| You want canary releases and consistent retries without changing each application | The ingress controller and a few NetworkPolicies already cover it |
| You have people to own and upgrade it | Nobody has time to learn it before the first incident |

Many teams get most of the benefit from mTLS at the ingress plus NetworkPolicies, and add a mesh only when the number of services makes it worth it.

---

## 6. Zero Trust Instead of a Flat VPN

The old model: a VPN puts your laptop **on the network**, and the network is trusted. Anyone who gets in (a stolen VPN password, a compromised laptop) can reach everything on it.

**Zero trust** removes the idea of a trusted network: every request is checked on who is asking, from which device, for which resource, every time.

| Classic VPN | Zero-trust access |
| :--- | :--- |
| Connect once, then reach a whole subnet | Each application or host is granted separately |
| Trust based on being "inside" | Trust based on user identity (SSO with MFA) and device posture (managed, patched, disk encrypted) |
| Firewall rules by IP range | Policies by user, group and service identity |
| Lateral movement is easy after a compromise | Each hop needs its own authorization |

The common building blocks:

- **Identity-aware proxies** in front of internal web apps: Cloudflare Access, Google IAP, Pomerium, oauth2-proxy. The app is never exposed; the proxy checks SSO first.
- **Mesh VPNs with access policies**: Tailscale, Headscale, NetBird ([[VPN & Overlay Networking]]), where each connection is allowed by policy (`group:ops` may reach `tag:db` on port 5432) rather than by subnet.
- **Short-lived SSH certificates** instead of long-lived keys on every server (Teleport, Vault SSH, `step ssh`), see [[SSH & Tunneling]].
- **mTLS between services**, from a mesh or SPIFFE/SPIRE: the network address of a caller means nothing, its certificate does.

> [!example] Zero trust in one sentence
> "Being on the network" should give you nothing; every request proves who it is, and is allowed only what that identity needs.

**Practice:**

- [ ] Write a NetworkPolicy that allows only pods labelled `app=web` to reach pods labelled `app=db` on port 5432
- [ ] List the internal web apps you use and decide which could move behind an identity-aware proxy instead of the VPN

---

## 7. What You Will Stumble Upon at Work

- **A pod cannot reach a Service**: check the Service has endpoints (`kubectl get endpointslices`), the selector matches the pod labels, the port names match, and a NetworkPolicy is not blocking it. Then look at the node's rules (`nft list ruleset`, `iptables-save`, `ipvsadm -Ln`).
- **Works pod-to-pod, fails pod-to-own-Service**: hairpin.
- **Large responses hang** across nodes: MTU on the overlay.
- **Conntrack table full** (`nf_conntrack: table full, dropping packet` in `dmesg`) on busy nodes: raise `net.netfilter.nf_conntrack_max` and look for connection leaks.
- **Docker publishing ports past the firewall**: Docker's own NAT rules are applied before ufw and firewalld rules, so `-p 8080:80` is reachable even if the host firewall "blocks" 8080. Bind to `127.0.0.1:8080:80` or use the `DOCKER-USER` chain ([[Firewall & Packet Filtering]]).
- **A mesh sidecar not ready** when the application starts, so the first requests fail: startup ordering (native sidecars in recent Kubernetes versions fix it).

---

## Self-Check Questions

> [!question]- 1. Which Linux features give a container its own network?
> A network namespace (its own interfaces, routes and ports), a veth pair connecting it to the host, a bridge or routes on the host, and NAT rules for outbound traffic and published ports.

> [!question]- 2. How does a Kubernetes ClusterIP work when no interface has that address?
> kube-proxy installs DNAT rules (iptables, nftables or IPVS) that rewrite the destination of new connections to one of the Service's pods. Connection tracking keeps each connection on the same pod and translates replies back.

> [!question]- 3. What is the hairpin problem, and how is it fixed?
> A pod connecting to its own Service can be DNATed back to itself; it then replies directly from its own IP, which the client side does not recognise. Masquerading the source (so replies go back through the host's conntrack) plus hairpin mode on the bridge port fixes it.

> [!question]- 4. What does a CNI plugin do?
> It sets up networking for each new pod (interface, address, routes) and makes pods on different nodes reachable from each other, through routing, an overlay or the cloud network. Many also enforce NetworkPolicies.

> [!question]- 5. Name three things a service mesh adds and two of its costs.
> Adds: automatic mTLS between services, identity-based authorization, retries and timeouts, traffic shifting, uniform telemetry. Costs: operational complexity and upgrades, extra latency and resources, harder debugging.

> [!question]- 6. How does zero-trust access differ from a VPN?
> A VPN trusts everything inside the network once you connect. Zero trust trusts nothing based on network location: every request is authorized by user or service identity and device posture, for a specific application.

---

## Quick Cheat Sheet

| Task | Command |
| :--- | :--- |
| List namespaces / run in one | `ip netns list` / `ip netns exec NS CMD` |
| Addresses and routes in a namespace | `ip -n NS -br addr` / `ip -n NS route` |
| veth pair into a namespace | `ip link add vethX type veth peer name eth0 netns NS` |
| Bridge ports | `bridge link` |
| Hairpin on a bridge port | `ip link set vethX type bridge_slave hairpin on` |
| NAT rules | `nft list ruleset` / `iptables -t nat -S` / `ipvsadm -Ln` |
| Connection tracking entries | `conntrack -L -d IP` |
| Conntrack usage | `sysctl net.netfilter.nf_conntrack_count net.netfilter.nf_conntrack_max` |
| Kubernetes Service backends | `kubectl get endpointslices -l kubernetes.io/service-name=NAME` |
| A container's namespace from the host | `nsenter -t PID -n ip addr` |

---

## Connections

- **Parent:** [[D03 - Networking for DevOps]]
- **Before this:** [[VPN & Overlay Networking]] (namespaces, bridges, VXLAN, mesh VPNs), [[Firewall & Packet Filtering]] (nftables), [[Load Balancing, Health Checks & CDNs]]
- **Next:** [[Debugging a Request Hop by Hop]]
- **Related:** [[TLS Automation, ACME & mTLS]], [[DNS for Services & Service Discovery]], [[SSH & Tunneling]]
- **Where this leads:** [[D05 - Containers in Depth]] (Docker and Podman networking), [[D09 - Kubernetes]] (Services, CNI, NetworkPolicy), [[D13 - Secrets and Supply-Chain Security]] (workload identity)
