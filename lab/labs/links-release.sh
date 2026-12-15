# title: Switch a release symlink safely
# machine: ubuntu
setup() {
  rm -rf /opt/app; mkdir -p /opt/app/releases/1.0 /opt/app/releases/1.1
  echo 1.0 > /opt/app/releases/1.0/VERSION; echo 1.1 > /opt/app/releases/1.1/VERSION
  ln -s releases/1.0 /opt/app/current
}
check() {
  t "/opt/app/current is a symlink" test -L /opt/app/current
  t "it points to releases/1.1 (relative)" bash -c "[ \"\$(readlink /opt/app/current)\" = releases/1.1 ]"
  t "current/VERSION says 1.1" grep -qx 1.1 /opt/app/current/VERSION
  t "no stray link was created inside the old release (the classic mistake)" bash -c "! find /opt/app/releases -type l | grep -q ."
}
