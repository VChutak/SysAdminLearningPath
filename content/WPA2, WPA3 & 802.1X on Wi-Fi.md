---
title: "WPA2, WPA3 & 802.1X on Wi-Fi"
parent: "[[N04 - Wi-Fi for Admins]]"
order: 3
status: sub-node
difficulty: hard
aliases:
  - "WPA3"
  - "SAE"
  - "WPA2-Enterprise"
  - "EAP-TLS Wi-Fi"
  - "PMF"
  - "802.11w"
  - "4-way handshake"
tags: [networking, wifi, security, wpa3, 802.1x, eap, pki]
category: Networking Roadmap
verified: 2026-12-23
---

# WPA2, WPA3 & 802.1X on Wi-Fi

**Parent:** [[N04 - Wi-Fi for Admins]] | **Track:** [[Networking Roadmap]]

> [!info] Sub-Node
> Radio waves cross walls, so Wi-Fi security is about two questions: who may join, and can anyone in the car park read or fake the traffic. This note covers WPA2 and WPA3 in their Personal and Enterprise forms, protected management frames, the 4-way handshake, and 802.1X with EAP-TLS and PEAP, including the setting that decides whether laptops hand their credentials to any network with the right name. You will watch each kind of login frame by frame on the lab's air.

> [!abstract] What you will be able to do after this note
> - Choose WPA3-Personal, WPA3-Enterprise or WPA2 for each kind of device
> - Explain SAE, the 4-way handshake and protected management frames
> - Read a frame capture of a Personal and an Enterprise login
> - Configure clients to validate the authentication server's certificate, and explain why it matters
> - Plan EAP-TLS with certificates for company devices

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **Cisco CCNA (200-301)** | 5.9 WPA, WPA2 and WPA3; 5.10 configure a WLAN with WPA2 PSK |
> | **CompTIA Network+ (N10-009)** | 4.1 wireless security: WPA2, WPA3, 802.1X, EAP |
> | **CompTIA Security+ (SY0-701)** | 4.1 wireless security settings: WPA3, RADIUS, EAP |

---

## 1. The Generations: WEP to WPA3

> [!model] Mental model: locks on the same door, getting better
> Every generation replaced a lock that had been picked. Old locks stay on old doors far longer than they should.

| Name | Status | Notes |
| :--- | :--- | :--- |
| Open | No encryption | Public hotspots; "Enhanced Open" (OWE) adds encryption without a password |
| WEP | Broken for 20 years | Must not exist anywhere |
| WPA (TKIP) | Broken, deprecated | Old devices; disable TKIP everywhere |
| **WPA2** (CCMP/AES) | Still common | Personal (PSK) or Enterprise (802.1X) |
| **WPA3** | Current | Personal uses SAE, Enterprise requires PMF; mandatory on 6 GHz |

Two security levels exist in each generation:

- **Personal**: everyone knows one passphrase. Simple, but nobody can be locked out alone: when someone leaves, everyone gets a new passphrase
- **Enterprise**: each user or device logs in with its own credentials through 802.1X and RADIUS ([[802.1X, RADIUS & Network Access Control]]); revoke one account and only that one loses access

**Practice:**
- [ ] Run `./scan.sh alice` and match each SSID's security column to a row of the table

---

## 2. Personal: PSK, SAE and the 4-Way Handshake

> [!model] Mental model: proving you know the password without saying it
> Two people prove they know the same secret by solving a puzzle together, without ever saying the secret out loud.

With **WPA2-Personal**, the passphrase and SSID produce the pairwise master key (PMK). After association, the AP and the client run the **4-way handshake** (four EAPOL-Key frames): both prove they hold the PMK and derive fresh session keys (PTK for unicast, GTK for broadcast). The passphrase never crosses the air.

The weakness: anyone who records one handshake can **guess passphrases offline**, as fast as their hardware allows, without touching the network again. A short or common passphrase falls quickly. WPA2-Personal therefore needs a long random passphrase (20+ characters) and a change when staff leave.

**WPA3-Personal** replaces the PSK step with **SAE** (Simultaneous Authentication of Equals, "Dragonfly"): two Authentication frames each way (commit and confirm) before association. A recording of an SAE exchange does not allow offline guessing; every guess needs a live attempt against the AP. SAE also gives forward secrecy: a passphrase leaked later does not decrypt recordings of earlier sessions.

Compare the two in the lab with `./capture.sh`:

```bash
./capture.sh 10 ./join.sh printer    # WPA2-Personal: open auth, association, 4 EAPOL-Key frames
./capture.sh 10 ./join.sh guest1     # WPA3-Personal: SAE commit and confirm first
```

**Transition mode** (WPA2 and WPA3 on one SSID) lets old devices join, but also lets a downgraded client use WPA2. Prefer a separate WPA2 SSID for the old devices, as the lab does with Office-Devices for the printer.

**Practice:**
- [ ] Capture both logins and find where SAE differs from PSK
- [ ] Explain why a long passphrase matters more on WPA2 than on WPA3

---

## 3. Protected Management Frames (802.11w)

> [!model] Mental model: signed letters from the landlord
> Anyone can slip a fake "you are evicted" note under the door, unless the real landlord's notes carry a signature.

Management frames (deauthentication, disassociation, some action frames) used to be unprotected: anyone in range could send a fake "deauthenticate" with the AP's address and knock clients off. **PMF** (802.11w) signs and encrypts these frames once a client is connected. WPA3 requires PMF; WPA2 can make it optional or required.

In the lab captures, deauthentication and action frames appear as "protected by PMF" (`IV:` in the raw tcpdump line): they are encrypted. `./scan.sh` shows `required` for Corp and Guest and `optional` for Office-Devices, where the printer might not support it. PMF does not stop radio jamming, but it removes the cheap disruption.

**Practice:**
- [ ] Find the protected deauthentication frame at the start of each lab capture, and explain where it came from (the previous connection being closed)

---

## 4. Enterprise: 802.1X, EAP-TLS and PEAP

> [!model] Mental model: a badge reader at the door
> The AP is the door, the authentication server is the security office. The door only passes messages until the office says yes.

WPA2/WPA3-Enterprise is 802.1X on a radio port: the AP is the authenticator, the RADIUS server checks credentials, and EAP messages travel inside EAPOL frames over the air and inside RADIUS over the wire. When the server accepts, it sends key material to the AP, and the 4-way handshake follows. In the lab, hostapd's built-in EAP server plays the RADIUS server.

| Method | Client proves itself with | Notes |
| :--- | :--- | :--- |
| **EAP-TLS** | A certificate and private key on the device | Strongest; nothing to phish; needs a PKI and device enrolment (Intune, Jamf, GPO auto-enrolment, SCEP) |
| **PEAP-MSCHAPv2** | User name and password inside a TLS tunnel | Common with Active Directory; only as safe as the server-certificate check below |
| **EAP-TTLS** | Password (often PAP) inside a TLS tunnel | Common with non-Windows clients |

**WPA3-Enterprise** is WPA2-Enterprise with PMF required and SHA-256 key derivation; `wpa_cli` shows it as `WPA2-EAP-SHA256` with `pmf=2`. A **192-bit mode** (Suite B) exists for government networks.

`./capture.sh 12 ./join.sh alice` shows the extra frames: after association, about ten EAP packets (identity, the TLS handshake with certificates in both directions, success), then the same 4-way handshake as Personal.

**Practice:**
- [ ] Capture alice's login and count the EAP packets before the first EAPOL-Key frame
- [ ] Compare `./join.sh alice` and `./join.sh bob`: which EAP method does each use, and what does each need on the device?

---

## 5. Validating the Server: the Setting That Matters Most

> [!model] Mental model: checking the bank's ID before you type your PIN
> Anyone can put up a sign that says "Bank". Your card should only work in machines that prove they are the real bank.

With PEAP or TTLS, the device sends a password-derived response to whatever server answers. A fake AP with the same SSID (an "evil twin") can collect those responses for offline guessing, unless the device refuses servers it does not trust. Two client settings stop this, and both are in the lab's client configs:

```text
ca_cert="/var/lab/certs/ca.pem"          # trust only the company CA
domain_match="radius.lab.example"        # and only a server with this name
```

On Windows, macOS, iOS and Android the same settings are "validate server certificate", the trusted root CA, and the server name; push them with MDM or Group Policy instead of letting users click "trust" on first connect. Android no longer allows "do not validate" for new networks, for this reason.

The same check protects EAP-TLS: in ticket 3 of [[Wi-Fi Troubleshooting from Linux]] the server's certificate is replaced by one from another CA, and every laptop correctly refuses to connect. When you renew the RADIUS server's certificate, keep the same issuing CA, or push the new CA to all devices first.

**Practice:**
- [ ] Read `conf/client-bob.conf` and explain what happens if the `ca_cert` and `domain_match` lines are removed
- [ ] List what an EAP-TLS rollout needs: CA, server certificate, device certificates, enrolment, renewal, revocation

---

## 6. What You Will Stumble Upon at Work

- **WPA2-Personal office networks** with a passphrase unchanged for years and known by former staff; moving to WPA3 or 802.1X is a common project
- **Devices that cannot do WPA3** (printers, scanners, old phones): give them their own WPA2 SSID and VLAN with tight firewall rules
- **"Connect anyway" prompts** for an unknown certificate, which users learn to click; push profiles with validation instead
- **The RADIUS certificate expiring** on a Monday morning: put its expiry in your monitoring ([[TLS Certificates]])

---

## Read the Output

Real output from the `lab/wifi/` lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] `./capture.sh 10 ./join.sh printer`
> ```text
> 09:14:18.277 2412 MHz  printer             -> ap1/Office-Devices  Authentication (open, before WPA)
> 09:14:18.282 2412 MHz  ap1/Office-Devices  -> printer             Authentication (open, before WPA)
> 09:14:18.290 2412 MHz  printer             -> ap1/Office-Devices  Assoc Request (Office-Devices)
> 09:14:18.294 2412 MHz  ap1/Office-Devices  -> printer             Assoc Response AID(1) : PRIVACY : Successful
> 09:14:18.302 2412 MHz  ap1/Office-Devices  -> printer             EAPOL-Key (4-way handshake)
> 09:14:18.317 2412 MHz  printer             -> ap1/Office-Devices  EAPOL-Key (4-way handshake)
> 09:14:18.321 2412 MHz  ap1/Office-Devices  -> printer             EAPOL-Key (4-way handshake)
> 09:14:18.327 2412 MHz  printer             -> ap1/Office-Devices  EAPOL-Key (4-way handshake)
> ```
> > [!note]- What it means
> > A WPA2-Personal login in 50 ms: an "open" authentication that checks nothing (a leftover of the original 802.11), association, then the 4-way handshake in which both sides prove they know the passphrase and derive session keys. Those four frames are what an outsider could record and use to guess the passphrase offline, which is why WPA2-Personal needs a long random passphrase.

> [!output] `./capture.sh 10 ./join.sh guest1`
> ```text
> 09:14:38.657 5180 MHz  guest1              -> ap2/Guest           Authentication SAE commit
> 09:14:38.723 5180 MHz  ap2/Guest           -> guest1              Authentication SAE commit
> 09:14:38.740 5180 MHz  guest1              -> ap2/Guest           Authentication SAE confirm
> 09:14:38.745 5180 MHz  ap2/Guest           -> guest1              Authentication SAE confirm
> 09:14:38.764 5180 MHz  guest1              -> ap2/Guest           Assoc Request (Guest)
> 09:14:38.778 5180 MHz  ap2/Guest           -> guest1              Assoc Response AID(1) : PRIVACY : Successful
> 09:14:38.799 5180 MHz  ap2/Guest           -> guest1              EAPOL-Key (4-way handshake)
> ```
> > [!note]- What it means
> > WPA3-Personal: before association, both sides exchange SAE commit and confirm frames. That is where the passphrase is checked, in a way that gives a recording nothing to guess against offline, and where a fresh key is agreed (forward secrecy). The 4-way handshake still follows, but now starts from a key that an eavesdropper never learned.

> [!output] `./capture.sh 12 ./join.sh alice` (from the association)
> ```text
> 09:14:58.877 5180 MHz  ap2/Corp            -> alice               Assoc Response AID(1) : PRIVACY : Successful
> 09:14:58.885 5180 MHz  ap2/Corp            -> alice               EAP: EAP packet (0) v2, len 5
> 09:14:58.895 5180 MHz  alice               -> ap2/Corp            EAP: EAP packet (0) v1, len 29
> 09:14:58.904 5180 MHz  ap2/Corp            -> alice               EAP: EAP packet (0) v2, len 6
> 09:14:59.076 5180 MHz  alice               -> ap2/Corp            EAP: EAP packet (0) v1, len 190
> 09:14:59.147 5180 MHz  ap2/Corp            -> alice               EAP: EAP packet (0) v2, len 1247
> 09:14:59.235 5180 MHz  alice               -> ap2/Corp            EAP: EAP packet (0) v1, len 1097
> 09:14:59.301 5180 MHz  ap2/Corp            -> alice               EAP: EAP packet (0) v2, len 57
> 09:14:59.310 5180 MHz  alice               -> ap2/Corp            EAP: EAP packet (0) v1, len 6
> 09:14:59.316 5180 MHz  ap2/Corp            -> alice               EAP: EAP packet (0) v2, len 4
> 09:14:59.319 5180 MHz  ap2/Corp            -> alice               EAPOL-Key (4-way handshake)
> ```
> > [!note]- What it means
> > An EAP-TLS login. After association, the AP asks for an identity (len 5), alice answers with "alice-laptop.lab.example" (len 29), the server picks EAP-TLS (len 6) and the TLS handshake follows. The two big packets carry certificates: the server's (1247 bytes) and alice's own (1097 bytes), so each side proves who it is. The 4-byte packet is EAP-Success, and only then does the 4-way handshake start, with keys derived from the TLS session.

> [!output] `./join.sh alice`
> ```text
> bssid=02:00:00:00:01:00
> freq=5180
> ssid=Corp
> pairwise_cipher=CCMP
> key_mgmt=WPA2-EAP-SHA256
> pmf=2
> EAP state=SUCCESS
> selectedMethod=13 (EAP-TLS)
> bound 10.30.10.119/24 on wlan2, gateway 10.30.10.1, lease 3600 s
> ```
> > [!note]- What it means
> > alice is on Corp through ap2 at 5180 MHz, encrypted with CCMP (AES). `WPA2-EAP-SHA256` with `pmf=2` (PMF required) is how wpa_supplicant shows WPA3-Enterprise: 802.1X with SHA-256 key derivation and protected management frames. EAP method 13 is EAP-TLS. Only after all that did DHCP give an address in the staff VLAN, 10.30.10.0/24.

---

## Self-Check Questions

> [!question]- 1. What is the main weakness of WPA2-Personal?
> A recorded 4-way handshake allows offline passphrase guessing.

> [!question]- 2. What does SAE change?
> The passphrase check is a live exchange; recordings allow no offline guessing, and sessions get forward secrecy.

> [!question]- 3. What does PMF protect?
> Management frames such as deauthentication, so they cannot be forged once a client is connected.

> [!question]- 4. Why give old devices a separate WPA2 SSID instead of transition mode?
> Transition mode lets clients be downgraded to WPA2 on the main SSID.

> [!question]- 5. How does WPA3-Enterprise appear in wpa_cli?
> `key_mgmt=WPA2-EAP-SHA256` with `pmf=2`.

> [!question]- 6. What does the 4-way handshake do?
> Both sides prove they hold the PMK and derive the session keys (PTK and GTK).

> [!question]- 7. What does EAP-TLS need that PEAP does not?
> A certificate and private key on every device, so a PKI and enrolment.

> [!question]- 8. Why must clients validate the server certificate?
> Otherwise a fake AP with the same SSID can collect their credentials.

> [!question]- 9. Which two client settings implement that validation?
> The trusted CA and the expected server name.

> [!question]- 10. Which Wi-Fi band requires WPA3?
> 6 GHz.

---

## Quick Cheat Sheet

| Goal | Setting | Lab |
| :--- | :--- | :--- |
| WPA3-Personal | `wpa_key_mgmt=SAE`, `ieee80211w=2` | Guest SSID |
| WPA2-Personal for old devices | `wpa_key_mgmt=WPA-PSK`, `rsn_pairwise=CCMP`, PMF optional | Office-Devices SSID |
| WPA3-Enterprise | `wpa_key_mgmt=WPA-EAP-SHA256`, `ieee80211w=2`, RADIUS | Corp SSID |
| Validate the server | `ca_cert=`, `domain_match=` (client) | `conf/client-alice.conf` |
| Watch a login | Monitor-mode capture | `./capture.sh 10 ./join.sh DEVICE` |
| Connection security | `wpa_cli status`, `nmcli -f all dev wifi` | `./link.sh DEVICE` |

---

## Connections

- **Parent:** [[N04 - Wi-Fi for Admins]]
- **Previous:** [[SSIDs, VLANs & Roaming]]
- **Next:** [[Wi-Fi Troubleshooting from Linux]]
- **Related:** [[802.1X, RADIUS & Network Access Control]], [[TLS Certificates]], [[Central Login - LDAP, SSSD & Active Directory]]
