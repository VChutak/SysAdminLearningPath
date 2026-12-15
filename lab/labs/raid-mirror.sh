# title: Mirror two disks with RAID 1
# machine: ubuntu
# needs: vm
setup() { lab_fstab_clean ' /mnt/raid '; umount -l /mnt/raid 2>/dev/null; lab_wipe_disks; mkdir -p /mnt/raid; }
check() {
  t "/dev/md0 is a RAID 1 array of the two spare disks" bash -c "mdadm --detail /dev/md0 | grep -q 'Raid Level : raid1' && [ \$(mdadm --detail /dev/md0 | grep -c 'active sync') -eq 2 ]"
  t "it is mounted on /mnt/raid" bash -c "[ \"\$(findmnt -nvo SOURCE /mnt/raid)\" = /dev/md0 ] || findmnt -nvo SOURCE /mnt/raid | grep -q '^/dev/md'"
  t "the array is recorded in mdadm.conf" bash -c "grep -qs '^ARRAY' /etc/mdadm/mdadm.conf /etc/mdadm.conf"
  t "/etc/fstab mounts it by UUID" bash -c "grep -v '^#' /etc/fstab | grep -qE '^UUID=[^ ]+[[:space:]]+/mnt/raid[[:space:]]'"
}
