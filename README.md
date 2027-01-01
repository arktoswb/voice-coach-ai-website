# Voice Coach AI website

The web client of the [Voice Coach AI service](https://github.com/arktoswb/voice-coach-ai-service): describe a routine in a sentence, an AI agent turns it into steps, and the coach plays them in one of 12 voices, listening for voice commands. It is a simplified example repo that runs on your own computer, not a launched product.

Work in progress. What works now:

- Log in by picking a user or typing a new name. There are no passwords.
- Artifacts: list, open and delete. Describe a new one for AI to create; an empty list and the New artifact page offer example prompts to start from.
- Remakes: say on an open artifact what to change, and AI rewrites it. A request that does not fit it makes a new artifact.
- Editing an artifact on its page: its title, its description, and its steps: rename, set reps or time, reorder, remove and add. Changes save by themselves. A switch sets whether AI can read the artifact when it works on your others; on a wide screen a column next to the list has it for every artifact.
- Creating an artifact by hand, without AI: a routine, or a quiz with answers.
- The coach player: set shuffle, random and repeat on the artifact, press Start, and see at the end what you did. It speaks each step in the voice you picked, keeps the time or waits for you, and listens for "pause", "repeat", "next" and "done". Shuffle, random and repeat can also be changed while it plays, and are saved to the artifact. In a quiz you can say the answer aloud, and the coach tells you when it is right. Every session goes to the Session Log, with the time spent on each step, and for a question the answer heard and the right one. The buttons do the same where the browser has no microphone or no speech recognition.
- Session Log: text entries, written by the coach after each session or by you, to edit and delete.
- Settings: five color themes, and 12 coach voices with a preview, saved to the user. In a wide window they are in a panel on the left.
- Deleting the user, with their artifacts and Session Log, from the user menu.
- Forms to request a feature and to send a message to whoever runs the service. Off by default, see "Feedback forms".
- A refresh keeps the user, the screen and the open artifact.
- Web tools that replay a user's session from its telemetry and edit the themes.

See [REPO_ARCHITECTURE.md](REPO_ARCHITECTURE.md) and [strategy_docs/DECISIONS.md](strategy_docs/DECISIONS.md).

## Run locally

Needs Node 22 and the service running at http://127.0.0.1:8000 (see its README). The website holds no keys: AI and the coach's voice come from the service.

```bash
npm ci
npm run dev      # http://127.0.0.1:3000
npm run check    # all CI checks
```

Voice commands use the browser's speech recognition: Chrome and Safari have it. Chrome sends what the microphone hears to Google to recognize it, and Safari may send it to Apple.

Web tools, apart from the website, run with `npm run tools` at http://127.0.0.1:3001: a session replay and a themes editor. Replay a session at http://127.0.0.1:3001/replay/: open a JSON file of a session's event records, such as `tests/fixtures/session.json`, alone or with the data they need. The analytics dashboard can pass a session in by window messages instead; the page calls no service. How to integrate it: [integration_docs/REPLAY.md](integration_docs/REPLAY.md).

### Feedback forms

"Request a feature" and "Contact us" are off by default. What a user sends is stored in the database of the service this website calls, so it reaches whoever runs that service, not the creator of this software. To turn them on in your own copy, copy `.env.example` to `.env`, set `VITE_FEEDBACK_FORMS=true` in it, then start or build the website again.

On macOS and Linux it also works for one run: `VITE_FEEDBACK_FORMS=true npm run dev`.

## License

MIT. See `LICENSE`. The Chakra Petch font is under the SIL Open Font License 1.1, in `public/fonts/ChakraPetch-OFL.txt`.
