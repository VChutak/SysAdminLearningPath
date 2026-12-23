#!/usr/bin/env bash
# up.sh: build the image, load the simulated radios on this machine, move them
# into the lab container and build the office. Needs sudo for the kernel module.
set -euo pipefail
cd "$(dirname "$0")"
if ! lsmod | grep -q '^mac80211_hwsim'; then
  sudo modprobe mac80211_hwsim radios=7 || {
    echo "mac80211_hwsim is missing. Fedora: sudo dnf install kernel-modules-internal-\$(uname -r)"
    echo "Ubuntu: sudo apt install linux-modules-extra-\$(uname -r)"; exit 1; }
fi
docker build -q -t wifi-lab:lab image >/dev/null
docker rm -f wifi >/dev/null 2>&1 || true
dbg=(); sudo test -d /sys/kernel/debug/ieee80211 && dbg=(-v /sys/kernel/debug/ieee80211:/hwsim-debug)
# NET_ADMIN and NET_RAW for radios, bridges and nftables; SYS_ADMIN for the
# per-device network namespaces. The radios stay simulated: nothing transmits.
docker run -d --name wifi --hostname wifi --network none \
  --cap-add NET_ADMIN --cap-add NET_RAW --cap-add SYS_ADMIN \
  --security-opt systempaths=unconfined "${dbg[@]}" \
  -v "$PWD":/lab:ro wifi-lab:lab >/dev/null
pid=$(docker inspect -f '{{.State.Pid}}' wifi)
for i in 0 1 2 3 4 5 6; do
  sudo iw phy "$(cat /sys/class/net/wlan$i/phy80211/name)" set netns "$pid"
done
sudo ip link set hwsim0 netns "$pid"
docker exec wifi bash /lab/topo.sh
echo "ready: ./w.sh SCRIPT ARGS..., for example ./w.sh join.sh alice"
