# title: Add swap that survives a reboot
# machine: ubuntu
# needs: vm
setup() { swapoff /swapfile 2>/dev/null; rm -f /swapfile; lab_fstab_clean '^/swapfile'; }
check() {
  t "/swapfile is 512 MiB" bash -c "[ \$(stat -c %s /swapfile) -eq 536870912 ]"
  t "only root can read it (mode 600)" bash -c "[ \$(stat -c %a /swapfile) = 600 ]"
  t "it is in use as swap" bash -c "swapon --show=NAME --noheadings | grep -qx /swapfile"
  t "/etc/fstab enables it at boot" bash -c "grep -qE '^/swapfile[[:space:]]+(none|swap)[[:space:]]+swap' /etc/fstab"
}
