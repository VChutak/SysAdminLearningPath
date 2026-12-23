#!/usr/bin/env bash
# ft.sh on|off: fast roaming (802.11r, Fast BSS Transition) for the Corp SSID.
# With it on, ap1 and ap2 share key material (here inside one hostapd; between real APs over the wired network or through the controller), so a
# device moving between them skips the full 802.1X login.
cd "$(dirname "$0")"; . ./lib.sh
case ${1:-} in
  on)
    for ap in ap1 ap2; do
      n=${ap#ap}; mac=02000000000$((n-1))00
      sed -e 's/^wpa_key_mgmt=WPA-EAP-SHA256$/wpa_key_mgmt=WPA-EAP-SHA256 FT-EAP/' \
          -e "/^ieee8021x=1/a mobility_domain=a1b2\nft_over_ds=0\nnas_identifier=$ap.lab.example\nr1_key_holder=${mac:0:12}\npmk_r1_push=1\n# lab-only key shared by the two APs; a controller does this in production\nr0kh=ff:ff:ff:ff:ff:ff * 4c61622d4f6e6c792d46542d4b65792d\nr1kh=00:00:00:00:00:00 00:00:00:00:00:00 4c61622d4f6e6c792d46542d4b65792d" \
          /lab/conf/hostapd-$ap.conf > /var/lab/hostapd-$ap.conf
    done; aps_restart; echo "fast roaming on for Corp (mobility domain a1b2); rejoin devices with ./join.sh" ;;
  off)
    cp /lab/conf/hostapd-ap1.conf /lab/conf/hostapd-ap2.conf /var/lab/; aps_restart
    echo "fast roaming off; rejoin devices with ./join.sh" ;;
  *) echo "usage: ft.sh on|off"; exit 1 ;;
esac
