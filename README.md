# Punktlandung

Persönlicher Notenüberblick für ein Gymnasium in Baden-Württemberg. Zugang erhält ein freigeschaltetes GitHub-Konto.

## Entwicklung

Von der Repo-Wurzel aus:

```sh
bun install
just dev-env-generate
just dev-db-start
bun run --filter @punktlandung/web db:migrate
bun run dev
```

Öffentliche Entwicklungswerte stehen in `config/dev.yaml`, Secrets in `secrets/dev.yaml` mit Beispielen in `secrets/dev.example.yaml`. Maschinenlokale Überschreibungen gehören in `config/dev.local.yaml`; `just dev-env-generate` erzeugt daraus die `.env.local`-Dateien.

Die GitHub-OAuth-App benötigt den Callback `http://localhost:3000/api/auth/callback/github`. Der erlaubte Account wird über seine numerische ID konfiguriert.

`bun run check:fix` führt die Qualitätsprüfungen aus. Die Datenbanktests benötigen PostgreSQL und einen Benutzer mit `CREATE DATABASE`; sie erstellen und entfernen temporäre Datenbanken.

## Screenshots in Pull Requests

Aufnahme und Veröffentlichung folgen dem [Screenshot-Skill](.agents/skills/screenshots-in-prs/SKILL.md). Die Repository-Konfiguration steht in [config/screenshots.yaml](config/screenshots.yaml), die Zugangsdaten in `secrets/assets.yaml`. Das eigene Zugangspaar für den gemeinsamen Bucket wird so angelegt oder ersetzt:

```sh
bun standards creds add cloudflare --account 831f91724ea62b0cb0215829eb001f66 --dest assets:assets.screenshots_rw --bucket personal-pr-screenshots --jurisdiction eu --s3 --permissions "Workers R2 Storage Bucket Item Write"
```

## Deployment

[personal-infra](https://github.com/davidvornholt/personal-infra) betreibt den Host für `https://punktlandung.vornholt.online` und verwaltet Produktionskonfiguration und Secrets. Ein Merge nach `main` ist ein Deployment: Sobald Standards auf dem Merge-Commit bestanden hat, gibt der Workflow Publish container genau dieses Image für die Produktion frei. Der Workflow Roll back kehrt zum vorherigen Release zurück; ein zweiter Lauf kehrt zum neueren Release zurück.

## Pull request previews

The `pr-preview` label deploys an open, non-draft pull request to prod-2 at `https://<number>.pr.punktlandung.vornholt.online`, as the [pull request previews reference](.agents/skills/declarative-infra/references/pr-previews.md) describes. `.github/pr-preview.json` configures it, and `scripts/pr-preview-smoke.sh` checks the image: migrations and sample data twice, then the health check.

After migrations the host runs `bun run db:seed:preview` from `apps/web`, which fills an empty database with invented sample data dated around the current day and leaves a database that already holds app data unchanged. None of the data belongs to a user, so whoever signs in sees it.

Previews sign in through a GitHub OAuth app used only by previews, which accepts every preview host as a callback, and only the GitHub account allowed in production can sign in. A preview never receives production OAuth credentials, and it can reach only `github.com` and `api.github.com`, through a proxy on the host. The image check verifies that the provider redirect uses the preview's HTTPS callback URL.
