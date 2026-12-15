# title: What slowed down the boot?
# machine: ubuntu
setup() { mkdir -p /root/answers; rm -f /root/answers/boot.txt; }
check() {
  local slow; slow=$(systemd-analyze blame --no-pager 2>/dev/null | awk 'NR==1{print $2}')
  t "line 1: the unit that took longest to start this boot" bash -c "[ \"\$(sed -n 1p /root/answers/boot.txt)\" = '$slow' ]"
  t "line 2: the default target the system boots into" bash -c "[ \"\$(sed -n 2p /root/answers/boot.txt)\" = \"\$(systemctl get-default)\" ]"
  t "line 3: the running kernel version (uname -r)" bash -c "[ \"\$(sed -n 3p /root/answers/boot.txt)\" = \"\$(uname -r)\" ]"
}
