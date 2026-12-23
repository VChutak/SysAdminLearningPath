#!/usr/bin/env bash
# break.sh 1|2|3|4: put a real-world fault into the office and print the ticket.
# break.sh fix: put everything back. Work each ticket out with scan.sh,
# link.sh, stations.sh, capture.sh, the logs in /var/log/wifi and the configs
# in /var/lab before you read the answer in the notes.
cd "$(dirname "$0")"; . ./lib.sh
fresh() { cp /lab/conf/hostapd-ap1.conf /lab/conf/hostapd-ap2.conf /var/lab/; }
ticket() { printf '\nTICKET: %s\nReproduce with: %s\n' "$1" "$2"; }
case ${1:-} in
  1) fresh
     sed -i 's/^wpa_passphrase=.*/wpa_passphrase=Lab-Only-Devices-2027/' /var/lab/hostapd-ap1.conf
     aps_restart
     ticket "The office printer has been offline since this morning. Nobody touched it." "./join.sh printer" ;;
  2) fresh
     sed -i '0,/^bridge=br10/s//bridge=br50/' /var/lab/hostapd-ap2.conf
     aps_restart
     ticket "alice: the laptop says Wi-Fi is connected, but the file server and the printer do not work." "./join.sh alice" ;;
  3) fresh
     c=/var/lab/certs
     openssl req -new -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -keyout $c/radius-renewed.key \
       -out $c/renewed.csr -subj "/O=Lab Example/CN=radius.lab.example" 2>/dev/null
     printf 'basicConstraints=CA:FALSE\nextendedKeyUsage=serverAuth\nsubjectAltName=DNS:radius.lab.example\n' > $c/renewed.ext
     openssl x509 -req -in $c/renewed.csr -CA $c/other-ca.pem -CAkey $c/other-ca.key -CAcreateserial -days 825 \
       -extfile $c/renewed.ext -out $c/radius-renewed.pem 2>/dev/null
     rm -f $c/renewed.csr $c/renewed.ext; chmod 600 $c/radius-renewed.key
     sed -i 's#^server_cert=.*#server_cert=/var/lab/certs/radius-renewed.pem#; s#^private_key=.*#private_key=/var/lab/certs/radius-renewed.key#' /var/lab/hostapd-ap1.conf /var/lab/hostapd-ap2.conf
     aps_restart
     ticket "Since the authentication server's certificate was renewed this morning, no laptop can join Corp. Guests are fine." "./join.sh alice" ;;
  4) fresh
     sed -i 's/^channel=36$/channel=52\nieee80211h=1/' /var/lab/hostapd-ap2.conf
     aps_restart
     ticket "Facilities moved the meeting-room access point (ap2) to a 'quieter channel'. Now its networks vanish for about a minute every time it restarts." "./scan.sh bob   (now, and again in 70 seconds)" ;;
  fix) fresh; aps_restart; echo "access points back to the original configs; rejoin devices with ./join.sh" ;;
  *) echo "usage: break.sh 1|2|3|4|fix"; exit 1 ;;
esac
