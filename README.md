# Voice Coach AI website

The web client of the [Voice Coach AI service](https://github.com/arktoswb/voice-coach-ai-service). Describe what you want in a sentence, an AI agent turns it into a routine of steps, and a coach plays it out loud in one of 12 voices, listening for your voice commands.

It is a simplified example repo that runs on your own computer, not a launched product.

![Artifacts in the Black theme](screenshots/artifacts_black_theme.png)

## Use cases

- Twister with your own commands, such as "head on color".
- Exercise routines and workouts.
- Pose training, such as yoga or fashion poses.
- Language learning: a phrase, time to answer, then the translation.
- Any question drill, such as a math or trivia quiz. Say the answer aloud, and the coach tells you when it is right.

## What is included

- Artifacts, which are routines and quizzes: AI creates one from your request or an example prompt, and remakes an open one as you ask. You can also write one by hand, and edit its title, description and steps in place.
- Images and short looping videos of steps, which AI makes one at a time from a reference image you choose. They show in the list of steps and while the coach plays the step.
- The coach player: speaks each step, keeps the time or waits for you, and takes commands such as "pause", "repeat", "next" and "done" by voice or button. Shuffle, random and repeat.
- Session Log: what you did in each session, written by the coach, with your own notes.
- A switch on each artifact for whether AI may read it while it works on your others.
- Users who log in by picking or typing a name, with five color themes and a coach voice.
- Telemetry of screens, the player and errors, sent to the service.
- Web tools for developers: a session replay that plays a user's session like a video from its telemetry, and a themes editor.
- Forms to request a feature and to contact whoever runs the service, off by default. See "Feedback forms".

![Artifacts in the Cyan theme](screenshots/artifacts_cyan_theme.png)

## What is not included

A real product would add:

- OAuth or another real login. Here anyone can log in as any name.
- Hosting.
- Privacy controls. A replay, for example, shows what users typed and said.
- Log shipping to a service such as Sentry. Here logs only go to the browser's console.

## How it can be useful

- As an app, for the use cases above.
- As a starting point for a voice client: speech recognition that closes while the coach speaks, hears short words, and falls back to buttons, in `src/player/`.
- As an example of session replay with no recording of the screen: the app draws from one state, and a session's telemetry events rebuild it. The [analytics](https://github.com/arktoswb/voice-coach-ai-analytics) dashboard can open it as [integration_docs/REPLAY.md](integration_docs/REPLAY.md) describes. Its side is not built yet.
- As an example of a maintainable agentic, vibe-coded project: business logic in `configs/`, each file checked by a typed model, and docs that tell each session what goes where. See [REPO_ARCHITECTURE.md](REPO_ARCHITECTURE.md), [CLAUDE.md](CLAUDE.md) and [strategy_docs/DECISIONS.md](strategy_docs/DECISIONS.md).

## Run locally

1. Run the [service](https://github.com/arktoswb/voice-coach-ai-service) at http://127.0.0.1:8000, as its README says. The website does not work without it. Its `.env` holds the keys, and the website holds none:
   - `OPENAI_API_KEY`, for AI create and remake, and images of steps.
   - `GEMINI_API_KEY`, for videos of steps.
   - `GOOGLE_CLOUD_TTS_API_KEY`, for the coach's voice.

   Without a key, only the features that use it fail.

2. Run the website. It needs Node 22.

   ```bash
   npm ci
   npm run dev      # http://127.0.0.1:3000
   ```

`npm run check` runs all CI checks.

### Browser support for voice

Voice commands and spoken answers use the browser's own speech recognition, in English. Everything else, the coach's voice included, works without it, and the buttons do the same as the commands.

Voice was verified only in Chrome on a computer. It was not verified in any other browser:

- Chrome: verified. It sends what the microphone hears to Google to recognize it.
- Safari: not verified. It has speech recognition, and may send what it hears to Apple.
- Firefox: not verified. It has speech recognition on a computer since version 160, and recognizes on the device. Older versions and Firefox for Android have none, so buttons only.
- Others, such as Edge: not verified.

The player says so when voice does not work.

The browser asks for the microphone when you press Start. It gives it only to a page at `127.0.0.1`, `localhost` or an https address.

### Web tools

`npm run tools` serves them at http://127.0.0.1:3001, apart from the website.

- Replay, at http://127.0.0.1:3001/replay/: open a JSON file of a session's event records, such as `tests/fixtures/session.json`. It calls no service.
- Themes, at http://127.0.0.1:3001/themes/: edit `configs/content/themes.json` and see it in the real app.

### Feedback forms

"Request a feature" and "Contact us" are off by default. What a user sends is stored by the service this website calls, so it reaches whoever runs that service, not the creator of this software. To turn them on in your own copy, copy `.env.example` to `.env`, set `VITE_FEEDBACK_FORMS=true` in it, then start or build the website again.

## License

MIT. See `LICENSE`. The Chakra Petch font is under the SIL Open Font License 1.1, in `public/fonts/ChakraPetch-OFL.txt`.
