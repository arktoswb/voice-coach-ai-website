// Listens with the browser's speech recognition. The player opens and closes it around
// the coach's own voice; here it is kept open while wanted, since browsers end it by
// themselves after a silence, and its problems are told apart.

import { config, type PlayerIssue } from "../core/config";
import { createMicrophone, type Microphone } from "./microphone";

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
  onaudiostart: (() => void) | null;
  onresult: ((event: { results: ArrayLike<RecognitionResult> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  /** Without a track it opens the microphone by itself. */
  start(track?: MediaStreamTrack): void;
  abort(): void;
}
type RecognitionClass = new () => Recognition;

function recognitionClass(): RecognitionClass | undefined {
  const browser = window as { SpeechRecognition?: RecognitionClass; webkitSpeechRecognition?: RecognitionClass };
  return browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
}

/** Recognizers that take sound from the page came with this method. */
const takesSound = () =>
  "available" in (recognitionClass() ?? {}) &&
  "AudioWorkletNode" in window &&
  navigator.mediaDevices?.getUserMedia !== undefined;

export interface ListenerEvents {
  /** Words of one utterance so far. whole says it is over, or has not changed for a while. */
  onHeard(text: string, whole: boolean): void;
  /** The microphone takes in sound, or closed. */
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
  /** Stops, and gives the microphone back. It can be asked for again. */
  end(): void;
}

const ISSUES: Record<string, PlayerIssue> = {
  "not-allowed": "microphone_denied",
  "service-not-allowed": "microphone_denied",
  "audio-capture": "microphone_missing",
  "language-not-supported": "speech_recognition_unsupported",
};
/** The same from getUserMedia. */
const REFUSALS: Record<string, PlayerIssue> = {
  NotAllowedError: "microphone_denied",
  NotFoundError: "microphone_missing",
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
  let microphone: Microphone | null = null;
  /** The microphone's sound, once the user allowed it. Null where the recognizer opens it. */
  let track: MediaStreamTrack | null = null;
  let opening = false;

  function giveUp(issue: PlayerIssue): void {
    failed = true;
    wanted = false;
    // Nothing listens now, so nothing may take in sound either.
    giveBack();
    events.onIssue(issue);
  }

  function close(): void {
    const closing = active;
    active = null;
    closing?.abort();
    microphone?.listen(false);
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
    let finals = 0;
    let latest = "";
    let lastWhole = "";
    let settle: ReturnType<typeof setTimeout> | undefined;
    let audioWait: ReturnType<typeof setTimeout> | undefined;
    /** Tells the words so far as whole, while they wait for a change. */
    let settleNow: (() => void) | null = null;
    const isActive = () => active === recognition;
    const listens = () => isActive() && wanted;

    const asked = () => {
      answered?.();
      answered = null;
    };
    const hears = () => {
      clearTimeout(audioWait);
      if (listens()) events.onOpen(true);
    };
    recognition.onstart = () => {
      if (!isActive()) return recognition.abort();
      asked();
      if (!wanted) return close();
      // Chrome starts up to a second before it takes in sound: a word said then is lost.
      audioWait = setTimeout(hears, listening.audio_wait_seconds * 1000);
    };
    recognition.onaudiostart = hears;

    const tellWhole = (index: number, heard: string) => {
      clearTimeout(settle);
      settleNow = null;
      const told = `${index} ${heard}`;
      if (!heard || !listens() || lastWhole === told) return;
      lastWhole = told;
      events.onHeard(heard, true);
    };
    recognition.onresult = ({ results }) => {
      if (!listens() || results.length === 0) return;
      failures = 0;
      // One event can end an utterance and begin the next, so each that is over is told.
      let index = Math.min(finals, results.length - 1);
      for (; index < results.length && results[index].isFinal; index++)
        tellWhole(index, results[index][0].transcript.trim());
      finals = index;
      // What is not over can come in parts.
      const parts = Array.from(results).slice(index);
      const heard = parts
        .map((part) => part[0].transcript.trim())
        .filter(Boolean)
        .join(" ");
      const told = `${index} ${heard}`;
      // The same words again are no change: the wait for one goes on.
      if (!heard || !listens() || told === latest) return;
      latest = told;
      clearTimeout(settle);
      const at = index;
      settleNow = () => tellWhole(at, heard);
      settle = setTimeout(settleNow, listening.settle_seconds * 1000);
      events.onHeard(heard, false);
    };
    recognition.onerror = ({ error }) => {
      if (!isActive()) return;
      if (ISSUES[error]) giveUp(ISSUES[error]);
      else if (HARMLESS.includes(error)) failures = 0;
      else if (++failures >= listening.max_failures) giveUp("speech_recognition_failed");
    };
    recognition.onend = () => {
      clearTimeout(audioWait);
      // A short word may never be called final: the browser ends, and it was the whole of it.
      settleNow?.();
      clearTimeout(settle);
      if (!isActive()) return;
      active = null;
      asked();
      events.onOpen(false);
      if (wanted) reopen();
    };
    try {
      microphone?.listen(true);
      if (track?.readyState === "live") recognition.start(track);
      else recognition.start();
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

  function giveBack(): void {
    microphone?.close();
    microphone = track = null;
  }

  /** Asks for the microphone's sound. False where it cannot be had but may be asked for by the recognizer. */
  async function askForSound(): Promise<boolean> {
    giveBack();
    const mine = (microphone = createMicrophone());
    opening = true;
    try {
      const given = await mine.open();
      if (microphone !== mine) return true;
      track = given;
      mine.listen(false);
    } catch (error) {
      if (microphone !== mine) return true;
      giveBack();
      const issue = REFUSALS[(error as DOMException).name];
      if (!issue) return false;
      giveUp(issue);
    } finally {
      if (microphone === mine || microphone === null) opening = false;
    }
    if (wanted && !active) open();
    return true;
  }

  return {
    ask() {
      failed = false;
      failures = 0;
      if (window.isSecureContext === false) giveUp("insecure_page");
      else if (!recognitionClass()) giveUp("speech_recognition_unsupported");
      if (failed) return Promise.resolve();
      const byRecognizer = () =>
        new Promise<void>((resolve) => {
          answered = resolve;
          if (!active) open();
        });
      if (!takesSound()) return byRecognizer();
      return askForSound().then((had) => (had ? undefined : byRecognizer()));
    },
    start() {
      if (failed || wanted) return;
      wanted = true;
      if (!active && !opening) open();
    },
    stop() {
      wanted = false;
      clearTimeout(restart);
      if (answered) return;
      close();
    },
    end() {
      wanted = false;
      clearTimeout(restart);
      close();
      giveBack();
      opening = false;
    },
  };
}
