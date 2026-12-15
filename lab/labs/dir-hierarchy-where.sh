# title: Where does it live?
# machine: ubuntu
WHERE=/root/answers/where.txt
# answer KEY EXPECTED: the KEY= line of where.txt is EXPECTED (a trailing slash is fine)
answer() { [ "$(sed -n "s/^$1=//p" "$WHERE" | head -n1 | sed 's:/*$::')" = "$2" ]; }
check() {
  t "/root/answers/where.txt exists" test -s "$WHERE"
  t "nginx_config= the directory with nginx's configuration" answer nginx_config /etc/nginx
  t "nginx_logs= the directory nginx writes its logs to" answer nginx_logs /var/log/nginx
  t "ls_package= the package that installed /usr/bin/ls" answer ls_package coreutils
  t "cpu_model_file= the file the kernel uses to describe the CPUs" answer cpu_model_file /proc/cpuinfo
}
