#!/bin/sh
# router-shell.sh ROUTER: what netops gets on SSH login to a router. With a
# command ("ssh r1 'show running-config'") it runs that one command, like a
# real device; without one it opens the interactive CLI.
if [ -n "$SSH_ORIGINAL_COMMAND" ]; then
  exec /usr/bin/vtysh -N "$1" -c "$SSH_ORIGINAL_COMMAND"
fi
exec /usr/bin/vtysh -N "$1"
