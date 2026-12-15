# title: Can ping IPs but not names
# machine: ubuntu
# needs: vm
# hint: Names are looked up through /etc/resolv.conf. Look at it, and at what kind of file it is: ls -l /etc/resolv.conf.
# hint: On Ubuntu, systemd-resolved owns name resolution. resolvectl status shows the servers it uses. Is resolv.conf pointing at resolved?
# hint: Put the link back: ln -sf ../run/systemd/resolve/stub-resolv.conf /etc/resolv.conf, then getent hosts archive.ubuntu.com.
do_break() {
  rm -f /etc/resolv.conf
  printf '# managed by the old DNS team\nnameserver 10.0.0.53\n' > /etc/resolv.conf
}
verify() {
  t "names resolve" getent hosts archive.ubuntu.com
  t "/etc/resolv.conf is the systemd-resolved stub link again" bash -c '[ -L /etc/resolv.conf ] && [ "$(readlink -f /etc/resolv.conf)" = /run/systemd/resolve/stub-resolv.conf ]'
}
