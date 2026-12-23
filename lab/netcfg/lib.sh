# Shared by the lab scripts.
SSH=(ssh -F /var/lab/ssh_config -o LogLevel=ERROR)
# The running config of a router, without the banner lines vtysh adds.
running() {
  "${SSH[@]}" "$1" 'show running-config' 2>/dev/null |
    sed -e '/^Building configuration/d' -e '/^Current configuration:/d' -e '/^% Can.t open/d' |
    sed -e '1{/^$/d}'
}
# cli ROUTER "command" "command" ...: run CLI commands on a router as someone
# logged in to it (inside its own hostname, so "write memory" saves it right).
cli() {
  local r=$1 a=(); shift
  for c in "$@"; do a+=(-c "$c"); done
  ip netns exec "$r" unshare --uts bash -c 'hostname "$1"; shift; exec vtysh -N "$@"' _ "$r" "$r" "${a[@]}"
}
# Config lines that carry no meaning in a comparison.
norm() { grep -v -e '^!$' -e '^$' -e '^end$'; }
