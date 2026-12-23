#!/usr/bin/env bash
# down.sh: remove the lab container (its radios return to this machine) and
# unload the simulated radios.
docker rm -f wifi >/dev/null 2>&1 && echo "lab container removed"
sleep 1; sudo modprobe -r mac80211_hwsim && echo "simulated radios unloaded"
