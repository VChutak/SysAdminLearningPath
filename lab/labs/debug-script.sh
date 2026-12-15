# title: Fix a broken script
# machine: ubuntu
setup() {
  rm -rf "/srv/reports" /srv/archive; mkdir -p "/srv/reports/Q3 data" /srv/archive
  local i; for i in north south east; do echo "region,total" > "/srv/reports/Q3 data/$i.csv"; done
  echo "draft" > "/srv/reports/Q3 data/readme.txt"
  printf '%s\r\n' '#!/bin/bash' \
    '# Archive the CSV reports of a quarter: copy them to /srv/archive/<date>/ and compress them.' \
    'set -euo pipefail' \
    'src=/srv/reports/Q3 data' \
    'dest_dir=/srv/archive/$(date +%F)' \
    'mkdir -p $dest_dir' \
    'for f in $src/*.csv; do' \
    '  cp $f $destdir/' \
    'done' \
    'gzip $dest_dir/*.csv' \
    'echo "archived to $dest_dir"' > /usr/local/bin/archive-reports
  chmod 644 /usr/local/bin/archive-reports
  echo "Run archive-reports. It is broken in several ways; fix it in place."
}
check() {
  local s=/usr/local/bin/archive-reports d; d=/srv/archive/$(date +%F)
  rm -rf "$d"
  t "it can be run as a command (archive-reports, found in PATH)" bash -c "command -v archive-reports && [ -x $s ]"
  t "it has no Windows line endings" bash -c "! grep -q \$'\\r' $s"
  t "it runs without error" bash -c "archive-reports"
  t "the three CSV files are in $d, compressed" bash -c "ls $d/north.csv.gz $d/south.csv.gz $d/east.csv.gz"
  t "readme.txt was not archived, and the originals are untouched" bash -c "[ ! -e $d/readme.txt.gz ] && ls '/srv/reports/Q3 data/north.csv'"
  t "shellcheck finds nothing to complain about" shellcheck "$s"
}
