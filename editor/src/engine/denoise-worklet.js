import { SoundChain } from '../core/voice.js';

registerProcessor('denoise', class extends AudioWorkletProcessor {
  constructor({ processorOptions }) { super(); this.gate = new SoundChain(processorOptions, sampleRate); }
  process([input], [output]) {
    if (!input.length) return true;
    const out = this.gate.process([input[0], input[1] ?? input[0]]);
    output.forEach((c, i) => c.set(out[i] ?? out[0]));
    return true;
  }
});
