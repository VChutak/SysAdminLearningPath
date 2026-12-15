# title: How much memory is really free?
# machine: ubuntu
check() {
  local f=/root/answers/memory.txt avail
  avail=$(awk '/^MemAvailable:/{print int($2/1024)}' /proc/meminfo)
  t "available_mib= MemAvailable in MiB (within 10%)" bash -c "v=\$(sed -n 's/^available_mib=//p' $f); [ -n \"\$v\" ] && [ \$((v * 10)) -ge $((avail * 9)) ] && [ \$((v * 10)) -le $((avail * 11)) ]"
  t "swap_mib= total swap in MiB (0 if none)" bash -c "[ \"\$(sed -n 's/^swap_mib=//p' $f)\" = \"\$(awk '/^SwapTotal:/{print int(\$2/1024)}' /proc/meminfo)\" ]"
  t "cached_is_free= yes or no: can most of buff/cache be given back to programs?" bash -c "grep -qix 'cached_is_free=yes' $f"
}
