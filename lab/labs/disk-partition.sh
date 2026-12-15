# title: Partition a new disk and mount it by UUID
# machine: ubuntu
# needs: vm
setup() { lab_fstab_clean ' /data '; umount -l /data 2>/dev/null; lab_wipe_disks; mkdir -p /data; lab_disks | head -1 > "$LAB_STATE/disk-partition"; }
check() {
  local d p; d=$(cat "$LAB_STATE/disk-partition"); p=$(findmnt -nvo SOURCE /data)
  t "/data is mounted from a partition of $d" bash -c "[ -n '$p' ] && lsblk -npo PKNAME '$p' | grep -qx '$d'"
  t "the partition is about 1 GiB (900M-1100M)" bash -c "s=\$(lsblk -bndo SIZE '$p'); [ \$s -ge 943718400 ] && [ \$s -le 1153433600 ]"
  t "it is formatted XFS" bash -c "[ \"\$(findmnt -nvo FSTYPE /data)\" = xfs ]"
  t "/etc/fstab mounts /data by UUID=" bash -c "grep -v '^#' /etc/fstab | grep -qE '^UUID=[^ ]+[[:space:]]+/data[[:space:]]'"
  t "findmnt --verify finds no fstab errors" findmnt --verify
  t "it comes back with mount -a after umount" bash -c "umount /data && mount -a && findmnt /data"
}
