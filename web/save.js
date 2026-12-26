// The speech as sound, as captions, or as a picture of how it was said.

import { RATE } from "./delivery.js";
import { draw } from "./typeset.js";
import { colours } from "./voices.js";

const BETWEEN = 0.45;

function download(blob, name) {
  const link = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

function wav(takes) {
  const gap = Math.round(BETWEEN * RATE), length = takes.reduce((sum, t) => sum + t.samples, 0) + gap * (takes.length - 1);
  const view = new DataView(new ArrayBuffer(44 + length * 2));
  const text = (at, s) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF"), view.setUint32(4, 36 + length * 2, true), text(8, "WAVEfmt "), view.setUint32(16, 16, true);
  view.setUint16(20, 1, true), view.setUint16(22, 1, true), view.setUint32(24, RATE, true), view.setUint32(28, RATE * 2, true);
  view.setUint16(32, 2, true), view.setUint16(34, 16, true), text(36, "data"), view.setUint32(40, length * 2, true);
  let from = 0;
  for (const take of takes) {
    for (const { at, data } of take.chunks)
      for (let i = 0; i < data.length; i++) view.setInt16(44 + (from + at + i) * 2, Math.max(-1, Math.min(1, data[i])) * 32767, true);
    from += take.samples + gap;
  }
  return new Blob([view], { type: "audio/wav" });
}

const stamp = (s) => {
  const ms = Math.round(s * 1000), two = (n) => String(n).padStart(2, "0");
  return `${two(Math.floor(ms / 3_600_000))}:${two(Math.floor(ms / 60_000) % 60)}:${two(Math.floor(ms / 1000) % 60)},${String(ms % 1000).padStart(3, "0")}`;
};

/** Captions in the written words, up to 42 letters each, broken after a sentence. */
export function captions(takes) {
  const cues = [];
  let from = 0;
  for (const take of takes) {
    let cue = null;
    for (const word of take.words) {
      const written = cue ? take.text.slice(cue.at, word.to) : word.text;
      if (!cue || written.length > 42 || written.includes("\n") || /[.!?…。！？]["'”’»)」』]*$/u.test(cue.text)) {
        cue = { at: word.from, text: word.text, start: from + word.start, end: from + word.end };
        cues.push(cue);
      } else Object.assign(cue, { text: written, end: from + word.end });
    }
    from += take.samples / RATE + BETWEEN;
  }
  return cues.map((c, i) => `${i + 1}\n${stamp(c.start)} --> ${stamp(c.end)}\n${c.text}\n`).join("\n");
}

async function picture(bands) {
  const width = 2000, edge = 90;
  const parts = bands.map((b) => {
    const size = (width - 2 * edge) / b.measure;
    return { rows: b.rows, size, colours: colours(b.voice), height: b.rows.length * 1.1 * size + 2 * edge };
  });
  const canvas = new OffscreenCanvas(width, Math.min(16_000, Math.ceil(parts.reduce((sum, p) => sum + p.height, 0))));
  const ctx = canvas.getContext("2d");
  let y = 0;
  for (const part of parts) {
    ctx.fillStyle = part.colours[0];
    ctx.fillRect(0, y, width, part.height + 1);
    draw(ctx, part.rows, edge, y + edge, part.size, part.colours[1]);
    y += part.height;
  }
  return canvas.convertToBlob({ type: "image/png" });
}

export async function save(kind, bands) {
  const takes = bands.map((b) => b.take);
  const name = takes[0].text.trim().split(/\s+/).slice(0, 5).join(" ").replace(/[^\p{L}\p{N} '’-]/gu, "").slice(0, 40) || "speech";
  if (kind === "wav") download(wav(takes), `${name}.wav`);
  else if (kind === "srt") download(new Blob([captions(takes)], { type: "application/x-subrip" }), `${name}.srt`);
  else download(await picture(bands), `${name}.png`);
}
