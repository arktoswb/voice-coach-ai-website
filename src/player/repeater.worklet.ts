// The repeater as an audio node. Any message makes it forget what it heard.

import { Repeater, type RepeaterSettings } from "./repeater";

// What the audio thread has, which TypeScript's DOM types leave out.
declare const sampleRate: number;
declare const registerProcessor: (name: string, processor: unknown) => void;
declare const AudioWorkletProcessor: new () => { readonly port: MessagePort };

class RepeaterProcessor extends AudioWorkletProcessor {
  private readonly repeater: Repeater;

  constructor({ processorOptions }: { processorOptions: RepeaterSettings }) {
    super();
    this.repeater = new Repeater(sampleRate, processorOptions);
    this.port.onmessage = () => this.repeater.reset();
  }
  process([input]: Float32Array[][], [output]: Float32Array[][]): boolean {
    if (input?.[0] && output?.[0]) this.repeater.process(input[0], output[0]);
    return true;
  }
}
registerProcessor("repeater", RepeaterProcessor);
