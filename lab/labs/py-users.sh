# title: A small Python admin tool
# machine: ubuntu
setup() {
  rm -f /usr/local/bin/realusers
  local u; for u in pyu_ann pyu_ben; do id "$u" >/dev/null 2>&1 || useradd -M -s /usr/sbin/nologin "$u"; done
}
check() {
  local s=/usr/local/bin/realusers
  t "$s is executable and runs as ./realusers (a python3 shebang)" bash -c "head -1 $s | grep -qE '^#!.*python3' && [ -x $s ]"
  t "it prints users with UID 1000 or more (not nobody) as 'name uid', sorted by UID" bash -c "[ \"\$($s)\" = \"\$(awk -F: '\$3>=1000 && \$3!=65534 {print \$1, \$3}' /etc/passwd | sort -k2,2n)\" ]"
  t "--min 0 lists every account but nobody" bash -c "[ \"\$($s --min 0)\" = \"\$(awk -F: '\$3!=65534 {print \$1, \$3}' /etc/passwd | sort -k2,2n)\" ]"
  t "--min abc is refused with exit 2 (argparse does that for you)" bash -c "$s --min abc >/dev/null 2>&1; [ \$? -eq 2 ]"
  t "--help works" bash -c "$s --help | grep -q -- --min"
}
