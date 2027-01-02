# Decisions

## Stack: Vite, React and TypeScript, no server

The website is a single page app that Vite builds into static files.

- It holds no keys and calls only the service, so it needs no server of its own. Any static host serves it, and `npm run dev` is the whole local setup.
- Replay runs in the browser from the same code (see below), so it needs no server either.
- The analytics dashboard uses Next.js because it calls its backend through its own `/api/` path. The website calls the service directly, which allows any localhost origin in CORS.
- Styles are plain CSS on `--theme-*` variables, as the mobile app's stylesheets are, rather than Tailwind: themes are variables, and an element shows a theme by wearing its class.
- Configs are checked by zod models when the app loads, and in tests, as the service checks its own with pydantic at startup.

## Themes: config to CSS variables at load

`configs/content/themes.json` holds the mobile app's slots and values. `src/theme/themeCss.ts` writes one `.theme-<id>` class per theme into a style tag before the first render: a variable per slot, and one per opacity the config lists, such as `--theme-text-60`. Variable names match the mobile app's.

- One class per theme lets any element preview any theme by wearing its class, which is how the theme picker's rows show their own colors and font with no inline painting. The rows' borders are the current theme's, so the list looks like part of the page.
- Opacities are listed, not computed in CSS with `color-mix()`, so the values are the mobile app's exactly and a test can check them.
- Cyan's colors are those of an iTerm profile, turned from the profile's calibrated RGB into sRGB. It looks like that terminal too: Monaco, no round corners, every line at full strength (`border`), and the terminal's color behind selected text (`selection`). Small text is still dimmed, as in the other themes: dimming none was tried and dropped. Themes without `border` and `selection` get them as `initial`, so each rule's own fallback applies.
- The theme class is on the app, not the page, so the replay and themes tools keep their own neutral look around an app in a theme.
- `shape` in each theme is the website's own, not the mobile app's: the corners of controls and panels, and the space inside buttons. Components had drifted to five corner sizes and seven font sizes in all; now all use the theme's three font sizes and two corners, apart from action cards, which have their own shape. A page uses as few of the sizes as it can, with weight and dimmed text before another size.
- A theme is variables only, the card frame included (`--theme-action-card-frame-on`), so swapping the stylesheet redraws every element: the themes tool shows an edit at once by replacing it.

## Fonts: only Chakra Petch is bundled

The Cyberpunk theme uses Chakra Petch, bundled with its OFL notice. Cyan names Monaco, which comes with macOS and is not ours to bundle; elsewhere its stack falls to the system's own monospace font. The other three themes use the system font, where the mobile app uses Poppins: the project bundles only the fonts it lists notices for. Adding Poppins (also OFL) is a file in `public/fonts/`, an entry in `configs/content/fonts.json` and a font name in each theme.

## Layout: a desktop web app that also fits a phone

The website is for desktop browsers first. It fills the window: a top bar with the title and the menu button, the page in a centered column, the user menu as a dropdown. Everything else that opens over a screen, such as the theme picker and the licenses, is one centered window (`src/shell/ModalWindow.tsx`), and a question is a small dialog.

When the app is narrower than 720px, as in a narrow window or a phone's browser, it takes the mobile app's layout: the menu and every window as a full screen.

An app at least `settings_panel_min_width` wide (`configs/system/shell.json`) shows the settings in a panel on the left of every screen, and the user menu has no Settings row. The menu button is at the top of the panel, and there is no header: it would hold only the app's name, which the login page and the browser's tab show. Below that width the panel would squeeze the page, so the menu has the row and Settings is a window. A URL of the window still opens it in a wide app.

- The right side keeps as much room as the panel takes, so the page is in the middle of the window on every screen. Next to the artifact list, that room is a panel too: which artifacts AI can read, as switches with no names, each in line with its artifact. The panel is quieter than the page: its background, no frame, small text.
- The settings panel is no screen in telemetry: `settings_changed` of the service says what was picked there. So a theme picked in it before login is not in a replay, and a replay of a wide session needs the list of voices.
- A voice sample played next to the coach player pauses the session, as the Settings window does, so the coach and the sample never talk over each other. The next press of a player button ends the sample.
- The layout follows the app's own width, through a CSS container, or `src/shell/useIsWide.ts` where a stylesheet cannot decide, not the window's. Replay draws the app in a frame of the recorded device's size inside its own page, so a desktop session shows the desktop layout and a phone session the narrow one.
- Windows, dialogs and the toast are positioned inside the app, never against the window, for the same reason.

## Two modes: live and replay

Analytics should be able to play a user's session like a video: play, pause, speed, jump, with the events beside it. The website does this with the same code it runs live:

- The UI renders from one state (`src/app/state.ts`). Live, the user's actions change it and record telemetry. Replay, the session's events rebuild it (`src/replay/fold.ts`).
- Components take their actions and services from context. Replay gives actions that do nothing, an api that calls nothing and telemetry that sends nothing, and makes the app inert. Components read the mode only to skip what belongs to a live user: loading data, moving focus, playing audio.
- The replay page is a web tool (`web_tools/replay/`), not a route of the website: the app in a frame of the size each event's `client_system` records, scaled to fit, the controls and the event list. The size is `screen_width` and `screen_height`, which the website fills with the size the app draws in, the browser's viewport, not the monitor's. It reads them on every event, so the frame follows the user resizing the window. A session that records no size plays in the frame of its device type (`frames` in `configs/web_tools/replay.json`).

Why not a separate replay service:

- Rendering a screen needs the website's own components, so replay lives where they live. A separate service would either embed this website anyway or draw a second copy of every screen that drifts from the real one.
- It runs with the other web tools, from the same code and `npm run tools`, so it needs no service of its own.

### Replay calls nothing: everything is passed in

The replay page calls no service, neither the service nor analytics. Everything it shows is passed in as one input (`src/replay/input.ts`): the session's records, and the data those records need that their events do not show. So the website does not depend on analytics' endpoints or its URL, and analytics decides what it hands out.

- Input: `{ "records": [...], "data": {...} }`, or a bare list of records with no data. The kinds of data are in `integration_docs/REPLAY.md`. Records are stored event records as `TELEMETRY.md` shows them.
- What to pass: the page answers it. Given records, `dataNeeded` returns, by kind, the ids whose data the events do not show, such as `{ "users": ["7"] }` for a user whose settings the session never shows. Whoever passes the input asks first when unsure.
- From a file: the admin opens a JSON file of the input. Data the records need and the file lacks is named above the player, and those parts show in defaults.
- From the analytics dashboard, by window messages (`messages` and `message_origins` in `configs/web_tools/replay.json`, `web_tools/replay/messages.ts`). The dashboard opens or embeds the page, which posts `replay_ready` to it. The dashboard posts `replay_load` with the input, and the page answers `replay_needs` with what those records need. A dashboard that does not know what to send posts the records alone, then again with the data. Messages count only from the listed origins.
- Messages, not a URL to fetch: a URL would make the page call analytics, and a session does not fit in a query string.

### Data: the session's own, else as it is now

Replay does not try to show everything as it was. For every piece of data a screen shows, the same rule applies, so no session plays in defaults or empty screens when the user's data exists:

1. What the session's events show. Events win where they say something: a screen's state fields (`step_index`, `player_state`), and the values before and after a change in a server event (`theme_before`, `theme_after`).
2. Otherwise, the data as it is now, passed in with the session. It may have changed since the session; that is accepted.
3. Otherwise, nothing: data not passed, or deleted since, shows as a placeholder or in defaults, and the session still plays.

So a screen loads its data in both modes through one data layer with a live and a replay side: live reads the service as the logged-in user, replay reads the passed-in data for the user the session shows at that moment. Passed-in data comes in the service's own shapes from `API_USER.md`, so screens have one set of types and never know which side answered. Writes stay live only: in replay, actions do nothing. Content that is not user data, such as the example prompts and the coach voices, is passed in the same way.

A screen that shows a new kind of data adds that kind to the input and its need to `dataNeeded`, in the same piece of work, so the page keeps answering what it needs.

Settings follow the rule this way, and are built already (`src/replay/settings.ts`):

- The earliest value of each setting in the session's events is the user's setting at its start. A `settings_changed` shows the value before the change; the settings screen's state shows the values it was opened with.
- Otherwise the user's settings passed in. Otherwise the defaults.
- A user's settings apply at their login, and a user whose settings are unknown shows in the defaults, never in those of a user before them on the same browser. Before anyone logs in, the session shows in its first user's settings, the ones the browser most likely kept. A change during the session applies from then on, and again at that user's next login.

Lists follow it in `src/data/replay.ts`: a list recorded as empty shows empty whatever was added since, one recorded with rows never shows as empty, and an open artifact shows the playlist and AI permission recorded with it. The AI permission in the list comes from the changes and artifact pages the session recorded, and is the passed-in one only where they say nothing. The create box shows the example from `example_prompt_picked`, then the request from `create_requested`; text the user types is not recorded before it is sent. `create_finished` is not used, since it carries the time its request was sent: the move to the artifact, or the `client_error`, shows how it ended.

### What the analytics dashboard needs to add

A play button on each telemetry session that opens `<web tools>/replay/`, and posts that session's records with the data they need, as `dataNeeded` asks for it, as `integration_docs/REPLAY.md` describes: users' settings, artifacts and Session Log entries, and the service's content, in the service's shapes.

### Where replayed content comes from

Analytics stores only the fields its views use (`stored` in its `configs/entities.json`): users with their names and settings, but no artifact documents, no texts of Session Log entries, and no example prompts or voices. Three sources cover the rest:

- Events hold the small content an event is about, as the user saw it: an open artifact's `artifact_title` and `artifact_updated_at`, and with the coach player the text of the current step. They stay true after the artifact is changed or deleted. An event does not hold an artifact's whole list of steps: state repeats before and after every event, and 200 steps do not fit a field.
- The analytics backend asks the service for the rest when an admin plays a session, and stores none of it, so analytics keeps no copy that outlives a deleted artifact. This is content as it is now; when `artifact_updated_at` differs, the replay says the artifact changed since. `integration_docs/REPLAY.md` says what the service and analytics add for it.
- A placeholder shows for what neither gives.

### Limits

- Typing, scrolling, focus and audio are not replayed. The player's countdown is not either: the seconds left show as each event recorded them. The user menu and windows that are not telemetry screens are not shown either; a field or an event would add them.
- A screen this website version does not draw, such as one from a newer or a removed version, shows as a placeholder with its recorded fields, so any session plays.
- Events play in `time_user` order. Server events take `time_user` from `X-Client-Time` when the request was sent, so they sit next to the client events that caused them. Gaps longer than `max_gap_ms` in `configs/web_tools/replay.json` play shortened; the list keeps real times.
- Events lost before a send, such as when a tab is killed, are partly recovered: each event's `state_before` tells replay where the user was.
- Replay shows what users typed into telemetry fields, such as heard voice commands and AI prompts. Here it is a local tool. A real product puts it behind admin access and the same privacy controls as analytics. The page itself holds no data: it shows only what it is passed.

## Login, routes and a refresh

- The login is the service's token, kept with the user it was given for and their settings, since the token says nothing itself. It is in `sessionStorage`, not `localStorage`: a refresh stays the same user even when another tab logs in as someone else. The cost is that a new tab asks who you are, which is one click with no password. On load the settings are read again, which also checks the token.
- Any call that answers `not_logged_in` ends the login, unless another one began meanwhile.
- The route is in the URL's hash, `#/artifacts/7`, so any static host serves the website with no rewrite rules. It says what is open, not what is known about it. Settings, a window over a screen, carry the route under them in `over`.
- A create task is in the route too (`task_id`, a field of the `create` screen), so a refresh goes on waiting for it.

## Live data and writes

- The live data layer keeps what it read, so a screen opens at once and is read again behind it. A write changes that copy at once. A read asked for before a write is made again, so an older answer never brings back a deleted row.
- Deleting asks first, since the service has no trash. A delete that fails puts the row back in its place.
- Settings are saved one call after another, so the last choice wins, each with the token of the user who made it. After the last call, what the service holds shows, which undoes a choice it did not save.
- Picking an example prompt only fills the create box, so the user can change it first. The create page shows the examples while the box is empty or holds one unchanged, so a pick never replaces the user's own words. Nothing is sent before they press the button. A request that failed stays in the box, to change and send again.
- The create box holds one request at a time. Opened from the list, it shows the request it waits for, or text not sent yet.
- Voice previews play with Web Audio, not a media element: the audio arrives after the click, when Safari no longer lets a media element start.

## Remaking, creating by hand, forms and deleting the user

- Create and remake share one box and one way of waiting (`src/screens/AiRequestBox.tsx`, `src/app/aiTask.ts`). The waiting state is pulsing text, not a spinner: it says that work goes on, without pretending to know how far it is.
- A remake task is in the artifact's route (`remake_task_id`), as a create task is in the create page's, so a refresh goes on waiting for it. The browser's back button does too, but only for a remake that still runs: its history also holds those that ended, which the user was told of. Each artifact has its own request, so two can be remade at once.
- While AI remakes an artifact, its title, description, steps and playback cannot be edited, on its page or in the player: the service drops a remake whose artifact changed meanwhile. Edits made before are saved first. It can still be played, with shuffle, random and repeat as they are.
- The placeholder of the remake box types out the artifact's own suggestions in turn. It is only a hint: a user who wants one writes it. With reduced motion they change whole, and a replay shows the first, since which one showed is not recorded.
- When a remake is done, the page shows it, or opens the new artifact when the request did not fit. A user who went elsewhere stays there and gets a toast. `remake_shown` records it, since `remake_finished` of the service carries the time of the request, not of its end. A request that failed is a `client_error` that names it, wherever the user was, so a replay shows it in its box when they come back to it.
- Whether AI can read an artifact is saved by its own call, since the service keeps it apart from the content. It shares the queue of the artifact's other edits, so the two never overwrite each other's answer. On a desktop a column right of the artifact list has it for all of them, to see and set at once; a narrow app has no room for it, and sets it on the artifact's page.
- Creating by hand is a form with a Create button, unlike editing, which saves by itself: the service keeps no artifact without a title and steps. What was written stays until it is created or the user logs out. Playback is set on the artifact's page, which opens next. An image or video of a step can be added in the form as well, with no title yet. The service draws only saved steps, so the website saves what is written as a hidden artifact, a working copy, draws in it, puts the image on the step in the form and deletes the copy. The service keeps the image, and Create saves the artifact with it. Nothing shows a copy, and closing the page deletes it, but the service's events have its creation and deletion. Created while AI still draws, the artifact gets the image when it is done.
- The form has a Quiz switch, off at first: no step tells yet whether answers are wanted. On, each question added asks for its answer next, by keyboard alone. Turned off, it keeps the answers written so far but creates the artifact without them. An artifact's page needs no such switch, since its steps tell.
- The forms are off unless whoever runs the website turns them on, with an environment value: this is free software that people run on their own computers, and a user of a copy could think that a message reaches its creator. It is an environment value, not a config value, so turning them on changes no file of the repo. Off, they have no menu rows and their URLs open the first page. A replay still shows a form that a session opened.
- The forms are windows over the page, like Settings, so asking for something does not lose the user's place. Contact works without a login. A replay shows that a form was sent, or why it was not, but not what was being typed.
- Text is typed: no field has a microphone button. Speech is for the player.
- Deleting the user is the last row of the user menu, in red, and asks first, since it cannot be undone. Waiting telemetry is sent before the call. Events that could not be sent, unsaved edits and a running session are dropped after it, so nothing of the user is sent once they are gone. The website then does what it does at logout. It records no event of its own: the service's `user_deleted` ends the login in a replay, as `user_logged_out` does.

## Web tools

- Pages for admins and developers live in `web_tools/`, as in the service repo, not as routes of the website: the website's dev server and build never include them, so production holds only the app. They run on their own port with `npm run tools`.
- A tool imports the app from `src/` and draws it, so replay and the themes preview always show the real components. Their own chrome has a neutral look.
- The themes tool writes nothing to disk: it is a page, so it gives the edited `themes.json` to copy or download, and a person replaces the file. The draft is checked by the app's own config loader, so a draft the tool accepts is one the app loads.
- The themes tool edits values, not ids or names: ids are the values the service stores, and the app's theme picker shows the bundled names, so an edited name would not show in the preview.

## Telemetry of a screen whose data comes later

After a refresh, or on the first visit to the Session Log, a screen is recorded before its data is read. `screen_loaded` records the count or the artifact's fields once they arrive, so a replay knows what the user saw even when they did nothing more. `app_opened` does not wait for the data: a visit counts also when the service is down or the user leaves at once.

## Telemetry sending

- Events queue in memory and go in batches, one request at a time, on a timer and when a batch fills. When the page is hidden or closed, all queued events go at once, in batches started together, since a closed page runs no code to send the next after an answer; the service orders events by their times. The page-hide send uses `fetch` with `keepalive`, not `sendBeacon`, since `sendBeacon` cannot send the version headers. Browsers allow about 64 KiB of keepalive bodies in flight, so it stops at `keepalive_max_bytes` and the rest wait in the queue.
- A failed request is resent with the same event ids, so the service drops duplicates. A rejected event is never resent: it is a bug, logged as an error.
- Each event is checked against `configs/telemetry/events.json` before it is queued, the same check in tests and in the browser.

## Secure contexts on another device

A phone or another computer that opens the dev server by the computer's LAN address loads it over plain http, which is not a secure context. `crypto.randomUUID` is missing there, so `src/core/ids.ts` falls back to `getRandomValues`. The microphone needs a secure context too, so voice commands are off there and the buttons work. The dev server has no https mode: this is a web app, developed and tried in a browser on the same computer.

## The coach player

- A session goes through three pages: the artifact, where shuffle, random and repeat are set and Start is; the live coach; and the end, which says what was done and that it is in the Session Log, with a link to it, and has a button to do it again. A session done again takes the place of the end page in the browser's history, so the back button leads to the artifact. "Finish" and the last step lead to the end page. The back button and any other way out skip it, and a toast says the session was logged.
- The end page is a screen of its own in telemetry, `session_done`, with the numbers it shows. A URL cannot open it, since they are not kept: it opens the artifact.
- An artifact's steps are edited on its page, with no edit mode and no Save button. A change of steps, shuffle, random or repeat shows at once, is played by a session started right after, and goes back to what the service holds when the save fails.
- Changes of steps are saved together after a short pause, or when the user leaves the page or starts the coach, since each save takes one of the changes the service can undo. A closing page sends all of them at once, in place of a save under way, which may end with the page. Browsers send only about 64 KB then, so for a longer artifact with a change not saved yet the browser asks before the page closes, and the change is saved meanwhile. A save replaces the steps as a whole, so an edit of steps in another tab at the same time is lost; other parts of the artifact are kept.
- The answers of a quiz are hidden on the artifact's page until the user turns them on, each time the page opens, and so is the answer when a question is edited. A replay always shows them hidden, since the switch is not recorded.
- An image or video of a step is made by its own two buttons on the step, which open a window to choose the reference image AI takes the style from. The images are those the service offers, in its order, with its first one picked, so one more click is enough. The window is not a telemetry screen; the service's `step_media_requested` says which image was used. Asking again replaces it. Each step has its own task, and the rest of the artifact can be edited meanwhile; only the words of that step cannot, since the service finds the step by them. A save leaves out the media of a step being drawn, so it never puts an old image over a new one.
- A drawing under way is not in the URL or in telemetry. After a refresh the service goes on and the image shows the next time the artifacts are read, and a replay shows the images as they are now. In the player it is next to the ring, or, in an app wide enough, large on the right of the coach column, which is left of the middle on every step, so it does not jump. A step with none has the two buttons there instead. Their window pauses the session, as Settings does, and the user resumes it. What AI made shows in the session that runs. The player records the image of its step, so a replay shows the one the user saw. One that fails is a toast and a `client_error`.
- In replay, images and videos are passed in as data URLs, since an address would make the page call the service.
- The last step cannot be removed: the service keeps no artifact without steps. Measuring steps another way and back, while the page is open, keeps the amounts they had, also of steps renamed or moved meanwhile: the service gives steps no ids, so the editor gives them its own.
- The session runs in `src/player/`, outside React, and the screen draws the fields it gives. They are also the screen's telemetry state, so a replay shows each step as the user saw it: its text, amount, answer, the seconds left and what comes next, even after the artifact changed. `player_advanced` records the steps that no command started, and `player_auto_paused` a pause after the computer or phone slept.
- A timed step's clock starts when the coach finished the step's line, so a long question takes no time from its answer. The session is longer than the sum of its steps by what the coach says.
- The microphone closes before the coach speaks and opens again shortly after, so the coach never answers its own words. Each opening is a new recognizer, so nothing heard before a command can come back after it; for a moment after a command the same one is not taken again.
- A command is a short utterance that holds one of its phrases. In a step with an answer the whole utterance must be over first, since the user speaks the answer aloud and it may start with a command's word.
- An answer said aloud is compared with the step's own in the browser, word for word after writing both the same way (`src/player/answers.ts`), with no AI. The right one comes before the commands, since it may be one of their words. The coach says "Correct" to a match, and to anything else only the right answer, never that the user was wrong: the browser listens for one language, so a right answer in a Spanish drill does not match. For the same reason nothing counts the right answers: the Session Log entry has what was heard next to the right answer, and the user judges. An answer that is a number needs only the same number, since the word after it is often misheard. Words that are no answer, such as "um", long talk or the question itself, leave the question open.
- Browsers start listening up to a second before they take in sound, so the microphone shows as open only when they do. A short word may end with no final result: what was heard until then counts as whole.
- Chrome drops a short word said alone, such as "nine", and makes it out when it comes twice. So where the recognizer takes sound from the page, the player holds the microphone for the session and passes it on through `src/player/repeater.ts`, which plays one short utterance a second time. Of words heard twice, one is kept. Sound is let through only while the coach listens. Other browsers open the microphone by themselves.
- Safari reports the end of an utterance late or not at all, so words that do not change for a moment count as whole.
- The browser is asked for the microphone in the click on Start, before the coach's first line, since a browser may refuse to ask later and a question would talk over the coach. A user who does not answer it is not waited for long.
- Sound is started in the same click, with Web Audio, which then plays every later line without one. When the browser blocks it anyway, the player says so with a button to try again, and the steps go on.
- Each problem, of the microphone or the voice, has its own message and leaves the buttons working. Its start and its end are both events, so a replay shows the message for as long as the user saw it.
- An event with words the player heard records them twice: `heard_text` from their start, for analytics, and `heard_shown`, the last words that the screen showed, for a replay.
- The Session Log entry of a session is a text the user can change: the artifact, the playing time, and a line for each step with the time really spent on it, without pauses and the coach's line. A timed step cut short, by "next", "done" or the end of the session, says how much of its time was done. One left before its clock started is not listed.
- "Next" skips the rest of a timed step, its answer included, and "done" finishes it early. In the other steps both finish it.
- An artifact has no voice commands of its own: the service took them out of the artifact's format, so the player has only those in `player.json`.
- Random has no end: steps drawn by chance have no last one, so it goes on until the user finishes. Repeat then shows as on and cannot be changed, but the artifact keeps the value the user gave it for when random is off.
- Shuffle, random and repeat in the player are the artifact's own settings: a change plays at once and is saved to the artifact, as an edit that can be undone. The service replaces an artifact's whole content, so the save reads it first and changes only the playlist. A session started before the save is over starts with the change too. When the save fails, the user is told, and the change stays for the session.
- Leaving the player in any way ends and saves the session, closing the page included. Settings over it only pause it. A URL cannot start a session, since the browser wants a click for sound: it opens the artifact.
- A clock that stood still for long, as on a locked phone, pauses the session rather than count the time. The screen is kept on while a session runs, where the browser can.
