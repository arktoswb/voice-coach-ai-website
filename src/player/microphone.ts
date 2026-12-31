// The microphone's sound on its way to speech recognition, through the repeater. Only
// for browsers whose recognizer takes sound from the page: the others open the microphone
// by themselves.

import { config } from "../core/config";
import workletUrl from "./repeater.worklet.ts?worker&url";

const { repeater } = config["content/player.json"];

export interface Microphone {
  /** Asks the user the first time, in a click. Rejects with the browser's error. */
  open(): Promise<MediaStreamTrack>;
  /** Lets sound through, or not. */
  listen(on: boolean): void;
  /** Gives the microphone back to the browser. */
  close(): void;
}

export function createMicrophone(): Microphone {
  let context: AudioContext | null = null;
  let node: AudioWorkletNode | null = null;
  let stream: MediaStream | null = null;
  let closed = false;

  function close(): void {
    closed = true;
    stream?.getTracks().forEach((track) => track.stop());
    void context?.close();
    stream = context = node = null;
  }

  return {
    async open() {
      // In the click, or it would not run.
      const own = (context = new AudioContext());
      void own.resume();
      const loaded = own.audioWorklet.addModule(workletUrl);
      loaded.catch(() => {});
      const given = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      stream = given;
      if (!closed) await loaded;
      if (closed) {
        given.getTracks().forEach((track) => track.stop());
        throw new DOMException("closed meanwhile", "AbortError");
      }
      node = new AudioWorkletNode(own, "repeater", { channelCount: 1, processorOptions: repeater });
      const end = own.createMediaStreamDestination();
      own.createMediaStreamSource(given).connect(node).connect(end);
      return end.stream.getAudioTracks()[0];
    },
    listen(on) {
      stream?.getTracks().forEach((track) => (track.enabled = on));
      if (on) node?.port.postMessage("reset");
    },
    close,
  };
}
