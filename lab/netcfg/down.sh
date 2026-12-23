#!/usr/bin/env bash
# down.sh: remove the lab container and everything it wrote.
docker rm -f netcfg >/dev/null 2>&1 && echo "lab container removed"
