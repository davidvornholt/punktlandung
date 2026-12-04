#!/usr/bin/env bash
# Smoke hook of the standards pr-preview add-on, configured in
# .github/pr-preview.json. It runs the preview image the way prod-2's preview
# engine does, through the add-on's smoke library, with Punktlandung's
# settings from personal-infra's infra/hosts/prod-2/previews.nix.
set -euo pipefail

# shellcheck source=.github/pr-preview-smoke/lib.sh
source .github/pr-preview-smoke/lib.sh

# Each deploy migrates and then seeds, and each redeploy does both again. The
# first seed fills the empty database, and the second must leave it alone.
for expected in 'Beispieldaten angelegt' 'bereits App-Daten'; do
  pr_preview_one_shot 300s -- bun run db:migrate:deploy
  output=$(pr_preview_one_shot 120s -- bun run --if-present db:seed:preview)
  printf '%s\n' "$output"
  grep --quiet --fixed-strings "$expected" <<<"$output"
done

pr_preview_start_app 768m \
  --env=BETTER_AUTH_SECRET=0000000000000000000000000000000000000000000000000000000000000000 \
  --env=BETTER_AUTH_URL="$PR_PREVIEW_URL" \
  --env=GITHUB_CLIENT_ID=preview-inert \
  --env=GITHUB_CLIENT_SECRET=preview-inert \
  --env=GITHUB_ALLOWED_ACCOUNT_ID=1
pr_preview_wait_healthy
if [ "$(jq -r .status <<<"$pr_preview_health_response" 2>/dev/null)" != ok ]; then
  pr_preview_fail "The preview app answered /api/healthz without status ok"
fi

# The sign-in redirect must send GitHub back to the preview's own HTTPS
# callback, which the preview OAuth app accepts for every preview host.
host=${PR_PREVIEW_URL#https://}
callback=$(curl --fail --silent --show-error --max-time 5 \
  -H 'Content-Type: application/json' \
  -H "Origin: $PR_PREVIEW_URL" \
  -H "Host: $host" \
  --data '{"provider":"github","callbackURL":"/"}' \
  "$pr_preview_app_url/api/auth/sign-in/social") || pr_preview_fail "The sign-in request failed"
jq --exit-status --arg callback "$PR_PREVIEW_URL/api/auth/callback/github" \
  '.url | select(startswith("https://github.com/login/oauth/authorize?"))
    | split("?")[1] | split("&") | map(select(startswith("redirect_uri=")))
    | . == ["redirect_uri=" + ($callback | @uri)]' <<<"$callback" >/dev/null ||
  pr_preview_fail "The sign-in redirect doesn't name the preview's own callback"
