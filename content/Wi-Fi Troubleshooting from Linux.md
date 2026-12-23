---
title: "Wi-Fi Troubleshooting from Linux"
parent: "[[N04 - Wi-Fi for Admins]]"
order: 4
status: sub-node
difficulty: medium
aliases:
  - "Wi-Fi troubleshooting"
  - "nmcli wifi"
  - "iw"
  - "wpa_supplicant log"
  - "connected but no internet"
tags: [networking, wifi, troubleshooting, nmcli, iw, wpa-supplicant]
category: Networking Roadmap
verified: 2026-12-23
---

# Wi-Fi Troubleshooting from Linux

**Parent:** [[N04 - Wi-Fi for Admins]] | **Track:** [[Networking Roadmap]]

> [!info] Sub-Node
> "The Wi-Fi doesn't work" can mean a dozen different failures, and each one leaves a different trace. This note gives you an order to check things in, the Linux tools for each step (plus the Windows equivalents), and four tickets from real offices to solve in the lab: a printer that dropped off, a laptop that is connected but useless, a certificate renewal that locked everyone out, and an access point that vanishes after every restart.

> [!abstract] What you will be able to do after this note
> - Locate a Wi-Fi failure in one of six steps, from radio to IP
> - Use `nmcli`, `iw`, `wpa_cli` and `journalctl` on a Linux client
> - Read wpa_supplicant and hostapd log lines for wrong keys, failed EAP and certificate errors
> - Solve the four lab tickets and write what you found the way a ticket needs it

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **Cisco CCNA (200-301)** | 1.11 wireless principles; 2.9 WLAN client connectivity |
> | **CompTIA Network+ (N10-009)** | 5.1 troubleshooting method; 5.4 wireless performance: interference, signal, roaming; 5.5 tools |
> | **CompTIA Security+ (SY0-701)** | 4.1 wireless; certificate trust |

---

## 1. Six Steps, in Order

> [!model] Mental model: a stack of locked doors
> A device passes six doors in order. Find the first one it fails at, and ignore everything behind it.

| Step | Question | Where to look |
| :--- | :--- | :--- |
| 1. Radio | Does the device hear the SSID, and how strong? | `nmcli dev wifi list`, `./scan.sh` |
| 2. Association | Did it associate with an AP? | client log: `Associated with`; AP log: `associated` |
| 3. Authentication | Did 802.1X or SAE succeed? | `CTRL-EVENT-EAP-SUCCESS` or `-FAILURE`; RADIUS log |
| 4. Keys | Did the 4-way handshake finish? | `Key negotiation completed`, or `4-Way Handshake failed` |
| 5. Address | Did DHCP give an address in the right subnet? | `ip -br addr`; DHCP server log |
| 6. IP | Can it reach the gateway, DNS, the target? | `ping`, `ip route`, firewall counters |

Most "slow Wi-Fi" tickets are step 1 (signal, interference, too many clients) and most "can't connect" tickets are step 3 or 4. "Connected, no internet" is step 5 or 6: Wi-Fi itself worked.

Ask the questions that narrow the scope first: one user or everyone? one place or everywhere? since when, and what changed? Many tickets are solved by the answer to "what changed".

---

## 2. The Tools on a Linux Client

> [!model] Mental model: three layers of instruments
> NetworkManager is the dashboard, wpa_supplicant the engine log, iw the raw sensor readings.

On Fedora and most desktops, **NetworkManager** drives **wpa_supplicant**, which drives the kernel's Wi-Fi stack:

```bash
nmcli radio wifi                         # is Wi-Fi on?
nmcli dev wifi list                      # networks: SSID, BSSID, channel, signal, security
nmcli dev show wlp0s20f3                 # IP, gateway and DNS of the Wi-Fi interface
nmcli -f GENERAL,IP4 con show "Corp"     # the saved profile, including 802.1X settings
iw dev                                   # interface names and their state
iw dev wlp0s20f3 link                    # AP, frequency, signal, bit rate
iw dev wlp0s20f3 station dump            # retries, failed packets, signal average
journalctl -u NetworkManager -u wpa_supplicant --since "-15min"
rfkill list                              # a hardware or software switch blocking the radio
```

Your interface name will differ (`wlp...` on most laptops). In the lab the same information comes from `./link.sh`, `./scan.sh` and the logs in `/var/log/wifi/`, written by wpa_supplicant directly.

On **Windows**: `netsh wlan show interfaces` (signal, channel, BSSID), `netsh wlan show profiles`, and `netsh wlan show wlanreport`, which writes an HTML report of recent connections and failures. The **access point or controller** has the other half of the story: the client's MAC in the event log shows association, EAP and DHCP from its side. In the lab that is `/var/log/wifi/ap.log` and `/var/log/wifi/dhcp.log`.

**Practice:**
- [ ] On your own laptop, run the `nmcli` and `iw` commands and note your channel, signal and bit rate
- [ ] Open `journalctl -u NetworkManager` around your last Wi-Fi connection and find the association and DHCP lines

---

## 3. Log Lines Worth Recognising

> [!model] Mental model: error messages are directions
> Each message names the door that stayed shut.

| Line (wpa_supplicant) | Meaning |
| :--- | :--- |
| `4-Way Handshake failed - pre-shared key may be incorrect`, `reason=WRONG_KEY` | Personal passphrase mismatch |
| `CTRL-EVENT-EAP-FAILURE` | The authentication server refused (wrong password, unknown user, method mismatch) |
| `CTRL-EVENT-EAP-TLS-CERT-ERROR ... unable to get local issuer certificate` | The server's certificate is not from a CA the client trusts |
| `CTRL-EVENT-SSID-TEMP-DISABLED ... duration=10` | The client pauses this network after failures; it retries by itself |
| `CTRL-EVENT-DISCONNECTED ... reason=N` | 802.11 reason code: 3 left, 4 inactivity, 15 handshake timeout, 23 802.1X failed |
| `CTRL-EVENT-STARTED-CHANNEL-SWITCH` | The AP moved channel (DFS or controller) |
| `CTRL-EVENT-REGDOM-CHANGE` | The client took the country code from the AP |

The hostapd side adds `AP-STA-CONNECTED`, `EAP-SUCCESS`, `pairwise key handshake completed`, `DFS-CAC-START` and `DFS-RADAR-DETECTED`.

---

## 4. The Four Tickets

> [!model] Mental model: a doctor's round
> Symptoms first, then tests, then diagnosis, then treatment, then a note in the chart.

```bash
./break.sh 1      # printer offline
./break.sh 2      # connected but nothing works
./break.sh 3      # nobody can join Corp after a certificate renewal
./break.sh 4      # ap2 vanishes after restarts
./break.sh fix    # back to normal, then rejoin with ./join.sh
```

Work each ticket with the six steps before you open the matching card below. For each one, write the ticket note: symptom, cause, evidence (the log lines), fix, and how to stop it happening again. The cards show the evidence the lab produces; the fixes are:

- Ticket 1: put the old passphrase back on the SSID, or change it on every device. The prevention is the real lesson
- Ticket 2: map the SSID back to its own VLAN, then test with the isolation matrix
- Ticket 3: put back a certificate from the trusted CA, or push the new CA to all devices first
- Ticket 4: move ap2 back to a non-DFS channel, or accept the 60-second wait and plan restarts out of hours

**Practice:**
- [ ] Solve all four tickets, writing the evidence and fix for each before reading the cards
- [ ] For ticket 2, find the single changed line by comparing `/var/lab/hostapd-ap2.conf` with `conf/hostapd-ap2.conf` (`diff`)

---

## 5. When the Client Is the Problem

> [!model] Mental model: one bad apple versus a bad tree
> One device failing is usually the device. Many devices failing is usually the network.

- **Driver and firmware**: Wi-Fi bugs are often fixed in kernel or firmware updates (`dnf upgrade`, `fwupdmgr update`); check `journalctl -k | grep -i iwlwifi` (Intel) for firmware errors
- **Power saving** on old drivers causes drops; NetworkManager's `wifi.powersave` setting can rule it out while testing
- **MAC randomisation**: phones and laptops use a random MAC per network. It breaks MAC-based allow lists and DHCP reservations; set the device to use its real MAC on company networks if you rely on them
- **Saved profile out of date**: a profile created before a change (old CA, old passphrase) keeps failing; delete and recreate it, or push a fresh one

---

## 6. What You Will Stumble Upon at Work

- **"Wi-Fi broken"** that is DNS or the internet line; the six steps tell you in two minutes
- **One floor slow at lunchtime**: the canteen's microwave ovens on 2.4 GHz
- **Certificate and password changes** that lock out devices days later, when they next reconnect
- **Captive portals** that never show because the browser opened an HTTPS page first; open any plain HTTP address, or the OS's connectivity check page

---

## Read the Output

Real output from the `lab/wifi/` lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] Ticket 1: `./join.sh printer`
> ```text
> printer: not connected (state SCANNING); last log lines:
> 1798017432.928085: wlan6: CTRL-EVENT-DISCONNECTED bssid=02:00:00:00:00:02 reason=15
> 1798017432.929255: wlan6: WPA: 4-Way Handshake failed - pre-shared key may be incorrect
> 1798017432.929929: wlan6: CTRL-EVENT-SSID-TEMP-DISABLED id=0 ssid="Office-Devices" auth_failures=1 duration=10 reason=WRONG_KEY
> ```
> > [!note]- What it means
> > Steps 1 and 2 passed (it found and associated with ap1's Office-Devices BSSID). Step 4 failed: reason 15 is a 4-way handshake timeout, and wpa_supplicant says it plainly: the passphrase does not match. Someone changed it on the AP (`/var/lab/hostapd-ap1.conf`) and not on the printer. "Nobody touched it" was true of the printer. The prevention: change control for SSID passphrases, and a list of devices that use each one.

> [!output] Ticket 2: `./join.sh alice`
> ```text
> bssid=02:00:00:00:01:00
> freq=5180
> ssid=Corp
> pairwise_cipher=CCMP
> key_mgmt=WPA2-EAP-SHA256
> pmf=2
> EAP state=SUCCESS
> selectedMethod=13 (EAP-TLS)
> bound 10.30.50.119/24 on wlan2, gateway 10.30.50.1, lease 3600 s
> ```
> > [!note]- What it means
> > Steps 1 to 4 all passed: Corp, EAP-TLS success, keys done. Step 5 shows the fault: the address is 10.30.50.119, from the guest subnet, so the gateway's firewall blocks her from the file server and the printer, exactly as it should for a guest. Corp on ap2 was bridged to the guest VLAN (`bridge=br50` in the first section of `/var/lab/hostapd-ap2.conf`). Users on ap1 would be fine, which makes this kind of fault look random until you check the AP.

> [!output] Ticket 3: alice's log, and the new server certificate
> ```text
> 1798017477.931004: TLS: Certificate verification failed, error 20 (unable to get local issuer certificate) depth 0 for '/O=Lab Example/CN=radius.lab.example'
> 1798017477.932001: wlan2: CTRL-EVENT-EAP-TLS-CERT-ERROR reason=1 depth=0 subject='/O=Lab Example/CN=radius.lab.example' err='unable to get local issuer certificate'
> 1798017477.945317: wlan2: CTRL-EVENT-EAP-FAILURE EAP authentication failed
> subject=O = Lab Example, CN = radius.lab.example
> issuer=O = Somebody Else, CN = Other CA
> ```
> > [!note]- What it means
> > The server's name is right (radius.lab.example), but its issuer is "Other CA", and alice trusts only "Lab Wi-Fi CA". So she correctly refuses to continue, and EAP fails. This is the client protecting itself as designed: a fake network could present exactly such a certificate. Guests are fine because SAE does not use certificates. Fix: a server certificate from the trusted CA, or roll out the new CA to every device before switching.

> [!output] Ticket 4: ap2's log after `./break.sh 4`
> ```text
> wlan1: interface state COUNTRY_UPDATE->DFS
> wlan1: DFS-CAC-START freq=5260 chan=52 sec_chan=0, width=0, seg0=0, seg1=0, cac_time=60s
> wlan1: DFS-CAC-COMPLETED success=1 freq=5260 ht_enabled=1 chan_offset=0 chan_width=1 cf1=5260 cf2=0
> wlan1: interface state DFS->ENABLED
> wlan1: AP-ENABLED
> ```
> > [!note]- What it means
> > The "quieter channel" is 52, a DFS channel: after every start, ap2 must listen for radar for 60 seconds (channel availability check) before it may transmit, and its SSIDs are invisible meanwhile. Channels that need DFS are often quieter precisely because many devices avoid them. Facilities' choice is legal but has a cost; either move back to 36 to 48, or keep 52 and accept the wait plus possible radar moves (`./radar.sh`).

---

## Self-Check Questions

> [!question]- 1. In which order do you check a Wi-Fi failure?
> Radio, association, authentication, keys, address, IP.

> [!question]- 2. "Connected but no internet": which steps are suspect?
> Address (DHCP, VLAN) and IP (routing, DNS, firewall); Wi-Fi itself worked.

> [!question]- 3. Which log line points to a wrong WPA2 passphrase?
> `4-Way Handshake failed - pre-shared key may be incorrect`, reason WRONG_KEY.

> [!question]- 4. What does `CTRL-EVENT-EAP-TLS-CERT-ERROR` mean?
> The client does not trust the authentication server's certificate.

> [!question]- 5. Which command lists nearby networks with NetworkManager?
> `nmcli dev wifi list`.

> [!question]- 6. Which command shows the current AP, signal and bit rate?
> `iw dev IFACE link`.

> [!question]- 7. What does `netsh wlan show wlanreport` do?
> Writes a Windows HTML report of recent Wi-Fi connections and failures.

> [!question]- 8. Why can MAC randomisation break things?
> MAC allow lists and DHCP reservations no longer match the device.

> [!question]- 9. Why does an AP on channel 52 vanish after a restart?
> DFS: it must check for radar for 60 seconds before transmitting.

> [!question]- 10. What goes into a good ticket note?
> Symptom, cause, evidence, fix and prevention.

---

## Quick Cheat Sheet

| Goal | Linux | Windows | Lab |
| :--- | :--- | :--- | :--- |
| Networks nearby | `nmcli dev wifi list` | `netsh wlan show networks mode=bssid` | `./scan.sh DEVICE` |
| Current link | `iw dev IFACE link` | `netsh wlan show interfaces` | `./link.sh DEVICE` |
| Address | `ip -br addr`, `nmcli dev show IFACE` | `ipconfig /all` | `./n.sh DEVICE ip -br addr` |
| Client log | `journalctl -u NetworkManager -u wpa_supplicant` | `netsh wlan show wlanreport` | `/var/log/wifi/DEVICE.log` |
| AP side | Controller event log | | `/var/log/wifi/ap.log`, `dhcp.log` |
| Radio blocked | `rfkill list` | Airplane mode | |

---

## Connections

- **Parent:** [[N04 - Wi-Fi for Admins]]
- **Previous:** [[WPA2, WPA3 & 802.1X on Wi-Fi]]
- **Related:** [[Network Troubleshooting]], [[DHCP]], [[TLS Certificates]], [[Radio Basics - Bands, Channels & Signal]]
