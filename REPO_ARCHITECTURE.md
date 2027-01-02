# REPO_ARCHITECTURE.md

Where files go in this repo, including folders that do not exist yet. Do not create empty folders. When a new file needs a home, find it here.

`CLAUDE.md` tells each session: read this file first, then `configs/versions.json`.

This repo is the website: the web client of the service, a single page app with no server of its own. It holds no provider keys: AI and speech audio come from the service. It never reads the service's DB or configs. The service owns `integration_docs/` (`../voice-coach-ai-service/integration_docs/`); this repo reads them there and keeps no copy. This repo's own `integration_docs/` is for those who integrate with the website, such as the analytics dashboard.

## Layout

- `README.md`. Concise. What is included, what is not, how the repo can be useful.
- `screenshots/`. Screenshots the README shows, named by screen and theme.
- `LICENSE`. MIT.
- `.github/workflows/ci.yml`. Spellcheck, lint, format, type check, tests, build.
- `CLAUDE.md`. Commands, session start and end routine, rules.
- `REPO_ARCHITECTURE.md`. This file.
- `package.json`, `package-lock.json`, `.nvmrc`. Dependencies, scripts and the Node version.
- `tsconfig.json`, `vite.config.ts`, `eslint.config.js`, `.prettierrc.json`, `.prettierignore`, `cspell.json`. Tool settings. `vite.config.ts` reads the dev server's host and port from `configs/system/dev_server.json`, and `web_tools/vite.config.ts` the web tools' from `configs/web_tools/web_tools.json`: the only places outside `src/core/config.ts` that read a config, since they run in Node before the app.
- `.env.example`. The environment values a copy of the website can set, to copy to `.env`, which git ignores. No secrets: Vite puts them in the page.
- `index.html`. The page Vite serves and builds from.
- `configs/`. JSON files that configure the website. All business logic lives here. No loose constants in code. A new feature that can use a config gets one. Every file has a typed model in `src/core/config.ts`, the only code that reads them, and loading fails on a file without a model or a model without a file. Vite bundles them at build time.
  - `versions.json`. The website's own version line: released versions and the version in development, with their changes. The last entry is sent as `X-Client-Version`.
  - `system/`
    - `service.json`. The service's URL, the service API version the website is built against (`X-API-Version`), header names, request timeout.
    - `dev_server.json`. Host and port of `npm run dev` and `npm run preview`.
    - `shell.json`. Overlay transition time, toast times, how wide the app must be for the settings panel, where the browser keeps the theme before login and a tab keeps its login.
    - `routes.json`. The URL of each screen, which screens need a login, which open as another from a URL, and the screen a user lands on.
  - `web_tools/`. Settings of the web tools, which the website itself does not use.
    - `web_tools.json`. Host and port of `npm run tools`, and the tools its index lists.
    - `replay.json`. Replay speeds, the longest gap replay plays, the frame size of each device type for a session that records no size, and the window messages and origins the analytics dashboard passes a session by.
    - `themes.json`. The sample data the themes tool's app shows.
  - `content/`. What the website shows.
    - `themes.json`. The color themes, with the same slots and values as the mobile app, the opacities each slot gets as a CSS variable, and each theme's font, font sizes, corners, button padding, line and selection colors, and card shape.
    - `fonts.json`. Bundled fonts by name: CSS stack, files by weight, license.
    - `user_menu.json`. The user menu's rows, in order, and which need a login.
    - `text.json`. Text the website shows, by place, with `{name}` values.
    - `artifact_editing.json`. Editing the title and steps: the service's limits, first amounts, and how long to wait before saving.
    - `ai_requests.json`. The create and remake box: the longest request, and how its suggestions are typed out.
    - `feedback.json`. The feature request and contact forms: the environment value that turns them on (`VITE_FEEDBACK_FORMS`, off by default), and the longest texts.
    - `player.json`. The coach player: voice command words, listening, countdown and speech timings.
    - `session_log.json`. The longest text of a Session Log entry.
  - `telemetry/`. The website's telemetry, in the service's format (`TELEMETRY.md` in the service repo).
    - `events.json`. The closed list of the website's screens and events. Every event is checked against it before it is sent. Replay rebuilds the UI from these events.
    - `format.json`. The client event format the service checks, and the server event names, copied from `TELEMETRY.md`. Updated when that doc changes.
    - `client_system.json`. Which `client_system` fields the website collects.
    - `sending.json`. Batching, retries, queue size, where the telemetry session id is kept.
- `public/`. Files served as they are.
  - `fonts/`. Bundled font files, each with its license file next to it, such as `ChakraPetch-OFL.txt`.
- `src/`. Source code: boilerplate that implements the configs.
  - `main.tsx`. Installs the theme styles, then renders the live app.
  - `core/`. Code every part uses, with no UI.
    - `config.ts`. The config loader and the typed model of each file.
    - `api.ts`. The service client: sends the version and telemetry headers on every call, turns error answers into `ApiError`. `replayApi` is the client of replay mode, which never calls the service.
    - `clientSystem.ts` (device, OS and browser from the user agent), `session.ts` (the telemetry session id), `ids.ts`, `time.ts`, `text.ts` (text from `configs/content/text.json`), `format.ts` (amounts and times in words), `audio.ts` (plays one sound at a time, and tells when the browser blocks it), `wakeLock.ts` (keeps the screen on).
  - `app/`. The app's state and its two modes.
    - `state.ts`. The one state the UI renders from, and its reducer. A screen's state is the screen name and fields that telemetry records for it.
    - `AppContext.tsx`. What every component reads: mode, state, actions, data, api, telemetry. `replayActions` do nothing.
    - `AppView.tsx`. The app: the header, or the settings panel when wide, the current screen, overlays, toast. The same in both modes. It fills its frame, and its layout follows the frame's width: desktop when wide, narrow for a phone or a narrow window.
    - `live.ts`. Live mode, apart from React: the store of the state, the real api, data and telemetry, and the actions, which call the service and record the events they cause. `LiveApp.tsx` draws it. `aiTask.ts` polls a task of AI, to create, remake or draw a step, until it ends.
    - `routes.ts` (a screen to its URL and back), `login.ts` (the login a tab keeps).
  - `data/`. The data layer: how a screen gets the data it shows. `data.ts` is what screens use (`useData`), `live.ts` reads the service, `replay.ts` reads what was passed in with the session, `shapes.ts` has the service's shapes and the kinds of data. `steps.ts` makes the changes of an artifact's steps that `src/screens/StepsEditor.tsx` offers, and finds a step again after edits.
  - `player/`. The coach player, apart from React. `player.ts` is one session: its phases, clock, commands and events, with the microphone closed while the coach speaks. `playlist.ts` orders the steps, `lines.ts` is what the coach says, `sessionText.ts` what it writes in the Session Log, `coachVoice.ts` fetches speech ahead and plays it, `listener.ts` wraps the browser's speech recognition, `microphone.ts` passes it the microphone's sound through `repeater.ts` (an audio worklet, `repeater.worklet.ts`), which says short words twice, `commands.ts` finds a command in what was heard, `answers.ts` compares it with a step's answer. `src/app/live.ts` starts and ends a session and saves it; `src/screens/PlayerScreen.tsx` draws it from the state, and `SessionDoneScreen.tsx` its end. `CoachParts.tsx` has what these two and the artifact page share.
  - `telemetry/`. `check.ts` checks an event against `configs/telemetry/`; `telemetry.ts` queues, batches and sends events, and `replayTelemetry` sends nothing.
  - `theme/`. `themeCss.ts` turns the themes and fonts configs into CSS classes of variables; `themes.ts` installs them and keeps the theme before login.
  - `shell/`. The patterns every screen is built from: header, user menu, window, dialog, toast, buttons, icons, and the hooks that keep an overlay mounted while it closes and make it modal.
  - `screens/`. One file per screen or window. A screen draws what the state holds, and loads its data through the data layer, which reads the service live and the passed-in data in replay. `PlaceholderScreen.tsx` shows a screen this version does not draw yet, by its recorded fields. Parts that screens share are here too: `AiRequestBox.tsx` (the box and waiting state of create and remake), `StepsEditor.tsx`, `StepMedia.tsx` (the image or video of a step, in the list and the player), `EditInPlace.tsx`.
  - `replay/`. How the app is replayed, which calls no service: the input of records and the data they need, and what data a session needs (`input.ts`), a session's stored records and its timeline (`records.ts`), the state after each record (`fold.ts`), the settings each user plays in, from the session or passed in (`settings.ts`). The page that plays it is a web tool, in `web_tools/replay/`.
  - `styles/`. One stylesheet per part of the shell, imported in order by `index.css`. Base rules are the narrow layout; each sheet ends with its desktop rules in `@container app (min-width: 720px)`, which follow the app's width, not the window's, so replay can draw any layout. Colors come only from the `--theme-*` variables, except fixed colors that say why in a comment.
- `web_tools/`. Local pages for admins and developers, apart from the website: `npm run tools` serves them at http://127.0.0.1:3001 with their own Vite config (`web_tools/vite.config.ts`), and the website's dev server and build never include them. Each tool is a folder with its `index.html`, `main.tsx` and stylesheet; they import the app from `src/` and draw it, so they always show the real thing. `tools.css` is their shared neutral look, and `main.tsx` the index of tools.
  - `replay/`. Plays a session like a video: the app in a frame of the recorded size, the controls and the event list (`ReplayPage.tsx`), the playback clock (`useReplayClock.ts`), and the window messages the analytics dashboard passes a session by (`messages.ts`).
  - `themes/`. Every value of `configs/content/themes.json` in an editor, drawn at once in the real app (`PreviewApp.tsx`, the app with a stub service and no telemetry), in a specimen of every variable a theme makes, and side by side for all themes (`ThemesPage.tsx`). A draft is checked by the app's own config loader (`draft.ts`); the result is copied or downloaded to replace the file by hand.
- `tests/`. Vitest tests, mirroring `src/`, and `web_tools/` for the tools. `fixtures/` holds a sample session's stored records, which the replay page can also open. `telemetry/examples.ts` builds a valid example of each event from the catalog.
- `integration_docs/`. How other repos integrate with this one. Each doc is a contract and changes with the code and configs it describes.
  - `REPLAY.md`. How the analytics dashboard plays a session in the replay tool: the window messages, the input, what the page answers.
- `strategy_docs/`. Decisions and plans.
  - `DECISIONS.md`. Why things are the way they are.

## Two modes

The app renders from one state (`src/app/state.ts`):

- Live: the user's actions change the state, and each change worth recording is a telemetry event.
- Replay: a recorded session's events rebuild the state (`src/replay/fold.ts`). The app is inert, the api calls nothing, telemetry sends nothing, and the actions do nothing. The session and the data it needs are passed in to the replay web tool, by a file or by the analytics dashboard's window messages; the page calls no service and answers what data a session needs.

What a screen shows in replay follows one rule for all data: what the session's events show first, else the data as it is now, passed in with the session, else a placeholder. A screen loads its data in both modes through one data layer: live reads the service, replay reads the passed-in data, both in the service's shapes. Components never branch on the mode to change state; they read it only to skip what belongs to a live user, such as moving focus or playing audio. See `strategy_docs/DECISIONS.md`.

## Logging

- The website logs to the browser console. A real project ships those logs to an error tracker such as Sentry.
- A bug logs at ERROR: an event that fails its catalog, an event the service rejected, a dropped telemetry batch.
- A problem the user sees, such as the service being unreachable, is shown to them and sent as the `client_error` event.
