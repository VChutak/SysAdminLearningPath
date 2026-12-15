# title: Clean a file that came from Windows
# machine: ubuntu
setup() {
  mkdir -p /srv/text /root/answers; rm -f /root/answers/hosts-clean.txt
  printf 'WEB01.Example.COM\r\nDb02.example.com\r\nCACHE03.EXAMPLE.com\r\nmq04.Example.Com\r\n' > /srv/text/hosts-windows.txt
}
check() {
  local f=/root/answers/hosts-clean.txt
  t "no carriage returns (CRLF became LF)" bash -c "! grep -q \$'\\r' $f && [ -s $f ]"
  t "every name is lowercase" bash -c "! grep -q '[A-Z]' $f"
  t "the same 4 names in the same order" bash -c "diff -q $f <(tr -d '\\r' < /srv/text/hosts-windows.txt | tr 'A-Z' 'a-z')"
}
