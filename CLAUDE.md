# CLAUDE.md

Guidance for Claude Code sessions in this repo.

## Session routine

Start:

1. Read `REPO_ARCHITECTURE.md`.
2. Read `configs/versions.json`.
3. For work that calls the service or sends telemetry, read `../voice-coach-ai-service/integration_docs/API_USER.md` and `TELEMETRY.md`. The service owns them.

End:

1. Add what changed to the version in development in `configs/versions.json`, first adding the next version in development when the last one is released: `changes`, and `compatibility` if it changes. One short line per change; details belong in docs. Shorten or merge the version's other entries when that keeps the list small. Never edit a released version's entry.
2. Update `README.md` and `REPO_ARCHITECTURE.md` where the change touches them.
3. Run all checks (below) and make them pass.

## Commands

```bash
npm ci                 # install
npm run dev            # http://127.0.0.1:3000; the service must run at http://127.0.0.1:8000
npm run build          # type check and build into dist/
npm run preview        # serve dist/
npm run tools          # web tools (replay, themes) at http://127.0.0.1:3001

# All CI checks
npm run check          # spellcheck, lint, format check, type check, tests, build, web tools build

npm run format         # fix formatting
npx eslint . --fix     # fix lint
npx vitest run tests/replay/replay.test.ts   # one test file
```

Replay a session: open http://127.0.0.1:3001/replay/ and open a JSON file of stored event records, such as `tests/fixtures/session.json`, alone or as `{ "records": [...], "data": {...} }`. Try theme values at http://127.0.0.1:3001/themes/ and copy the result into `configs/content/themes.json`.

## Rules

- Business logic lives in `configs/`. Code is boilerplate that implements configs. No loose constants in code: a value that could change goes in a config. Text the user sees goes in `configs/content/text.json`.
- Code reads configs only through `src/core/config.ts`. ESLint fails on an import from `configs/`.
- A new config file needs a typed model and an entry in `CONFIG_FILES` in `src/core/config.ts`. Loading fails on a file without one.
- Tests never pin config values, so configs can change without touching tests. A test reads what it expects from the loaded config, or builds it from the config, as `tests/telemetry/examples.ts` does.
- Tests reach no network: `tests/setup.ts` refuses it, and a test puts a stand-in in place of `fetch`. A developer's own service may be running at the configured address.
- Every call to the service goes through `src/core/api.ts`, which sends `X-API-Version` (`api_version` in `configs/system/service.json`), `X-Client-Version` (this repo's version) and the telemetry headers. When the service's `integration_docs/` change, update this repo to match in the same piece of work, and bump `api_version` when this repo moves to a newer service API. The website calls no other service, and in replay none at all.
- The website holds no provider keys and calls no provider. AI and speech audio come from the service.
- Website events are only those in `configs/telemetry/events.json`. A new event or screen is added there with the code that emits it. Do not repeat what the service emits (users, settings, artifacts, AI tasks, Session Log, feedback). Keep `configs/telemetry/format.json` in step with `TELEMETRY.md`.
- The UI renders from the state in `src/app/state.ts`, and changes it only through `AppActions`. A screen draws what its state holds, and never writes, sends telemetry or reads user data from the service in replay mode.
- Replay calls no service, analytics included: the session and all the data it needs are passed in (`src/replay/input.ts`). It shows all data by one rule: what the session's events show first, else the data as it is now that was passed in, else a placeholder; never the defaults when the user's own data was passed. A screen loads data through the data layer, whose replay side reads the passed-in data in the service's shapes. A screen that shows a new kind of data adds it to the input and to `dataNeeded`, which answers what data a session needs. Data that needs to be as it was, such as the player's step, goes in the screen's telemetry fields. See `strategy_docs/DECISIONS.md`.
- Colors come from the `--theme-*` variables, never from a theme's hex value in a stylesheet. A fixed color says why in a comment. Font sizes and corners come from them too, and buttons are the shared `Button` and `IconButton` (`src/shell/Button.tsx`), so every screen looks alike; `tests/theme/styles.test.ts` fails on a fixed size or corner.
- Every bundled third-party file keeps its license next to it and is listed in its config, such as a font in `configs/content/fonts.json`, so the Licenses window shows it.
- `integration_docs/` is this repo's contract with other repos: `REPLAY.md` for the analytics dashboard. A change to the replay input, its window messages or their config changes `REPLAY.md` in the same piece of work, and a change a dashboard built against the last version would not handle goes in `configs/versions.json`.
- Pages for admins and developers are web tools in `web_tools/`, never routes of the website. A tool draws the real app from `src/`, never a copy of it. A new tool is a folder there and an id in `configs/web_tools/web_tools.json`.
- No logos, avatars, loading animations or relaxation backgrounds.
- No names, logos, texts, bundle ids or namespaces of the source product anywhere. Do not mention source features that were left out.
- Port code from the source repos by reading it and rewriting it into this architecture. Never copy a file and trim it.
- In docs and comments, use plain text and lists. No unicode or ASCII art, box-drawing characters or arrows.
