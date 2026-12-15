# title: Hard links and relative symlinks
# machine: ubuntu
setup() {
  rm -rf /srv/docs /srv/shared /srv/data; mkdir -p /srv/docs /srv/shared/manual-v2 /srv/data
  echo "manual v2" > /srv/shared/manual-v2/index.txt
  echo "2026 report" > /srv/data/report-2026.txt
}
check() {
  t "/srv/data/report-latest.txt is a hard link to report-2026.txt (same inode)" bash -c "[ ! -L /srv/data/report-latest.txt ] && [ \$(stat -c %i /srv/data/report-latest.txt) -eq \$(stat -c %i /srv/data/report-2026.txt) ]"
  t "/srv/docs/manual is a symlink" test -L /srv/docs/manual
  t "it is relative (../shared/manual-v2)" bash -c "[ \"\$(readlink /srv/docs/manual)\" = ../shared/manual-v2 ]"
  t "it works: /srv/docs/manual/index.txt can be read" cat /srv/docs/manual/index.txt
  t "it survives moving /srv to another place (relative links do)" bash -c "rm -rf /tmp/srvcopy && cp -a /srv /tmp/srvcopy && cat /tmp/srvcopy/docs/manual/index.txt; r=\$?; rm -rf /tmp/srvcopy; exit \$r"
}
