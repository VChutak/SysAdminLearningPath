---
title: "Network Troubleshooting"
parent: "[[15 - Troubleshooting]]"
status: sub-node
difficulty: hard
tags: [devops, linux, rhcsa, linux-plus, networking, troubleshooting, tcpdump, ss, curl, openssl, sysadmin]
category: Linux Roadmap
verified: 2026-12-17
---

# Network Troubleshooting (End-to-End Incident Playbook: DNS, Sockets, TLS, MTU & Packet Drops)

**Parent:** [[15 - Troubleshooting]]

> [!info] Sub-Node Scope & Production SRE Playbook
> While [[Network Diagnostics & Packet Capture]] covers the individual tools (`ss`, `mtr`, `tcpdump`), this note provides **structured, symptom-driven incident runbooks** for the **most common real-world Linux network problems**: *"Connection refused"*, *"Connection timed out"*, *DNS failures*, *TLS handshake / expired certificate failures*, *silent packet drops / MTU blackholes*, and *ephemeral port / conntrack exhaustion*.

> [!abstract] What you will be able to do after this note
> - Start from the **error message** and choose the right runbook
> - Separate **client-side**, **network-path** and **server-side** causes in a few minutes
> - Diagnose **refused vs timed out**, **DNS**, **TLS/certificate**, **MTU**, **port exhaustion** and **conntrack** problems
> - Collect evidence (commands, timestamps, captures) that you can paste into a ticket
> - Know the **fix** and also how to make it **persistent**

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCSA (EX200)** | Services that do not answer: `ss`, `systemctl`, firewalld, **SELinux port labels**, hostname/DNS configuration |
> | **CompTIA Linux+ (XK0-006)** | **1.4** Network services and configuration; **5.3** Networking issues. Topics: **Troubleshooting** (about a third of the exam's mindset): network connectivity, name resolution, firewall, service, certificate issues |
> | **LPIC-1 (v5.0)** | **109.3** Basic network troubleshooting; **109.4** Configure client side DNS. Topics: Connectivity, routes and ports; DNS client checks with `host`, `dig`, `getent` |
> | **LFCS** | Networking: Monitor and troubleshoot networking; Networking: Configure IPv4 and IPv6 networking and hostname resolution |

> [!warning] Exam tip
> Troubleshooting questions test **method**: identify the symptom, test one layer at a time, change one thing, verify. Words matter: *refused* ≠ *timed out* ≠ *no route to host* ≠ *name or service not known*.

---

## 0. Set Up a Practice Area

You can reproduce most of these on one machine. Create the lab (no root needed except where marked):
```bash
mkdir -p ~/lab-net && cd ~/lab-net && echo ok > index.html
python3 -m http.server 18080 --bind 127.0.0.1 &       # a service listening ONLY on loopback
sleep 1
curl -s -o /dev/null -w 'local: %{http_code}\n' http://127.0.0.1:18080/     # 200: works on the host itself
curl -sv --connect-timeout 2 http://127.0.0.1:18081/ 2>&1 | grep -iE 'refused|connected'   # nothing on 18081: refused
# A certificate for the TLS exercises (self-signed, 30 days):
openssl req -x509 -newkey rsa:2048 -nodes -keyout k.pem -out c.pem -days 30 \
  -subj "/CN=lab.example.com" -addext "subjectAltName=DNS:lab.example.com,DNS:www.lab.example.com"
openssl s_server -accept 14443 -cert c.pem -key k.pem -www >/dev/null 2>&1 &
# stop everything later with:  kill %1 %2
```
**First minute of every incident (the "triage ladder"):**
```bash
date -u; hostname                                     # when and where (note time zone!)
getent hosts NAME                                     # does the name resolve the way applications see it?
ip route get DEST_IP                                  # which interface/gateway/source IP would be used?
curl -svo /dev/null --connect-timeout 5 https://NAME/ 2>&1 | head -20     # DNS, connect, TLS, HTTP in one command
```
`curl -w` timing is the fastest way to see **which phase** is slow:
```bash
curl -so /dev/null -w 'dns=%{time_namelookup} connect=%{time_connect} tls=%{time_appconnect} ttfb=%{time_starttransfer} total=%{time_total} code=%{http_code}\n' https://api.example.com/
```
Large `dns` = resolver problem; large `connect` = path/firewall/SYN issue; large `tls` = handshake/CPU/certificate; large `ttfb` = the application is slow.

---

> [!model] Mental model: check from the bottom up, and let the error pick the layer
> A connection needs every layer below it to work: a link, an address, a route, a name, and finally something listening. Checking from the bottom up means each test can trust the ones before it. The error message is a shortcut: **refused** means you reached the host and nothing listens (top layers); **timed out** means packets vanish on the way (route or firewall); **could not resolve** means the name layer.

```layers
title: Network checks, top layer depends on everything below it
application answers | curl -v, the service's own logs
port open, process listening | ss -tlnp on the server, nc -vz from the client
name resolves | getent hosts, dig
route to the target | ip route get, ping the gateway
address on the interface | ip -br addr
link is up | ip -br link
```

## 1. Incident Runbook 1: `"Connection Refused"` (`RST` Received)

A `Connection refused` error means **packets reached a host and that host (or a device in front of it) actively answered with a TCP `RST`**. Usually the server's kernel replied because **no process is listening on that IP:port**. A firewall rule that uses `REJECT` with a TCP reset gives the same error, so confirm on the server:

1. **On the target server, check which address the daemon actually bound (`sudo ss -tulpn`):**
   - Listening on **`127.0.0.1:8080`** instead of **`0.0.0.0:8080`** / `[::]:8080` / the NIC address rejects all remote connections. Fix the application's bind/listen setting (`listen`, `bind_address`, `--host 0.0.0.0`) and restart. Prefer binding to the **specific interface** needed rather than everything, and protect it with the firewall.
2. **Is the service running at all, or crash-looping?**
   - `systemctl status SERVICE`, `sudo journalctl -u SERVICE -n 50 --no-pager`, `systemctl is-active SERVICE`. A service that restarts every few seconds is *sometimes* listening and *sometimes* refused.
3. **Wrong port or wrong host?** Compare the client's configuration with `ss -tlnp` on the server. Ports may be changed by configuration or by **SELinux** (RHEL: a service allowed only on labelled ports; `sudo semanage port -l | grep http`; add with `sudo semanage port -a -t http_port_t -p tcp 8081`; denials: `sudo ausearch -m avc -ts recent`).
4. **Did a firewall explicitly REJECT?** `sudo firewall-cmd --list-all`, `sudo nft list ruleset`, `sudo ufw status verbose` (Ubuntu). A `REJECT` shows as refused; a `DROP` shows as a timeout (Runbook 2).
5. **Is there a proxy or load balancer in between?** The client may be refused by the **proxy**, not the app. Check the proxy's upstream health and its listen ports.
6. **Container or Kubernetes?** The port may be published only on the container side: `podman ps` / `docker ps` (PORTS column), `ss -tlnp` on the host, and the Service/Ingress objects.

**Prove it from both ends:**
```bash
# Server side:                          # Client side:
sudo ss -tlnp | grep 8080               nc -zv -w 3 SERVER 8080     (or the /dev/tcp one-liner)
sudo tcpdump -nn -i any port 8080       curl -v --connect-timeout 3 http://SERVER:8080/
# Refusal in the capture:  Flags [S]  followed immediately by  Flags [R.]
```

> [!warning] Watch out
> A refusal does not prove the firewalls allowed the packets: a firewall `REJECT --reject-with tcp-reset` also produces one. The safe statement is: *something answered*, so the path works at least to that device. To see **who** refused, use the capture shown above.

---

## 2. Incident Runbook 2: `"Connection Timed Out"` (Packets Silently Dropped)

A timeout means **TCP `SYN` packets left the client and no `SYN-ACK` or `RST` ever came back**. Candidates: firewall `DROP`, cloud **security group / network ACL**, wrong route, the host is down, or the reply is dropped on the way back (**asymmetric routing**).

1. **Verify local routing and the gateway's ARP entry (`ip route get <DEST_IP>` and `ip neigh`):**
   - Confirm the kernel chooses the expected interface (`eth0` vs `wg0` VPN) and source IP; the next-hop gateway must be `REACHABLE`/`STALE`, not `FAILED`.
2. **Find the hop where packets vanish (`sudo mtr -n -r -c 20 -T -P <PORT> <DEST_IP>`):**
   - TCP SYN mode (`-T -P 443`) avoids ICMP filtering and shows whether packets stop at your host, the NAT gateway, or the destination.
3. **Capture on the client and, if you can, on the server (`sudo tcpdump -nn -i any host <DEST_IP> and port <PORT>`):**
   - **Client** sees repeated `Flags [S]` and no `[S.]` while the **server** sees **no SYN**: something in between drops it (firewall, security group, route).
   - **Server** sees the SYN and sends `[S.]` but the **client** never receives it: **return path** problem (asymmetric routing, reverse-path filter, stateful firewall that never saw the first packet).
   - **Server** sees no `[S.]` although the SYN arrived: **local server firewall** drops it (`firewall-cmd`, `nft`, `ufw`, `iptables -L -n -v` packet counters).
4. **Local server checks when the SYN arrives but nothing answers:**
   - `sudo ss -tlnp` (is it listening?), `nstat -az | grep -E 'ListenOverflows|ListenDrops'` (accept queue full, see Runbook 4), `sudo dmesg -T | tail` and `journalctl -k` (conntrack or SYN-flood messages), `net.ipv4.conf.all.rp_filter` (reverse-path filter drops asymmetric packets).
5. **Cloud environments:** check **security group** inbound *and* outbound rules, **network ACLs** (stateless: need both directions), route tables, NAT gateways, and the instance's own firewall. A host can be reachable from one subnet and not another.

> [!note] `No route to host` and `Network is unreachable` are different
> `Network is unreachable`: the **local** kernel has no route (check `ip r`). `No route to host`: an ICMP "host unreachable" came back or ARP failed on the local subnet (check `ip neigh`, VLAN, cabling, the target's address).

---

## 3. Incident Runbook 3: DNS & Name Resolution Failures

Messages: `Temporary failure in name resolution`, `Name or service not known`, `Could not resolve host`, slow first connection followed by success.
```bash
getent hosts api.example.com                 # what applications get (uses /etc/nsswitch.conf: files, then dns)
dig +short api.example.com                   # asks DNS directly (NOT /etc/hosts)
dig @10.0.10.2 api.example.com               # ask one specific resolver
dig +tcp +noall +answer +stats api.example.com | tail -3     # TCP fallback and timing
resolvectl status ; resolvectl query api.example.com        # systemd-resolved (Ubuntu; RHEL if enabled)
cat /etc/resolv.conf ; grep '^hosts' /etc/nsswitch.conf
```
Decision tree:
1. **`getent` fails but `dig @resolver` works:** local resolver path (`resolv.conf`, `systemd-resolved`, `nsswitch`, `/etc/hosts` override, search-domain behaviour).
2. **`dig @resolver` times out:** the resolver is unreachable (UDP/TCP 53 blocked, wrong IP, routing/VPN). Test with `nc -zv -w 3 RESOLVER 53` (TCP) and capture `udp port 53`.
3. **`dig` returns `SERVFAIL`/`NXDOMAIN`:** the record is missing or the upstream failed; compare with a public resolver (`dig @1.1.1.1`).
4. **Intermittent slowness (5 s delays):** one of several resolvers is down (the client tries each in turn), or IPv6/AAAA lookups time out. Remove the dead resolver or fix it.
5. **Works from the host but not from a container/pod:** container's own `resolv.conf`/CoreDNS issue.

More detail and fixes: [[DNS & Name Resolution]]. Set resolvers persistently in NetworkManager/Netplan ([[Network Configuration]]), not by editing `/etc/resolv.conf`.

---

## 4. Incident Runbook 4: TLS / HTTPS Certificate & Handshake Failures (`openssl s_client`)

When `curl` or microservices fail with `SSL certificate problem: unable to get local issuer certificate`, `certificate has expired`, `no alternative certificate subject name matches`, or `wrong version number`:

```bash
# 1. Inspect the served certificate: subject, issuer, validity dates, SANs (-servername sets TLS SNI!):
echo | openssl s_client -servername api.example.com -connect api.example.com:443 2>/dev/null \
  | openssl x509 -noout -subject -issuer -dates -ext subjectAltName

# 2. Protocol version, cipher, and whether the chain verifies against the OS trust store:
openssl s_client -servername api.example.com -connect api.example.com:443 -brief </dev/null

# 3. See the full chain the server sends (is the intermediate certificate included?):
openssl s_client -servername api.example.com -connect api.example.com:443 -showcerts </dev/null 2>/dev/null | grep -E 's:|i:|Verify return'

# 4. Add an internal corporate Root CA to the OS trust store:
#    RHEL:
sudo cp internal-root-ca.crt /etc/pki/ca-trust/source/anchors/ && sudo update-ca-trust
#    Ubuntu:
sudo cp internal-root-ca.crt /usr/local/share/ca-certificates/ && sudo update-ca-certificates
```
**How to read the symptoms:**

| Error | Typical cause | Fix |
| :--- | :--- | :--- |
| `certificate has expired` | Real expiry (or the **client's clock** is wrong) | Renew the certificate; check `date` and time sync |
| `unable to get local issuer certificate` | Server does not send the **intermediate**, or client lacks the private/internal CA | Serve the full chain (`fullchain.pem`); add the CA to the trust store |
| `no alternative certificate subject name matches` / hostname mismatch | Name used is not in the **SAN** list | Connect by a covered name or reissue with the right SANs |
| `wrong version number` / `packet length too long` | Speaking **TLS to a plain-HTTP port** (or the reverse), or a proxy in between | Check port and scheme (`http://` vs `https://`) |
| `handshake failure` / `protocol version` | No common TLS version or cipher (old client, hardened server, RHEL **crypto policies**) | Update the client; check `update-crypto-policies --show` (RHEL) |
| Works with `curl -k`, fails without | Trust problem, not a network problem | Fix the chain/trust, never leave `-k` in production |
| Works from the host, fails from Java/Python/Node | These runtimes use **their own trust store** | Import the CA into that store (Java `keytool`, Python `certifi`, `NODE_EXTRA_CA_CERTS`) |

Lab check (self-signed server from Section 0):
```bash
echo | openssl s_client -servername lab.example.com -connect 127.0.0.1:14443 2>/dev/null | openssl x509 -noout -subject -issuer -dates -ext subjectAltName
# subject=CN = lab.example.com / issuer=CN = lab.example.com / notBefore, notAfter / DNS:lab.example.com, DNS:www.lab.example.com
openssl s_client -servername lab.example.com -connect 127.0.0.1:14443 -brief </dev/null 2>&1 | grep -E 'verify|Protocol'
# 'verify error:num=18:self-signed certificate'  (untrusted, as expected)
```
Quick expiry check you can script: `openssl x509 -noout -checkend $((14*86400)) -in cert.pem && echo "valid for 14+ days"`. Automate renewal (Certbot/ACME, `cert-manager` in Kubernetes) and monitor expiry; many outages are simply forgotten certificates.

---

> [!lab] Lab `tls-trust`: Make curl trust a server's certificate
> A shop serves HTTPS on port 14443 of this machine with a self-signed certificate. Make `curl https://shop.lab:14443/` work with no `-k` and no `--cacert`: the name must resolve and the certificate must be in the system trust store. Write its expiry date as `YYYY-MM-DD` in `/root/answers/tls.txt`.
>
> ```bash
> lab setup tls-trust
> lab shell
> lab check tls-trust
> ```
>
> - [ ] Lab `tls-trust` passed

## 5. Incident Runbook 5: Kernel Packet Drops, Accept Queues, Ephemeral Ports & MTU Blackholes

```bash
# 1. NIC and TCP counters: drops, retransmissions, listen queue overflows:
ip -s -c link show eth0
nstat -az | grep -E "TcpRetransSegs|TcpExtListenOverflows|TcpExtListenDrops"
# ('ListenOverflows' > 0: the application's accept() queue was full; raise the app backlog AND net.core.somaxconn)
ss -ltn                                    # for LISTEN sockets, Recv-Q = current queue length, Send-Q = backlog limit

# 2. Ephemeral port range (outbound client connections failing with EADDRNOTAVAIL / "Cannot assign requested address"):
sysctl net.ipv4.ip_local_port_range        # default is often '32768 60999' (~28k ports per destination IP:port pair)
ss -tan | awk '{print $1}' | sort | uniq -c | sort -nr        # how many sockets in TIME-WAIT, ESTAB...?

# 3. Path MTU test with Don't-Fragment probes:
ping -c 3 -M do -s 1472 8.8.8.8            # 1472 data + 8 ICMP + 20 IP = 1500 bytes
ping -c 3 -M do -s 1392 PEER               # use 1392 when the tunnel MTU is 1420 (WireGuard default)
```
**Fixes and what they cost:**
- **Accept queue overflows:** raise the daemon's `backlog`/`listen` parameter *and* `net.core.somaxconn` (the smaller value wins). Better: make the application faster or add capacity.
- **Ephemeral port exhaustion** (typically a proxy or API client opening many short connections to **one** destination): first **reuse connections** (HTTP keep-alive, connection pools), spread over more destination IPs, then widen the range: `sudo sysctl -w net.ipv4.ip_local_port_range="10240 65535"`. Keep service ports out of the range with `net.ipv4.ip_local_reserved_ports`. Persist in `/etc/sysctl.d/90-net.conf` and apply with `sudo sysctl --system`.
- **`tcp_tw_reuse`** can help clients with many TIME-WAIT sockets; do **not** copy old guides that tell you to enable `tcp_tw_recycle` (removed from the kernel) or to shrink timeouts blindly.
- **MTU blackhole:** small packets work, big downloads hang. If probes with `-M do` fail at 1472 but pass at a lower size, find the smaller MTU on the path. Fix by lowering the MTU on the tunnel/overlay interface (VPN 1420, VXLAN 1450), enabling **MSS clamping** on the gateway (`iptables/nft ... tcp option maxseg size set rt mtu`), or letting ICMP "fragmentation needed" through the firewall ([[VPN & Overlay Networking]]).

> [!warning] Watch out
> - Widening the ephemeral range to `10240 65535` can overlap ports your services use. Reserve them with `ip_local_reserved_ports`.
> - `nstat -az` prints totals since boot (including zeros); use `nstat` without `-a` for a delta while reproducing the problem.

---

## 6. Incident Runbook 6: Conntrack Table Exhaustion (NAT, Firewalls, Kubernetes Nodes)

Symptoms: random new connections fail or time out, existing ones work; kernel log shows `nf_conntrack: table full, dropping packet`. Common on **NAT gateways, container hosts, Kubernetes nodes** and busy firewalls.
```bash
sudo dmesg -T | grep -i conntrack | tail                     # 'table full, dropping packet'
cat /proc/sys/net/netfilter/nf_conntrack_count               # current entries
cat /proc/sys/net/netfilter/nf_conntrack_max                 # limit
sudo conntrack -S 2>/dev/null | head                         # per-CPU stats: drop, insert_failed, early_drop  (package: conntrack-tools)
sudo conntrack -L 2>/dev/null | awk '{print $1, $4}' | sort | uniq -c | sort -nr | head    # protocols/states in the table
```
Fixes: raise `net.netfilter.nf_conntrack_max` (and the hash size), **exclude** traffic that does not need tracking (`nft ... notrack`), shorten timeouts for noisy protocols, and find the **client that creates the flood** (a retry storm, a scanner, a DNS misconfiguration). More conntrack entries use kernel memory: size the change.

---

## 7. RHEL vs. Ubuntu Quick Reference

| Topic | RHEL / Rocky / Alma | Ubuntu / Debian |
| :--- | :--- | :--- |
| Firewall tools | `firewall-cmd` (firewalld), `nft list ruleset` | `ufw status verbose`, `nft list ruleset`, `iptables-nft` |
| MAC policy blocks | **SELinux**: `ausearch -m avc -ts recent`, `semanage port -l`, `getsebool -a` | **AppArmor**: `journalctl -k \| grep DENIED`, `aa-status` |
| Trust store add | `/etc/pki/ca-trust/source/anchors/` + `update-ca-trust` | `/usr/local/share/ca-certificates/` (`.crt`) + `update-ca-certificates` |
| Trust bundle | `/etc/pki/tls/certs/ca-bundle.crt` | `/etc/ssl/certs/ca-certificates.crt` |
| Crypto policy | `update-crypto-policies --show` (DEFAULT/FUTURE/LEGACY) | OpenSSL `SECLEVEL` in `openssl.cnf`; per-app settings |
| Resolver | `resolv.conf` by NetworkManager | `resolvectl`, stub `127.0.0.53` |
| Service logs | `journalctl -u NAME` | same |
| Conntrack tools | `dnf install conntrack-tools` | `apt install conntrack` |

---

## 8. What You Will Stumble Upon at Work (Real-World Traps)

1. **"It works on my laptop":** the path from the *application server* is different (VPC, VPN, proxy, DNS, firewall). Test **from the failing host**.
2. **Only one thing changed?** Ask what changed (deploy, firewall rule, certificate, DNS, route, kernel/NIC update, switch config) and when; correlate with logs and change records.
3. **Timeouts that are really DNS:** the first connection waits 5 s on a dead resolver.
4. **Health checks pass, users fail:** the health check uses a different path/port/name or skips TLS. Test as the user does.
5. **Load balancer idle timeouts** (60 s default on many) close long connections: apps must use keep-alive/heartbeats. Look for resets exactly at the timeout.
6. **IPv6 vs IPv4:** the name has an AAAA record but the path/firewall is IPv4-only; `curl -4` vs `curl -6` shows the difference.
7. **Proxy variables:** `http_proxy`/`https_proxy`/`no_proxy` set in one shell or service but not another.
8. **Time:** wrong clock = "certificate not yet valid/expired"; check `timedatectl`, `chronyc tracking`.
9. **Retries hide failures** until the retry budget runs out; look at retransmissions and error rates, not only success.
10. **Over-fixing:** changing several sysctls at once without measuring; change one thing, test, record it.
11. **Security tools:** IDS/IPS, WAFs and EDR agents can reset or drop connections; the `RST` may come from a middlebox, not the server (compare TTL/MAC in a capture on both ends).
12. **Cloud "it is the network" blame:** many cloud network issues are **security groups, route tables or DNS**; check these before kernel tuning.
13. **Kubernetes:** pod-to-pod problems need `kubectl exec`/`debug`, CNI logs, Service endpoints and NetworkPolicies; the host runbooks still apply on each node.
14. **Document as you go:** time, command, output, conclusion. The timeline is what the post-incident review needs.

---

## 9. Legacy vs. Modern Patterns

| You'll see | Modern / better practice | Why |
| :--- | :--- | :--- |
| `telnet host 80` to test ports | `nc -zv`, `curl -v`, `/dev/tcp` | Telnet is often missing and insecure |
| `netstat`, `ifconfig` | `ss`, `ip` | Faster, maintained |
| Guessing, restarting services | Layered method + evidence (Section 0 ladder) | Fewer repeated outages |
| `curl -k` "just to make it work" | Fix trust chain; add the CA properly | Security and correctness |
| Editing `/etc/resolv.conf` | Configure DNS in NetworkManager/Netplan | Survives restarts |
| Manual tuning of `tcp_tw_recycle` etc. | Connection reuse, correct app timeouts; kernel defaults | Old tweaks harm NAT users and are removed |
| SSH + grep on each host | Central logs/metrics/traces, blackbox probes, flow logs | See the whole path ([[Centralized Logging]]) |
| Wait for user reports | Synthetic checks and alerting on TLS expiry, DNS, latency, error rates | Detect first |

---

## 10. Common Beginner Mistakes

> [!failure] Avoid these
> 1. Treating *refused* and *timed out* as the same problem.
> 2. Testing from the wrong host or only with `ping`.
> 3. Using `curl -k` or disabling the firewall/SELinux "to test" and leaving it that way.
> 4. Forgetting `-servername` (SNI) in `openssl s_client`, getting the wrong certificate.
> 5. Ignoring DNS and `/etc/hosts` overrides.
> 6. Raising kernel limits without understanding the cause.
> 7. Changing several things at once, so you cannot tell what fixed it.
> 8. Forgetting that `sysctl -w` is not persistent.
> 9. Not checking the **server side** (listener, logs, firewall counters) when the client side looks fine.
> 10. Capturing too much, or on the wrong interface.

---

## 11. Hands-On Certification Checklist

- [ ] Reproduce `Connection refused` with a loopback-only listener (`127.0.0.1` vs `0.0.0.0`) and diagnose with `sudo ss -tulpn`
- [ ] Reproduce a timeout by `DROP`-ing a port in the firewall and compare it with a `REJECT`: client error, `tcpdump` view, and packet counters
- [ ] Run `curl -w` timing against a site and identify DNS, connect, TLS and first-byte times
- [ ] Break DNS on purpose (wrong resolver) and show `getent` failing, `dig @working-resolver` working
- [ ] Run `openssl s_client -servername HOST -connect HOST:443` piped to `openssl x509 -noout -dates -ext subjectAltName` to read expiry and SANs
- [ ] Add a lab CA to the OS trust store (RHEL and Ubuntu methods) and see a previously failing `curl` succeed
- [ ] Run `nstat -az | grep -E "Retrans|Listen"`, `ss -ltn`, and `ping -c 2 -M do -s 1472 1.1.1.1` to read TCP counters, queues and path MTU
- [ ] Check `sysctl net.ipv4.ip_local_port_range` and make a persistent change in `/etc/sysctl.d/`
- [ ] Write a five-line incident note: symptom, evidence, cause, fix, prevention

---

## 12. Self-Check Questions

> [!question]- 1. A client reports "Connection refused" to a server on port 8080. Name three possible causes.
> Nothing listening (service down), service bound to `127.0.0.1` only, firewall `REJECT`/TCP reset, wrong port, or a proxy refusing.

> [!question]- 2. How does `tcpdump` look for a refused connection versus a silently dropped one?
> Refused: `[S]` then an immediate `[R.]`. Dropped: repeated `[S]` retransmissions with no reply.

> [!question]- 3. `curl -w` shows `connect=0.002 tls=5.1`. Where is the delay?
> In the TLS handshake (server load, certificate/OCSP problem, middlebox), not in DNS or TCP connect.

> [!question]- 4. What does `unable to get local issuer certificate` usually mean?
> The client cannot build a chain to a trusted CA: missing intermediate on the server or a private CA not in the trust store.

> [!question]- 5. Why does `openssl s_client` need `-servername`?
> To send SNI so a server hosting several names returns the right certificate.

> [!question]- 6. What does `ListenOverflows > 0` indicate and how do you fix it?
> The accept queue overflowed: raise the app's backlog and `net.core.somaxconn`, or add capacity.

> [!question]- 7. How do you make an ephemeral port range change persistent?
> Add `net.ipv4.ip_local_port_range = 10240 65535` to `/etc/sysctl.d/*.conf` and run `sudo sysctl --system`.

> [!question]- 8. Small pings work but big downloads hang. What do you test next?
> Path MTU: `ping -M do -s 1472`, then check tunnel/overlay MTU and ICMP "fragmentation needed" filtering.

> [!question]- 9. What does `nf_conntrack: table full, dropping packet` mean?
> The connection-tracking table reached `nf_conntrack_max`; new flows are dropped until entries expire or the limit is raised.

> [!question]- 10. `getent hosts NAME` fails but `dig @resolver NAME` works. Where do you look?
> The local resolution path: `/etc/resolv.conf`, `systemd-resolved`, `nsswitch.conf`, `/etc/hosts`, search domains.

---

## 13. Advanced (Read After You're Comfortable With Sections 1-12)

> [!info] This section is optional for now
> Deeper kernel and path analysis.

### A1. Reverse-path filtering and asymmetric routing
```bash
sysctl net.ipv4.conf.all.rp_filter net.ipv4.conf.eth0.rp_filter    # 1 strict, 2 loose, 0 off
sudo nstat -az | grep -i IPReversePathFilter                         # packets dropped by rp_filter
```
Multi-homed servers need policy routing (see [[Network Configuration]]) or `rp_filter=2`.

### A2. Firewall counters and tracing
```bash
sudo nft list ruleset | grep -E 'counter|drop|reject'                # which rule is eating packets?
sudo nft monitor trace                                              # after adding a 'meta nftrace set 1' rule
sudo iptables -L -n -v                                              # legacy view with packet counters
```

### A3. SYN backlog, SYN cookies and floods
`net.ipv4.tcp_max_syn_backlog`, `net.ipv4.tcp_syncookies=1` (default), counters `TcpExtTCPReqQFullDrop`. Floods look like many `SYN_RECV` sockets (`ss -tan state syn-recv | wc -l`); mitigate with SYN cookies, rate limits, or an upstream DDoS service.

### A4. Retransmissions and RTT per connection
`ss -ti` (`retrans:`, `rtt:`), `tcptop`/`tcpretrans` from bcc, and capture analysis in Wireshark ("TCP Analysis Flags"). Many retransmissions on a clean link point to a congested path or a failing NIC/driver.

### A5. TLS depth
```bash
openssl s_client -connect HOST:443 -servername HOST -tls1_2 </dev/null       # force a protocol version
openssl s_client -connect HOST:443 -servername HOST -status </dev/null       # OCSP stapling
openssl verify -CAfile ca.pem -untrusted intermediate.pem cert.pem            # verify a chain offline
openssl x509 -in cert.pem -noout -fingerprint -sha256 -serial -text | less
```

### A6. Kubernetes and containers
Use ephemeral debug containers (`kubectl debug`, `nicolaka/netshoot`) and check `NetworkPolicy`, CoreDNS logs, `kube-proxy` mode (iptables/IPVS/nftables) and CNI MTU. Many overlay issues are MTU or conntrack ([[16 - Containerization]]).

---

## Quick Cheat Sheet

| Symptom | First checks |
| :--- | :--- |
| **Connection refused** | `sudo ss -tulpn` (bind address), `systemctl status`, firewall `REJECT`, SELinux ports |
| **Timed out** | `ip route get`, `mtr -T -P PORT`, `tcpdump` both ends, firewall/SG/NACL, rp_filter |
| **Could not resolve host** | `getent hosts`, `dig @resolver`, `resolvectl status`, `/etc/resolv.conf` |
| **TLS errors** | `openssl s_client -servername`, `-showcerts`, `date`, trust store, SAN |
| **Slow** | `curl -w` timing, `mtr`, `nstat` retransmissions, server load |
| **Big transfers hang** | `ping -M do -s 1472`, tunnel MTU, MSS clamping |
| **Cannot assign requested address** | `ip_local_port_range`, TIME-WAIT counts, connection reuse |
| **Random new-connection failures on a NAT/K8s node** | `dmesg \| grep conntrack`, `nf_conntrack_count` vs `_max` |
| Persist a tuning | `/etc/sysctl.d/90-net.conf` + `sysctl --system` |
| Add CA (RHEL / Ubuntu) | `update-ca-trust` / `update-ca-certificates` |

---

## Connections
- **Parent:** [[15 - Troubleshooting]]
- **Sibling Sub-Nodes:** [[Diagnosing System Issues]], [[Using top & htop]], [[Analyzing Disk Performance]]
- **Related Spine Notes:** [[Network Diagnostics & Packet Capture]], [[Firewall & Packet Filtering|Firewall & Packet Filtering (UFW, firewalld, nftables, iptables)]], [[DNS & Name Resolution]]
