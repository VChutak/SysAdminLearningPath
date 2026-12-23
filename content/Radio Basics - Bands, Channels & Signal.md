---
title: "Radio Basics - Bands, Channels & Signal"
parent: "[[N04 - Wi-Fi for Admins]]"
order: 1
status: sub-node
difficulty: medium
aliases:
  - "Wi-Fi bands"
  - "Wi-Fi channels"
  - "DFS"
  - "RSSI"
  - "Wi-Fi 6E"
  - "Wi-Fi 7"
tags: [networking, wifi, 802.11, radio, dfs]
category: Networking Roadmap
verified: 2026-12-23
---

# Radio Basics - Bands, Channels & Signal

**Parent:** [[N04 - Wi-Fi for Admins]] | **Track:** [[Networking Roadmap]]

> [!info] Sub-Node
> Most Wi-Fi tickets are radio problems: the wrong band, crowded channels, weak signal, or an access point that left its channel because of radar. This note gives you the radio vocabulary: bands and channels, channel width, signal and noise, regulatory domains and DFS. You will read a scan the way a wireless engineer does, and watch an access point wait for, and then flee from, a simulated weather radar.

> [!abstract] What you will be able to do after this note
> - Explain the 2.4, 5 and 6 GHz bands, and which channels do not overlap
> - Choose a channel width, and explain why wider is not always faster
> - Read signal strength in dBm and know what "good" and "too weak" look like
> - Read a regulatory domain and explain DFS channels and their delays
> - Name the Wi-Fi generations (4 to 7) and what each changed

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **Cisco CCNA (200-301)** | 1.11 wireless principles: channels, SSID, RF |
> | **CompTIA Network+ (N10-009)** | 2.3 wireless: bands, channels, width, standards |
> | **CompTIA Security+ (SY0-701)** | Background for 4.1 wireless security |

---

## 1. Frequencies, Bands and Channels

> [!model] Mental model: lanes on three motorways
> Each band is a motorway, each channel a lane. Cars (devices) in the same lane take turns; lanes that overlap make everyone brake.

Wi-Fi uses three bands. Each band is split into numbered channels, and an access point (AP) uses one channel at a time on each radio:

| Band | Channels | Strengths | Weaknesses |
| :--- | :--- | :--- | :--- |
| **2.4 GHz** | 1 to 13 in Europe, 1 to 11 in the US; only **1, 6, 11** do not overlap | Long range, passes walls, every device supports it | Only three usable channels, crowded, shared with Bluetooth and microwaves |
| **5 GHz** | 36 to 165 (country dependent), 20 MHz apart, none overlap | Many channels, fast | Shorter range; many channels need DFS (section 3) |
| **6 GHz** | 1 to 233 (Wi-Fi 6E and 7 only) | Clean spectrum, wide channels, WPA3 required | Shortest range; older devices cannot see it |

The rule for planning: neighbouring APs on **different, non-overlapping channels**, and the same channel only for APs that cannot hear each other. Two APs on the same channel that hear each other share the airtime (co-channel contention); two on overlapping channels interfere, which is worse.

`./scan.sh alice` lists what one device hears. The lab office has ap1 on 2.4 GHz channel 1 and ap2 on 5 GHz channel 36; both broadcast the Corp and Guest SSIDs, and each SSID on each AP has its own **BSSID** (a MAC address). alice picked the 5 GHz one, as most dual-band devices do when the signal is good.

**Practice:**
- [ ] Run `./scan.sh alice` and identify each AP, band and channel
- [ ] On your own laptop, run `nmcli dev wifi list` and count how many networks share your channel

---

## 2. Channel Width, Signal and Noise

> [!model] Mental model: shouting in a crowded room
> What matters is not how loud the other person is, but how much louder than the room. And a wider mouth (channel) catches more noise.

**Channel width** joins neighbouring 20 MHz channels into 40, 80, 160 or (6 GHz, Wi-Fi 7) 320 MHz. Twice the width roughly doubles the peak speed, but also uses twice the spectrum, picks up more interference and leaves fewer separate channels. Offices with many APs usually run **20 MHz on 2.4 GHz** and **20 or 40 MHz on 5 GHz**; 80 MHz and wider fits homes and small offices with few neighbours.

**Signal** is measured in dBm (decibels relative to a milliwatt), always negative for Wi-Fi; closer to zero is stronger. Every 3 dB is half or double the power, every 10 dB a factor of ten.

| Signal | Meaning |
| :--- | :--- |
| -30 to -50 dBm | Excellent, next to the AP |
| -50 to -67 dBm | Good; -67 is the usual design target for voice and video |
| -67 to -75 dBm | Usable for browsing; slower, more retries |
| below -80 dBm | Unreliable; disconnects and very low rates |

What decides the speed is the **signal-to-noise ratio** (SNR): signal minus the noise floor. -65 dBm signal over a -95 dBm noise floor is 30 dB, a good link; the same signal next to a busy microwave oven may be 10 dB, a bad one. The device picks a modulation (MCS) the SNR supports; `iw dev wlan0 link` shows it as the bit rate, for example `VHT-MCS 1 VHT-NSS 4`.

In the lab, `./power.sh ap2 0` turns ap2's transmit power down and bob's signal drops from -27 to -50 dBm. The simulator computes signal as transmit power minus 50 dB; real buildings add distance, walls (a concrete wall costs 10 to 20 dB), people and furniture, which is why a **site survey** (walking the building with a survey tool and a floor plan) beats any calculation.

**Practice:**
- [ ] Run `./link.sh bob`, then `./power.sh ap2 0`, wait a few seconds and run it again; reset with `./power.sh ap2 auto`
- [ ] On your laptop, `iw dev` shows your Wi-Fi interface; run `iw dev IFACE link` and classify your signal with the table above

---

## 3. Regulatory Domains and DFS

> [!model] Mental model: radio traffic law
> Each country decides which lanes exist, how fast you may drive, and which ones you must leave when an emergency vehicle (radar) comes.

The **regulatory domain** (country code) decides which channels exist and the maximum power on each. A device set to the wrong country may use illegal channels or miss legal ones. APs advertise their country in beacons, and clients adjust (you can see `CTRL-EVENT-REGDOM-CHANGE ... alpha2=DE` in a lab client log).

`./reg.sh` shows Germany's rules (DE) and `./reg.sh US` the US rules (set it back with `./reg.sh DE`). Many 5 GHz channels (52 to 144) are shared with weather and military radar and require **DFS** (Dynamic Frequency Selection):

- Before using a DFS channel, the AP must listen for radar for at least 60 seconds (**CAC**, Channel Availability Check), 10 minutes on some channels. Its networks are invisible during that time
- If it detects radar, it must leave the channel immediately and avoid it for 30 minutes, announcing the move (CSA, channel switch announcement); clients that do not follow disconnect
- Some clients do not support DFS channels at all, and simply never see that AP

DFS channels are still valuable: they are often the empty ones. Use them knowingly, with the non-DFS channels (36 to 48, 149 to 165) for areas that must never blink. `radar.sh` makes ap2 detect a simulated radar; the card below shows what follows.

**Practice:**
- [ ] Compare `./reg.sh` and `./reg.sh US`: which channels change, and what is the 2.4 GHz power limit in each?
- [ ] After `./break.sh 4` in [[Wi-Fi Troubleshooting from Linux]], run `./radar.sh` and follow bob's log

---

## 4. Wi-Fi Generations

> [!model] Mental model: car models, same roads
> Every generation drives on the same bands, more efficiently. The slowest car in the lane still sets part of the pace.

| Name | Standard | Bands | What it added |
| :--- | :--- | :--- | :--- |
| Wi-Fi 4 | 802.11n (2009) | 2.4, 5 | MIMO (several antennas, streams), 40 MHz |
| Wi-Fi 5 | 802.11ac (2013) | 5 | 80/160 MHz, MU-MIMO downlink |
| Wi-Fi 6 | 802.11ax (2019) | 2.4, 5 | OFDMA (many clients per transmission), better in crowds, target wake time for battery |
| Wi-Fi 6E | 802.11ax | adds 6 GHz | A new, clean band; WPA3 mandatory there |
| Wi-Fi 7 | 802.11be (2024) | 2.4, 5, 6 | 320 MHz, MLO (one connection over several bands at once), 4096-QAM |

In logs, `HT` means Wi-Fi 4, `VHT` Wi-Fi 5, `HE` Wi-Fi 6 and `EHT` Wi-Fi 7. Old devices on a network slow everyone a little, since they use more airtime for the same data; a "legacy" SSID for them, or retiring them, helps.

**Practice:**
- [ ] Find which generation your own laptop's Wi-Fi supports (`iw list | grep -E "HT|VHT|HE|EHT" | head`)

---

## 5. Planning Coverage

> [!model] Mental model: overlapping umbrellas
> Enough umbrellas that nobody gets wet, not so many that they push each other aside.

- Design for **capacity**, not only coverage: a meeting room with 30 laptops needs its own AP even if the signal from the corridor reaches it
- Aim for -67 dBm or better everywhere voice and video matter, with 15 to 20% overlap between neighbouring cells so devices can roam
- Turn **2.4 GHz off on some APs** in dense areas: with only three channels, too many 2.4 GHz radios interfere with each other
- Lower transmit power instead of raising it: a loud AP pulls distant clients that then use slow rates; balanced power helps clients roam
- Verify with a survey after installation, and again after the furniture arrives

Try the rules on a model office before you plan the lab's channels. Drag the access points, switch bands, change channels, width and power, and watch both the signal map and the channel conflicts. Each AP has a standard (Wi-Fi 5, 6, 6E or 7) and so does the client: click a spot to see the speed the slower of the two reaches there, why 4096-QAM only helps next to the AP, and what MLO adds. The numbers come from a simple path-loss formula, not your building, so treat them as a first sketch that a survey corrects.

```explore wifiplan
```

---

## 6. What You Will Stumble Upon at Work

- **"Wi-Fi is slow in the meeting room"**: often too many clients on one AP, or 2.4 GHz devices, not signal
- **Neighbours' networks** on your channels in shared buildings; you cannot remove them, only plan around them
- **APs that change channel** by themselves (automatic channel selection, or DFS); check the controller's event log before chasing the clients
- **Devices bought abroad** that do not support some channels in your country

---

## Read the Output

Real output from the `lab/wifi/` lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] `./scan.sh alice`
> ```text
>   BSSID              FREQ      CH   SIGNAL     SECURITY                PMF       SSID
>   02:00:00:00:00:00  2412 MHz  1      -30 dBm  IEEE 802.1X/SHA-256     required  Corp
>   02:00:00:00:00:01  2412 MHz  1      -30 dBm  SAE                     required  Guest
>   02:00:00:00:00:02  2412 MHz  1      -30 dBm  PSK                     optional  Office-Devices
> * 02:00:00:00:01:00  5180 MHz  36     -27 dBm  IEEE 802.1X/SHA-256     required  Corp
>   02:00:00:00:01:01  5180 MHz  36     -27 dBm  SAE                     required  Guest
> ```
> > [!note]- What it means
> > Five BSSIDs from two APs: ap1 on 2.4 GHz channel 1 with three SSIDs, ap2 on 5 GHz channel 36 with two. One radio can broadcast several SSIDs, each with its own BSSID. alice is on Corp via ap2 (the `*`): same SSID, stronger signal, faster band. The security column already tells you a lot: 802.1X for Corp (enterprise logins), SAE for Guest (WPA3-Personal), PSK for Office-Devices (WPA2-Personal, where protected management frames are only optional).

> [!output] `./reg.sh` (first lines)
> ```text
> country DE: DFS-ETSI
> 	(2400 - 2483 @ 40), (N/A, 20), (N/A)
> 	(5150 - 5250 @ 80), (N/A, 23), (N/A), NO-OUTDOOR, AUTO-BW
> 	(5250 - 5350 @ 80), (N/A, 20), (0 ms), NO-OUTDOOR, DFS, AUTO-BW
> 	(5470 - 5725 @ 160), (N/A, 26), (0 ms), DFS
> 	(5725 - 5875 @ 80), (N/A, 13), (N/A)
> 	(5945 - 6425 @ 320), (N/A, 23), (N/A), NO-OUTDOOR
> ```
> > [!note]- What it means
> > Germany's rules: each line is a frequency range, the widest channel allowed in it, and the maximum power in dBm. 5150 to 5250 MHz (channels 36 to 48) allows 23 dBm indoors without DFS; 5250 to 5350 and 5470 to 5725 require DFS, so an AP there waits for the radar check first. 5725 to 5875 allows only 13 dBm, and 6 GHz is indoor-only up to 6425 MHz in Europe, while the US rules (`./reg.sh US`) open 6 GHz up to 7125 MHz.

> [!output] `./link.sh bob` after `./power.sh ap2 0` (first lines)
> ```text
> Connected to 02:00:00:00:01:00 (on wlan3)
> 	SSID: Corp
> 	freq: 5180.0
> 	signal: -50 dBm
> 	rx bitrate: 52.0 MBit/s VHT-MCS 1 VHT-NSS 4
> 	tx bitrate: 52.0 MBit/s VHT-MCS 1 VHT-NSS 4
> ```
> > [!note]- What it means
> > bob is on ap2's Corp BSSID at 5180 MHz (channel 36). The signal fell from -27 dBm to -50 dBm after ap2's transmit power went from 23 to 0 dBm: still a good signal. The bit rate line names the generation and modulation: `VHT` is Wi-Fi 5, MCS 1 a robust modulation, NSS 4 four spatial streams. On a real network, a falling MCS at the same signal points to noise or interference.

> [!output] `./radar.sh` after ap2 moved to channel 52
> ```text
> wlan1: DFS-RADAR-DETECTED freq=5260 ht_enabled=1 chan_offset=0 chan_width=1 cf1=5260 cf2=0
> wlan1: DFS-NEW-CHANNEL freq=5240 chan=48 sec_chan=0
> wlan1: CTRL-EVENT-STARTED-CHANNEL-SWITCH freq=5240 ht_enabled=1 ch_offset=0 ch_width=20 MHz cf1=5240 cf2=0 dfs=0
> wlan1-guest: CTRL-EVENT-STARTED-CHANNEL-SWITCH freq=5240 ht_enabled=1 ch_offset=0 ch_width=20 MHz cf1=5240 cf2=0 dfs=0
> 	channel 48 (5240 MHz), width: 20 MHz, center1: 5240 MHz
> ```
> > [!note]- What it means
> > ap2 was on DFS channel 52 (5260 MHz) and detected radar. The law requires it to leave at once: it picked channel 48 (non-DFS, so no new 60-second wait) and announced the switch on both of its SSIDs. bob's log shows what users feel: the switch started, bob lost the connection, tried ap1, and was back on ap2 on the new channel about six seconds later, after a full new login.

---

## Self-Check Questions

> [!question]- 1. Which 2.4 GHz channels do not overlap?
> 1, 6 and 11.

> [!question]- 2. Why might 80 MHz channels be a bad idea in a large office?
> Fewer separate channels, more overlap between neighbouring APs, more interference.

> [!question]- 3. Is -72 dBm better or worse than -60 dBm?
> Worse: 12 dB weaker, about a sixteenth of the power.

> [!question]- 4. What is SNR and why does it matter more than signal alone?
> Signal minus noise floor; it decides which modulation and speed the link can use.

> [!question]- 5. What does a regulatory domain define?
> Which channels may be used, with which width and maximum power, and where DFS applies.

> [!question]- 6. Why is an AP on a DFS channel invisible right after it starts?
> It must listen for radar (Channel Availability Check), usually 60 seconds, before transmitting.

> [!question]- 7. What happens when an AP detects radar?
> It must leave the channel at once, announce the switch, and avoid the channel for 30 minutes.

> [!question]- 8. What does Wi-Fi 6E add?
> The 6 GHz band, where WPA3 is mandatory.

> [!question]- 9. What do HT, VHT, HE and EHT mean in logs?
> Wi-Fi 4, 5, 6 and 7.

> [!question]- 10. Why lower AP transmit power in a dense office?
> To shrink cells, reduce interference between APs and help clients roam instead of clinging to a distant AP.

---

## Quick Cheat Sheet

| Goal | Linux | Lab |
| :--- | :--- | :--- |
| Networks nearby | `nmcli dev wifi list`, `iw dev IFACE scan` | `./scan.sh DEVICE` |
| Current connection | `iw dev IFACE link`, `nmcli dev show IFACE` | `./link.sh DEVICE` |
| Radio capabilities | `iw list` | |
| Regulatory domain | `iw reg get` | `./reg.sh [COUNTRY]` |
| Allowed channels | `iw phy PHY channels` | `./reg.sh` |
| Transmit power | `iw dev IFACE info` | `./power.sh ap1/ap2 DBM/auto` |

---

## Connections

- **Parent:** [[N04 - Wi-Fi for Admins]]
- **Next:** [[SSIDs, VLANs & Roaming]]
- **Related:** [[Ethernet & ARP-RARP]], [[Network Configuration]], [[Wi-Fi Troubleshooting from Linux]]
