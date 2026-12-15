# title: Take an LVM snapshot before a risky change, then roll back
# machine: ubuntu
# needs: vm
setup() {
  lab_fstab_clean ' /srv/db '; umount -l /mnt/pre 2>/dev/null; umount -l /srv/db 2>/dev/null; lab_wipe_disks; rm -f "$LAB_STATE/risky-upgrade.ran"
  local d; d=$(lab_disks | head -1)
  pvcreate -qf "$d" && vgcreate -q vgsnap "$d" && lvcreate -qy -L 1G -n lvdb vgsnap && mkfs.ext4 -q /dev/vgsnap/lvdb || exit 1
  mkdir -p /srv/db /mnt/pre; echo "/dev/mapper/vgsnap-lvdb /srv/db ext4 defaults,nofail 0 2" >> /etc/fstab; systemctl daemon-reload; mount /srv/db
  echo "1.4" > /srv/db/VERSION; seq -f "order-%04g,paid" 1 500 > /srv/db/orders.csv; echo "schema v1" > /srv/db/schema.sql
  ( cd /srv/db && sha256sum VERSION orders.csv schema.sql ) > "$LAB_STATE/lvm-snapshot.sums"
  cat > /usr/local/bin/risky-upgrade <<'U'
#!/bin/bash
# the "upgrade" that goes wrong: it migrates the data and breaks it
if [ -e /dev/vgsnap/lvdb_pre ]; then echo with-snapshot > /var/lib/lab/risky-upgrade.ran
else echo no-snapshot > /var/lib/lab/risky-upgrade.ran; echo "warning: no snapshot vgsnap/lvdb_pre. There is no way back." >&2; fi
echo "2.0" > /srv/db/VERSION; sed -i 's/,paid$/,CORRUPT/' /srv/db/orders.csv; rm -f /srv/db/schema.sql
echo "upgrade finished (with errors)"
U
  chmod +x /usr/local/bin/risky-upgrade
}
check() {
  t "the snapshot was used: vgsnap/lvdb_pre no longer exists (merged back)" bash -c "lvs vgsnap/lvdb >/dev/null && ! lvs vgsnap/lvdb_pre >/dev/null 2>&1"
  t "risky-upgrade was run while the snapshot vgsnap/lvdb_pre existed" grep -qx with-snapshot "$LAB_STATE/risky-upgrade.ran"
  t "/srv/db is mounted from vgsnap-lvdb again" bash -c "[ \"\$(findmnt -nvo SOURCE /srv/db)\" = /dev/mapper/vgsnap-lvdb ]"
  t "the data is back as it was before the upgrade (VERSION, orders.csv, schema.sql)" bash -c "cd /srv/db && sha256sum -c --quiet $LAB_STATE/lvm-snapshot.sums"
  t "no merge is still pending (lvs shows no snapshot or merging volume)" bash -c "! lvs --noheadings -o lv_attr vgsnap | grep -qE '^ *[sSO]'"
  t "/mnt/pre is not left mounted" bash -c "! findmnt /mnt/pre >/dev/null"
}
