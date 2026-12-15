# title: Run a container as a systemd service with Quadlet
# machine: ubuntu
setup() {
  systemctl stop notes 2>/dev/null; rm -f /etc/containers/systemd/notes.container; systemctl daemon-reload
  podman rm -f notes systemd-notes >/dev/null 2>&1; lab_base_image
  mkdir -p /srv/notes /etc/containers/systemd; echo "team notes, served by Quadlet" > /srv/notes/index.html
  echo "Image: localhost/lab-base (busybox). Web server: httpd -f -p 8080 -h /www"
}
check() {
  local q=/etc/containers/systemd/notes.container
  t "$q exists" test -s "$q"
  t "systemd turned it into notes.service, and it is running" bash -c "systemctl show -P SourcePath notes | grep -q '$q' && systemctl is-active -q notes"
  t "it starts at boot ([Install] WantedBy=multi-user.target or default.target)" bash -c "grep -qE '^\s*WantedBy=(multi-user|default)\.target' $q"
  t "curl http://localhost:8091/ returns the page from /srv/notes" bash -c "curl -s --max-time 3 http://localhost:8091/ | grep -q 'served by Quadlet'"
  t "systemd restarts the container if it dies" bash -c "pid=\$(systemctl show -P MainPID notes); kill -9 \$pid; for _ in \$(seq 1 20); do sleep 1; systemctl is-active -q notes && [ \"\$(systemctl show -P MainPID notes)\" != \$pid ] && curl -s --max-time 2 http://localhost:8091/ | grep -q Quadlet && exit 0; done; exit 1"
}
