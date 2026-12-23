#!/usr/bin/env bash
# n.sh DEVICE COMMAND...: run a command on a device. "office" is the
# access points and gateway.
cd "$(dirname "$0")"; . ./lib.sh
c=${1:?usage: n.sh DEVICE|office COMMAND...}; shift
[ "$c" = office ] && exec "$@"
need_client "$c"; exec ip netns exec "$c" "$@"
