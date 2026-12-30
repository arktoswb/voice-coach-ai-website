// Listens with the browser's speech recognition. The player opens and closes it around
// the coach's own voice; here it is kept open while wanted, since browsers end it by
// themselves after a silence, and its problems are told apart.

import { config, type PlayerIssue } from "../core/config";

const { listening } = config["content/player.json"];

// The part of the Web Speech API used here, which TypeScript's DOM types leave out.
interface RecognitionResult {
  readonly isFinal: boolean;
  readonly [index: number]: { readonly transcript: string };
}
export interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onstart: (() => void) | null;
  onresult: ((event: { results: ArrayLike<RecognitionResult> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  abort(): void;
}
type RecognitionClass = new () => Recognition;

function recognitionClass(): RecognitionClass | undefined {
  const browser = window as { SpeechRecognition?: RecognitionClass; webkitSpeechRecognition?: RecognitionClass };
  return browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
}

export interface ListenerEvents {
  /** Words of one utterance so far. whole says it is over, or has not changed for a while. */
  onHeard(text: string, whole: boolean): void;
  /** The microphone opened or closed. */
  onOpen(open: boolean): void;
  /** Listening does not work, until ask() is called again. */
  onIssue(issue: PlayerIssue): void;
}

export interface Listener {
  /**
   * Opens the microphone for a moment, so the browser asks the user for it. Called in a
   * click, since a browser may refuse to ask otherwise. Resolves when it is allowed or not.
   */
  ask(): Promise<void>;
  start(): void;
  stop(): void;
}

const ISSUES: Record<string, PlayerIssue> = {
  "not-allowed": "microphone_denied",
  "service-not-allowed": "microphone_denied",
  "audio-capture": "microphone_missing",
  "language-not-supported": "speech_recognition_unsupported",
};
/** Errors that are part of listening: nobody spoke, or it was closed. */
const HARMLESS = ["no-speech", "aborted"];

export function createListener(events: ListenerEvents): Listener {
  let wanted = false;
  let failed = false;
  let failures = 0;
  let active: Recognition | null = null;
  let restart: ReturnType<typeof setTimeout> | undefined;
  /** Set while the browser asks the user: closing the recognizer then would take the question away. */
  let answered: (() => void) | null = null;

  function giveUp(issue: PlayerIssue): void {
    failed = true;
    wanted = false;
    events.onIssue(issue);
  }

  function close(): void {
    const closing = active;
    active = null;
    closing?.abort();
    events.onOpen(false);
  }

  function open(): void {
    clearTimeout(restart);
    const recognition = new (recognitionClass()!)();
    active = recognition;
    recognition.lang = listening.language;
    recognition.continuous = true;
    recognition.interimResults = true;

    // One recognizer hears many utterances, and says each many times as it makes it out.
    let latest = "";
    let lastWhole = "";
    let settle: ReturnType<typeof setTimeout> | undefined;
    const isActive = () => active === recognition;

    const asked = () => {
      answered?.();
      answered = null;
    };
    recognition.onstart = () => {
      if (!isActive()) return recognition.abort();
      asked();
      if (wanted) events.onOpen(true);
      else close();
    };
    recognition.onresult = ({ results }) => {
      if (!isActive() || !wanted || results.length === 0) return;
      failures = 0;
      const result = results[results.length - 1];
      const heard = result[0].transcript.trim();
      const told = `${results.length} ${heard}`;
      if (!heard) return;
      // The same words again are no change: the wait for one goes on.
      if (!result.isFinal && told === latest) return;
      latest = told;
      clearTimeout(settle);
      const whole = () => {
        if (!isActive() || !wanted || lastWhole === told) return;
        lastWhole = told;
        events.onHeard(heard, true);
      };
      if (result.isFinal) return whole();
      events.onHeard(heard, false);
      settle = setTimeout(whole, listening.settle_seconds * 1000);
    };
    recognition.onerror = ({ error }) => {
      if (!isActive()) return;
      if (ISSUES[error]) giveUp(ISSUES[error]);
      else if (HARMLESS.includes(error)) failures = 0;
      else if (++failures >= listening.max_failures) giveUp("speech_recognition_failed");
    };
    recognition.onend = () => {
      clearTimeout(settle);
      if (!isActive()) return;
      active = null;
      asked();
      events.onOpen(false);
      if (wanted) reopen();
    };
    try {
      recognition.start();
    } catch {
      // The one before is still closing.
      active = null;
      if (++failures >= listening.max_failures) {
        asked();
        giveUp("speech_recognition_failed");
      } else if (wanted || answered) reopen();
    }
  }

  function reopen(): void {
    clearTimeout(restart);
    restart = setTimeout(() => {
      if ((wanted || answered) && !active) open();
    }, listening.restart_seconds * 1000);
  }

  return {
    ask() {
      failed = false;
      failures = 0;
      if (window.isSecureContext === false) giveUp("insecure_page");
      else if (!recognitionClass()) giveUp("speech_recognition_unsupported");
      if (failed) return Promise.resolve();
      return new Promise((resolve) => {
        answered = resolve;
        if (!active) open();
      });
    },
    start() {
      if (failed || wanted) return;
      wanted = true;
      if (!active) open();
    },
    stop() {
      wanted = false;
      clearTimeout(restart);
      if (answered) return;
      close();
    },
  };
}
