# Session replay for analytics

How the analytics dashboard plays a user's session in the website's replay tool. The tool draws the real website app, rebuilt from the session's telemetry events, with play, pause, speeds, a scrubber and an event list.

The replay page calls no service, analytics included. The dashboard passes it the session and the data the session needs, by window messages. The page answers what data a session needs, so the dashboard never has to work it out.

Settings are in `configs/web_tools/replay.json` of this repo. This doc and that file change together.

## Where it runs

- The replay page is a web tool of this repo, apart from the website: `npm run tools`, then `http://127.0.0.1:3001/replay/`. Host and port are in `configs/web_tools/web_tools.json`.
- The page takes messages only from the origins in `message_origins`: today `http://127.0.0.1:3100` and `http://localhost:3100`, the dashboard run locally. A dashboard at another origin is added there.

## What the dashboard adds

A play button on each telemetry session. It opens the replay page, in a new window or an iframe, and passes it that session:

1. The page loads and posts `replay_ready` to the window that opened or embeds it.
2. The dashboard posts `replay_load` with the input: the session's records, and the data they need if it already knows it.
3. The page plays the input, and answers `replay_needs` with the data those records need.
4. If the input lacked some of it, the dashboard posts `replay_load` again with the records and that data. With the same records, the page keeps its place in the session and shows it with the new data.

A dashboard can always send the records alone first, then again with the data the page asks for. One that already sends everything the page can ask for, such as the settings of every user in the session, sends once.

## Messages

Each message is an object with a `type`. The names are `messages` in `configs/web_tools/replay.json`.

`replay_ready`, from the page:

```json
{ "type": "replay_ready" }
```

- Posted once, when the page loads, to `window.opener`, else `window.parent` when the page is in an iframe. A page opened with `noopener` has no opener and posts nothing.
- Posted to each allowed origin in turn; the browser delivers it only to the one the dashboard is on.

`replay_load`, from the dashboard:

```json
{ "type": "replay_load", "input": { "records": [], "data": { "users": {} } } }
```

- Post it to the page's window with the page's origin as the target origin.
- The page ignores it from an origin not in `message_origins`.
- An input that does not parse, or has no record with a readable time, such as an empty list, shows its error on the page, and no answer is sent.

`replay_needs`, from the page, after each `replay_load` the page accepts:

```json
{ "type": "replay_needs", "needs": { "users": ["7"] } }
```

- Sent to the window and origin the `replay_load` came from.
- `needs` lists, by kind, the ids whose data the records' own events do not show. It depends only on the records, so it is the same after the second `replay_load` as after the first: a dashboard sends the data once, and does not answer the second `replay_needs`.
- Today the only kind is `users`. Later kinds, such as artifacts and Session Log rows, are added as new keys. A dashboard ignores keys it does not know; their data then shows as a placeholder.

## The input

```json
{
  "records": [ ... ],
  "data": {
    "users": {
      "7": { "theme": "cyan", "voice_id": "Leda" }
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

## What the page shows with data missing

The page shows every piece of data by one rule:

1. What the session's events show. For example, a settings change shows the theme before and after it.
2. Otherwise, the data passed in.
3. Otherwise, defaults or a placeholder, and the session still plays. The page names the data it is missing above the player.

So a session plays with the records alone, and plays as the user saw it once the data `replay_needs` asks for is passed.

## Example

From the dashboard, with a new window:

```js
const replayUrl = "http://127.0.0.1:3001/replay/";
const replayOrigin = new URL(replayUrl).origin;

function playSession(records, usersSettings) {
  const page = window.open(replayUrl);
  let sentData = false;
  const onMessage = (event) => {
    if (event.source !== page || event.origin !== replayOrigin) return;
    if (event.data?.type === "replay_ready") {
      page.postMessage({ type: "replay_load", input: { records } }, replayOrigin);
    } else if (event.data?.type === "replay_needs" && !sentData) {
      sentData = true;
      const users = {};
      for (const id of event.data.needs.users ?? []) if (usersSettings[id]) users[id] = usersSettings[id];
      page.postMessage({ type: "replay_load", input: { records, data: { users } } }, replayOrigin);
    }
  };
  window.addEventListener("message", onMessage);
}
```

With an iframe, `page` is `iframe.contentWindow`.

## Without the dashboard

The page can also open a JSON file of the same input, from its own Open button: for a session saved by hand, or a bug report. `tests/fixtures/session.json` in this repo is one.

## Changes

The messages and the input are a contract with the dashboard. A change that a dashboard built against the last version would not handle, such as a renamed message or field, is listed in `configs/versions.json` and changes this doc in the same piece of work. New data kinds and new optional fields are additions: a dashboard that does not send them still plays sessions.
