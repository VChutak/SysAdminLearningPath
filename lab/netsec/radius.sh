#!/usr/bin/env bash
# radius.sh: send RADIUS requests from r1 to the RADIUS server, the way a switch
# does when a device is plugged into an 802.1X port.
#
#   ./radius.sh user NAME PASSWORD    802.1X user (PAP here; real 802.1X wraps EAP)
#   ./radius.sh eap NAME PASSWORD     EAP-MD5 inside RADIUS, as a switch relays it
#   ./radius.sh mab MAC               MAC Authentication Bypass for a device without 802.1X
#   ./radius.sh log                   the RADIUS server's decisions
cd "$(dirname "$0")"
SECRET=Lab-Radius-Secret-7
# show the request the "switch" sent and the server's answer, without the signatures
send() { ./n.sh r1 radclient -x 10.20.99.10:1812 auth "$SECRET" 2>&1 | grep -vE 'Message-Authenticator|Cleartext-Password|^\(0\)' | sed 's/ from 0.0.0.0:[0-9]*//; s/ to 0.0.0.0:[0-9]*//; s/ from 10.20.99.10:1812 to 10.20.99.1:[0-9]*//'; }
case "$1" in
  user) printf 'User-Name = "%s"\nUser-Password = "%s"\nNAS-IP-Address = 10.20.99.1\nNAS-Port-Type = Ethernet\nNAS-Port-Id = "p-h1"\nService-Type = Framed-User\nCalling-Station-Id = "02-00-00-00-00-11"\nMessage-Authenticator = 0x00\n' "$2" "$3" | send ;;
  eap)  printf 'User-Name = "%s"\nCleartext-Password = "%s"\nEAP-Code = Response\nEAP-Type-Identity = "%s"\nNAS-IP-Address = 10.20.99.1\nMessage-Authenticator = 0x00\n' "$2" "$3" "$2" \
          | ./n.sh r1 radeapclient -x 10.20.99.10:1812 auth "$SECRET" 2>&1 | grep -E "^(Sent|Received)|EAP-Type|Tunnel" | sed 's/ from [0-9.]*:[0-9]*//; s/ to [0-9.]*:[0-9]*//' ;;
  mab)  m=$(echo "$2" | tr -d ':-' | tr 'A-F' 'a-f')
        printf 'User-Name = "%s"\nUser-Password = "%s"\nNAS-IP-Address = 10.20.99.1\nNAS-Port-Type = Ethernet\nNAS-Port-Id = "p-prn"\nService-Type = Call-Check\nCalling-Station-Id = "%s"\nMessage-Authenticator = 0x00\n' "$m" "$m" "$(echo "$2" | tr ':' '-' | tr 'a-f' 'A-F')" | send ;;
  log)  ./n.sh sw tail -n "${2:-6}" /var/log/freeradius/radius.log ;;
  *)    sed -n '2,9p' "$0" ;;
esac
