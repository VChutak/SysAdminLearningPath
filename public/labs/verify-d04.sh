#!/usr/bin/env bash
# Capstone check for D04 - Web Servers and Reverse Proxies.
# Reads nginx's configuration and sends test requests. Check 7 reloads nginx
# five times (that is the test); set NO_RELOAD=1 to skip it.
# Settings (environment variables, with defaults):
#   SITE=shop.lab.test  HTTP=http://127.0.0.1:80  HTTPS=https://127.0.0.1:443
#   CA=               (CA file for your lab certificate; empty: -k is used)
#   API=/api/         (rate-limited location)   CACHED=/        (cached location)
#   LOG=/var/log/nginx/access.json.log          (JSON access log)
set -u
SITE=${SITE:-shop.lab.test}
HTTP=${HTTP:-http://127.0.0.1:80}
HTTPS=${HTTPS:-https://127.0.0.1:443}
API=${API:-/api/}
CACHED=${CACHED:-/}
LOG=${LOG:-/var/log/nginx/access.json.log}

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
if ! need curl || ! need nginx; then echo "curl and nginx are required"; exit 2; fi
unset http_proxy https_proxy HTTP_PROXY HTTPS_PROXY
host=${HTTPS#https://}; host=${host%%/*}
port=${host##*:}; ip=${host%:*}
TLS=(--resolve "$SITE:$port:$ip")
if [ -n "${CA:-}" ]; then TLS+=(--cacert "$CA"); else TLS+=(-k); fi
URL="https://$SITE:$port"
conf=$(sudo nginx -T 2>/dev/null)

# 1. upstream, keepalive, timeouts, passive health checks, catch-all
probs=()
grep -qE '^\s*upstream ' <<<"$conf" || probs+=("no upstream block")
grep -qE '(^|[;{[:space:]])keepalive [0-9]+' <<<"$conf" || probs+=("no upstream keepalive")
grep -qE 'proxy_http_version 1\.1' <<<"$conf" || probs+=("proxy_http_version 1.1 missing (needed for keepalive)")
grep -qE 'proxy_(read|connect)_timeout' <<<"$conf" || probs+=("no proxy timeouts set")
grep -qE 'max_fails=' <<<"$conf" || probs+=("no max_fails on upstream servers")
if [ ${#probs[@]} -eq 0 ]; then pass 1 "upstream with keepalive, timeouts and passive health checks"
else fail 1 "upstream configuration" "$(IFS=';'; echo "${probs[*]}")"; fi

# 2. unknown host names are dropped
curl -s -o /dev/null -H "Host: nobody.invalid" "$HTTP/" ; rc=$?
if [ "$rc" = 52 ]; then pass 2 "unknown Host gets an empty reply (default_server with return 444)"
else fail 2 "catch-all server" "a request for an unknown host got curl exit $rc, expected 52 (empty reply)"; fi

# 3. TLS, redirect, HSTS and headers on every path
probs=()
echo | openssl s_client -connect "$ip:$port" -servername "$SITE" -tls1_2 2>/dev/null | grep -q '^New, TLSv1.2' || probs+=("TLS 1.2 handshake failed")
loc=$(curl -s -o /dev/null -w '%{redirect_url}' -H "Host: $SITE" "$HTTP/x?y=1")
[[ "$loc" == https://* && "$loc" == *"/x?y=1" ]] || probs+=("HTTP does not redirect to HTTPS keeping path and query (got '$loc')")
for p in / /no-such-page-404; do
  h=$(curl -s -o /dev/null -D - "${TLS[@]}" "$URL$p" | tr '[:upper:]' '[:lower:]')
  for want in strict-transport-security x-content-type-options content-security-policy; do
    grep -q "^$want:" <<<"$h" || probs+=("$want missing on $p")
  done
done
if [ ${#probs[@]} -eq 0 ]; then pass 3 "TLS works, HTTP redirects, security headers on normal and error pages"
else fail 3 "TLS and headers" "$(IFS=';'; echo "${probs[*]}")"; fi

# 4. rate limit and cache
codes=$(for _ in $(seq 30); do curl -s -o /dev/null -w '%{http_code}\n' "${TLS[@]}" "$URL$API"; done | sort | uniq -c)
c1=$(curl -s -o /dev/null -D - "${TLS[@]}" "$URL$CACHED" | grep -i '^x-cache-status' | tr -d '\r')
c2=$(curl -s -o /dev/null -D - "${TLS[@]}" "$URL$CACHED" | grep -i '^x-cache-status' | tr -d '\r')
probs=()
grep -q ' 429$' <<<"$codes" || probs+=("30 rapid requests to $API got no 429 ($(tr '\n' ' ' <<<"$codes"))")
grep -qi 'HIT' <<<"$c2" || probs+=("second request to $CACHED was not a cache HIT ('${c1:-no header}', '${c2:-no header}')")
if [ ${#probs[@]} -eq 0 ]; then pass 4 "rate limit returns 429; repeat request is a cache HIT"
else fail 4 "rate limit and cache" "$(IFS=';'; echo "${probs[*]}")"; fi

# 5. JSON log with upstream fields, covered by logrotate
probs=()
if [ -r "$LOG" ]; then
  tail -n 1 "$LOG" | jq -e 'has("upstream_addr") and has("request_time")' >/dev/null 2>&1 || probs+=("last line of $LOG is not JSON with upstream_addr and request_time")
  covered=0
  # the path patterns in front of each "{" in the logrotate configuration
  while read -r pat; do
    # shellcheck disable=SC2053  # the pattern must stay a glob
    [[ "$LOG" == $pat ]] && covered=1
  done < <(cat /etc/logrotate.conf /etc/logrotate.d/* 2>/dev/null | grep -E '^[^#[:space:]][^{]*\{' | sed 's/{.*//' | tr ' ' '\n' | grep '^/')
  [ "$covered" = 1 ] || probs+=("logrotate does not cover $LOG (name it *.log or add it)")
else probs+=("cannot read $LOG"); fi
if [ ${#probs[@]} -eq 0 ]; then pass 5 "JSON access log with upstream fields, rotated by logrotate"
else fail 5 "access log" "$(IFS=';'; echo "${probs[*]}")"; fi

# 6. the same routing in another proxy: yours to show
if need caddy || need haproxy; then skip 6 "Caddy or HAProxy rebuild" "compare it yourself, then tick it on the page"
else skip 6 "Caddy or HAProxy rebuild" "neither caddy nor haproxy is installed"; fi

# 7. zero errors during reloads
if [ "${NO_RELOAD:-0}" = 1 ]; then skip 7 "reload test" "NO_RELOAD=1"
else
  out=$(mktemp)
  ( for _ in $(seq 500); do curl -s -o /dev/null -w '%{http_code}\n' "${TLS[@]}" "$URL$CACHED"; done > "$out" ) &
  bg=$!
  for _ in 1 2 3 4 5; do sudo nginx -s reload; sleep 0.4; done
  wait "$bg"
  bad=$(grep -cv '^2' "$out")
  if [ "$bad" = 0 ]; then pass 7 "500 requests during 5 reloads, no errors (now stop a backend and show the site still answers)"
  else fail 7 "reload test" "$bad of 500 requests failed during reloads: $(sort "$out" | uniq -c | tr '\n' ' ')"; fi
  rm -f "$out"
fi

summary d04
