# title: Count only the errors
# machine: ubuntu
setup() {
  mkdir -p /root/practice /root/answers; rm -f /root/answers/errcount.txt
  local n=$((RANDOM % 20 + 5))
  { echo '#!/bin/bash'; echo "for i in \$(seq 1 40); do echo \"processed item \$i\"; [ \$((i % 3)) -eq 0 ] && [ \$i -le $((n * 3)) ] && echo \"cannot read item \$i\" >&2; done; exit 0"; } > /root/practice/batch.sh
  chmod 755 /root/practice/batch.sh
}
check() {
  local exp; exp=$(/root/practice/batch.sh 2>&1 >/dev/null | wc -l)
  t "/root/answers/errcount.txt holds the number of lines batch.sh prints on stderr" bash -c "[ \"\$(tr -dc 0-9 < /root/answers/errcount.txt)\" = $exp ]"
}
