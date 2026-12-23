---
title: "TLS Certificates"
parent: "[[18 - Security Hardening]]"
status: sub-node
difficulty: hard
aliases:
  - "TLS Certificates (openssl, certbot)"
tags: [devops, linux, security, tls, ssl, openssl, certbot, pki, certificates]
category: Linux Roadmap
verified: 2026-12-23
---

# TLS Certificates (openssl, certbot)

**Parent:** [[18 - Security Hardening]]

> [!info] Sub-Node
> [[Web Servers & Reverse Proxy]] already mentioned TLS termination as something nginx/HAProxy do, without explaining what a certificate actually *is* or how one is obtained. [[Sudoers & PAM]] covered proving identity to a local machine; this note covers proving identity **over the network** — how a client can trust that `example.com` is really who it claims to be, and how that trust is encoded, issued, and renewed in practice.

## Certification mapping

> [!abstract] Where this shows up on exams
> | Exam | What's tested |
> | :--- | :--- |
> | **RHCSA (EX200)** | Not an objective |
> | **CompTIA Linux+ (XK0-006)** | **3.5** Cryptography. Topics: PKI, certificates, `openssl`, trust stores |
> | **LPIC-1 (v5.0)** | Not tested: 110.3 covers SSH and GPG, not X.509 certificates |
> | **LFCS** | Essential Commands: Work with SSL certificates |

---

## 1. The Problem TLS Solves, in Plain Terms

> [!model] Mental model: trust is borrowed along a chain
> A certificate binds a name to a public key, signed by someone else. Your system trusts a small set of **root** certificates (the trust store); roots sign **intermediates**, intermediates sign server certificates. A client trusts a server when it can follow signatures from the server's certificate up to a root it already trusts, and the name matches. Most TLS errors are a broken link in that chain: expired, wrong name, or a missing intermediate.

```flow
title: How a client verifies shop.example.com
server certificate | CN/SAN shop.example.com, signed by the intermediate
-> signature checked
intermediate CA | sent by the server, signed by the root
-> signature checked
root CA | already in the client's trust store
```

Without TLS, a connection to a website is plaintext — anyone positioned between the client and server (a malicious Wi-Fi hotspot, a compromised router, an ISP) can read or silently alter every byte. TLS (Transport Layer Security, the modern successor to SSL — the two names are still used interchangeably in casual conversation and in tool names like OpenSSL, even though plain SSL itself is obsolete and insecure) solves two separate problems at once:

- **Encryption**: the data in transit is unreadable to anyone intercepting it.
- **Authentication**: the client can verify it's actually talking to the real `example.com`, not an impostor impersonating it.

A **certificate** is the mechanism that solves the second problem — it's a cryptographically signed statement binding a public key to an identity (a domain name), signed by a party the client already trusts.

---

## 2. Asymmetric Keys: The One Concept Everything Else Builds On

Every certificate is built on a **key pair**: a private key (kept secret, never shared) and a public key (freely distributed, embedded in the certificate itself). The two are mathematically linked such that anything encrypted with the public key can only be decrypted with the matching private key, and anything *signed* with the private key can be verified by anyone holding the public key — without the verifier ever needing the private key itself.

This is precisely why a certificate can be handed out freely to every visitor to a website without weakening security at all: it contains only the *public* key. The server alone holds the private key, and that's what actually proves it's the legitimate owner during the connection setup — not the certificate file itself.

> [!warning] Private key compromise is the whole ballgame
> If a server's private key leaks, every certificate built on it is worthless — an attacker holding it can impersonate the site perfectly, regardless of how trustworthy the certificate's issuer was. Protecting the private key file (correct file permissions, never committing it to a git repo, never emailing it) is the single most important operational practice in this entire topic.

---

## 3. The Chain of Trust

A browser doesn't inherently trust a random certificate just because it exists — it trusts a certificate **because it was signed by someone the browser already trusts**, forming a chain:

```
Root CA (pre-installed, trusted by the OS/browser)
   │  signs
   ▼
Intermediate CA
   │  signs
   ▼
Your server's certificate (example.com)
```
- **Root CA**: a small set of highly-protected certificate authorities whose own certificates are shipped pre-installed in every OS and browser (DigiCert, Let's Encrypt's root, and similar). Nobody individually decides to trust these — the OS/browser vendor already made that decision on the user's behalf.
- **Intermediate CA**: root CAs almost never sign end-entity certificates directly, for security reasons (keeping the root key itself offline and rarely used); instead they sign one or more intermediate CAs, which do the actual day-to-day signing.
- **End-entity certificate**: the actual certificate for `example.com`, signed by an intermediate.

A server is responsible for presenting the **full chain** (its own cert plus the intermediate) during the TLS handshake — a surprisingly common real misconfiguration is a server serving only its own leaf certificate, which works fine in some browsers that cache the intermediate separately but fails for other clients (command-line tools, older browsers, some mobile apps) that don't have it cached, producing the confusing "works in my browser but not from `curl`" symptom.

**Practice:**

- [ ] Deliberately let a test certificate's chain be incomplete (serve only the leaf, not the intermediate) and observe how different tools (a browser vs. `curl`) react differently to the same misconfiguration

---

## 4. Self-Signed Certificates — Encryption Without Trust

```bash
openssl req -x509 -newkey rsa:4096 -keyout key.pem -out cert.pem -days 365 -nodes \
  -subj "/CN=dev.example.lan" -addext "subjectAltName=DNS:dev.example.lan"
```
Include `subjectAltName`: browsers and `curl` match the hostname only against SAN entries, so a certificate with just a CN fails hostname verification even after you trust it. `-subj` also skips the interactive prompts. Both commands were tested on OpenSSL 3.0.13 (RHEL 10 ships OpenSSL 3.2+, which accepts the same syntax).

A **self-signed** certificate is signed by its own private key rather than by any CA — it provides genuine encryption, but zero third-party-verified identity assurance, since anyone can generate one claiming to be anybody. Browsers correctly show a hard warning ("Your connection is not private") for these on the public internet. Their legitimate real-world use is internal/development purposes: a local dev environment, an internal tool never exposed publicly, or testing TLS configuration itself before a real certificate is obtained — not production public-facing services.

---

## 5. OpenSSL — Generating Keys, CSRs, and Inspecting Certificates

```bash
# Generate a private key
openssl genrsa -out server.key 2048

# Generate a Certificate Signing Request (CSR) from that key
openssl req -new -key server.key -out server.csr

# Inspect a certificate's details (issuer, validity dates, domain names)
openssl x509 -in server.crt -noout -text

# Test an actual live TLS connection to a server and see its full chain
openssl s_client -connect example.com:443 -showcerts

# Will this certificate still be valid in 30 days? (exit code 0 = yes, 1 = expires sooner)
openssl x509 -in server.crt -noout -checkend 2592000
```

### Trusting a private CA on the system

| | RHEL / Fedora | Ubuntu / Debian |
| :--- | :--- | :--- |
| Drop the CA certificate in | `/etc/pki/ca-trust/source/anchors/` | `/usr/local/share/ca-certificates/` (file must end in `.crt`) |
| Rebuild the bundle | `update-ca-trust` | `update-ca-certificates` |
| Result used by curl, dnf, openssl | `/etc/pki/tls/certs/ca-bundle.crt` | `/etc/ssl/certs/ca-certificates.crt` |

On RHEL the system-wide **crypto policy** also decides which protocols and key sizes are allowed: `update-crypto-policies --show` (normally `DEFAULT`). RHEL 10's DEFAULT policy rejects SHA-1 signatures and RSA keys under 2048 bits, so an old internal certificate can suddenly fail after an upgrade.
A **CSR (Certificate Signing Request)** is the file sent *to* a CA when requesting a real certificate — it contains the public key and the requested domain name(s), signed by the matching private key to prove the requester genuinely controls that key pair. The CA never needs or sees the private key itself; only the CSR.

> [!tip] `openssl x509 -text` is the single most useful day-to-day command here
> When troubleshooting "is this certificate actually valid, and for which domain, and until when" — `openssl x509 -noout -text -in <file>` is the command reached for first, before assuming anything else is wrong. It shows the Subject (who it's for), Issuer (who signed it), Validity dates, and Subject Alternative Names (the full list of domains it actually covers — modern browsers ignore the legacy "Common Name" field and check only this list).

---

> [!lab] Lab `tls-chain`: Issue a certificate from a CA and serve the full chain
> A lab CA lives in `/etc/lab-ca/`; only its root is trusted. Create `/etc/ssl/lab/secure.key` (mode 600) and a CSR for `secure.lab` and `www.secure.lab`, sign it with the issuing CA (`int.pem`, `int.key`) for at most 397 days as `/etc/ssl/lab/secure.pem`, and have nginx serve it with the intermediate on port 8443, so `curl https://secure.lab:8443/` works.
>
> ```bash
> lab setup tls-chain
> lab shell
> lab check tls-chain
> ```
>
> - [ ] Lab `tls-chain` passed

**Practice:**

- [ ] Generate a private key and a self-signed certificate locally, then inspect it fully with `openssl x509 -noout -text`
- [ ] Run `openssl s_client -connect <any real site>:443 -showcerts` and identify the leaf certificate, the intermediate, and the Subject Alternative Names in the output

## 6. Let's Encrypt and Certbot — How Nearly Everyone Gets Real Certificates Today

Historically, a real CA-signed certificate cost money and required manual renewal. **Let's Encrypt** changed this by offering free, automated, short-lived (90-day) certificates via the **ACME protocol**. On RHEL, `certbot` comes from EPEL; on Ubuntu, from the archive or a snap — and **Certbot** is the most common client implementing that protocol on Linux.

```bash
# Automatically detect and configure nginx, obtaining + installing the cert in one step
certbot --nginx -d example.com -d www.example.com

# Obtain a certificate without touching the web server config (manual installation)
certbot certonly --standalone -d example.com

# Dry-run a renewal without actually requesting one (safe to test anytime)
certbot renew --dry-run
```
Certbot proves domain ownership through one of two common **challenge types**:
- **HTTP-01**: Certbot temporarily places a specific file at a well-known path under the domain's web root, and Let's Encrypt's servers fetch it over plain HTTP to confirm control of that domain — this is what `--nginx`/`--standalone` modes automate.
- **DNS-01**: proves ownership by creating a specific TXT record in the domain's DNS — the only option that works for wildcard certificates (`*.example.com`), since there's no single HTTP path that could prove control of an entire wildcard domain.

### Automatic Renewal

Because Let's Encrypt certificates expire every 90 days (deliberately short, to limit the damage of an undetected key compromise and to strongly encourage automation rather than manual yearly renewal), Certbot installs a systemd timer (or cron job, on older systems) automatically:

```bash
systemctl list-timers | grep certbot
```

> [!warning] Lifetimes are getting shorter
> The CA/Browser Forum has voted to cut the maximum public certificate lifetime in steps: 200 days from March 2026, 100 days from March 2027, 47 days from March 2029. Let's Encrypt has announced a move from 90-day to 45-day certificates by 2028, and it stopped sending expiry reminder emails in 2025. Manual renewal is no longer a workable plan; monitor expiry yourself (for example with `openssl x509 -checkend`).
This is precisely the same operational pattern as [[Patch Management]]'s `dnf-automatic`/`unattended-upgrades` timers — a background, unattended, scheduled task whose entire job is to prevent a human from having to remember a recurring maintenance task, with real consequences (an expired certificate breaks the site entirely, the same way an unpatched CVE sits exposed) if it silently fails and nobody notices.

**Practice:**

- [ ] Obtain a real Let's Encrypt certificate via Certbot for a domain you control, using either the `--nginx` or `--standalone` mode
- [ ] Run `certbot renew --dry-run` and confirm the automatic renewal timer exists (`systemctl list-timers | grep certbot`)

---

## 7. The TLS Handshake — What Actually Happens on Connection

A simplified but accurate view of a modern TLS 1.3 handshake:

1. **ClientHello**: client offers the TLS versions and cipher suites it supports.
2. **ServerHello + Certificate**: server picks a cipher suite, sends its certificate (and chain).
3. **Client verifies** the certificate: is it signed by a trusted root (Section 3)? Is it still within its validity dates? Does it cover the exact domain being requested (Subject Alternative Names)?
4. **Key exchange**: client and server derive a shared symmetric session key (asymmetric crypto from Section 2 is computationally expensive, so it's used only to *establish* a session key — the actual bulk data afterward is encrypted with fast symmetric encryption).
5. **Encrypted application data** flows for the rest of the connection.

This is also exactly why a certificate alone being "valid" doesn't guarantee a successful connection — an expired cert, a cert for the wrong domain, or a client missing the right root CA in its trust store (a common issue on embedded devices or very old OSes) all fail at step 3, before any actual data is exchanged.

---

## 8. What You Will Actually Encounter at Work

- **"The site shows a certificate error" — the single most common real support ticket in this space.** Almost always one of: expired certificate (renewal silently failed — check the Certbot timer), wrong domain (a SAN mismatch — the cert doesn't cover the hostname actually being visited, common after adding a new subdomain without reissuing), or an incomplete chain (Section 3 — missing intermediate).
- **"Certbot renewal failed."** Frequently a changed web server config since the last successful renewal — if the webroot path moved, or the HTTP-01 challenge path is now blocked by a new firewall/reverse-proxy rule, the renewal silently fails at the next attempt until someone checks `certbot renew --dry-run` or the Certbot logs.
- **Mixed content warnings** after enabling HTTPS — a page served over HTTPS that still loads some resources (images, scripts) over plain `http://` triggers browser warnings; this is an application-level fix (updating hardcoded URLs), not a certificate problem itself, but it's commonly misreported as "the certificate is broken."
- **Internal services using self-signed certs causing `curl`/API client failures.** A script or monitoring tool hitting an internal HTTPS endpoint with a self-signed cert will fail certificate verification by default (correctly) — the real-world fix is importing that specific self-signed cert into the client's trust store, never reaching for `curl -k`/`--insecure` as a blanket habit, since that disables verification entirely and silently, for every future request that script makes.
- **Being asked to set up HTTPS for a new internal tool.** The standard, expected modern answer is Certbot plus a real (if internal-only) domain and DNS-01 challenge, or an internal CA if the organization runs one — not a self-signed cert shipped to end users' browsers with instructions to click through a security warning.

---

## 9. Advanced / Troubleshooting

- **OCSP and certificate revocation**: a certificate can be marked revoked before its expiry (if the private key is known to be compromised). OCSP (Online Certificate Status Protocol) was the real-time check, but Let's Encrypt shut down its OCSP service in 2025 and publishes CRLs instead, and browsers increasingly rely on pushed CRL sets; short lifetimes are the industry's main answer to revocation now. OCSP stapling lets the server proactively attach this proof to the handshake itself rather than making every client query the CA separately, reducing latency and a privacy leak (the CA otherwise learns every site a client visits).
- **TLS 1.3 vs TLS 1.2**: TLS 1.3 is the current standard — faster handshake (fewer round trips), and it removed support for several older, now-considered-insecure cipher suites entirely; hardening guides increasingly recommend disabling TLS 1.0/1.1 entirely in server configs (nginx/HAProxy — see [[Web Servers & Reverse Proxy]]) since both are deprecated and insecure by modern standards.
- **HSTS (HTTP Strict Transport Security)**: an HTTP response header telling browsers "always use HTTPS for this domain, never fall back to plain HTTP, even if a user types `http://` or clicks an old link" — closes a specific downgrade-attack window that a certificate alone doesn't address.
- **Mutual TLS (mTLS)**: the client *also* presents a certificate, and the server verifies it — used for service-to-service authentication (common in [[Kubernetes Basics|Kubernetes]]/microservice environments via a service mesh) rather than typical browser-to-server traffic, where only the server authenticates to the client.
- **Certificate Transparency (CT) logs**: publicly auditable, append-only logs that every publicly-trusted CA is now required to record every issued certificate into — lets a domain owner monitor for a certificate being fraudulently issued for their domain by a compromised or careless CA, something that was previously undetectable until the fraudulent cert was actually used maliciously.
- **`openssl` as a general-purpose Swiss-army tool**: beyond certificates, the same `openssl` binary handles raw symmetric/asymmetric encryption, hashing, and random data generation — worth knowing it isn't a TLS-only tool, even though that's its most common day-to-day use for a sysadmin.

---

## Self-Check

> [!question]- Why does a self-signed certificate with only a CN fail in `curl` even after you add it to the trust store?
> Clients match the hostname against Subject Alternative Names only. Generate it with `-addext "subjectAltName=DNS:host"`.

> [!question]- Which file does a CA receive when you request a certificate, and what does it never see?
> The CSR (public key plus requested names, signed by your key). It never sees the private key.

> [!question]- How do you make RHEL trust an internal CA?
> Copy the CA certificate to `/etc/pki/ca-trust/source/anchors/` and run `update-ca-trust`.

> [!question]- Which ACME challenge is required for a wildcard certificate?
> DNS-01 (a TXT record under `_acme-challenge`).

> [!question]- How do you check from a script whether a certificate expires within 30 days?
> `openssl x509 -in cert.pem -noout -checkend 2592000`; exit code 1 means it expires within that window.

> [!question]- What can the public key do that the private key protects?
> Anyone can use the public key (inside the certificate) to verify signatures made with the private key and to set up a session only the private key's holder can complete. The private key never leaves the server; whoever has it can impersonate the site.

> [!question]- Describe the chain of trust from a server certificate to the browser.
> The server (leaf) certificate is signed by an intermediate CA, which is signed by a root CA in the client's trust store. The server must send the leaf and the intermediates; the root is already on the client.

> [!question]- `curl` says "unable to get local issuer certificate" for a site that works in a browser. What is the usual cause?
> The server sends only its leaf certificate, not the intermediate. Browsers often fetch or cache the intermediate; `curl` and most tools don't. Configure the full chain file (leaf + intermediates) on the server.

> [!question]- How do you check that a private key and a certificate belong together?
> Compare their public keys: `openssl x509 -in cert.pem -noout -pubkey | sha256sum` and `openssl pkey -in key.pem -pubout | sha256sum` must give the same hash.

> [!question]- Why does `openssl s_client` need `-servername` on a server that hosts several sites?
> It sets SNI, the name the client asks for. Without it, the server returns its default certificate, which may belong to another site.

> [!question]- How do Let's Encrypt certificates stay valid, and how do you confirm renewal works?
> They last 90 days for now (Let's Encrypt has announced 45-day certificates by 2028), and certbot's timer (or cron job) renews them well before expiry, so the renewal must be automatic, never a calendar reminder. `certbot renew --dry-run` tests the whole process; `systemctl list-timers | grep certbot` shows the timer.

> [!question]- Which file permissions should a private key have, and who should own it?
> `0600` (or `0640` with the service's group), owned by root. A world-readable key means every local user can impersonate the service.

---

## Quick Cheat Sheet

| Task | Command |
| :--- | :--- |
| Self-signed cert with SAN | `openssl req -x509 -newkey rsa:4096 -nodes -keyout key.pem -out cert.pem -days 365 -subj "/CN=h" -addext "subjectAltName=DNS:h"` |
| New key + CSR | `openssl req -new -newkey rsa:2048 -nodes -keyout s.key -out s.csr` |
| Inspect a cert | `openssl x509 -in cert.pem -noout -text` |
| Expiry date only | `openssl x509 -in cert.pem -noout -enddate` |
| Live server chain | `openssl s_client -connect host:443 -showcerts` |
| Trust a CA (RHEL) | copy to `/etc/pki/ca-trust/source/anchors/`, `update-ca-trust` |
| Trust a CA (Ubuntu) | copy `.crt` to `/usr/local/share/ca-certificates/`, `update-ca-certificates` |
| Crypto policy (RHEL) | `update-crypto-policies --show` |
| Renewal test | `certbot renew --dry-run` |

---

## Connections
- **Parent Node:** [[18 - Security Hardening]]
- **Related Notes:** [[Web Servers & Reverse Proxy]], [[Sudoers & PAM]], [[Patch Management]], [[Kubernetes Basics]], [[IP Routing]]
