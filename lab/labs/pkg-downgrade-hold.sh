# title: Upgrade, roll back and hold a package
# machine: ubuntu
mkdeb() { # name version body [conffile-content]
  local d; d=$(mktemp -d); mkdir -p "$d/DEBIAN" "$d/usr/bin"
  printf "Package: %s\nVersion: %s\nArchitecture: all\nMaintainer: lab <lab@example.com>\nDepends: bash\nDescription: lab package %s\n" "$1" "$2" "$1" > "$d/DEBIAN/control"
  printf "#!/bin/bash\n%s\n" "$3" > "$d/usr/bin/$1"; chmod 755 "$d/usr/bin/$1"
  if [ -n "${4:-}" ]; then mkdir -p "$d/etc"; echo "$4" > "$d/etc/$1.conf"; echo "/etc/$1.conf" > "$d/DEBIAN/conffiles"; fi
  mkdir -p /root/pkgs; dpkg-deb -b --root-owner-group "$d" "/root/pkgs/$1_$2_all.deb" >/dev/null; rm -rf "$d"
}
setup() {
  apt-mark unhold labtool >/dev/null 2>&1; dpkg -P labtool >/dev/null 2>&1; rm -rf /root/pkgs
  mkdeb labtool 1.0 'echo "labtool 1.0"'; mkdeb labtool 2.0 'echo "labtool 2.0: crashed" >&2; exit 1'
  dpkg -i /root/pkgs/labtool_1.0_all.deb >/dev/null
}
check() {
  t "you tried version 2.0 (it shows in /var/log/dpkg.log)" bash -c "grep -q 'upgrade labtool:all 1.0 2.0' /var/log/dpkg.log"
  t "version 1.0 is installed again" bash -c "[ \"\$(dpkg-query -W -f='\${Version}' labtool)\" = 1.0 ]"
  t "labtool works" labtool
  t "labtool is held, so upgrades skip it" bash -c "apt-mark showhold | grep -qx labtool"
}
