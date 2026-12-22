#!/usr/bin/env bash
# get-data.sh: download eleven recordings from the OTRF Security Datasets project (MIT
# licence, https://github.com/OTRF/Security-Datasets) and merge them into
# data/events.ndjson. Each recording is a few minutes of real Windows logs from a
# small lab domain (theshire.local) while one attack technique ran, with everything
# else the machines were doing at the same time: most events are normal noise.
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p data/raw
base=https://raw.githubusercontent.com/OTRF/Security-Datasets/master/datasets/atomic/windows
sets=(
  credential_access/host/empire_mimikatz_logonpasswords
  credential_access/host/psh_lsass_memory_dump_comsvcs
  credential_access/host/cmd_lsass_memory_dumpert_syscalls
  credential_access/host/covenant_dcsync_dcerpc_drsuapi_DsGetNCChanges
  credential_access/host/empire_shell_rubeus_asktgt_ptt
  execution/host/empire_launcher_vbs
  lateral_movement/host/empire_psexec_dcerpc_tcp_svcctl
  persistence/host/empire_schtasks_creation_standard_user
  persistence/host/empire_wmi_local_event_subscriptions_elevated_user
  discovery/host/empire_shell_net_localgroup_administrators
  defense_evasion/host/cmd_bitsadmin_download_psh_script
)
for s in "${sets[@]}"; do
  z="data/raw/$(basename "$s").zip"
  [ -s "$z" ] || curl -sSfL "$base/$s.zip" -o "$z"
  unzip -o -q "$z" -d "data/raw/$(basename "$s")"
done
python3 normalize.py data/raw data/events.ndjson
