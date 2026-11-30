#!/usr/bin/env bash
# Smoke hook of the standards pr-preview add-on, configured in
# .github/pr-preview.json. It runs the preview image the way prod-2's preview
# engine does: migrations and the sample-data seed as one-shot containers with
# only DATABASE_URL and HOME, then the app, all under a preview UID on a
# read-only root. Every redeploy runs migrations and the seed again, so both
# run twice here.
set -euo pipefail

: "${PR_PREVIEW_APP_IMAGE:?}" "${PR_PREVIEW_MIGRATION_IMAGE:?}"
: "${PR_PREVIEW_DATABASE_URL:?}" "${PR_PREVIEW_URL:?}"

# prod-2 overrides the image's user with the UID and GID 200000 plus the
# preview's slot, so the image must work for a UID it doesn't know.
preview_user=200000:200000
host_constraints=(
  --user="$preview_user"
  --read-only
  '--tmpfs=/tmp:rw,noexec,nosuid,nodev,size=64m'
  --cap-drop=ALL
  --security-opt=no-new-privileges
  --pids-limit=128
)

run_once() {
  docker run --rm --network host "${host_constraints[@]}" --memory=384m \
    --env DATABASE_URL="$PR_PREVIEW_DATABASE_URL" --env HOME=/tmp \
    "$PR_PREVIEW_MIGRATION_IMAGE" "$@"
}

for _ in 1 2; do
  run_once bun run db:migrate:deploy
done

# The first seed fills the empty database, and the second must leave it alone.
for expected in 'Beispieldaten angelegt' 'bereits App-Daten'; do
  output=$(run_once bun run db:seed:preview)
  printf '%s\n' "$output"
  grep --quiet --fixed-strings "$expected" <<<"$output"
done

port=3000
container=pr-preview-smoke-app
trap 'docker rm --force "$container" >/dev/null 2>&1 || true' EXIT
docker run --detach --name "$container" --network host \
  "${host_constraints[@]}" --memory=768m \
  --env HOME=/tmp \
  --env NODE_ENV=production \
  --env PORT="$port" \
  --env DATABASE_URL="$PR_PREVIEW_DATABASE_URL" \
  --env BETTER_AUTH_SECRET=0000000000000000000000000000000000000000000000000000000000000000 \
  --env BETTER_AUTH_URL="$PR_PREVIEW_URL" \
  --env GITHUB_CLIENT_ID=preview-inert \
  --env GITHUB_CLIENT_SECRET=preview-inert \
  --env GITHUB_ALLOWED_ACCOUNT_ID=1 \
  "$PR_PREVIEW_APP_IMAGE" >/dev/null

response=
for _ in $(seq 1 120); do
  if response=$(curl --fail --silent --show-error "http://127.0.0.1:$port/api/healthz" 2>/dev/null); then
    break
  fi
  if [ "$(docker inspect "$container" --format '{{.State.Running}}')" != true ]; then
    break
  fi
  sleep 0.25
done
if [ "$(jq -r .status <<<"${response:-null}" 2>/dev/null)" != ok ]; then
  echo "::error::The preview app did not report a healthy /api/healthz"
  docker logs "$container" || true
  exit 1
fi

# The sign-in redirect must send GitHub back to the preview's own HTTPS
# callback, which the preview OAuth app accepts for every preview host.
host=${PR_PREVIEW_URL#https://}
callback=$(curl --fail --silent --show-error \
  -H 'Content-Type: application/json' \
  -H "Origin: $PR_PREVIEW_URL" \
  -H "Host: $host" \
  --data '{"provider":"github","callbackURL":"/"}' \
  "http://127.0.0.1:$port/api/auth/sign-in/social")
jq --exit-status --arg callback "$PR_PREVIEW_URL/api/auth/callback/github" \
  '.url | select(startswith("https://github.com/login/oauth/authorize?"))
    | split("?")[1] | split("&") | map(select(startswith("redirect_uri=")))
    | . == ["redirect_uri=" + ($callback | @uri)]' <<<"$callback" >/dev/null
