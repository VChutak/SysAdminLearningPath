---
title: "TLS Automation, ACME & mTLS"
parent: "[[D03 - Networking for DevOps]]"
order: 3
status: sub-node
difficulty: hard
aliases:
  - "ACME"
  - "mTLS"
  - "Mutual TLS"
  - "Certificate automation"
tags: [devops, networking, tls, acme, lets-encrypt, mtls, pki, certificates]
category: DevOps Roadmap
verified: 2026-12-15
---

# TLS Automation, ACME & mTLS

**Parent:** [[D03 - Networking for DevOps]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> [[TLS Certificates]] explained keys, chains, `openssl` and running `certbot` on one server. At DevOps scale the questions change: hundreds of certificates, lifetimes getting shorter every year, services that must prove their identity to **each other**, and an outage every time someone forgets a renewal. This note covers what the ACME protocol does and which challenge to use where, issuing a certificate end to end against a local ACME server, renewing safely, running an internal CA, mutual TLS between services, and monitoring expiry so a certificate never surprises you.

> [!abstract] What you will be able to do after this note
> - Explain the ACME flow and choose between the `HTTP-01`, `DNS-01` and `TLS-ALPN-01` challenges
> - Issue and renew a certificate with an ACME client against a local test CA (Pebble), with nothing on the internet
> - Explain why certificate lifetimes are shrinking and what that requires from your automation
> - Decide between a public CA and an internal CA, and know the usual internal CA tools
> - Configure mutual TLS: a server that only accepts clients with a certificate from your CA
> - Check expiry, chains and TLS versions from the command line, and monitor them

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA Linux+ (XK0-006)** | **3.5** Cryptography: PKI, certificates, `openssl` |
> | **CKA / CKS** | Cluster PKI, certificate rotation; mTLS between components (CKS) |
> | **RHCSA, LPIC-1, LFCS** | Not tested in this depth |
> | **DevOps and platform roles** | Expired certificates are one of the most common causes of complete outages |

---

## 0. Set Up a Practice Area

Everything runs locally: **Pebble** is Let's Encrypt's own small ACME server for testing, and **lego** is a single-binary ACME client. Both are Go static binaries ([[Go Basics for Ops]]) from their GitHub release pages.

```bash
mkdir -p ~/lab-acme && cd ~/lab-acme
curl -LO https://github.com/letsencrypt/pebble/releases/download/v2.8.0/pebble-linux-amd64.tar.gz
curl -LO https://github.com/go-acme/lego/releases/download/v4.25.2/lego_v4.25.2_linux_amd64.tar.gz
tar xzf pebble-linux-amd64.tar.gz && cp pebble-linux-amd64/linux/amd64/pebble . && chmod +x pebble
tar xzf lego_v4.25.2_linux_amd64.tar.gz lego
```

You also need:

- The lab CA files `ca.crt`, `app.crt`, `app.key` from [[HTTP in Depth for Operators]] (Pebble's own API needs a certificate, and the lab one is valid for `127.0.0.1`)
- A DNS server that answers `shop.lab.test` with `127.0.0.1`: add `local-data: "shop.lab.test. 60 IN A 127.0.0.1"` to `auth.conf` from [[DNS for Services & Service Discovery]] and restart it

`pebble.json`:

```json
{"pebble": {"listenAddress": "127.0.0.1:14000", "managementListenAddress": "127.0.0.1:15000",
 "certificate": "/home/you/lab-http/app.crt", "privateKey": "/home/you/lab-http/app.key",
 "httpPort": 5002, "tlsPort": 5001, "ocspResponderURL": "", "externalAccountBindingRequired": false}}
```

---

## 1. What ACME Does

> [!model] Mental model: prove you control the name, get a certificate, repeat before it expires
> ACME automates what used to be a manual purchase. Your client asks the CA for a certificate, the CA sets a **challenge**, your client proves control of the name (a file over HTTP, or a DNS TXT record), and the CA signs your key. Because lifetimes keep getting shorter, the whole loop must run unattended, with monitoring that alerts long before expiry.

```flow
title: Issuing a certificate with ACME
client orders a certificate | for shop.example.com
-> CA returns a challenge
prove control | HTTP-01 file, or DNS-01 TXT record
-> CA checks it
client sends a CSR | its own key, never shared
->
certificate issued | renew well before it expires
```

ACME (RFC 8555) is the protocol between your server and a certificate authority. Let's Encrypt made it standard; ZeroSSL, Google Trust Services, Sectigo, DigiCert and internal CAs (step-ca, Vault) speak it too.

1. The client creates an **account** (a key pair) with the CA.
2. It places an **order** for one or more names.
3. For each name, the CA hands out a **challenge**: prove you control this name.
4. The client fulfils the challenge; the CA checks it from outside.
5. The client sends a **CSR** (certificate signing request) and downloads the certificate and chain.
6. Before expiry, it does it all again. **Renewal is just another order.**

| Challenge | How you prove control | Use it when | Cannot do |
| :--- | :--- | :--- | :--- |
| `HTTP-01` | Serve a token at `http://NAME/.well-known/acme-challenge/TOKEN` on port 80 | A public web server that answers on port 80 | Wildcards; names not reachable from the internet |
| `DNS-01` | Publish a token in a `TXT` record at `_acme-challenge.NAME` | Wildcards (`*.example.com`), internal servers, many servers behind one name | Needs an API key for your DNS provider, which is powerful: scope it to the one zone |
| `TLS-ALPN-01` | Answer a special TLS handshake on port 443 | Only port 443 is open; proxies like Caddy and Traefik use it | Wildcards |

> [!tip] DNS-01 for internal names
> A server inside the network, unreachable from the internet, can still get a public certificate with `DNS-01`: the CA only checks the `TXT` record. The `CAA` record ([[DNS for Services & Service Discovery]]) limits which CAs may issue for the domain at all.

---

## 2. Issue a Certificate End to End

Start Pebble, pointing it at the lab DNS server so it resolves `shop.lab.test` the way a real CA resolves your public name:

```bash
PEBBLE_VA_NOSLEEP=1 ./pebble -config pebble.json -dnsserver 127.0.0.1:5353 &
curl -s --cacert ~/lab-http/ca.crt https://127.0.0.1:14000/dir | head -5   # the ACME directory
```

Run an order with the `HTTP-01` challenge. lego starts its own small web server on the challenge port:

```bash
LEGO_CA_CERTIFICATES=~/lab-http/ca.crt ./lego \
  --server https://127.0.0.1:14000/dir --accept-tos --email ops@example.com \
  --domains shop.lab.test --http --http.port :5002 --path ./certs run
```

```text
[INFO] [shop.lab.test] Served key authentication
[INFO] [shop.lab.test] The server validated our request
[INFO] [shop.lab.test] acme: Validations succeeded; requesting certificates
[INFO] [shop.lab.test] Server responded with a certificate.
```

```bash
openssl x509 -in certs/certificates/shop.lab.test.crt -noout -issuer -dates -ext subjectAltName
# issuer=CN = Pebble Intermediate CA ...
# notBefore=Dec 15 13:28:20 2026 GMT
# notAfter=Mar 15 13:28:19 2027 GMT
# X509v3 Subject Alternative Name: critical
#     DNS:shop.lab.test
```

Against Let's Encrypt you would drop `--server` (lego defaults to Let's Encrypt production) and use port 80. Test against the **staging** directory (`https://acme-staging-v02.api.letsencrypt.org/directory`) first: production has rate limits, and a broken automation loop can lock you out for a week.

### Renewal

```bash
LEGO_CA_CERTIFICATES=~/lab-http/ca.crt ./lego \
  --server https://127.0.0.1:14000/dir --accept-tos --email ops@example.com \
  --domains shop.lab.test --http --http.port :5002 --path ./certs renew --days 30
# ... renewalInfo endpoint indicates that renewal is not needed
# ... The certificate expires in 89 days, the number of days defined to perform the renewal is 30: no renewal.
```

Run `renew` daily from a systemd timer or cron: it does nothing until the certificate is due. Newer CAs also publish **ARI** (ACME Renewal Information), the `renewalInfo` line above: the CA tells clients when to renew, so it can ask everyone to renew early after a problem (as happened in real mass revocations). Current certbot and lego versions use it automatically.

After renewing, the program using the certificate must load it: `systemctl reload nginx` in a deploy hook (`certbot --deploy-hook`, lego `--renew-hook`). A renewed file on disk that nginx never re-read still expires.

**Practice:**

- [ ] Start Pebble and fetch its directory with `curl`
- [ ] Issue a certificate for `shop.lab.test` with lego and read it with `openssl x509`
- [ ] Run `renew --days 30` and explain why nothing happened
- [ ] Stop the challenge port (use a wrong `--http.port`) and read the validation error

---

## 3. Lifetimes Are Shrinking

| Period | Maximum lifetime of a public TLS certificate |
| :--- | :--- |
| Until March 2026 | 398 days |
| From March 2026 | 200 days |
| From March 2027 | 100 days |
| From March 2029 | 47 days |

That schedule comes from the CA/Browser Forum (ballot SC-081, 2025), which every public CA must follow. Let's Encrypt already issues 90-day certificates, has announced a move to 45 days, and offers an opt-in profile with certificates of about six days.

What that means for you: **any certificate renewed by a person will eventually be forgotten.** Every certificate needs an automated renewal and an alert when that automation fails. Short lifetimes also make revocation matter less, since a stolen key is useful only until the certificate expires.

### Where automation lives

| Environment | Usual tool |
| :--- | :--- |
| One Linux server with nginx or Apache | `certbot` (packaged) with its systemd timer, or lego |
| Reverse proxy that does it itself | Caddy, Traefik, HAProxy with an ACME plugin |
| Kubernetes | **cert-manager**: `Certificate` resources, renews and stores certificates as Secrets |
| Cloud load balancers | The provider's certificate service (AWS ACM, Google-managed certificates): no files at all |

---

## 4. Internal CAs

Public CAs only issue for public domain names and every certificate is logged publicly in **Certificate Transparency** logs (search them at `crt.sh`: anyone can see your host names). For internal services, `.internal` names, client certificates and mTLS, run your own CA:

| Tool | What it is |
| :--- | :--- |
| `step-ca` (Smallstep) | A small CA server that speaks ACME, so the same clients work internally |
| HashiCorp Vault / OpenBao PKI engine | A CA inside your secrets manager; services request short-lived certificates through its API |
| Cloud private CA | AWS Private CA, Google CAS, Azure Key Vault certificates |
| cert-manager `CA` or `Vault` issuer | The Kubernetes side of the same |
| A service mesh | Issues and rotates certificates for every workload automatically ([[Container Networking, Service Meshes & Zero Trust]]) |
| `openssl` by hand | Fine for a lab (as in this note); not for production |

The hard parts of an internal CA are not technical: keeping the **root key offline**, distributing the root certificate to every client's trust store, and planning for the root's own expiry.

**Practice:**

- [ ] Search `crt.sh` for a domain you know and count the certificates issued in the last year

---

## 5. Mutual TLS

Normal TLS proves the **server's** identity. With **mutual TLS (mTLS)**, the client also presents a certificate, and the server only talks to clients whose certificate is signed by a CA it trusts. Services then authenticate each other with keys instead of shared passwords or API tokens.

Create a client certificate for a service called `billing-service` with the lab CA:

```bash
cd ~/lab-http
openssl req -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes \
  -keyout client.key -out client.csr -subj "/CN=billing-service"
openssl x509 -req -in client.csr -CA ca.crt -CAkey ca.key -CAcreateserial -days 1 \
  -out client.crt -extfile <(printf "extendedKeyUsage=clientAuth")
openssl verify -CAfile ca.crt client.crt         # client.crt: OK
```

An nginx server that requires it (add to `/etc/nginx/conf.d/lab.conf`, adjust paths):

```nginx
server {
    listen 127.0.0.1:9443 ssl;
    server_name app.lab.test;
    ssl_certificate        /home/you/lab-http/app.crt;
    ssl_certificate_key    /home/you/lab-http/app.key;
    ssl_client_certificate /home/you/lab-http/ca.crt;   # trust client certs from this CA
    ssl_verify_client      on;
    location / { return 200 "hello $ssl_client_s_dn\n"; }
}
```

```bash
sudo nginx -t && sudo systemctl reload nginx
R="--cacert ca.crt --resolve app.lab.test:9443:127.0.0.1"
curl -s $R https://app.lab.test:9443/ | grep -o '<title>.*</title>'
# <title>400 No required SSL certificate was sent</title>
curl -s $R --cert client.crt --key client.key https://app.lab.test:9443/
# hello CN=billing-service
```

The server now knows **which** service is calling (`$ssl_client_s_dn`) and can authorize by it. This is the core of zero-trust networking: identity from a certificate, not from the source IP address.

| mTLS challenge | Usual answer |
| :--- | :--- |
| Issuing and rotating a certificate for every service instance | A service mesh, SPIFFE/SPIRE, or Vault with short-lived certificates |
| Revoking a compromised client | Short lifetimes (hours), so revocation lists matter less |
| A proxy that terminates TLS in the middle | Re-encrypt to the backend, or pass the verified identity in a header that only the proxy can set |
| Debugging | `openssl s_client -cert client.crt -key client.key ...`, and the server's error log |

**Practice:**

- [ ] Create the client certificate and the mTLS server; get the `400` without a certificate and the greeting with one
- [ ] Create a second client certificate with a **different** CA and see it rejected

---

## 6. Checking and Monitoring

```bash
# What a server presents: chain, protocol, and whether it verifies
echo | openssl s_client -connect 127.0.0.1:8443 -servername app.lab.test -CAfile ca.crt 2>/dev/null |
  grep -E 's:|i:|Protocol|Cipher is|Verify return'
#  0 s:CN = app.lab.test
#    i:CN = Lab Root CA
# New, TLSv1.3, Cipher is TLS_AES_256_GCM_SHA384
# Verify return code: 0 (ok)

# Does it expire within 30 days? (exit code 1 if yes: usable in scripts and checks)
openssl x509 -in app.crt -noout -checkend $((30*86400)) && echo "fine for 30 days"
# Certificate will expire        <- the lab certificate lasts only 7 days

# Expiry of a remote certificate
echo | openssl s_client -connect example.com:443 -servername example.com 2>/dev/null |
  openssl x509 -noout -enddate
```

| Check | Why |
| :--- | :--- |
| `s:` and `i:` lines | The server must send its certificate **and the intermediates**. A missing intermediate works in browsers that cached it and fails in `curl`, Java and mobile apps |
| `Verify return code` | Anything other than `0 (ok)` will fail for strict clients |
| Protocol | TLS 1.2 and 1.3 only; 1.0 and 1.1 are deprecated (RFC 8996) |
| Expiry | Alert at 21 to 30 days, and again at 7 |

Monitor expiry from **outside**, the way users connect, not by reading files on the server: the Prometheus `blackbox_exporter` reports `probe_ssl_earliest_cert_expiry` ([[D12 - Observability]]), and most uptime services check it too. Keep an inventory: Certificate Transparency logs (`crt.sh`) show every public certificate ever issued for your domains, including ones nobody remembers.

**Practice:**

- [ ] Write a shell loop that runs `openssl x509 -checkend` over every `*.crt` in a directory and prints those expiring within 30 days

---

## 7. What You Will Stumble Upon at Work

- **An outage at 00:00 UTC** on the day a certificate expired: renewal had failed silently for 60 days. Alert on renewal failure **and** on expiry.
- **`unable to get local issuer certificate`** in `curl` while the browser is fine: the server sends only the leaf. Configure the full chain file (`fullchain.pem` from certbot).
- **Renewal succeeded, site still expired**: nothing reloaded the web server.
- **`HTTP-01` failing** because port 80 is closed, redirected incorrectly, or a CDN answers instead of your server. Use `DNS-01`.
- **Let's Encrypt rate limits** reached by a CI job that requests a new certificate on every run. Use staging for tests, and store certificates between runs.
- **A DNS API key for `DNS-01` with access to every zone**, stored on a web server. Scope it to one zone, or delegate `_acme-challenge` to a separate zone just for challenges.
- **Expired internal root CA**: every service fails at once. Put the root's expiry date in the calendar of the people who will still be there.

---

## Self-Check Questions

> [!question]- 1. Which ACME challenge do you need for a wildcard certificate, and why?
> `DNS-01`: the CA checks a `TXT` record at `_acme-challenge.example.com`, proving control of the whole domain. `HTTP-01` and `TLS-ALPN-01` prove control of one host only.

> [!question]- 2. Why do shrinking certificate lifetimes push everyone towards automation?
> Public certificates will last at most 47 days from 2029, so renewals happen every few weeks for every certificate. Manual renewal at that rate is certain to be forgotten; automated renewal plus alerting is the only reliable way.

> [!question]- 3. A renewal succeeded but the site still shows the old certificate. What is missing?
> The program serving the certificate did not reload it. Add a deploy hook that reloads nginx (or the relevant service) after each renewal.

> [!question]- 4. What does mutual TLS add to normal TLS?
> The client also presents a certificate, and the server verifies it against a trusted CA. Both sides know who they are talking to, so services can authenticate and authorize each other without passwords or tokens.

> [!question]- 5. `curl` reports `unable to get local issuer certificate` but browsers work. What is wrong?
> The server sends only its own certificate, not the intermediate certificates. Browsers may have cached the intermediate; other clients have not. Serve the full chain.

> [!question]- 6. Why use an internal CA for service-to-service certificates instead of a public one?
> Public CAs only issue for public domain names, log every certificate publicly, and have rate limits. An internal CA can issue for internal names, issue very short-lived certificates at high volume, and keep the inventory private.

---

## Quick Cheat Sheet

| Task | Command |
| :--- | :--- |
| Issue (HTTP-01) | `lego --email E --domains NAME --http run` |
| Issue (DNS-01) | `lego --email E --domains '*.example.com' --dns PROVIDER run` |
| Renew if due | `lego ... renew --days 30`; `certbot renew` |
| Test renewal (certbot) | `certbot renew --dry-run` |
| Show a certificate | `openssl x509 -in F -noout -subject -issuer -dates -ext subjectAltName` |
| Expires within N days? | `openssl x509 -in F -noout -checkend $((N*86400))` |
| Remote chain and protocol | `openssl s_client -connect HOST:443 -servername HOST` |
| Verify a cert against a CA | `openssl verify -CAfile ca.crt cert.crt` |
| Client certificate with curl | `curl --cert client.crt --key client.key URL` |
| Require client certs (nginx) | `ssl_client_certificate ca.crt; ssl_verify_client on;` |

---

## Connections

- **Parent:** [[D03 - Networking for DevOps]]
- **Before this:** [[TLS Certificates]] (keys, chains, `openssl`, certbot), [[DNS for Services & Service Discovery]] (`CAA`, `TXT`)
- **Next:** [[Load Balancing, Health Checks & CDNs]]
- **Related:** [[HTTP in Depth for Operators]] (SNI, ALPN), [[Signed Commits & Secret Scanning]] (keeping private keys out of git)
- **Where this leads:** [[D09 - Kubernetes]] (cert-manager), [[D13 - Secrets and Supply-Chain Security]] (Vault PKI, key handling), [[D12 - Observability]] (expiry monitoring)
