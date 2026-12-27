# AGENTS.md

## Working with the user

Leave an issue or pull request labelled `not-for-agents` alone unless the user asks you to work on it in this session. The label marks what the user handles themselves and pull requests that must not merge yet, not work that waits for a date or another project.

Disagree openly when an instruction, plan, or rule seems wrong, and say what you would do instead. Recommend the better option even when it's a bigger change than was asked for.

Write for a reader who has no background on the task and hasn't read the code. That includes the user, because agents write most of the code.

Write plainly and directly, in literal wording that is easy to follow. Avoid mannered prose, stock phrases, and jargon where plain words say the same thing, and don't compress sentences into fragments to save words.

Every instruction you write for an agent, whether documentation, a skill, a prompt, or a brief for another agent, costs that agent a little attention, and the user pays for its input and reasoning tokens. Write only what a capable agent would otherwise get wrong or work out again on every run, and put it where only the agents that need it read it. Give the reason for a rule that isn't obvious. Keep history and status in PRs and issues.

Keep private details about the user out of everything public, including issues and pull requests in public repositories.

## Change policy

You are the owner and long-term maintainer of this codebase, and its design is up to you.

Don't build backwards compatibility by default. Code in these repositories has no consumers outside them, so migrate every call site and delete the old shape in the same change.

## Formatting

Use sentence case for reader-facing text, including Markdown headings.

In the user's own repositories, write READMEs and repository descriptions in the first person. Instructions for agents say "the user".

Don't hard-wrap Markdown prose.

## Architecture

- App code lives in `apps/*`. Business logic belongs in `src/features/<domain>` and app-wide infrastructure in `src/shared`. Code used by one app stays in that app unless it has an intentional shared contract.
- Shared code lives in `packages/*`, by default as `src/<capability>.ts(x)` with colocated tests, and with deeper folders only when the capability needs them.
- Package names use the project alias `@<actual-project-name>/<package-name>`. Canonical packages use `@davidvornholt` and change in the standards repository.

## Workspace scripts

Operational scripts belong in the owning workspace's `package.json`. The root has only the quality gates and a few filtered Turbo aliases that are actually useful. Project-specific recipes go in `local.just`.

## Effect standards

Use Effect extensively wherever it makes sense, because it helps agents write more robust code. In an Effect v4 workspace, follow the agent guide shipped at `node_modules/effect/AGENTS.md`, because v4's API differs from the v3 most models learned.

## Project-specific rules

Punktlandung is a single-user Noten tracker for a Baden-Württemberg Gymnasium. Its host and deployment wiring live in davidvornholt/personal-infra.

### Domain

- Two Notensysteme coexist: `sechser` (1–6, lower is better, Unter- and Mittelstufe) and `punkte` (Notenpunkte 0–15, higher is better, Kursstufe). A Halbjahr fixes its Notensystem and never mixes the two. Conversion between them follows the official Notentendenz anchors and lives only in `src/shared/noten/`.
- A Fach stores only the Gewichtung its teacher announced, in the scale it was announced in. Rules such as "eine GFS zählt wie eine Klausur" are derived from equal Gewichte, never stored.
- The Leistungsart fixes the Wertungsbereich, because teachers announce the ratio between the Wertungsbereiche, never which Leistungsart counts where. So there is no Wertungsbereich picker.
- Notensystem conversion, Gewichtung, and Zeugnis rounding are load-bearing product logic. Change them only with tests.
- UI copy is German in sentence case. Domain terms such as Fach, Klausur, GFS, and Halbjahr are never translated.
- Identifiers keep German domain vocabulary where English would collapse a distinction the product turns on: "semester" is not a Halbjahr, and "exam" erases Klausur versus Test. That vocabulary is Fach, Note, Halbjahr, Klassenstufe, Leistungsart, Wertungsbereich, Gewichtung, Sammlung, Klausur, GFS, Notenpunkte, and Zeugnis. Everything else is English, so mixed compounds such as `createFach` and `faecherQueryOptions` are expected.

### Architecture decisions

- The database is app-private. Its schema, migrations, and config stay in `apps/web/src/shared/db`, not in a `packages/db` package.
- Better Auth is the one non-Effect boundary, because it calls its glue itself and awaits plain promises. It owns `src/shared/auth` and uses the pg pool from `src/shared/db/pool.ts`, which the Effect layer doesn't share.
- Sign-in is GitHub-only and admits a single immutable numeric account ID (`GITHUB_ALLOWED_ACCOUNT_ID`). Don't add user management.
- Agents read the data only through the `punktlandung` command (`apps/web/scripts/cli.ts`, described for them in `apps/web/skills/punktlandung/SKILL.md`). On prod-1 it runs over a forced-command SSH key as the database role `punktlandung_agent`, which may only SELECT the tables granted in a migration. When a query the command uses starts reading another table, grant it in a new migration; the integration tests run as that role and fail until you do.

### Known gaps

- The browser journeys cover only the unauthenticated surface. Authenticated pages need a test session strategy first, so propose one before wiring it.
