// Plays takes one after another while they are still being made.

import { RATE } from "./delivery.js";

const BETWEEN = 0.45; // seconds of silence between two voices

export class Player {
  #ctx = null;
  #takes = [];
  #sources = [];
  #marks = []; // [context time, take index, second in that take]: where the sound is
  #index = 0; // the next chunk to schedule: which take, and which chunk of it
  #chunk = 0;
  #skip = 0; // samples to leave out at the start
  #when = 0;
  #timer = 0;
  onend = () => {};

  get playing() {
    return this.#takes.length > 0 && this.#ctx?.state === "running";
  }
  get paused() {
    return this.#takes.length > 0 && this.#ctx?.state === "suspended";
  }

  /** Must run inside a click or key press: browsers keep sound off until then. */
  start(takes, index = 0, second = 0) {
    this.stop();
    this.#ctx ||= new AudioContext({ sampleRate: RATE, latencyHint: "interactive" });
    this.#ctx.resume();
    this.#takes = takes;
    this.#index = index;
    this.#skip = Math.round(second * RATE);
    this.#chunk = 0;
    this.#when = 0;
    this.feed();
  }

  /** Schedules whatever has arrived. Call after each new chunk. */
  feed() {
    const ctx = this.#ctx;
    while (this.#index < this.#takes.length) {
      const take = this.#takes[this.#index];
      while (this.#chunk < take.chunks.length) {
        const { at, data } = take.chunks[this.#chunk++];
        if (at + data.length <= this.#skip) continue;
        const from = Math.max(0, this.#skip - at);
        const buffer = ctx.createBuffer(1, data.length - from, RATE);
        buffer.copyToChannel(from ? data.subarray(from) : data, 0);
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(ctx.destination);
        const when = Math.max(this.#when, ctx.currentTime + 0.03);
        source.start(when);
        this.#sources.push(source);
        this.#marks.push([when, this.#index, (at + from) / RATE]);
        this.#when = when + buffer.duration;
      }
      if (!take.done) return;
      this.#index++;
      this.#chunk = 0;
      this.#skip = 0;
      if (this.#index < this.#takes.length) this.#when += BETWEEN;
    }
    clearTimeout(this.#timer);
    const last = this.#sources.at(-1);
    if (last) last.onended = () => this.#finish(last);
    else this.#timer = setTimeout(() => this.#finish(), 0);
  }

  #finish(source) {
    if (source && source !== this.#sources.at(-1)) return;
    this.stop();
    this.onend();
  }

  /** Where the sound is now: {index, second}, or null. */
  position() {
    if (!this.#marks.length) return null;
    const now = this.#ctx.currentTime - (this.#ctx.outputLatency || 0);
    let k = this.#marks.length - 1;
    while (k > 0 && this.#marks[k][0] > now) k--;
    const [when, index, second] = this.#marks[k];
    const next = this.#marks[k + 1];
    const passed = Math.max(0, now - when);
    return { index, second: second + (next && next[1] === index ? Math.min(passed, next[2] - second) : passed) };
  }

  pause() {
    return this.#ctx?.suspend();
  }
  resume() {
    return this.#ctx?.resume();
  }

  stop() {
    clearTimeout(this.#timer);
    for (const source of this.#sources) {
      source.onended = null;
      source.stop();
    }
    this.#sources = [];
    this.#marks = [];
    this.#takes = [];
  }
}
