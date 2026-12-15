# title: Split a big file and put it back together
# machine: ubuntu
setup() {
  mkdir -p /srv/text; rm -rf /root/practice/parts /root/practice/restored.bin; mkdir -p /root/practice/parts
  head -c $(( (RANDOM % 3 + 5) * 1048576 + RANDOM )) /dev/urandom > /srv/text/big.bin
}
check() {
  local p=/root/practice/parts
  t "the parts are in $p, named part_00, part_01, ... (numeric suffixes)" bash -c "ls $p/part_00 $p/part_01"
  t "every part but the last is exactly 1 MiB" bash -c "ls $p/part_* | head -n -1 | xargs stat -c %s | sort -u | grep -qx 1048576 && [ \$(ls $p/part_* | head -n -1 | xargs stat -c %s | sort -u | wc -l) -eq 1 ]"
  t "restored.bin is identical to big.bin (same SHA-256)" bash -c "[ \"\$(sha256sum < /root/practice/restored.bin)\" = \"\$(sha256sum < /srv/text/big.bin)\" ]"
}
