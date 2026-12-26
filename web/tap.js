// Hands the microphone's samples to the page, 100 ms at a time.
registerProcessor("tap", class extends AudioWorkletProcessor {
  #held = [];
  #length = 0;
  process([[channel]]) {
    if (!channel) return true;
    this.#held.push(channel.slice());
    this.#length += channel.length;
    if (this.#length >= sampleRate / 10) {
      const block = new Float32Array(this.#length);
      let at = 0;
      for (const part of this.#held) block.set(part, at), (at += part.length);
      this.port.postMessage(block, [block.buffer]);
      this.#held = [];
      this.#length = 0;
    }
    return true;
  }
});
