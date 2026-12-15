# title: Format and mount a disk image
# machine: ubuntu
setup() { lab_fstab_clean ' /backup '; umount -l /backup 2>/dev/null; mkdir -p /srv/images /backup; rm -f /srv/images/backup.img; truncate -s 256M /srv/images/backup.img; }
check() {
  t "backup.img holds an ext4 filesystem labelled BACKUP" bash -c "[ \"\$(blkid -o value -s TYPE /srv/images/backup.img)\" = ext4 ] && [ \"\$(blkid -o value -s LABEL /srv/images/backup.img)\" = BACKUP ]"
  t "it is mounted on /backup" bash -c "findmnt -nvo SOURCE /backup | grep -q loop"
  t "/etc/fstab mounts it with the loop option" bash -c "grep -qE '^/srv/images/backup.img[[:space:]]+/backup[[:space:]]+ext4[[:space:]]+[^ ]*loop' /etc/fstab"
  t "it comes back with mount -a after umount" bash -c "umount /backup && mount -a && findmnt /backup"
}
