# Session replay for analytics

How the analytics dashboard plays a user's session in the website's replay tool. The tool draws the real website app, rebuilt from the session's telemetry events, with play, pause, speeds, a scrubber and an event list.

The replay page calls no service, analytics included. The dashboard passes it the session and the data the session needs, by window messages. The page answers what data a session needs, so the dashboard never has to work it out.

Settings are in `configs/web_tools/replay.json` of this repo. This doc and that file change together.

The website's side is built: the page, its messages and its input, as described here. The service's side is built too, in its API 0.2.0. The analytics repo's side is not built yet: "Where the data comes from" lists that work.

## Where it runs

- The replay page is a web tool of this repo, apart from the website: `npm run tools`, then `http://127.0.0.1:3001/replay/`. Host and port are in `configs/web_tools/web_tools.json`.
- The page takes messages only from the origins in `message_origins`: today `http://127.0.0.1:3100` and `http://localhost:3100`, the dashboard run locally. A dashboard at another origin is added there.

## What the dashboard adds

A play button on each telemetry session. It opens the replay page, in a new window or an iframe, and passes it that session:

1. The page loads and posts `replay_ready` to the window that opened or embeds it.
2. The dashboard posts `replay_load` with the input: the session's records, and the data they need if it already knows it.
3. The page shows the session, paused at its start until the viewer presses Play, and answers `replay_needs` with the data those records need.
4. If the input lacked some of it, the dashboard posts `replay_load` again with the records and that data. With the same records, the page keeps its place in the session and shows it with the new data.

A dashboard can always send the records alone first, then again with the data the page asks for. One that already sends everything the page can ask for, sends once.

## Messages

Each message is an object with a `type`. The names are `messages` in `configs/web_tools/replay.json`.

`replay_ready`, from the page:

```json
{ "type": "replay_ready" }
```

- Posted once each time the page loads, so again when the viewer reloads it: answer each one from the start, with `replay_load`. Posted to `window.opener`, else `window.parent` when the page is in an iframe. A page opened with `noopener` has no opener and posts nothing.
- Posted to each allowed origin in turn; the browser delivers it only to the one the dashboard is on.

`replay_load`, from the dashboard:

```json
{ "type": "replay_load", "input": { "records": [], "data": { "users": {} } } }
```

- Post it to the page's window with the page's origin as the target origin.
- The page ignores it from an origin not in `message_origins`.
- An input that does not parse, or has no record with a readable time, such as an empty list, shows its error on the page, and no answer is sent. Data that does not have the shapes below fails the whole input, so leave out what you do not have: a `null` in its place fails too.

`replay_needs`, from the page, after each `replay_load` the page accepts:

```json
{
  "type": "replay_needs",
  "needs": { "users": ["7"], "artifacts": ["7"], "session_log": [], "media": [], "content": ["example_prompts"] }
}
```

- Sent to the window and origin the `replay_load` came from.
- `needs` lists, by kind, the ids whose data the records' own events do not show. It depends only on the records, so it is the same after the second `replay_load` as after the first: a dashboard sends the data once, and does not answer the second `replay_needs`.
- The kinds are `users`, `artifacts`, `session_log`, `media` and `content`, described under "The input". A kind that needs nothing is an empty list. Later kinds are added as new keys. A dashboard ignores keys it does not know, and may leave out data it does not have; what is not passed shows as a placeholder.

## The input

```json
{
  "records": [ ... ],
  "data": {
    "users": {
      "7": { "theme": "cyan", "voice_id": "Leda" }
    },
    "artifacts": {
      "7": [
        {
          "id": 12,
          "updated_at": "2026-12-08T09:15:02.481000Z",
          "document": {
            "title": "Morning yoga",
            "description": "A short flow",
            "steps": [{ "text": "Mountain pose", "seconds": 60 }],
            "playlist": { "shuffle": false, "random": false, "repeat": false },
            "ai_can_read": true
          }
        }
      ]
    },
    "session_log": {
      "7": [
        {
          "id": 4,
          "text": "Morning yoga, 10 min\nMountain pose (1 min)",
          "created_at": "2026-12-09T06:10:00Z"
        }
      ]
    },
    "media": {
      "m_0f8c6a1e5b7d4c39a2e1f0b9d8c7a6e5": "data:image/webp;base64,UklGRg..."
    },
    "content": {
      "login_users": [{ "id": 7, "name": "Anna" }],
      "example_prompts": [{ "id": "yoga_flow", "title": "Yoga flow", "prompt": "A gentle morning flow." }],
      "voices": { "default": "Leda", "voices": [{ "id": "Leda", "name": "Leda" }] }
    }
  }
}
```

A bare list of records is also an input, with no data.

`records`: the session's telemetry events as analytics stores them, in the stored record shape of `TELEMETRY.md` in the service repo.

- All events with the session's `session_id`: the website's own and the server's. Server events carry the session id from the website's headers.
- In any order, at least one. The page plays them by `time_user`, else `time_server`, and leaves out a record where neither can be read.
- Records keep every field as stored. The page ignores fields it does not use, and plays events and screens it does not know, showing an unknown screen as a placeholder with its recorded fields. Records from older and newer website versions play.
- The app is drawn at the size each event's `client_system` records in `screen_width` and `screen_height`, which the website fills with the size of the browser window. A session that records no size plays at a default size by `client_system.device_type`.

`data`: what the records need that their events do not show, as it is now, by kind. Optional, and every kind in it is optional.

- `users`: a user id, as a string, to that user's settings now: `theme` and `voice_id`, as the `users` entity of the service's change feed holds them. Either may be left out. Send the users `replay_needs` lists, or every user in the session.
- `artifacts`: a user id to the list of that user's artifacts now, newest first, each as `GET /artifacts` in the service's `API_USER.md` answers it. The page reads `id`, `updated_at` and the `document` fields above; more fields are fine. `updated_at` is optional: with it, the page says when an artifact was changed after the user saw it. `document.remake_placeholders` is optional too: the first one shows in the empty remake box.
  The page asks for them for the list, an open artifact, and a coach player that recorded no `step_text`, as website versions before the player did. A player that recorded it shows its steps from the events alone.
- `session_log`: a user id to the list of that user's Session Log entries now, newest first, each as `GET /session-log` answers it. The page reads `id`, `text` and `created_at`.
- `media`: the images and videos of steps, each by its id as a data URL: `data:image/webp;base64,...` or `data:video/mp4;base64,...`. Any other URL fails the input, since the page would call for it. `replay_needs` lists the ids the coach player recorded in `step_media_id`. An open artifact's page also shows the `media.id` of its steps, which are in the artifacts passed in and not in the records, so a dashboard adds those itself. One not passed shows as an icon.
- `content`: data that is the same for every user, by name. `replay_needs` lists the names.
  - `login_users`: the users the login screen lists, as `users` in `GET /users`.
  - `example_prompts`: as `prompts` in `GET /content/example-prompts`.
  - `voices`: the whole answer of `GET /content/voices`. Needed for most desktop sessions: a wide app shows the settings next to every screen.

## Where the data comes from

Analytics stores only the fields its views use, so its DB does not hold all of this. It should not store more for replay: its backend collects the data when an admin plays a session, passes it on, and keeps none of it. The page needs no change for this. What is left to build is in the analytics repo.

| Data                           | Source                                                           |
| ------------------------------ | ---------------------------------------------------------------- |
| `records`                      | Analytics DB, `telemetry_events` with the session's `session_id` |
| `users`, `content.login_users` | Analytics DB, `users`: `entity_id`, `name`, `theme`, `voice_id`  |
| `artifacts`                    | The service, snapshot of `artifacts` for the user                |
| `session_log`                  | The service, snapshot of `session_logs` for the user             |
| `media`                        | The service, `GET /media/{id}`, made into a data URL             |
| `content.example_prompts`      | The service, `GET /content/example-prompts`, its `prompts`       |
| `content.voices`               | The service, `GET /content/voices`, the whole answer             |

### In the service repo

Built, in API 0.2.0: `GET /analytics/snapshot/{entity}` takes an optional `user_id`, which gives one user's rows, as the service's `API_ANALYTICS.md` describes.

### In the analytics repo

Backend:

1. Move `source_service.api_version` in `configs/system/change_feed.json` to 0.2.0, the service version with `user_id` and images, and add the two content paths to `paths` and to its model in `app/core/config.py`.
2. In `app/services/source_service/client.py`, let `snapshot_page` take a `user_id`, and add the two content calls and `GET /media/{id}`. They need no key, only the version headers the client sends already.
3. Add an endpoint that gives a session's records, such as `GET /replay/sessions/{session_id}`, as `{"records": [...]}` in the stored record shape:
   - Every event with that `session_id`, whatever the dashboard's filters are.
   - `time_server` with its UTC offset, and `time_user` as it is stored, with the user's. A time with no offset is read as the viewer's local time, and the events play out of order.
   - `404` when there are none.
4. Add an endpoint that takes the page's `needs` as they are and answers the `data` of the input, such as `POST /replay/data`. Store and log none of the content. For each kind:
   - `users`: the listed ids from the DB, as `{"theme", "voice_id"}` by id.
   - `artifacts` and `session_log`: for each id, read every page of the snapshot while `has_more`. Make each row `{"id": entity_id, ...payload}`. Pages come by id, oldest first, so sort them: both by `created_at`, newest first.
   - `media`: the listed ids, and those on the steps of the artifacts it answers that the session opened. `GET /media/{id}` needs no headers; its `Content-Type` is the data URL's type. Leave out one that answers `404`: an image no step uses is deleted after a while.
   - `content`: only the listed names. `login_users` is every user in the DB, oldest first, each as `{"id": entity_id, "name"}`.
   - Skip a kind it does not know.
5. When the service cannot be reached, or does not have something, leave that part out and answer the rest. A user with no rows gets an empty list, which is not the same as left out.

A deleted user's events are deleted in analytics too, so little of their sessions is left to play: the events with no user, such as those before the login, and any the service sent after the delete.

Dashboard:

1. Put a play button on each session in `dashboard/src/components/logs/SessionTimeline.tsx`, next to the header's own button, not inside it, and the replay page's URL in a config. A group with no `session_id` gets none.
2. Open the page in the click itself, or the browser blocks the window, and without `noopener`. Ask for the records in the same click: the page waits for them.
3. Take the records from the endpoint, not from the group on the screen, whose entries are in the metrics shape and may be filtered.
4. On `replay_ready`, post the records alone. On the first `replay_needs` after it, call the data endpoint with its `needs`, and post the records again with the answer. The viewer can play meanwhile. The example below does this.

The content is as it is now, not as it was in the session. Events hold the small part that must be as it was: an open artifact's `artifact_title` and `artifact_updated_at`.

## What the page shows with data missing

The page shows every piece of data by one rule:

1. What the session's events show. For example, a settings change shows the theme before and after it, a list recorded as empty shows empty, and an open artifact shows the title and playlist settings recorded with it.
2. Otherwise, the data passed in.
3. Otherwise, defaults or a placeholder, and the session still plays. The page names the data it is missing above the player.

So a session plays with the records alone, and plays as the user saw it once the data `replay_needs` asks for is passed.

## Example

From the dashboard, with a new window:

```js
const replayUrl = "http://127.0.0.1:3001/replay/";
const replayOrigin = new URL(replayUrl).origin;

// Called in the click. fetchRecords asks the analytics backend for the session's records,
// and fetchData for the input's data by what the page needs.
function playSession(sessionId, fetchRecords, fetchData) {
  const page = window.open(replayUrl);
  if (!page) return; // The browser blocked the window.
  const loading = fetchRecords(sessionId);
  loading.catch(() => {}); // It can fail before the page is ready. onMessage reports it.
  let sentData = false;
  const load = (input) => page.postMessage({ type: "replay_load", input }, replayOrigin);
  const onMessage = async (event) => {
    if (event.source !== page || event.origin !== replayOrigin) return;
    try {
      if (event.data?.type === "replay_ready") {
        // Again after a reload of the page, which starts over.
        sentData = false;
        load({ records: await loading });
      } else if (event.data?.type === "replay_needs" && !sentData) {
        sentData = true;
        load({ records: await loading, data: await fetchData(event.data.needs) });
      }
    } catch (error) {
      console.error("replay", error); // Without the data, the session plays from its records.
    }
  };
  window.addEventListener("message", onMessage);
  const closed = setInterval(() => {
    if (!page.closed) return;
    clearInterval(closed);
    window.removeEventListener("message", onMessage);
  }, 1000);
}
```

With an iframe, `page` is `iframe.contentWindow`, and the listener is removed with the iframe.

## Without the dashboard

The page can also open a JSON file of the same input, from its own Open button: for a session saved by hand, or a bug report. `tests/fixtures/session.json` in this repo is one.

## Changes

The messages and the input are a contract with the dashboard. A change that a dashboard built against the last version would not handle, such as a renamed message or field, is listed in `configs/versions.json` and changes this doc in the same piece of work. New data kinds and new optional fields are additions: a dashboard that does not send them still plays sessions.
