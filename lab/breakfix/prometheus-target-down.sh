# title: The node dashboard went blank
# machine: ubuntu
# hint: Ask Prometheus what it sees: curl -s localhost:9090/api/v1/targets | jq '.data.activeTargets[] | {job: .labels.job, health, lastError}'. Or the Targets page at :9090/targets.
# hint: The error says connection refused on localhost:9100. Is anything listening there? ss -ltnp | grep node. Where did the exporter go, and who changed that?
# hint: /etc/default/prometheus-node-exporter sets ARGS with a new --web.listen-address. Either put the exporter back on :9100 or point the scrape target in /etc/prometheus/prometheus.yml at the new port, then restart the one you changed and check promtool check config.
do_break() {
  systemctl stop prometheus prometheus-node-exporter 2>/dev/null
  printf 'global:\n  scrape_interval: 5s\n\nscrape_configs:\n  - job_name: node\n    static_configs:\n      - targets: ["localhost:9100"]\n' > /etc/prometheus/prometheus.yml
  # "moved it off the default port" during a security review, nothing else updated
  echo 'ARGS="--web.listen-address=127.0.0.1:9187"' > /etc/default/prometheus-node-exporter
  systemctl enable -q --now prometheus-node-exporter prometheus
}
verify() {
  t "Prometheus and node exporter are running" bash -c "systemctl is-active -q prometheus && systemctl is-active -q prometheus-node-exporter"
  t "the config is valid" promtool check config /etc/prometheus/prometheus.yml
  t "the node target is up (waiting up to 30 s)" bash -c "for _ in \$(seq 30); do curl -s localhost:9090/api/v1/targets | jq -e '[.data.activeTargets[] | select(.labels.job == \"node\")] | length > 0 and all(.health == \"up\")' >/dev/null && exit 0; sleep 1; done; exit 1"
  t "node metrics are actually arriving (node_load1 has a value)" bash -c "curl -s localhost:9090/api/v1/query --data-urlencode 'query=node_load1' | jq -e '.data.result | length > 0' >/dev/null"
}
