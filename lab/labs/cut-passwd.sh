# title: Users with a login shell
# machine: ubuntu
check() {
  t "bash-users.txt: names of accounts whose shell is /bin/bash, sorted" bash -c "diff -q /root/answers/bash-users.txt <(awk -F: '\$7==\"/bin/bash\"{print \$1}' /etc/passwd | sort)"
}
