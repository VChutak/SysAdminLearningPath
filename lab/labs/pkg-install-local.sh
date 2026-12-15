# title: Install a package from a .deb file
# machine: ubuntu
mkdeb() { # name version body [conffile-content]
  local d; d=$(mktemp -d); mkdir -p "$d/DEBIAN" "$d/usr/bin"
  printf "Package: %s\nVersion: %s\nArchitecture: all\nMaintainer: lab <lab@example.com>\nDepends: bash\nDescription: lab package %s\n" "$1" "$2" "$1" > "$d/DEBIAN/control"
  printf "#!/bin/bash\n%s\n" "$3" > "$d/usr/bin/$1"; chmod 755 "$d/usr/bin/$1"
  if [ -n "${4:-}" ]; then mkdir -p "$d/etc"; echo "$4" > "$d/etc/$1.conf"; echo "/etc/$1.conf" > "$d/DEBIAN/conffiles"; fi
  mkdir -p /root/pkgs; dpkg-deb -b --root-owner-group "$d" "/root/pkgs/$1_$2_all.deb" >/dev/null; rm -rf "$d"
}
setup() { apt-mark unhold labtool >/dev/null 2>&1; dpkg -P labtool >/dev/null 2>&1; rm -rf /root/pkgs; mkdeb labtool 1.0 'echo "labtool 1.0"'; }
check() {
  t "labtool is installed (dpkg status ii)" bash -c "dpkg -s labtool 2>/dev/null | grep -q 'Status: install ok installed'"
  t "running labtool prints labtool 1.0" bash -c "[ \"\$(labtool)\" = 'labtool 1.0' ]"
  t "/root/answers/labtool-files.txt lists the files the package installed" bash -c "grep -qx /usr/bin/labtool /root/answers/labtool-files.txt"
}
