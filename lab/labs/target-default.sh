# title: Choose what the server boots into
# machine: ubuntu
setup() { systemctl set-default graphical.target >/dev/null 2>&1; }
check() {
  t "the default target is multi-user.target" bash -c "[ \"\$(systemctl get-default)\" = multi-user.target ]"
  t "/root/answers/target.txt names the target used to repair a broken /etc/fstab (the smallest one)" bash -c "grep -qx 'emergency.target' /root/answers/target.txt"
}
