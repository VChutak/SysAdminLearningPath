# title: Remove a package and its configuration
# machine: ubuntu
mkdeb() { # name version body [conffile-content]
  local d; d=$(mktemp -d); mkdir -p "$d/DEBIAN" "$d/usr/bin"
  printf "Package: %s\nVersion: %s\nArchitecture: all\nMaintainer: lab <lab@example.com>\nDepends: bash\nDescription: lab package %s\n" "$1" "$2" "$1" > "$d/DEBIAN/control"
  printf "#!/bin/bash\n%s\n" "$3" > "$d/usr/bin/$1"; chmod 755 "$d/usr/bin/$1"
  if [ -n "${4:-}" ]; then mkdir -p "$d/etc"; echo "$4" > "$d/etc/$1.conf"; echo "/etc/$1.conf" > "$d/DEBIAN/conffiles"; fi
  mkdir -p /root/pkgs; dpkg-deb -b --root-owner-group "$d" "/root/pkgs/$1_$2_all.deb" >/dev/null; rm -rf "$d"
}
setup() { mkdeb labcfg 1.0 'cat /etc/labcfg.conf' 'mode=old'; dpkg -i /root/pkgs/labcfg_1.0_all.deb >/dev/null; echo 'secret=1' >> /etc/labcfg.conf; }
check() {
  t "labcfg is no longer installed" bash -c "! dpkg -s labcfg 2>/dev/null | grep -q 'ok installed'"
  t "no leftover config state (not listed as rc)" bash -c "! dpkg -l labcfg 2>/dev/null | grep -q '^rc'"
  t "/etc/labcfg.conf is gone" test ! -e /etc/labcfg.conf
}
