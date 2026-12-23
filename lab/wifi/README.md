# Wi-Fi lab

An office Wi-Fi network inside one Docker container, built from Linux's
simulated radios (`mac80211_hwsim`). The radios run the real 802.11 protocol
in the kernel, the access points are `hostapd` and the devices are
`wpa_supplicant`, the same software that runs many real access points,
Linux laptops and Android phones. Nothing is transmitted: the "air" exists
only inside the kernel.

Used by the notes of N04 - Wi-Fi for Admins.

## Before you start

You need Docker, `sudo`, `iw` (installed on Fedora Workstation; otherwise
`sudo dnf install iw`) and the `mac80211_hwsim` kernel module:

```bash
sudo modprobe mac80211_hwsim radios=7 && echo ok && sudo modprobe -r mac80211_hwsim
```

If the module is missing:

- Fedora: `sudo dnf install kernel-modules-internal-$(uname -r)`
- Ubuntu or Debian: `sudo apt install linux-modules-extra-$(uname -r)`

Your own Wi-Fi keeps working: the simulated radios are separate interfaces
(`wlan0` to `wlan6`), and `up.sh` moves them into the container straight away.

## The office

```text
                       gateway + DHCP (the container)
          br10 staff 10.30.10.0/24   br30 devices 10.30.30.0/24   br50 guest 10.30.50.0/24
                 |                          |                          |
   ap1 (2.4 GHz, channel 1)   Corp (WPA3-Enterprise)   Office-Devices (WPA2-Personal)   Guest (WPA3-Personal)
   ap2 (5 GHz, channel 36)    Corp                                                       Guest

   alice   laptop, EAP-TLS with a certificate      bob      phone, PEAP with a password
   guest1  visitor phone, Guest                    guest2   visitor phone, Guest
   printer WPA2-Personal only, Office-Devices
```

Both access points run in one `hostapd` (`wlan0` is ap1, `wlan1` is ap2) so
fast roaming can pass keys between them. Its log is `/var/log/wifi/ap.log`.
Each device logs to `/var/log/wifi/DEVICE.log`, and DHCP to
`/var/log/wifi/dhcp.log`. Running AP configs are in `/var/lab`, and
certificates are in `/var/lab/certs`.

## Use

```bash
./up.sh                      # load radios, start the container, build the office
./w.sh join.sh alice         # connect a device (alice bob guest1 guest2 printer)
./w.sh bash                  # a shell in the container; then run ./join.sh alice etc.
./down.sh                    # remove the container and unload the radios
```

| Script | What it does |
| :--- | :--- |
| `join.sh DEVICE`, `leave.sh DEVICE` | connect (Wi-Fi, then DHCP) or disconnect a device |
| `scan.sh DEVICE` | the networks a device hears: BSSID, band, channel, signal, security, PMF |
| `link.sh DEVICE` | the connection: AP, signal, bit rate, key management, EAP method, address |
| `stations.sh` | the access points' view: who is on which SSID |
| `capture.sh SECONDS CMD` | the 802.11 frames on the air while a command runs |
| `isolate.sh` | who can reach whom between guests, staff and devices |
| `guest-isolation.sh on/off/show` | isolate guests across access points too |
| `roam.sh DEVICE ap1/ap2` | move a device to the other AP and time the handover |
| `ft.sh on/off` | fast roaming (802.11r) for Corp |
| `power.sh ap1/ap2 DBM/auto` | change an AP's transmit power |
| `reg.sh [COUNTRY]` | the regulatory domain and which 5 GHz channels it allows |
| `radar.sh` | ap2 detects a simulated radar (useful after ticket 4) |
| `break.sh 1/2/3/4/fix` | four tickets from real offices, and the reset |
| `n.sh DEVICE CMD` | any command on a device, for example `./n.sh alice ip route` |

`radar.sh` needs the simulator's controls in debugfs. `up.sh` mounts them when
the host has debugfs; with Secure Boot, kernel lockdown can block it. The rest
of the lab works without it.

## Security

Every passphrase, the EAP passwords and the fast-roaming key are lab-only
values in plain text. The certificates are generated fresh by `gen-certs.sh`
on every start. The container needs `NET_ADMIN`, `NET_RAW` and `SYS_ADMIN` for
radios, bridges and per-device network namespaces; it has no network
connection to anything outside.
