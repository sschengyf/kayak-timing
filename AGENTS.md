# AGENTS.md

Working rules for AI coding agents (and people) on this repo. `PLAN.md` is the spec; this file is how we work.

## Working with the user

- The user writes in Chinese. Reply in Chinese. Code, comments, identifiers, commit messages, logs, API error messages and startup errors are in English. Only text that ends up in a chat message is Chinese: the `text` the template produces (and the morning brief's own notices). Docs (README, PLAN.md) are Chinese.
- **Plan first.** `PLAN.md` describes every stage and its acceptance criteria. When a design changes, update `PLAN.md` before writing the code, and confirm design choices that are the user's to make. Details the plan leaves open: pick the simplest testable option and write it into `PLAN.md`.
- Work one stage at a time; a stage is done when its acceptance criteria pass, the `code-reviewer` agent has reviewed its diff and the findings are fixed, and the user has tried it.
- **Commit only when asked.** Plan changes and code changes go in separate commits. No `Co-Authored-By:` trailers or other attribution lines. Never commit `.vscode/`, `.env`, `config.toml` or anything in `data/` or `agent-context/`.
- Report honestly what was and was not verified (unit tests vs. a live run vs. tried by the user).
- Never print or ask the user to paste `NIWA_API_KEY` or `KAYAK_API_TOKEN`. The user fills secrets into `.env` themselves.

## Checks

Run all of these before calling a change done:

```sh
pnpm test        # vitest twice: TZ=UTC and TZ=Pacific/Auckland
pnpm lint        # eslint (including module boundaries) + prettier --check
pnpm typecheck
```

After changing dependencies, `Dockerfile` or `compose.yaml`, also rebuild and check the container starts and stops cleanly:

```sh
docker compose build && docker compose up -d && docker compose logs kayak
docker compose stop    # must exit within stop_grace_period, not be killed
```

## Code layout

- `src/` is split into modules (top-level folders). See `PLAN.md` section 3 for what each holds.
- Other modules import a module only through its `index.ts`, which exports only what other modules use. Files inside a module import each other directly.
- Cross-module imports use the `#/` subpath import (`package.json` `imports`, maps to `./src/*`): `from '#/infra/index.js'`. Imports inside a module stay relative (`from './fs.js'`). `test/helpers.js` is imported relatively.
- Dependencies point down only: `infra → settings → locations → sources → windows → watcher → api → app`. `eslint.config.js` (`local/module-boundaries`) enforces these rules; add new modules to its `LAYERS`.
- File and folder names are kebab-case.
- Unit tests sit next to the code they test: `src/infra/fs.ts` → `src/infra/fs.test.ts`. Tests may import other modules' internal files (the boundary rule exempts `*.test.ts`; layering still applies). Shared helpers and fixtures live in `test/`.
- Match the surrounding code: small pure functions, comments only where the reason is not obvious, prettier formatting.
- Use **pnpm** (version pinned in `package.json` `packageManager`). Dependencies are pinned to exact versions (`saveExact` in `pnpm-workspace.yaml`); install with `pnpm install --frozen-lockfile`. Dependency build scripts are off unless listed in `allowBuilds`. `@types/node` follows the Node major in the `Dockerfile`.

## Rules the code relies on

- **Never use the system timezone.** Every date and clock-time calculation goes through luxon in the location's timezone (or `home_timezone`). No `getHours()`, `toLocaleString()` or parsing local time strings. This is why tests run under two TZs.
- **Pass `now` in.** Logic that depends on the time takes `now` as a parameter; only the edges (watcher, API handlers, logger) read the clock.
- **All runtime data lives in `data/`** (contents gitignored, the container's volume). Write files with `writeFileAtomic`. Nothing outside it is written at runtime.
- **Logs only through `infra/logger.ts`**, which redacts registered secrets; `console` is banned elsewhere by eslint.
- **Data sources never throw.** They return `{ ok: true, data } | { ok: false, reason }`; one failing source or location degrades only that location.
- **The rules decide, not a model.** Window judgement and the `text` template are plain code; nothing in this service calls an LLM.
