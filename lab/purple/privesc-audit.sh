#!/usr/bin/env bash
# privesc-audit.sh: a read-only audit of the common ways a local account becomes root
# on Linux, from the defender's side. Run it inside the host as root:
#   docker cp privesc-audit.sh web01:/tmp/ && docker exec web01 bash /tmp/privesc-audit.sh
# It reports each finding with the reason it matters and the fix; it changes nothing.
# The same paths are what attackers' enumeration scripts look for first.
set -uo pipefail
n=0
finding(){ n=$((n+1)); printf '[%s] %s\n       why: %s\n       fix: %s\n' "$1" "$2" "$3" "$4"; }
# programs that can start a shell or write any file when run as root (see GTFOBins)
ESCAPES='vi vim vim.tiny nano less more man find awk gawk perl python3 python ruby lua tar zip git env bash sh dash nmap tee cp mv dd rsync systemctl journalctl docker'
users=$(awk -F: '$7 ~ /(bash|sh|zsh)$/ && $1 != "root" {print $1}' /etc/passwd)

echo "== sudo rules =="
for u in $users; do
  sudo -l -U "$u" 2>/dev/null | sed -n '/may run the following/,$p' | grep -E '^\s+\(' | while read -r line; do
    cmds=$(echo "$line" | sed 's/^ *([^)]*) *//; s/NOPASSWD: *//')
    IFS=',' read -ra list <<< "$cmds"
    for c in "${list[@]}"; do
      c=$(echo "$c" | xargs); bin=$(basename "${c%% *}")
      if [ "$c" = ALL ]; then finding HIGH "sudo: $u may run any command as root" "full root" "grant only the commands the job needs"
      elif [ "$bin" = systemctl ] && [ "$c" != "${c%% *}" ]; then :   # systemctl with fixed arguments is fine
      elif echo " $ESCAPES " | grep -q " $bin "; then
        finding HIGH "sudo: $u may run $c as root$(echo "$line" | grep -q NOPASSWD && echo ' (no password)')" "$bin can start a shell or write files, so this is full root" "replace with a wrapper script or a fixed command line; sudoedit for editing"
      fi
    done
  done
done

echo "== SUID/SGID programs not installed by a package =="
find / -xdev \( -perm -4000 -o -perm -2000 \) -type f 2>/dev/null | sort | while read -r f; do
  dpkg -S "$f" >/dev/null 2>&1 || finding HIGH "SUID/SGID: $f ($(stat -c '%U %A' "$f"))" "runs with its owner's rights for every user; not from a package, so nobody patches or reviews it" "chmod u-s,g-s $f or delete it"
done

echo "== capabilities =="
getcap -r /usr /opt /bin /sbin 2>/dev/null | while read -r f caps; do
  case "$caps" in *dac_read_search*|*dac_override*|*sys_admin*|*setuid*|*sys_ptrace*)
    finding HIGH "capability: $f $caps" "lets any user who runs it bypass file permissions or gain root-level powers" "setcap -r $f; give the backup job its own service account instead";;
  esac
done

echo "== root jobs running files others can change =="
targets=$( { awk '!/^#/ && NF>6 && $6=="root" {print $7}' /etc/crontab /etc/cron.d/* 2>/dev/null
             crontab -l -u root 2>/dev/null | awk '!/^#/ && NF>5 {print $6}'
             for u in $(systemctl list-unit-files --type=service --state=enabled --no-legend | awk '{print $1}'); do
               systemctl show -p ExecStart --value "$u" 2>/dev/null | grep -o 'path=[^ ;]*' | cut -d= -f2; done; } | sort -u )
for t in $targets; do
  [ -e "$t" ] || continue
  owner=$(stat -c %U "$t"); perm=$(stat -c %A "$t")
  if [ "$owner" != root ] || [ "${perm:8:1}" = w ] || [ "${perm:5:1}" = w ]; then
    finding HIGH "root runs $t ($owner $perm)" "whoever can change this file runs code as root at the next run" "chown root:root $t; chmod 755 $t (or 700)"
  fi
done

echo "== unit and cron files writable by non-root =="
find /etc/systemd/system /lib/systemd/system /etc/cron.d /etc/crontab -maxdepth 1 -type f \( -perm -g+w -o -perm -o+w \) 2>/dev/null | while read -r f; do
  finding HIGH "writable: $f ($(stat -c '%U:%G %A' "$f"))" "a non-root member can change what root runs" "chown root:root $f; chmod 644 $f"
done

echo "== secrets readable by every account =="
grep -rlsE '(PASSWORD|SECRET|TOKEN|API_KEY)=' /opt /srv /var/www /etc/*.d 2>/dev/null | while read -r f; do
  [ "$(stat -c %A "$f" | cut -c8)" = r ] && finding MEDIUM "readable secret: $f ($(stat -c '%U %A' "$f"))" "any local account, or any compromised service, can read it" "chmod 600 (or 640 to the service's group); better, a secrets manager"
done

echo "== basic files =="
[ "$(stat -c %a /etc/shadow)" -le 640 ] || finding HIGH "/etc/shadow is $(stat -c %a /etc/shadow)" "password hashes readable" "chmod 640 /etc/shadow"
[ "$(stat -c %A /etc/passwd | cut -c9)" = w ] && finding HIGH "/etc/passwd is world-writable" "anyone can add a UID 0 account" "chmod 644 /etc/passwd"
echo
echo "audit finished"
