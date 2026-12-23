#!/usr/bin/env bash
# drift.sh [r1|r2]: compare each router's running config with its intended
# config in intended/ (the source of truth, kept in git). Lines starting with
# - are intended but missing on the device; + are on the device but not intended.
cd "$(dirname "$0")"; . ./lib.sh
rc=0
for r in ${1:-r1 r2}; do
  if d=$(diff -u --label "intended/$r.conf" --label "$r running-config" <(norm < intended/$r.conf) <(running $r | norm)); then
    echo "$r: matches intended/$r.conf"
  else
    echo "$d"; rc=1
  fi
done
exit $rc
