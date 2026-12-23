#!/usr/bin/env bash
# capture.sh SECONDS [COMMAND...]: watch the air (every radio, through hwsim0)
# while a command runs, for example: ./capture.sh 8 ./join.sh printer
# Beacons, probes, ACKs and encrypted data frames are left out.
cd "$(dirname "$0")"; . ./lib.sh
t=${1:?usage: capture.sh SECONDS [COMMAND...]}; shift
out=$(mktemp)
timeout "$t" tcpdump -i hwsim0 -nn -e -l 'not subtype beacon and not subtype probe-req and not subtype probe-resp and not type ctl' >"$out" 2>/dev/null &
sleep 1; [ $# -gt 0 ] && "$@" >/dev/null
wait
grep -v 'Data IV' "$out" | while read -r line; do
  ts=$(cut -c1-12 <<<"$line"); f=$(grep -o '[0-9]* MHz' <<<"$line")
  sa=$(grep -o 'SA:[0-9a-f:]*' <<<"$line" | cut -c4-); da=$(grep -o 'DA:[0-9a-f:]*' <<<"$line" | cut -c4-)
  w=$(sed -E 's/.*(SA|DA|BSSID):[0-9a-f:]+ //' <<<"$line")
  case $w in
    *"EAPOL key"*) w="EAPOL-Key (4-way handshake)" ;;
    *EAPOL*) w="EAP: $(sed 's/.*EAPOL[^:]*: //' <<<"$w" | cut -c1-40)" ;;
    "Authentication (Reserved)-1"*) w="Authentication SAE commit" ;;
    "Authentication (Reserved)-2"*) w="Authentication SAE confirm" ;;
    "Authentication (Open System)"*) w="Authentication (open, before WPA)" ;;
    Assoc\ Request*) w=$(cut -d'[' -f1 <<<"$w") ;;
    DeAuthentication\ IV*) w="Deauthentication (protected by PMF)" ;;
    Action\ IV*) w="Action (protected by PMF)" ;;
    ""|*DA:*|*SA:*) continue ;;
  esac
  printf "%s %-9s %-19s -> %-19s %s\n" "$ts" "$f" "$(name_of "$sa")" "$(name_of "$da")" "$w"
done
rm -f "$out"
