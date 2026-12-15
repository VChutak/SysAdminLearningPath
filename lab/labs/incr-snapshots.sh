# title: Incremental backups with tar and rsync --link-dest
# machine: ubuntu
setup() {
  rm -rf /srv/data /srv/www /backups/tar /backups/snap /restore; rm -f "$LAB_STATE/incr-day2"
  mkdir -p /srv/data/reports /srv/www/img /backups/tar /backups/snap/2026-12-14
  echo "region,total" > /srv/data/reports/sales.csv; echo "north,100" >> /srv/data/reports/sales.csv
  echo "cleanup started" > /srv/data/old.log; echo "v1" > /srv/data/config.ini
  dd if=/dev/urandom of=/srv/data/static.bin bs=1k count=300 status=none
  # the web tree, and yesterday's snapshot of it (only index.html changed since)
  echo "<h1>Shop</h1>" > /srv/www/index.html; echo "body{}" > /srv/www/site.css
  dd if=/dev/urandom of=/srv/www/img/logo.png bs=1k count=200 status=none
  cp -a /srv/www/. /backups/snap/2026-12-14/; echo "<h1>Old shop</h1>" > /backups/snap/2026-12-14/index.html
  cat > /usr/local/bin/day2 <<'D'
#!/bin/bash
# a day of changes to /srv/data: one file edited, one added, one deleted
echo "south,250" >> /srv/data/reports/sales.csv
echo "new customer list" > /srv/data/customers.txt
rm -f /srv/data/old.log
touch /var/lib/lab/incr-day2; echo "day2: sales.csv changed, customers.txt added, old.log deleted"
D
  chmod +x /usr/local/bin/day2
}
check() {
  local f=/backups/tar/data-full.tar.gz i=/backups/tar/data-incr1.tar.gz y=/backups/snap/2026-12-14 n=/backups/snap/2026-12-15
  # shellcheck disable=SC2329  # called through t below
  names() { tar -tzf "$1" | sed 's|^\./||'; }
  t "the full archive and its snapshot file exist" bash -c "tar -tzf $f >/dev/null && test -s /backups/tar/data.snar"
  t "the full archive holds paths relative to /srv/data (no /srv/... inside)" bash -c "$(declare -f names); names $f | grep -qx static.bin && ! names $f | grep -q '^/'"
  t "the full archive was made before day2 ran (it still has old.log)" bash -c "$(declare -f names); names $f | grep -qx old.log && ! names $f | grep -qx customers.txt"
  t "day2 was run after the full backup" test -e "$LAB_STATE/incr-day2"
  t "the incremental holds the changed and the new file" bash -c "$(declare -f names); names $i | grep -qx reports/sales.csv && names $i | grep -qx customers.txt"
  t "and only those: the unchanged static.bin is not in it" bash -c "$(declare -f names); ! names $i | grep -qx static.bin"
  t "restoring full then incremental gives exactly /srv/data (old.log stays deleted)" bash -c "d=\$(mktemp -d); tar -xzf $f -C \$d -g /dev/null && tar -xzf $i -C \$d -g /dev/null && diff -r /srv/data \$d >/dev/null; r=\$?; rm -r \$d; exit \$r"
  t "today's snapshot $n matches /srv/www" diff -r /srv/www "$n"
  t "unchanged files are hard links to yesterday's snapshot (same inode)" bash -c "[ \$(stat -c %i $n/img/logo.png) = \$(stat -c %i $y/img/logo.png) ] && [ \$(stat -c %i $n/site.css) = \$(stat -c %i $y/site.css) ]"
  t "the changed index.html is a new copy, and yesterday's still has the old text" bash -c "[ \$(stat -c %i $n/index.html) != \$(stat -c %i $y/index.html) ] && grep -q 'Old shop' $y/index.html"
}
