// Says a short word twice to speech recognition. Chrome drops a word such as "nine" said
// alone, and makes it out when it comes twice. Sound goes through as it is; when it was one
// short utterance, the same sound follows it once more. Runs in the audio thread, so it
// reads no config: its settings are passed in.

export interface RepeaterSettings {
  /** The quietest speech, as a level from 0 to 1. */
  min_level: number;
  /** Speech is this many times louder than the room. */
  over_noise: number;
  /** This much silence ends an utterance. */
  silence_seconds: number;
  /** Shorter is a click, longer is recognized as it is. */
  min_seconds: number;
  max_seconds: number;
  /** Kept before and after the loud part: words start and end quietly. */
  margin_seconds: number;
}

export class Repeater {
  private readonly past: Float32Array;
  /** Samples so far. The last ones are in past, at their number modulo its length. */
  private now = 0;
  private noise: number;
  private began: number | null = null;
  private lastLoud = 0;
  private playing: { at: number; end: number } | null = null;

  constructor(
    private readonly rate: number,
    private readonly settings: RepeaterSettings,
  ) {
    const { max_seconds, silence_seconds, margin_seconds } = settings;
    // Room for the utterance, the silence after it, and the time it takes to play it again.
    this.past = new Float32Array(Math.ceil(rate * 2 * (max_seconds + silence_seconds + 2 * margin_seconds)));
    this.noise = settings.min_level / settings.over_noise;
  }

  /** Forgets what was heard, as when the microphone was closed meanwhile. */
  reset(): void {
    this.past.fill(0);
    this.began = null;
    this.playing = null;
  }

  process(input: Float32Array, output: Float32Array): void {
    const { rate, past } = this;
    const { min_level, over_noise, silence_seconds, min_seconds, max_seconds, margin_seconds } = this.settings;
    let power = 0;
    for (let i = 0; i < input.length; i++) {
      power += input[i] * input[i];
      past[(this.now + i) % past.length] = input[i];
    }
    const level = Math.sqrt(power / input.length);
    const loud = level > Math.max(min_level, this.noise * over_noise);
    // The room: down at once, up slowly, so speech does not count as noise.
    const passed = input.length / rate;
    this.noise = level < this.noise ? level : this.noise + (level - this.noise) * Math.min(1, passed / 5);

    if (loud) {
      // The user speaks on: that is what counts.
      this.playing = null;
      this.began ??= this.now;
      this.lastLoud = this.now + input.length;
    }
    for (let i = 0; i < input.length; i++) {
      const again = this.playing && this.playing.at < this.playing.end;
      output[i] = again ? past[this.playing!.at++ % past.length] : input[i];
    }
    this.now += input.length;

    if (this.began !== null && this.now - this.lastLoud >= silence_seconds * rate) {
      const seconds = (this.lastLoud - this.began) / rate;
      const margin = Math.round(margin_seconds * rate);
      if (seconds >= min_seconds && seconds <= max_seconds)
        this.playing = { at: Math.max(0, this.began - margin), end: Math.min(this.now, this.lastLoud + margin) };
      this.began = null;
    }
  }
}
