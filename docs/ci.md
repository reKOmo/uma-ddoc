# CI workflows

- `deploy.yml` — on push to main, daily, manually, and on every PR (build + tests only, no deploy). Job `generate`:
  install → `pnpm lint` → `update-cards` → `pnpm typecheck` (needs `generated/`) → `scrape-gametora` → `update-jp` →
  `update-global` (both not committed) → `setup-ml` + `predict-gl` → `fetch-pull-guide` → uploads `data/` +
  `generated/` as an artifact. Then three jobs in parallel on that artifact: `build` (`pnpm test:code` → build →
  Pages artifact), `e2e` (`pnpm test:e2e`) and `data` (`pnpm test:data`). `deploy` needs `build` and `e2e`; if any
  of them fails the last good deploy stays live. `data` isn't required and never blocks the deploy, but fails the run
  (and emails) when new data trips a test. On a push that is a PR merge (`Merge pull request #…`), lint, typecheck,
  `test:code`, `e2e` and `data` are skipped: the ruleset made the PR pass them on the same tree, so the merge only
  regenerates the data, builds and deploys. A direct push to main and the daily run still run everything.
- `upstream-check.yml` — manually only for now (its push and daily triggers are commented out): install →
  `clone-upstream` → `update-cards` → `pnpm test:upstream`. A failure (GitHub emails)
  means upstream changed; deploys don't depend on it.
- News isn't a GitHub workflow (both news sites block GitHub's IPs): an external automation runs `pnpm news:run`
  (`scripts/news-run.sh`) daily at 23:43 UTC on a clean checkout of main:
  `news:latest` for both servers at once; if a banner, event or scenario post came in on either, or always while
  `OPENROUTER_API_KEY` is set (events the model failed to answer are asked again on the next run), `update-cards` +
  `scrape-gametora`, then `setup-ml` + `news:features` / `news:categorize` for both servers, `news:ai` for both
  (OpenRouter, a second free model as fallback; skipped without the key, never fails the run), then `update-jp` and
  `update-global`; commits `data/` when it changed (the summaries only with new posts), with the changed servers'
  summaries as the message. The automation force-pushes that commit to the
  `news` branch and opens a PR into main, or updates the open one, with the message as its title and body, and turns
  on auto-merge: it merges once `build` and `e2e` pass, and the merge deploys. It acts as a GitHub App (Contents + Pull
  requests write), which isn't a bypass actor on main's ruleset.
- Pages source must be set to "GitHub Actions".

## Branches

Work happens on `dev`; `main` is what's deployed. A ruleset on main requires a PR whose branch is up to date with main
and whose `build` and `e2e` checks (`deploy.yml`) passed (`data` isn't required: [testing](testing.md#code-and-data-tests)), and blocks force pushes and deletion; the repo admin can bypass it. PRs
merge with a merge commit only, so dev keeps its history and needs no reset after a merge ("Update branch" on the PR
merges main's news commits back into dev). Dependabot opens weekly PRs against dev (`.github/dependabot.yml`).
