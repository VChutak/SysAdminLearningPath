#!/usr/bin/env bash
# Capstone check for D05 - Containers in Depth. Read-only except for short-lived
# test containers it starts and removes.
# Usage: verify-d05.sh <project-dir> <image@sha256:digest> [cosign.pub] [sbom-file]
set -u
DIR=${1:?project directory}
IMG=${2:?image reference with digest}
PUB=${3:-$DIR/cosign.pub}
SBOM=${4:-}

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
need docker || { echo "docker is required"; exit 2; }
cd "$DIR" || exit 2
DF=${DOCKERFILE:-Dockerfile}

# 1. Dockerfile quality
froms=$(grep -ciE '^FROM ' "$DF" 2>/dev/null || echo 0)
user=$(grep -iE '^USER ' "$DF" | tail -1 | awk '{print $2}')
last=$(grep -iE '^(CMD|ENTRYPOINT) ' "$DF" | tail -1)
probs=()
[ "$froms" -ge 2 ] || probs+=("only $froms FROM line (not multi-stage)")
[ -f .dockerignore ] || probs+=("no .dockerignore")
[[ "${user%%:*}" =~ ^[0-9]+$ ]] && [ "${user%%:*}" != 0 ] || probs+=("USER is not a numeric non-root id ('${user:-none}')")
[[ "$last" == *"["* ]] || probs+=("CMD/ENTRYPOINT is not exec form")
docker build --check -f "$DF" . >/tmp/d05-check.log 2>&1 || probs+=("docker build --check reports warnings (see /tmp/d05-check.log)")
if [ ${#probs[@]} -eq 0 ]; then pass 1 "Dockerfile: multi-stage, .dockerignore, numeric USER, exec form, clean --check"
else fail 1 "Dockerfile" "$(IFS=';'; echo "${probs[*]}")"; fi

# 2. stops quickly
c=$(docker run -d "$IMG" 2>/dev/null)
if [ -n "$c" ]; then
  sleep 2
  t0=$(date +%s%N); docker stop "$c" >/dev/null; t1=$(date +%s%N); docker rm "$c" >/dev/null
  ms=$(( (t1 - t0) / 1000000 ))
  if [ "$ms" -lt 1000 ]; then pass 2 "docker stop took ${ms} ms"
  else fail 2 "docker stop took ${ms} ms" "PID 1 ignores SIGTERM: handle it in the app or use an init"; fi
else fail 2 "container did not start" "docker run $IMG failed"; fi

# 3. hardened run
c=$(docker run -d --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges "$IMG" 2>/dev/null)
sleep 3
if [ -n "$c" ] && [ "$(docker inspect -f '{{.State.Running}}' "$c" 2>/dev/null)" = true ]; then pass 3 "runs with --read-only, --cap-drop ALL, no-new-privileges"
else fail 3 "hardened run" "the container exits; check 'docker logs' for what it tries to write or which capability it needs"; fi
[ -n "$c" ] && docker rm -f "$c" >/dev/null 2>&1

# 4. multi-arch, by digest
plats=$(docker buildx imagetools inspect "$IMG" 2>/dev/null | awk '/Platform:/ {print $2}')
if [[ "$IMG" == *@sha256:* ]] && grep -q linux/amd64 <<<"$plats" && grep -q linux/arm64 <<<"$plats"; then pass 4 "image is referenced by digest and has amd64 and arm64"
else fail 4 "multi-arch by digest" "need a ref like registry/app@sha256:... whose index lists linux/amd64 and linux/arm64"; fi

# 5. SBOM, scan, signature
probs=()
if [ -n "$SBOM" ]; then [ -s "$SBOM" ] || probs+=("SBOM file $SBOM missing"); else probs+=("no SBOM file given (4th argument)"); fi
if need trivy; then trivy image -q --ignore-unfixed --severity HIGH,CRITICAL --exit-code 1 "$IMG" >/dev/null 2>&1 || probs+=("trivy: fixable HIGH/CRITICAL findings")
else probs+=("trivy not installed"); fi
if need cosign; then cosign verify --key "$PUB" "$IMG" >/dev/null 2>&1 || probs+=("cosign verify failed with $PUB")
else probs+=("cosign not installed"); fi
if [ ${#probs[@]} -eq 0 ]; then pass 5 "SBOM present, no fixable HIGH/CRITICAL, signature verifies"
else fail 5 "SBOM, scan and signature" "$(IFS=';'; echo "${probs[*]}")"; fi

# 6. compose file
if cfg=$(docker compose config --format json 2>/dev/null); then
  probs=()
  [ "$(jq '[.services[] | select(.healthcheck)] | length' <<<"$cfg")" -ge 2 ] || probs+=("fewer than two services with a health check")
  [ "$(jq '.volumes // {} | length' <<<"$cfg")" -ge 1 ] || probs+=("no named volume")
  [ "$(jq '[.networks // {} | .[] | select(.internal == true)] | length' <<<"$cfg")" -ge 1 ] || probs+=("no internal network")
  [ "$(jq '[.services[].ports[]? | select((.host_ip // "") != "127.0.0.1")] | length' <<<"$cfg")" -eq 0 ] || probs+=("a port is published on all interfaces")
  if [ ${#probs[@]} -eq 0 ]; then pass 6 "compose: health checks, named volume, internal network, localhost-only ports"
  else fail 6 "compose.yaml" "$(IFS=';'; echo "${probs[*]}")"; fi
else fail 6 "compose.yaml" "docker compose config failed in $DIR"; fi

# 7. log limits (the backup and restore is yours to show)
if jq -e '."log-opts"."max-size" // (."log-driver" == "local" or ."log-driver" == "journald")' /etc/docker/daemon.json >/dev/null 2>&1; then pass 7 "daemon.json limits container logs (then show your tested volume restore)"
else fail 7 "log limits" "set log-opts max-size/max-file or the local/journald driver in /etc/docker/daemon.json"; fi

summary d05
