# title: Give a service an environment variable
# machine: ubuntu
setup() {
  mkdir -p /opt/greeter /var/lib/greeter
  printf '#!/bin/bash\nwhile true; do echo "${GREETING:-nobody set GREETING}" > /var/lib/greeter/out; sleep 2; done\n' > /opt/greeter/run.sh
  chmod 755 /opt/greeter/run.sh
  printf '[Unit]\nDescription=Greeter\n\n[Service]\nExecStart=/opt/greeter/run.sh\n\n[Install]\nWantedBy=multi-user.target\n' > /usr/lib/systemd/system/greeter.service
  rm -rf /etc/systemd/system/greeter.service.d /etc/systemd/system/greeter.service
  sha256sum /usr/lib/systemd/system/greeter.service > "$LAB_STATE/greeter.sum"
  systemctl daemon-reload && systemctl enable --now greeter >/dev/null 2>&1
}
check() {
  t "the unit has GREETING=hello-lab" bash -c "systemctl show greeter -p Environment | grep -q 'GREETING=hello-lab'"
  t "the running service uses it" bash -c "sleep 3; grep -qx hello-lab /var/lib/greeter/out"
  t "done with a drop-in, the vendor unit file is unchanged" sha256sum -c --quiet "$LAB_STATE/greeter.sum"
  t "no copy of the whole unit in /etc/systemd/system" test ! -e /etc/systemd/system/greeter.service
}
