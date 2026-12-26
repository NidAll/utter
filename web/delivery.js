// How a line was said: loudness and pitch from the audio, and which spoken words belong to which written ones.

export const RATE = 24000;
export const HOP = 240; // samples between two readings: 10 ms
const DOWN = 4; // pitch is read at 6 kHz
const WINDOW = 240; // 40 ms at 6 kHz
const LOW = 11, HIGH = 86; // lags at 6 kHz: 545 Hz down to 70 Hz

/** Loudness (0 to 1 against this piece's own loud parts) and pitch (semitones from its middle), every 10 ms. */
export function contour(pcm) {
  const count = Math.max(1, Math.floor(pcm.length / HOP));
  const loud = new Float32Array(count), pitch = new Float32Array(count).fill(NaN);
  const slow = new Float32Array(Math.floor(pcm.length / DOWN));
  for (let i = 0, k = 0; i < slow.length; i++, k += DOWN) slow[i] = (pcm[k] + pcm[k + 1] + pcm[k + 2] + pcm[k + 3]) / DOWN;

  for (let f = 0; f < count; f++) {
    let sum = 0;
    const from = Math.max(0, f * HOP - HOP), to = Math.min(pcm.length, f * HOP + 2 * HOP);
    for (let i = from; i < to; i++) sum += pcm[i] * pcm[i];
    loud[f] = 10 * Math.log10(sum / Math.max(1, to - from) + 1e-9);
  }
  const ordered = Float32Array.from(loud).sort();
  const top = ordered[Math.floor(ordered.length * 0.95)];
  for (let f = 0; f < count; f++) loud[f] = Math.min(1, Math.max(0, (loud[f] - top + 26) / 26));

  const score = new Float32Array(HIGH + 1);
  for (let f = 0; f < count; f++) {
    const at = Math.round((f * HOP) / DOWN) - WINDOW / 2;
    if (loud[f] < 0.35 || at < 0 || at + WINDOW + HIGH >= slow.length) continue;
    let best = 0, own = 0;
    for (let i = 0; i < WINDOW; i++) own += slow[at + i] ** 2;
    for (let lag = LOW; lag <= HIGH; lag++) {
      let both = 0, other = 0;
      for (let i = 0; i < WINDOW; i++) {
        const b = slow[at + lag + i];
        both += slow[at + i] * b;
        other += b * b;
      }
      score[lag] = both / Math.sqrt(own * other + 1e-9);
      if (score[lag] > best) best = score[lag];
    }
    if (best < 0.55) continue;
    // the first lag that is nearly as good: a later one is an octave too low
    let lag = LOW + 1;
    while (lag < HIGH && !(score[lag] > best * 0.9 && score[lag] >= score[lag - 1] && score[lag] >= score[lag + 1])) lag++;
    pitch[f] = 12 * Math.log2(6000 / lag / 100);
  }
  const heard = [...pitch].filter((p) => !Number.isNaN(p)).sort((a, b) => a - b);
  const middle = heard.length ? heard[heard.length >> 1] : 0;
  // bridge the unvoiced sounds, then smooth: a line, not a scatter
  let last = 0;
  for (let f = 0; f < count; f++) {
    const here = Number.isNaN(pitch[f]) ? last * 0.97 : Math.min(9, Math.max(-9, pitch[f] - middle));
    last += (here - last) * 0.35;
    pitch[f] = last;
  }
  for (let f = count - 2; f >= 0; f--) pitch[f] += (pitch[f + 1] - pitch[f]) * 0.5;
  return { loud, pitch };
}

const HAN = /[\u3400-\u9fff]/, KANA = /[\u3040-\u30ff]/;
const TOKEN = /[\u3040-\u30ff\u3400-\u9fff][^\s\p{L}\p{N}]*|[^\s\u3040-\u30ff\u3400-\u9fff]+/gu;

/** The written words with their place in the text. Chinese and Japanese go sign by sign. */
export function tokens(text) {
  return Array.from(text.matchAll(TOKEN), (m) => ({ text: m[0], from: m.index, to: m.index + m[0].length }));
}

const plain = (s) => s.normalize("NFKD").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const READ_OUT = /[\p{N}&%+=@#€$£¥°/*]|\p{Lu}{2}|\p{L}\.\p{L}|^\p{L}{1,4}\.$/u; // written short, said long

function misfit(written, bare, said, count) {
  if (HAN.test(written)) return Math.abs(count - 1); // the engine reports one syllable for each sign
  const readOut = READ_OUT.test(written);
  if (!count) return bare ? 1.3 : readOut ? 0.7 : 0;
  if (!bare && !readOut) return count;
  if (bare === said) return 0;
  let same = 0;
  while (same < bare.length && bare[same] === said[same]) same++;
  const far = 1 - same / Math.max(bare.length, said.length);
  return readOut ? Math.min(far + 0.1 * count, 0.3 + 0.04 * count) : far + 0.15 * (count - 1);
}

/** For each written word, [first, end) in the spoken ones. "$5" takes "five dollars"; a dash takes nothing. */
export function align(written, spoken) {
  const n = written.length, m = spoken.length, most = 18;
  const bare = written.map((w) => plain(w.text)), said = spoken.map((w) => plain(w.text));
  const cost = Array.from({ length: n + 1 }, () => new Float32Array(m + 1).fill(Infinity));
  const took = Array.from({ length: n + 1 }, () => new Uint8Array(m + 1));
  cost[0][0] = 0;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= m; j++) {
      if (cost[i][j] === Infinity) continue;
      let joined = "";
      for (let k = 0; k <= most && j + k <= m; k++) {
        if (k) joined += said[j + k - 1];
        const c = cost[i][j] + misfit(written[i].text, bare[i], joined, k);
        if (c < cost[i + 1][j + k]) {
          cost[i + 1][j + k] = c;
          took[i + 1][j + k] = k;
        }
      }
    }
  }
  if (cost[n][m] === Infinity) return null;
  const spans = new Array(n);
  for (let i = n, j = m; i > 0; i--) {
    const k = took[i][j];
    spans[i - 1] = [j - k, j];
    j -= k;
  }
  return spans;
}

/** Times for each written word: aligned by spelling, or shared out by length for Japanese, where a sign can be several sounds. */
export function timed(written, spoken) {
  if (!written.length || !spoken.length) return written.map((w) => ({ ...w, start: 0, end: 0 }));
  const spans = written.some((w) => KANA.test(w.text)) ? null : align(written, spoken);
  if (spans) {
    let last = spoken[0].start;
    return written.map((w, i) => {
      const [a, b] = spans[i];
      const start = b > a ? spoken[a].start : last;
      last = b > a ? spoken[b - 1].end : last;
      return { ...w, start, end: last };
    });
  }
  // walk through the spoken time only, so pauses stay pauses
  const total = spoken.reduce((sum, w) => sum + (w.end - w.start), 0);
  const at = (part) => {
    let left = part * total;
    for (const w of spoken) {
      const length = w.end - w.start;
      if (left <= length) return w.start + left;
      left -= length;
    }
    return spoken.at(-1).end;
  };
  const letters = written.reduce((sum, w) => sum + (plain(w.text).length || 0.01), 0);
  let sofar = 0;
  return written.map((w) => {
    const start = at(sofar / letters);
    sofar += plain(w.text).length || 0.01;
    return { ...w, start, end: at(sofar / letters) };
  });
}

/** How `name` was said inside a longer line: [weight, stretch, rise] for each of its letters. */
export function saidName(name, line, spoken, pcm) {
  const word = shape(timed(tokens(line), spoken), contour(pcm)).find((w) => w.text.startsWith(name));
  return word?.letters.slice(0, [...name].length).map((l) => [l.weight, +l.stretch.toFixed(2), +l.rise.toFixed(1)]);
}

/** What each letter looks like: weight from loudness, stretch from length, height from pitch. */
export function shape(words, { loud, pitch }) {
  const pace = words.filter((w) => w.end > w.start).map((w) => (w.end - w.start) / [...w.text].length).sort((a, b) => a - b);
  const usual = pace.length ? pace[pace.length >> 1] : 0.07;
  const mean = (list, from, to) => {
    let sum = 0;
    const a = Math.min(list.length - 1, Math.max(0, Math.floor(from * 100))), b = Math.min(list.length, Math.max(a + 1, Math.ceil(to * 100)));
    for (let i = a; i < b; i++) sum += list[i];
    return sum / (b - a);
  };
  return words.map((w) => {
    const letters = [...w.text], step = (w.end - w.start) / letters.length;
    const stretch = step ? Math.min(2.1, Math.max(0.5, (step / usual) ** 0.85)) : 1;
    return {
      ...w,
      letters: letters.map((char, i) => {
        const at = w.start + i * step;
        const level = step ? mean(loud, at - 0.02, at + step + 0.02) : 0.4;
        return {
          char,
          at,
          weight: Math.round(240 + 660 * level ** 1.6),
          stretch,
          rise: step ? mean(pitch, at - 0.02, at + step + 0.02) : 0,
        };
      }),
    };
  });
}
