# Shared by the lab scripts: which radio belongs to which device.
declare -A DEV=([alice]=wlan2 [bob]=wlan3 [guest1]=wlan4 [guest2]=wlan5 [printer]=wlan6)
in_ns() { local c=$1; shift; ip netns exec "$c" "$@"; }
need_client() { [ -n "${DEV[$1]:-}" ] || { echo "unknown device '$1' (alice bob guest1 guest2 printer)"; exit 1; }; }
# Names for the lab's MAC addresses, so captures read like the floor plan.
name_of() {
  case $1 in
    02:00:00:00:00:00) echo ap1/Corp ;; 02:00:00:00:00:01) echo ap1/Guest ;;
    02:00:00:00:00:02) echo ap1/Office-Devices ;;
    02:00:00:00:01:00) echo ap2/Corp ;; 02:00:00:00:01:01) echo ap2/Guest ;;
    02:00:00:00:02:00) echo alice ;; 02:00:00:00:03:00) echo bob ;;
    02:00:00:00:04:00) echo guest1 ;; 02:00:00:00:05:00) echo guest2 ;;
    02:00:00:00:06:00) echo printer ;; *) echo "$1" ;;
  esac
}
# (Re)start the access points from their running configs in /var/lab.
aps_restart() {
  [ -f /run/hostapd.pid ] && kill "$(cat /run/hostapd.pid)" 2>/dev/null && sleep 1
  hostapd -B -P /run/hostapd.pid -f /var/log/wifi/ap.log /var/lab/hostapd-ap1.conf /var/lab/hostapd-ap2.conf >/dev/null
}
# The simulator controls (debugfs), used by radar.sh. up.sh mounts them at /hwsim-debug.
hwsim_dir() {
  local p; p=$(cat "/sys/class/net/$1/phy80211/name" 2>/dev/null || ip netns exec "$2" cat "/sys/class/net/$1/phy80211/name")
  for d in /hwsim-debug /sys/kernel/debug/ieee80211; do [ -d "$d/$p/hwsim" ] && { echo "$d/$p/hwsim"; return; }; done
  echo "the simulator controls are not mounted: on the host run 'sudo mount -t debugfs none /sys/kernel/debug', then ./down.sh and ./up.sh" >&2; return 1
}
