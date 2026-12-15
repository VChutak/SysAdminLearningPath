# title: Disk "full" with space to spare
# machine: ubuntu
setup() {
  mountpoint -q /srv/sessions && umount /srv/sessions
  mkdir -p /srv/sessions && mount -t tmpfs -o size=50m,nr_inodes=3000 tmpfs /srv/sessions
  mkdir -p /srv/sessions/php
  local i
  for i in $(seq 1 2800); do : > /srv/sessions/php/sess_"$i"; done
  touch -d '-10 days' /srv/sessions/php/sess_{1..2500}
  mkdir -p /root/answers; rm -f /root/answers/inodes.txt
}
check() {
  t "inodes.txt: mount= the filesystem that ran out of inodes" bash -c "grep -qx 'mount=/srv/sessions' /root/answers/inodes.txt"
  t "session files older than 7 days are deleted" bash -c "[ \$(find /srv/sessions/php -type f -mtime +7 | wc -l) -eq 0 ]"
  t "the recent sessions were kept (300 files)" bash -c "[ \$(find /srv/sessions/php -type f -mtime -7 | wc -l) -eq 300 ]"
  t "inode use on /srv/sessions is now below 50%" bash -c "[ \$(df --output=ipcent /srv/sessions | tail -n1 | tr -dc 0-9) -lt 50 ]"
}
