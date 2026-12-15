# title: Prometheus: scrape, alert, and test the alert
# machine: ubuntu
setup() {
  systemctl stop prometheus prometheus-node-exporter 2>/dev/null; systemctl disable -q prometheus prometheus-node-exporter 2>/dev/null
  rm -rf /etc/prometheus/rules /var/lib/prometheus/metrics2; mkdir -p /etc/prometheus/rules
  cat > /etc/prometheus/prometheus.yml <<'Y'
# Starting point: Prometheus scrapes only itself.
global:
  scrape_interval: 1m

scrape_configs:
  - job_name: prometheus
    static_configs:
      - targets: ["localhost:9090"]
Y
  echo "Config: /etc/prometheus/prometheus.yml. Rules and tests go in /etc/prometheus/rules/."
}
check() {
  local api=http://localhost:9090/api/v1
  t "promtool check config accepts prometheus.yml" promtool check config /etc/prometheus/prometheus.yml
  t "node_exporter and prometheus are running and enabled" bash -c "for s in prometheus-node-exporter prometheus; do systemctl is-active -q \$s && systemctl is-enabled -q \$s || exit 1; done"
  t "the job node scrapes localhost:9100 and is up" bash -c "for _ in \$(seq 1 20); do [ \"\$(curl -s $api/targets | jq -r '.data.activeTargets[] | select(.labels.job==\"node\") | .health')\" = up ] && exit 0; sleep 2; done; exit 1"
  t "the alert NodeDown is loaded, with for: 30s" bash -c "curl -s $api/rules | jq -e '.data.groups[].rules[] | select(.name==\"NodeDown\" and .duration==30)'"
  t "rules are evaluated every 15s (evaluation_interval)" bash -c "curl -s $api/status/config | jq -r .data.yaml | grep -qE 'evaluation_interval: 15s'"
  t "promtool test rules passes your test in /etc/prometheus/rules/node_test.yml" bash -c "cd /etc/prometheus/rules && promtool test rules node_test.yml"
  systemctl stop prometheus-node-exporter
  t "with node_exporter stopped, NodeDown goes pending or firing" bash -c "for _ in \$(seq 1 45); do curl -s $api/alerts | jq -e '.data.alerts[] | select(.labels.alertname==\"NodeDown\" and (.state==\"pending\" or .state==\"firing\"))' >/dev/null && exit 0; sleep 2; done; exit 1"
  systemctl start prometheus-node-exporter
}
