#!/usr/bin/env bash
# unsaved.sh r1|r2: changes in the running config that are not saved yet
# (Cisco: show running-config versus show startup-config).
cd "$(dirname "$0")"; . ./lib.sh
r=${1:?usage: unsaved.sh r1|r2}
diff -u --label "$r saved (/etc/frr/$r/frr.conf)" --label "$r running" <(norm < /etc/frr/$r/frr.conf) <(running $r | norm) && echo "$r: nothing unsaved"
