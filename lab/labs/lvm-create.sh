# title: Build storage with LVM
# machine: ubuntu
# needs: vm
setup() { lab_fstab_clean ' /srv/web '; umount -l /srv/web 2>/dev/null; lab_wipe_disks; mkdir -p /srv/web; }
check() {
  t "volume group vgdata exists on both spare disks" bash -c "[ \"\$(vgs --noheadings -o pv_count vgdata | tr -d ' ')\" = 2 ]"
  t "logical volume lvweb is 2 GiB" bash -c "[ \"\$(lvs --noheadings --units m -o lv_size vgdata/lvweb | tr -d ' m')\" = 2048.00 ]"
  t "lvweb holds an ext4 filesystem mounted on /srv/web" bash -c "[ \"\$(findmnt -nvo FSTYPE /srv/web)\" = ext4 ] && [ \"\$(findmnt -nvo SOURCE /srv/web)\" = /dev/mapper/vgdata-lvweb ]"
  t "/etc/fstab mounts it at boot" bash -c "grep -v '^#' /etc/fstab | grep -qE '[[:space:]]/srv/web[[:space:]]+ext4'"
  t "findmnt --verify finds no fstab errors" findmnt --verify
}
