#!/usr/bin/env bash
# scan.sh DEVICE: the networks a device can hear. * marks the one it is on.
cd "$(dirname "$0")"; . ./lib.sh
c=${1:?usage: scan.sh DEVICE}; need_client "$c"
echo "  BSSID              FREQ      CH   SIGNAL     SECURITY                PMF       SSID"
in_ns "$c" iw dev "${DEV[$c]}" scan | awk '
  function out() { ch = (f < 3000) ? (f-2407)/5 : (f < 5900) ? (f-5000)/5 : (f-5950)/5
    printf "%1s %-17s %5d MHz  %-3d %6s dBm  %-22s  %-8s  %s\n", a, b, f, ch, s, sec, pmf, ssid }
  /^BSS / { if (b) out(); b = substr($2,1,17); a = ($0 ~ /associated/) ? "*" : ""; sec = "open"; pmf = "-"; ssid = "" }
  /\tfreq:/ { f = $2 + 0 }
  /\tsignal:/ { s = $2 + 0 }
  /^\tSSID:/ { ssid = substr($0, index($0, ":") + 2) }
  /Authentication suites:/ { sec = $0; sub(/.*suites: /, "", sec) }
  /MFP-required/ { pmf = "required"; next } /MFP-capable/ { pmf = "optional" }
  END { if (b) out() }'
