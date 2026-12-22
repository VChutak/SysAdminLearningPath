#!/usr/bin/env bash
# pivot.sh HOST 'FROM' 'TO': the first questions of a triage, asked of the S05 SIEM lab.
# Example: ./pivot.sh WORKSTATION6 '2020-09-20 16:10:00' '2020-09-20 16:25:00'
# Who logged on (and from where), what ran (parent -> child), what talked to the
# network, which services and tasks were created. Needs lab/siem running and loaded.
set -euo pipefail
[ $# -eq 3 ] || { sed -n '2,5p' "$0"; exit 1; }
H=$1 FROM=$2 TO=$3
Q="$(dirname "$0")/../siem/q.sh"
W="host.name='$H' and @timestamp >= '$FROM' and @timestamp <= '$TO'"
section() { printf '\n== %s\n' "$1"; }

section "Logons (4624): who, which type, from where"
"$Q" "source=logs-windows | where $W and EventID=4624 and TargetUserName!='$H\$' | fields @timestamp, LogonType, TargetUserName, IpAddress, AuthenticationPackageName | sort @timestamp"
section "Processes (Sysmon 1): parent -> child"
"$Q" "source=logs-windows | where $W and Channel='microsoft-windows-sysmon/operational' and EventID=1 | fields @timestamp, user.name, process.parent.executable, process.executable | sort @timestamp"
section "Network connections (Sysmon 3)"
"$Q" "source=logs-windows | where $W and EventID=3 | fields @timestamp, process.executable, Initiated, SourceIp, DestinationIp, DestinationPort | sort @timestamp"
section "Services installed (7045) and scheduled tasks (4698)"
"$Q" "source=logs-windows | where $W and (EventID=7045 or EventID=4698) | fields @timestamp, EventID, ServiceName, TaskName, AccountName | sort @timestamp"
section "Event volume by channel"
"$Q" "source=logs-windows | where $W | stats count() by Channel | sort - \`count()\`"
