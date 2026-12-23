#!/usr/bin/env bash
# n.sh [COMMAND...]: a shell on the automation server inside the lab container,
# or one command, for example ./n.sh ./drift.sh
[ $# -eq 0 ] && exec docker exec -it -w /lab netcfg bash
exec docker exec -w /lab netcfg "$@"
