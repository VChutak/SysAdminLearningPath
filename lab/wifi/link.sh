#!/usr/bin/env bash
# link.sh DEVICE: what the device is connected to, how, and its address.
cd "$(dirname "$0")"; . ./lib.sh
c=${1:?usage: link.sh DEVICE}; need_client "$c"; d=${DEV[$c]}
in_ns "$c" iw dev "$d" link | grep -vE 'bss flags|dtim|beacon int'
in_ns "$c" wpa_cli -p /run/wpa-$c -i "$d" status 2>/dev/null | grep -E '^(wpa_state|key_mgmt|pairwise_cipher|pmf|EAP state|selectedMethod)='
in_ns "$c" ip -br -4 addr show dev "$d"
