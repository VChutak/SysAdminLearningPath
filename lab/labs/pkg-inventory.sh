# title: A clean package inventory for a report
# machine: ubuntu
setup() { mkdir -p /root/answers; rm -f /root/answers/packages.txt; }
check() {
  t "packages.txt has one installed package name per line, sorted, no versions" bash -c "diff -q <(dpkg-query -W -f='\${db:Status-Abbrev} \${Package}\n' | awk '\$1==\"ii\"{print \$2}' | sort) /root/answers/packages.txt"
}
