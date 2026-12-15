# title: Put a driver into the initramfs
# machine: ubuntu
# needs: vm
setup() {
  if is_distro rhel; then rm -f /etc/dracut.conf.d/lab-nbd.conf; dracut -f >/dev/null 2>&1
  else sed -i '/^nbd$/d' /etc/initramfs-tools/modules; update-initramfs -u >/dev/null 2>&1; fi
}
check() {
  if is_distro rhel; then
    t "a file in /etc/dracut.conf.d adds nbd" bash -c "grep -qs 'nbd' /etc/dracut.conf.d/*.conf"
    t "the current initramfs contains nbd.ko" bash -c "lsinitrd /boot/initramfs-\$(uname -r).img | grep -q '/nbd.ko'"
  else
    t "nbd is listed in /etc/initramfs-tools/modules" grep -qx nbd /etc/initramfs-tools/modules
    t "the current initramfs contains nbd.ko" bash -c "lsinitramfs /boot/initrd.img-\$(uname -r) | grep -q '/nbd.ko'"
  fi
}
