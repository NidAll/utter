// Sets spoken words as type. Each line keeps its measure: a word that takes more room takes it from its neighbours.

const FAMILY = '"Flex", system-ui, sans-serif';
const STEPS = [
  ["ultra-condensed", 50], ["extra-condensed", 62.5], ["condensed", 75], ["semi-condensed", 87.5],
  ["normal", 100], ["semi-expanded", 112.5], ["expanded", 125], ["extra-expanded", 150],
];
const WEIGHTS = [200, 350, 500, 700, 900];
export const PLAIN = 500; // weight while writing
const SPACE = 0.3; // em between words: wide letters need more than the font's own space
const QUIET = 300; // weight of a word that is still to come
const LEADING = 1.1;
const RISE = 0.024; // em a semitone
const NARROW = 50, BROAD = 150;

const pen = document.createElement("canvas").getContext("2d");
const known = new Map();

/** Advance widths of one letter at 100 px, for every step and weight. The browser measures; we interpolate. */
function table(char) {
  let row = known.get(char);
  if (row) return row;
  row = new Float32Array(STEPS.length * WEIGHTS.length);
  WEIGHTS.forEach((weight, w) => {
    pen.font = `${weight} 100px ${FAMILY}`;
    STEPS.forEach(([name], s) => {
      pen.fontStretch = name;
      row[s * WEIGHTS.length + w] = pen.measureText(char).width;
    });
  });
  known.set(char, row);
  return row;
}

/** A system font for another script has no width axis: its signs are widened as drawn. */
const isFixed = (char) => {
  const row = table(char);
  return row[2] === row[(STEPS.length - 1) * WEIGHTS.length + 2];
};

function advance(char, stretch, weight) {
  if (isFixed(char)) return (table(char)[2] * stretch) / 10_000;
  const row = table(char);
  let s = 0, w = 0;
  while (s < STEPS.length - 2 && stretch > STEPS[s + 1][1]) s++;
  while (w < WEIGHTS.length - 2 && weight > WEIGHTS[w + 1]) w++;
  const x = Math.min(1, Math.max(0, (stretch - STEPS[s][1]) / (STEPS[s + 1][1] - STEPS[s][1])));
  const y = Math.min(1, Math.max(0, (weight - WEIGHTS[w]) / (WEIGHTS[w + 1] - WEIGHTS[w])));
  const at = (i, j) => row[i * WEIGHTS.length + j];
  return ((at(s, w) * (1 - x) + at(s + 1, w) * x) * (1 - y) + (at(s, w + 1) * (1 - x) + at(s + 1, w + 1) * x) * y) / 100;
}

const clamp = (v, char) => Math.min(BROAD, Math.max(isFixed(char) ? 75 : NARROW, v));
const width = (letters, scale) => letters.reduce((sum, l) => sum + advance(l.char, clamp(100 * scale * l.stretch, l.char), l.weight), 0);

/** The scale at which these letters fill `target` em, by halving. */
function fill(measure, target, low, high) {
  for (let i = 0; i < 16; i++) {
    const middle = (low + high) / 2;
    if (measure(middle) < target) low = middle;
    else high = middle;
  }
  return (low + high) / 2;
}

const isSign = (text) => /^[\u3040-\u30ff\u3400-\u9fff]/.test(text);

/** Lines of word indexes, as the plain text breaks at this measure (in em). */
export function lines(text, words, measure) {
  const out = [];
  let line = null, used = 0;
  words.forEach((word, i) => {
    const own = [...word.text].reduce((sum, c) => sum + advance(c, 100, PLAIN), 0);
    const between = i ? text.slice(words[i - 1].to, word.from) : "";
    const fresh = !line || between.includes("\n");
    const lead = fresh || !between ? 0 : SPACE;
    if (fresh || used + lead + own > measure) {
      line = { words: [], ends: false };
      if (fresh && out.length) out.at(-1).ends = true;
      for (let n = (between.match(/\n/g) || []).length; n > 1 && out.length; n--) out.push({ words: [], ends: true });
      out.push(line);
      used = own;
    } else used += lead + own;
    line.words.push(i);
  });
  if (out.length) out.at(-1).ends = true;
  return out;
}

/** The largest size (px) at which the text fits the box, between the two limits. */
export function fit(text, words, box, least, most) {
  if (!words.length) return most;
  const longest = Math.max(...words.map((w) => [...w.text].reduce((sum, c) => sum + advance(c, 100, PLAIN), 0)));
  let low = least, high = Math.max(least, Math.min(most, box.width / Math.max(1, longest)));
  for (let i = 0; i < 12; i++) {
    const middle = (low + high) / 2;
    if (lines(text, words, box.width / middle).length * middle * LEADING <= box.height) low = middle;
    else high = middle;
  }
  return Math.floor(low);
}

/** Where every letter goes, in em. Words without a delivery yet keep an even stretch and weight. */
export function set(text, words, measure) {
  return lines(text, words, measure).map((line) => {
    const parts = line.words.map((i) => {
      const w = words[i];
      const letters = w.letters || [...w.text].map((char) => ({ char, weight: PLAIN, stretch: 1, rise: 0 }));
      const joined = i && words[i - 1].to === w.from; // signs without a space between them
      return { i, letters, lead: line.words[0] === i || joined ? 0 : SPACE, rigid: isSign(w.text) };
    });
    const spaces = parts.reduce((sum, p) => sum + p.lead, 0);
    const whole = (scale) => spaces + parts.reduce((sum, p) => sum + width(p.letters, scale), 0);
    const natural = whole(1);
    const target = line.ends && natural < measure * 0.82 ? Math.min(natural, measure) : measure;
    const scale = fill(whole, target, 0.4, 2.6);
    const slack = parts.length > 1 ? (target - whole(scale)) / (parts.length - 1) : 0;
    for (const part of parts) {
      part.width = width(part.letters, scale);
      part.before = fill(
        (s) => part.letters.reduce((sum, l) => sum + advance(l.char, s, QUIET), 0), part.width, NARROW, BROAD,
      );
      part.letters = part.letters.map((l) => ({
        ...l,
        stretch: clamp(100 * scale * l.stretch, l.char),
        lift: Math.min(0.17, Math.max(-0.17, l.rise * RISE)),
      }));
    }
    parts.forEach((p, k) => { if (k && !p.rigid) p.lead = Math.max(SPACE / 2, p.lead + Math.min(0.3, slack)); });
    return parts;
  });
}

const two = (n) => Math.round(n * 1000) / 1000;

/** Puts set lines into `host`. Elements are reused, so a word that changes shape moves instead of jumping. */
export function put(host, rows, spoken) {
  const letters = [];
  while (host.children.length > rows.length) host.lastChild.remove();
  rows.forEach((parts, r) => {
    const line = host.children[r] || host.appendChild(Object.assign(document.createElement("div"), { className: "line" }));
    while (line.children.length > parts.length) line.lastChild.remove();
    parts.forEach((part, k) => {
      const word = line.children[k] || line.appendChild(Object.assign(document.createElement("span"), { className: "word" }));
      word.dataset.word = part.i;
      word.style.width = `${two(part.width)}em`;
      word.style.marginLeft = `${two(part.lead)}em`;
      while (word.children.length > part.letters.length) word.lastChild.remove();
      part.letters.forEach((l, c) => {
        const el = word.children[c] || word.appendChild(document.createElement("b"));
        if (el.textContent !== l.char) el.textContent = l.char;
        el.style.cssText = `--w:${l.weight};--s:${two(l.stretch)}%;--u:${two(part.before)}%;--y:${two(-l.lift)}em`;
        if (isFixed(l.char)) el.style.cssText += `;width:${two(advance(l.char, l.stretch, l.weight))}em;scale:${two(l.stretch / 100)} 1`;
        el.className = spoken ? "on" : "";
        letters.push({ el, at: l.at ?? Infinity });
      });
    });
  });
  return letters;
}

/** The same lines on a canvas, for a picture. Returns the height used. */
export function draw(ctx, rows, x, y, size, ink) {
  ctx.fillStyle = ink;
  ctx.textBaseline = "alphabetic";
  rows.forEach((parts, r) => {
    let at = x;
    const base = y + size * (r * LEADING + 0.86);
    for (const part of parts) {
      at += part.lead * size;
      for (const l of part.letters) {
        const [name, step] = STEPS.reduce((a, b) => (Math.abs(b[1] - l.stretch) < Math.abs(a[1] - l.stretch) ? b : a));
        ctx.font = `${l.weight} ${size}px ${FAMILY}`;
        ctx.fontStretch = name;
        const want = advance(l.char, l.stretch, l.weight), have = advance(l.char, isFixed(l.char) ? 100 : step, l.weight) || 1;
        ctx.save();
        ctx.translate(at, base - l.lift * size);
        ctx.scale(want / have, 1);
        ctx.fillText(l.char, 0, 0);
        ctx.restore();
        at += want * size;
      }
    }
  });
  return rows.length * LEADING * size;
}
