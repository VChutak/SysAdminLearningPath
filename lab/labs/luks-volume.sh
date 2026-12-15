# title: Encrypt a disk with LUKS
# machine: ubuntu
# needs: vm
setup() { lab_fstab_clean ' /secret '; lab_fstab_clean '^secret '; umount -l /secret 2>/dev/null; lab_wipe_disks; mkdir -p /secret; lab_disks | tail -1 > "$LAB_STATE/luks-volume"; }
check() {
  local d; d=$(cat "$LAB_STATE/luks-volume")
  t "$d holds a LUKS container" cryptsetup isLuks "$d"
  t "it is open as /dev/mapper/secret" test -b /dev/mapper/secret
  t "/secret is mounted from /dev/mapper/secret" bash -c "[ \"\$(findmnt -nvo SOURCE /secret)\" = /dev/mapper/secret ]"
  t "/etc/crypttab opens it at boot, by UUID" bash -c "grep -qE '^secret[[:space:]]+UUID=' /etc/crypttab"
  t "/etc/fstab mounts /dev/mapper/secret on /secret" bash -c "grep -qE '^/dev/mapper/secret[[:space:]]+/secret[[:space:]]' /etc/fstab"
}
