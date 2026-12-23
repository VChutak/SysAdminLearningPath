#!/usr/bin/env bash
# w.sh SCRIPT ARGS...: run one of the lab scripts inside the container.
# ./w.sh join.sh alice    ./w.sh scan.sh bob    ./w.sh bash (a shell)
s=${1:?usage: w.sh SCRIPT ARGS...}; shift
[ "$s" = bash ] && exec docker exec -it -w /lab wifi bash
exec docker exec -w /lab wifi "./$s" "$@"
