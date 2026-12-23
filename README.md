# Voice Coach AI website

The web client of the [Voice Coach AI service](https://github.com/arktoswb/voice-coach-ai-service): describe a routine in a sentence, an AI agent turns it into steps, and the coach plays them in one of 12 voices, listening for voice commands. It is a simplified example repo that runs on your own computer, not a launched product.

Work in progress. This first version is the scaffold: five color themes, the app shell (a desktop web app that also fits a phone), the service client, telemetry, and web tools that replay a user's session from its telemetry and edit the themes. Login, artifacts and the coach player come next.

See [REPO_ARCHITECTURE.md](REPO_ARCHITECTURE.md) and [strategy_docs/DECISIONS.md](strategy_docs/DECISIONS.md).

## Run locally

Needs Node 22 and the service running at http://127.0.0.1:8000 (see its README). The website holds no keys: AI and the coach's voice come from the service.

```bash
npm ci
npm run dev      # http://127.0.0.1:3000
npm run check    # all CI checks
```

Web tools, apart from the website, run with `npm run tools` at http://127.0.0.1:3001: a session replay and a themes editor. Replay a session at http://127.0.0.1:3001/replay/: open a JSON file of a session's event records, such as `tests/fixtures/session.json`, alone or with the data they need. The analytics dashboard can pass a session in by window messages instead; the page calls no service. How to integrate it: [integration_docs/REPLAY.md](integration_docs/REPLAY.md).

## License

MIT. See `LICENSE`. The Chakra Petch font is under the SIL Open Font License 1.1, in `public/fonts/ChakraPetch-OFL.txt`.
