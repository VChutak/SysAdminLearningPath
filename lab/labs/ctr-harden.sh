# title: Run a locked-down container
# machine: ubuntu
setup() {
  podman rm -f web >/dev/null 2>&1; lab_base_image
  mkdir -p /srv/ctr-web; echo "served from a locked-down container" > /srv/ctr-web/index.html
  echo "Image: localhost/lab-base (busybox). Web server: httpd -f -p 8080 -h /www"
}
check() {
  local i="podman inspect web --format"
  t "a container named web is running" bash -c "[ \"\$($i '{{.State.Running}}')\" = true ]"
  t "curl http://localhost:8089/ returns the page from /srv/ctr-web" bash -c "curl -s --max-time 3 http://localhost:8089/ | grep -q 'locked-down container'"
  t "/srv/ctr-web is mounted read-only at /www" bash -c "podman inspect web | jq -e '.[0].Mounts[] | select(.Source==\"/srv/ctr-web\" and .Destination==\"/www\" and .RW==false)'"
  t "its root filesystem is read-only" bash -c "[ \"\$($i '{{.HostConfig.ReadonlyRootfs}}')\" = true ]"
  t "it runs with no capabilities at all" bash -c "[ -z \"\$($i '{{range .EffectiveCaps}}{{.}}{{end}}')\" ]"
  t "memory is capped at 64M" bash -c "[ \"\$($i '{{.HostConfig.Memory}}')\" = \$((64*1024*1024)) ]"
  t "it may run at most 50 processes" bash -c "[ \"\$($i '{{.HostConfig.PidsLimit}}')\" = 50 ]"
}
