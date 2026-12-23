#!/usr/bin/env bash
# reach.sh: test who can reach what through r1 and print a matrix.
# Run after changing the ACL: ./reach.sh
cd "$(dirname "$0")"
t() {  # t FROM HOST PORT LABEL
  if ./n.sh "$1" nc -z -w 2 "$2" "$3" 2>/dev/null; then r=open; else r=blocked; fi
  printf '%-5s -> %-17s %-12s %s\n' "$1" "$2:$3" "$4" "$r"
}
t h1   10.20.20.10 80   "web server"
t h1   10.20.20.10 22   "server SSH"
t h1   10.20.20.10 5432 "database"
t h1   10.20.10.1  22   "r1 SSH"
t mgmt 10.20.20.10 22   "server SSH"
t mgmt 10.20.20.10 5432 "database"
t mgmt 10.20.99.1  22   "r1 SSH"
