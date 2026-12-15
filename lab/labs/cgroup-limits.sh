# title: Cap a service's CPU, memory and open files
# machine: ubuntu
setup() {
  printf '[Unit]\nDescription=Report builder\n\n[Service]\nExecStart=/bin/sleep infinity\n' > /usr/lib/systemd/system/report-builder.service
  rm -rf /etc/systemd/system/report-builder.service.d; systemctl daemon-reload; systemctl restart report-builder
}
check() {
  local s=report-builder
  t "CPUQuota is 20% (CPUQuotaPerSecUSec=200ms)" bash -c "[ \"\$(systemctl show $s -p CPUQuotaPerSecUSec --value)\" = 200ms ]"
  t "MemoryMax is 256M" bash -c "[ \"\$(systemctl show $s -p MemoryMax --value)\" = \$((256*1024*1024)) ]"
  t "LimitNOFILE is 8192" bash -c "[ \"\$(systemctl show $s -p LimitNOFILE --value)\" = 8192 ]"
  t "the running process has the new open-files limit (restarted after the change)" bash -c "grep -E '^Max open files +8192' /proc/\$(systemctl show $s -p MainPID --value)/limits"
  t "set in a drop-in, not by editing the unit in /usr/lib" bash -c "ls /etc/systemd/system/$s.service.d/*.conf && ! grep -qE 'CPUQuota|MemoryMax' /usr/lib/systemd/system/$s.service"
}
