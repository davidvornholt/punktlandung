#!/usr/bin/env bash
# Smoke hook of the standards pr-preview add-on, configured in
# .github/pr-preview.json. It runs the preview image the way prod-2's preview
# engine does: migrations and the sample-data seed as one-shot containers with
# only DATABASE_URL and HOME, then the app, all under a preview UID on a
# read-only root and as the preview's database owner, which is no superuser.
# Every redeploy runs migrations and the seed again, so both run twice here.
set -euo pipefail

: "${PR_PREVIEW_APP_IMAGE:?}"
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

case $PR_PREVIEW_DATABASE_URL in
  postgresql://*@127.0.0.1:5432/*) ;;
  *)
    echo "::error::Expected the scratch database at 127.0.0.1:5432"
    exit 1
    ;;
esac

# The scratch database URL names a superuser, which only does what prod-2's
# host does before it migrates: create the preview's owner login, which can't
# create roles or databases, its database, and the NOLOGIN role the
# migrations grant read access to. prod-2 also stops every statement after 60
# seconds. The statements run one at a time, because CREATE DATABASE can't run
# in the transaction of a multi-statement query.
owner=pr_preview_0
docker run --rm --network host "${host_constraints[@]}" \
  --env ADMIN_URL="$PR_PREVIEW_DATABASE_URL" --env HOME=/tmp \
  --env SETUP_STATEMENTS="CREATE ROLE $owner LOGIN PASSWORD 'preview' CONNECTION LIMIT 8
ALTER ROLE $owner SET statement_timeout = '60s'
CREATE DATABASE $owner OWNER $owner
CREATE ROLE punktlandung_agent NOLOGIN" \
  "$PR_PREVIEW_APP_IMAGE" bun -e '
    const sql = new Bun.SQL(process.env.ADMIN_URL);
    for (const statement of process.env.SETUP_STATEMENTS.split("\n")) {
      await sql.unsafe(statement);
    }
    await sql.close();
  '
owner_url="postgresql://$owner:preview@127.0.0.1:5432/$owner"

oneshot=pr-preview-smoke-oneshot
container=pr-preview-smoke-app
trap 'docker rm --force "$oneshot" "$container" >/dev/null 2>&1 || true' EXIT

# prod-2 migrates and seeds in the app image within the same deadlines, so
# this does too. docker run passes timeout's SIGTERM on to the container.
run_once() {
  local seconds=$1
  shift
  docker rm --force "$oneshot" >/dev/null 2>&1 || true
  timeout --signal=TERM --kill-after=15s "$seconds" \
    docker run --rm --name "$oneshot" --network host "${host_constraints[@]}" \
    --memory=384m --cpus=0.5 \
    --env DATABASE_URL="$owner_url" --env HOME=/tmp \
    "$PR_PREVIEW_APP_IMAGE" "$@"
}

# Each deploy migrates and then seeds, and each redeploy does both again. The
# first seed fills the empty database, and the second must leave it alone.
for expected in 'Beispieldaten angelegt' 'bereits App-Daten'; do
  run_once 300s bun run db:migrate:deploy
  output=$(run_once 120s bun run db:seed:preview)
  printf '%s\n' "$output"
  grep --quiet --fixed-strings "$expected" <<<"$output"
done

# The app publishes its port to a loopback port Docker picks, so it can't
# collide with anything else on the runner. Off the host network it reaches
# the scratch database, which listens on every host address, through the
# Docker host gateway. --no-healthcheck keeps Docker from running the image's
# health check beside the probe below.
app_database_url=${owner_url/@127.0.0.1:/@host.docker.internal:}
container_port=3000
fail() {
  echo "::error::$1"
  docker logs "$container" || true
  exit 1
}
docker run --detach --name "$container" \
  --add-host=host.docker.internal:host-gateway \
  --publish "127.0.0.1::$container_port" \
  --no-healthcheck \
  "${host_constraints[@]}" --memory=768m --cpus=0.75 \
  --env HOME=/tmp \
  --env NODE_ENV=production \
  --env PORT="$container_port" \
  --env DATABASE_URL="$app_database_url" \
  --env BETTER_AUTH_SECRET=0000000000000000000000000000000000000000000000000000000000000000 \
  --env BETTER_AUTH_URL="$PR_PREVIEW_URL" \
  --env GITHUB_CLIENT_ID=preview-inert \
  --env GITHUB_CLIENT_SECRET=preview-inert \
  --env GITHUB_ALLOWED_ACCOUNT_ID=1 \
  "$PR_PREVIEW_APP_IMAGE" >/dev/null
address=$(docker port "$container" "$container_port/tcp" | grep --max-count=1 '^127\.0\.0\.1:') ||
  fail "Docker published no loopback port for the preview app, which may have stopped"
base_url="http://$address"

# Every request is bounded by what is left of the one-minute deadline.
deadline=$((SECONDS + 60))
remaining() {
  local left=$((deadline - SECONDS))
  if [ "$left" -le 0 ]; then
    return 1
  fi
  if [ "$left" -gt 5 ]; then
    left=5
  fi
  echo "$left"
}

response=
while :; do
  if [ "$(docker inspect "$container" --format '{{.State.Running}}')" != true ]; then
    fail "The preview app stopped before it became healthy"
  fi
  max_time=$(remaining) || fail "The preview app didn't answer /api/healthz within a minute"
  if response=$(curl --fail --silent --show-error --max-time "$max_time" \
    "$base_url/api/healthz" 2>/dev/null); then
    break
  fi
  sleep 0.25
done
if [ "$(jq -r .status <<<"$response" 2>/dev/null)" != ok ]; then
  fail "The preview app answered /api/healthz without status ok"
fi

# The sign-in redirect must send GitHub back to the preview's own HTTPS
# callback, which the preview OAuth app accepts for every preview host.
host=${PR_PREVIEW_URL#https://}
max_time=$(remaining) || fail "No time was left to check the sign-in redirect"
callback=$(curl --fail --silent --show-error --max-time "$max_time" \
  -H 'Content-Type: application/json' \
  -H "Origin: $PR_PREVIEW_URL" \
  -H "Host: $host" \
  --data '{"provider":"github","callbackURL":"/"}' \
  "$base_url/api/auth/sign-in/social") || fail "The sign-in request failed"
jq --exit-status --arg callback "$PR_PREVIEW_URL/api/auth/callback/github" \
  '.url | select(startswith("https://github.com/login/oauth/authorize?"))
    | split("?")[1] | split("&") | map(select(startswith("redirect_uri=")))
    | . == ["redirect_uri=" + ($callback | @uri)]' <<<"$callback" >/dev/null ||
  fail "The sign-in redirect doesn't name the preview's own callback"
