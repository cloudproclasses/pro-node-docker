#!/usr/bin/env bash
# Runs ON THE SERVER. Called over SSH by .github/workflows/deploy.yml:
#
#   deploy.sh <image> [registry-user]      registry token, if any, on stdin
#
# Pulls <image>, restarts the stack with it, waits until the app is healthy and ready,
# and rolls back to the previously deployed image if it is not.
set -Eeuo pipefail

cd "$(dirname "$(readlink -f "$0")")"

IMAGE=${1:?usage: deploy.sh <image> [registry-user]}
REGISTRY_USER=${2:-}
STATE_FILE=.deployed_image
COMPOSE=(docker compose -f compose.prod.yaml)

log() { printf '[deploy] %s\n' "$*"; }

if [[ ! -s secrets/db_password.txt ]]; then
  log "missing $(pwd)/secrets/db_password.txt, see README \"Deployment\" for the one-time server setup"
  exit 1
fi

# Log in to the registry for this run only, so no credential is left on the server.
registry=${IMAGE%%/*}
if [[ -n $REGISTRY_USER ]]; then
  token=
  IFS= read -r token || true
  if [[ -n $token ]]; then
    printf '%s' "$token" | docker login "$registry" -u "$REGISTRY_USER" --password-stdin >/dev/null
    trap 'docker logout "$registry" >/dev/null 2>&1 || true' EXIT
  fi
  unset token
fi

previous=$(cat "$STATE_FILE" 2>/dev/null || true)

start() {
  export APP_IMAGE=$1
  "${COMPOSE[@]}" up -d --remove-orphans --wait --wait-timeout 180
}

ready() {
  "${COMPOSE[@]}" exec -T app node -e \
    "fetch('http://127.0.0.1:3000/readyz').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
}

log "pulling $IMAGE"
export APP_IMAGE=$IMAGE
"${COMPOSE[@]}" pull

log "starting $IMAGE (previous: ${previous:-none})"
if start "$IMAGE" && ready; then
  printf '%s\n' "$IMAGE" >"$STATE_FILE"
  log "deployed $IMAGE"
else
  log "new release failed its health or readiness check, recent app logs:"
  "${COMPOSE[@]}" logs --tail 100 app || true
  if [[ -n $previous && $previous != "$IMAGE" ]]; then
    log "rolling back to $previous"
    if start "$previous" && ready; then
      log "rollback to $previous succeeded"
    else
      log "ROLLBACK FAILED, the app is down, check the server"
    fi
  else
    log "no previous release to roll back to"
  fi
  exit 1
fi

# Keep the current and previous release images (for rollback), remove older ones.
repo=${IMAGE%:*}
docker image ls "$repo" --format '{{.Repository}}:{{.Tag}}' |
  grep -vxF -e "$IMAGE" -e "${previous:-$IMAGE}" |
  xargs -r docker image rm >/dev/null 2>&1 || true
docker image prune -f >/dev/null 2>&1 || true

"${COMPOSE[@]}" ps
