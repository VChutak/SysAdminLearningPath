#!/usr/bin/env bash
# Capstone check for D03 - Networking for DevOps. Read-only probes.
# Settings (environment variables, with defaults):
#   SITE=shop.lab.test   URL=https://shop.lab.test   DNS=127.0.0.1 (your DNS server)
#   INTERNAL_SRC=        (a local source address that should get the internal answer)
#   CA=                  (your lab CA file)   HAPROXY_CFG=/etc/haproxy/haproxy.cfg
#   CLIENT_CERT= CLIENT_KEY=  (client certificate for the mTLS location)   ADMIN=/admin
#   WATCH=0              (seconds: send requests in a loop while you drain a backend)
set -u
SITE=${SITE:-shop.lab.test}
URL=${URL:-https://$SITE}
DNS=${DNS:-127.0.0.1}
ADMIN=${ADMIN:-/admin}
CFG=${HAPROXY_CFG:-/etc/haproxy/haproxy.cfg}

# ---- helpers: each check prints one line; the last line is the code to paste ----
PASSED=()
FAILED=()
pass() { PASSED+=("$1"); printf '\033[32mPASS\033[0m %s. %s\n' "$1" "$2"; }
fail() { FAILED+=("$1"); printf '\033[31mFAIL\033[0m %s. %s\n     -> %s\n' "$1" "$2" "$3"; }
skip() { printf '\033[33mSKIP\033[0m %s. %s (%s)\n' "$1" "$2" "$3"; }
need() { command -v "$1" >/dev/null 2>&1; }
summary() {
  local IFS=,
  echo
  echo "Paste this line into the capstone box on the spine page:"
  echo "CAPSTONE $1 PASS ${PASSED[*]:-none} FAIL ${FAILED[*]:-none}"
}
# ---- checks ----
if ! need curl || ! need dig || ! need openssl; then echo "curl, dig and openssl are required"; exit 2; fi
unset http_proxy https_proxy HTTP_PROXY HTTPS_PROXY
C=(-s -o /dev/null)
[ -n "${CA:-}" ] && C+=(--cacert "$CA")
hp=${URL#https://}; hp=${hp%%/*}; host=${hp%%:*}; port=443; [[ "$hp" == *:* ]] && port=${hp##*:}

# 1. HAProxy with health checks and forwardfor, nginx with TLS and HTTP/2 in front
probs=()
if [ -r "$CFG" ]; then
  haproxy -c -f "$CFG" >/dev/null 2>&1 || probs+=("haproxy -c reports errors")
  [ "$(grep -cE '^\s*server .* check' "$CFG")" -ge 3 ] || probs+=("fewer than three servers with 'check'")
  grep -q 'option forwardfor' "$CFG" || probs+=("option forwardfor missing")
  grep -q 'option httpchk' "$CFG" || probs+=("no HTTP health check (option httpchk)")
else probs+=("cannot read $CFG"); fi
ver=$(curl "${C[@]}" --http2 -w '%{http_version}' "$URL/")
[ "$ver" = 2 ] || probs+=("$URL did not answer over HTTP/2 (got '$ver')")
if [ ${#probs[@]} -eq 0 ]; then pass 1 "three checked backends behind HAProxy with forwardfor; nginx serves HTTP/2 over TLS"
else fail 1 "proxy chain" "$(IFS=';'; echo "${probs[*]}")"; fi

# 2. own DNS, 60 s TTL, split horizon
probs=()
ans=$(dig +noall +answer +time=2 +tries=1 @"$DNS" "$SITE" A 2>/dev/null | grep -v '^;')
ttl=$(awk 'NR==1{print $2}' <<<"$ans")
[ -n "$ans" ] || probs+=("no answer for $SITE from $DNS")
[[ "${ttl:-}" =~ ^[0-9]+$ ]] && [ "$ttl" -le 60 ] && [ "$ttl" -gt 0 ] || probs+=("TTL is '${ttl:-none}', expected 60 or less")
if [ -n "${INTERNAL_SRC:-}" ]; then
  internal=$(dig +short +time=2 +tries=1 -b "$INTERNAL_SRC" @"$DNS" "$SITE" A)
  [ "$internal" != "$(dig +short @"$DNS" "$SITE" A)" ] || probs+=("same answer from $INTERNAL_SRC: no split horizon")
else probs+=("INTERNAL_SRC not set, split horizon not tested"); fi
if [ ${#probs[@]} -eq 0 ]; then pass 2 "$DNS answers $SITE with TTL $ttl and a different internal answer"
else fail 2 "DNS" "$(IFS=';'; echo "${probs[*]}")"; fi

# 3. certificate from Pebble, renewal timer
issuer=$(echo | openssl s_client -connect "$host:$port" -servername "$SITE" 2>/dev/null | openssl x509 -noout -issuer 2>/dev/null)
timer=$(systemctl list-timers --all --no-legend 2>/dev/null | grep -iE 'acme|lego|certbot|renew' | head -1)
if grep -qi pebble <<<"$issuer" && [ -n "$timer" ]; then pass 3 "certificate issued by Pebble; renewal timer: $(awk '{print $(NF-1)}' <<<"$timer")"
else fail 3 "ACME certificate and renewal" "issuer: '${issuer:-none}'; renewal timer: '${timer:-none found}'"; fi

# 4. mutual TLS on the admin location
no=$(curl "${C[@]}" -w '%{http_code}' "$URL$ADMIN")
if [ -n "${CLIENT_CERT:-}" ] && [ -n "${CLIENT_KEY:-}" ]; then
  yes=$(curl "${C[@]}" -w '%{http_code}' --cert "$CLIENT_CERT" --key "$CLIENT_KEY" "$URL$ADMIN")
  if [ "$yes" = 200 ] && [ "$no" != 200 ]; then pass 4 "$ADMIN: $no without a client certificate, 200 with one"
  else fail 4 "mTLS" "$ADMIN without certificate: $no, with certificate: $yes (expected not-200, then 200)"; fi
else fail 4 "mTLS" "set CLIENT_CERT and CLIENT_KEY (without certificate the answer was $no)"; fi

# 5. expiry alert job
job=$( { systemctl list-timers --all --no-legend 2>/dev/null; crontab -l 2>/dev/null; cat /etc/cron.d/* 2>/dev/null; } | grep -iE 'cert|expir' | grep -viE 'certbot|lego|acme|renew' | head -1)
if [ -n "$job" ]; then pass 5 "an expiry check is scheduled: $(cut -c1-60 <<<"$job")"
else fail 5 "expiry alert" "no timer or cron job with 'cert' or 'expir' in its name (other than renewal)"; fi

# 6. zero-error drain
if [ "${WATCH:-0}" -gt 0 ]; then
  echo "Sending requests for ${WATCH} s: drain, restart and re-enable a backend now."
  end=$((SECONDS + WATCH)); ok=0; bad=0
  while [ "$SECONDS" -lt "$end" ]; do
    if [ "$(curl "${C[@]}" -m 5 -w '%{http_code}' "$URL/")" = 200 ]; then ok=$((ok + 1)); else bad=$((bad + 1)); fi
  done
  if [ "$bad" = 0 ]; then pass 6 "$ok requests during the drain, no errors"
  else fail 6 "drain" "$bad of $((ok + bad)) requests failed"; fi
else skip 6 "zero-error drain" "run again with WATCH=60 and drain a backend while it runs"; fi

# 7. five failures, one line per hop each: yours to write
skip 7 "five broken things" "write-up per failure, see Debugging a Request Hop by Hop"

summary d03
