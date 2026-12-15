# title: Set the time zone and check the clock
# machine: ubuntu
# Set the starting zone by the symlink, not timedatectl: the first non-UTC zone
# set through the kernel after boot shifts the clock by its offset, and lab
# containers share the host's kernel (and clock).
setup() {
  ln -sf ../usr/share/zoneinfo/Asia/Tokyo /etc/localtime; echo Asia/Tokyo > /etc/timezone
  systemctl try-restart systemd-timedated 2>/dev/null
  mkdir -p /root/answers; rm -f /root/answers/time.txt
}
check() {
  t "the time zone is UTC" bash -c "[ \"\$(timedatectl show --property=Timezone --value)\" = UTC ] || [ \"\$(timedatectl show --property=Timezone --value)\" = Etc/UTC ]"
  t "/etc/localtime points at it" bash -c "readlink -f /etc/localtime | grep -qE '/(Etc/)?UTC\$'"
  t "/root/answers/time.txt says whether the clock is synchronized: yes or no" bash -c "[ \"\$(tr -d ' \\n' < /root/answers/time.txt | tr A-Z a-z)\" = \$(timedatectl show --property=NTPSynchronized --value) ]"
}
