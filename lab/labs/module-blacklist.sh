# title: Stop a kernel module from ever loading
# machine: ubuntu
setup() { grep -rl usb_storage /etc/modprobe.d 2>/dev/null | xargs -r rm -f; }
check() {
  t "usb_storage is blacklisted (no automatic loading)" bash -c "modprobe --showconfig | grep -qx 'blacklist usb_storage'"
  t "a manual modprobe is redirected to /bin/false (or /bin/true)" bash -c "modprobe --showconfig | grep -qE '^install usb_storage /(usr/)?bin/(false|true)'"
  t "the rule lives in a file in /etc/modprobe.d/ ending in .conf" bash -c "grep -l usb_storage /etc/modprobe.d/*.conf"
}
