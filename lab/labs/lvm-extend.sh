# title: Grow a full filesystem without unmounting it
# machine: ubuntu
# needs: vm
setup() {
  lab_fstab_clean ' /srv/app '; umount -l /srv/app 2>/dev/null; lab_wipe_disks
  local d; d=$(lab_disks | head -1)
  pvcreate -qf "$d" && vgcreate -q vgapp "$d" && lvcreate -qy -n lvapp -L 512M vgapp && mkfs.xfs -qf /dev/vgapp/lvapp
  mkdir -p /srv/app && mount /dev/vgapp/lvapp /srv/app
  echo '/dev/vgapp/lvapp /srv/app xfs defaults 0 0' >> /etc/fstab
  fallocate -l 450M /srv/app/data.bin; date > /srv/app/keep.txt
}
check() {
  t "lvapp is at least 1.5 GiB" bash -c "[ \$(lvs --noheadings --units b --nosuffix -o lv_size vgapp/lvapp | tr -d ' ') -ge 1610612736 ]"
  t "the filesystem on /srv/app grew too (df shows at least 1.4G)" bash -c "[ \$(df -B1 --output=size /srv/app | tail -1) -ge 1503238553 ]"
  t "the data is still there" test -s /srv/app/keep.txt
}
