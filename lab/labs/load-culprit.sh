# title: What is causing the load?
# machine: ubuntu
setup() {
  local names=(report-indexer cache-warmer thumbnail-worker metrics-shipper) hog i
  hog=${names[$((RANDOM % 4))]}
  echo "$hog" > "$LAB_STATE/load.hog"
  for i in "${names[@]}"; do
    if [ "$i" = "$hog" ]; then body='while :; do :; done'; else body='while :; do sleep 5; done'; fi
    printf '[Unit]\nDescription=%s\n\n[Service]\nExecStart=/bin/bash -c "%s"\n\n[Install]\nWantedBy=multi-user.target\n' "$i" "$body" > "/etc/systemd/system/$i.service"
  done
  systemctl daemon-reload
  for i in "${names[@]}"; do systemctl enable "$i" >/dev/null 2>&1; systemctl restart "$i"; done
  rm -f /root/answers/culprit.txt; mkdir -p /root/answers
}
check() {
  local hog; hog=$(cat "$LAB_STATE/load.hog")
  t "/root/answers/culprit.txt names the service that burns the CPU" bash -c "grep -qw '$hog' /root/answers/culprit.txt"
  t "that service is stopped" bash -c "! systemctl is-active -q $hog"
  t "and will not start again at boot (disabled)" bash -c "! systemctl is-enabled -q $hog"
  t "the other three services are still running" bash -c "for s in report-indexer cache-warmer thumbnail-worker metrics-shipper; do [ \$s = $hog ] && continue; systemctl is-active -q \$s || exit 1; done"
}
