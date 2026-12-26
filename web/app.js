import { HOP, RATE, contour, shape, timed, tokens } from "./delivery.js";
import { ask, speech } from "./speech.js";
import { fit, put, set } from "./typeset.js";
import { Player } from "./player.js";
import { LANGUAGES, SAMPLES, colours, nameOf } from "./voices.js";
import { openCast } from "./cast.js";
import { save } from "./save.js";

const $ = (s, from = document) => from.querySelector(s);
const stage = $("#stage"), dock = $("#dock"), trace = $("#trace"), clock = $("#clock"), speakButton = $("#speak");
const player = new Player();
export const app = { voices: [], packs: {} };
const bands = [];
let active = null, playing = []; // playing: the bands of the running speech
let stream = null; // stops the speech that is being made; null when nothing is
let userScrolled = 0;

export const voice = (id) => app.voices.find((v) => v.id === id);

/** One line under the buttons. With a way back it stays while the speech is played, and goes once something is written. */
function note(text, undo = null) {
  $("#note").textContent = text;
  $("#undo").hidden = !undo;
  $("#undo").onclick = undo;
}

const newSeed = () => crypto.getRandomValues(new Uint32Array(1))[0];

// ---------------------------------------------------------------- a take: one speaking of one text

function newTake(band, seed) {
  const text = band.area.value;
  return { text, voice: band.voice, seed, words: tokens(text), chunks: [], samples: 0, loud: [], pitch: [], piece: null, done: false, failed: false, ms: 0 };
}

const seconds = (take) => (take.done ? take.samples / RATE : Math.max(take.samples / RATE, take.text.length * 0.068));

/** The current piece has all its sound: read its delivery and give its words their shape. */
function finishPiece(take) {
  const piece = take.piece;
  take.piece = null;
  if (!piece?.spoken.length) return;
  const pcm = new Float32Array(piece.samples);
  for (const { at, data } of piece.chunks) pcm.set(data, at - piece.at);
  const read = contour(pcm), offset = piece.at / RATE, slot = Math.round(piece.at / HOP);
  for (let i = 0; i < read.loud.length; i++) {
    take.loud[slot + i] = read.loud[i];
    take.pitch[slot + i] = read.pitch[i];
  }
  const first = take.words.findIndex((w) => w.from >= piece.from);
  const own = take.words.filter((w) => w.from >= piece.from && w.to <= piece.to);
  shape(timed(own, piece.spoken), read).forEach((w, i) => {
    w.letters.forEach((l) => (l.at += offset));
    take.words[first + i] = { ...w, start: w.start + offset, end: w.end + offset };
  });
}

async function fill(band, take, signal) {
  const on = (kind, value) => {
    if (kind === "A") {
      const chunk = { at: take.samples, data: value };
      take.chunks.push(chunk);
      take.samples += value.length;
      if (take.piece) {
        take.piece.chunks.push(chunk);
        take.piece.samples += value.length;
      }
      if (playing.includes(band)) player.feed();
    } else if (kind === "W") take.piece.spoken.push({ text: value[0], start: value[1], end: value[2] });
    else if (kind === "P") {
      if (take.piece) finishPiece(take), band.typeset();
      take.piece = { ...value, at: take.samples, chunks: [], samples: 0, spoken: [] };
    } else if (kind === "E") {
      finishPiece(take);
      take.ms = value.ms;
      if (value.cut) note("Part of this was too long for one breath and stops early. Add a full stop or a comma.");
    } else if (kind === "X") throw new Error(value.error);
  };
  try {
    await speech(take, on, signal);
  } catch (error) {
    take.failed = true;
    band.discard(take);
    if (error.name !== "AbortError") note(error.message);
  }
  take.done = true;
  band.typeset();
  if (playing.includes(band)) player.feed();
}

// ---------------------------------------------------------------- a band: one voice and what it says

class Band {
  constructor({ voice: id, text }) {
    this.el = $("#band").content.firstElementChild.cloneNode(true);
    this.area = $("textarea", this.el);
    this.host = $(".said", this.el);
    this.takes = [];
    this.take = null;
    this.letters = [];
    this.lit = 0;
    this.area.value = text;
    this.setVoice(id);
    this.mode("write");

    this.area.addEventListener("input", () => this.edited());
    this.area.addEventListener("focus", () => {
      activate(this);
      this.mode("write");
    });
    this.area.addEventListener("blur", () => this.fresh() && this.mode("said"));
    this.el.addEventListener("pointerdown", () => activate(this));
    $(".who", this.el).addEventListener("click", () => this.chooseVoice());
    $(".edit", this.el).addEventListener("click", () => this.write());
    $(".again", this.el).addEventListener("click", () => this.sayAgain());
    $(".earlier", this.el).addEventListener("click", () => this.useTake(this.takes.indexOf(this.take) - 1));
    $(".later", this.el).addEventListener("click", () => this.useTake(this.takes.indexOf(this.take) + 1));
    $(".drop", this.el).addEventListener("click", () => remove(this));
    this.host.addEventListener("click", (e) => {
      const word = e.target.closest(".word");
      if (word) playFrom(this, this.take.words[word.dataset.word].start ?? 0);
    });
    this.host.addEventListener("dblclick", (e) => {
      const word = e.target.closest(".word");
      this.write(word ? this.take.words[word.dataset.word].to : undefined);
    });
  }

  setVoice(id) {
    this.voice = id;
    const v = voice(id), [ground, ink] = colours(id);
    this.el.style.setProperty("--g", ground);
    this.el.style.setProperty("--i", ink);
    this.name = nameOf(v); // kept: a learned voice can be deleted while its band is still here
    $(".name", this.el).textContent = this.name;
    $(".language", this.el).textContent = LANGUAGES[v.language];
    $(".who", this.el).setAttribute("aria-label", `${nameOf(v)}, ${LANGUAGES[v.language]}. Change the voice`);
    this.area.lang = this.host.lang = v.language;
    this.area.setAttribute("aria-label", `What ${nameOf(v)} says`);
    if (active === this) paintDock(this);
  }

  mode(mode) {
    this.el.dataset.mode = mode;
    const said = mode === "said";
    $(".edit", this.el).hidden = !said;
    $(".again", this.el).hidden = !this.fresh();
    const many = this.takes.length > 1 && this.fresh();
    $(".takes", this.el).hidden = !many;
    if (many) {
      const at = this.takes.indexOf(this.take);
      $(".takes span", this.el).textContent = `${at + 1} of ${this.takes.length}`;
      $(".earlier", this.el).disabled = at === 0;
      $(".later", this.el).disabled = at === this.takes.length - 1;
    }
  }

  fresh() {
    return !!this.take && !this.take.failed && this.take.text === this.area.value && this.take.voice === this.voice;
  }

  write(caret = this.area.value.length) {
    halt();
    this.mode("write");
    this.area.focus({ preventScroll: true });
    this.area.setSelectionRange(caret, caret);
  }

  edited() {
    halt();
    note("");
    this.size();
    this.mode("write");
    keep();
  }

  /** The type size that fills the room this band has. */
  size() {
    const room = this.host.parentElement.clientWidth, floor = innerWidth < 640 ? 28 : 34;
    const head = $("header", this.el).offsetHeight + (innerWidth < 640 ? 44 : 72);
    const height = Math.max(150, (innerHeight - dock.offsetHeight) / bands.length - head);
    const text = this.area.value || this.area.placeholder;
    this.px = fit(text, tokens(text), { width: room, height }, floor, innerWidth < 640 ? 88 : Math.max(168, innerWidth * 0.1));
    this.measure = room / this.px;
    this.el.style.setProperty("--size", `${this.px}px`);
  }

  typeset() {
    if (!this.take) return;
    const heard = playing.includes(this);
    this.rows = set(this.take.text, this.take.words, this.measure);
    this.letters = put(this.host, this.rows, !heard);
    this.lit = heard ? 0 : this.letters.length;
    if (heard) frame();
    paint();
  }

  /** Letters up to this moment have been said. */
  light(second) {
    const { letters } = this;
    while (this.lit < letters.length && letters[this.lit].at <= second) letters[this.lit++].el.className = "on";
    while (this.lit > 0 && letters[this.lit - 1].at > second) letters[--this.lit].el.className = "";
  }

  begin(seed) {
    if (this.take?.text !== this.area.value || this.take?.voice !== this.voice) this.takes = [];
    this.take = newTake(this, seed);
    this.takes.push(this.take);
    if (this.takes.length > 6) this.takes.shift();
    return this.take;
  }

  /** A take that did not work goes, and the last good one comes back. */
  discard(take) {
    this.takes = this.takes.filter((t) => t !== take);
    if (this.take === take && this.takes.length) this.take = this.takes.at(-1);
  }

  sayAgain() {
    halt();
    this.begin(newSeed());
    run([this]);
  }

  useTake(index) {
    halt();
    this.take = this.takes[index];
    this.typeset();
    this.mode("said");
    run([this]);
  }

  async chooseVoice() {
    halt();
    activate(this);
    const chosen = await openCast(this);
    if (!chosen || chosen === this.voice) return;
    const before = SAMPLES[this.area.lang], after = voice(chosen).language;
    if (this.area.value === before || !this.area.value.trim()) this.area.value = SAMPLES[after];
    this.setVoice(chosen);
    this.mode("write");
    this.size();
    keep();
    preview([this]);
  }
}

// ---------------------------------------------------------------- speaking

function halt() {
  stream?.abort();
  stream = null;
  player.stop();
  for (const band of playing) {
    band.light(Infinity);
    if (band.take && !band.take.done) band.take.failed = true;
    if (!band.fresh()) band.mode("write");
  }
  playing = [];
  controls();
  paint();
}

/** Speaks these bands in order. A take that is still good is played as it is. */
async function run(list, from = 0, second = 0) {
  playing = list;
  const signal = (stream = new AbortController()).signal;
  const made = list.map((b) => (b.fresh() ? b.take : b.begin(b.take?.seed ?? newSeed())));
  if ($("#undo").hidden) note("");
  player.start(made, from, second);
  for (const band of list) {
    band.mode("said");
    band.typeset();
  }
  controls();
  frame();
  for (const [i, band] of list.entries()) {
    if (signal.aborted) return;
    if (!made[i].done) await fill(band, made[i], signal);
    band.mode(band.fresh() && document.activeElement !== band.area ? "said" : "write");
    controls();
  }
  if (!signal.aborted) stream = null;
}

const written = () => bands.filter((b) => b.area.value.trim());

function speakAll() {
  if (player.playing) return player.pause().then(controls);
  if (player.paused) return player.resume().then(() => (controls(), frame()));
  if (!active.area.value.trim()) {
    note(`${active.name} has nothing to say yet. Write a few words${bands.length > 1 ? " or remove this voice" : ""}.`);
    active.write();
    return active.el.scrollIntoView({ block: "center" });
  }
  if (document.activeElement.matches("textarea")) speakButton.focus({ preventScroll: true }); // Space now pauses
  run(written());
}

function playFrom(band, second) {
  const list = written();
  halt();
  run(list, list.indexOf(band), second);
}

player.onend = halt;

/** Makes the speech without playing it, so the page can show its shape. */
async function preview(list) {
  const signal = (stream = new AbortController()).signal;
  paint();
  for (const band of list) {
    if (signal.aborted) return;
    if (!band.area.value.trim() || band.fresh()) continue;
    const take = band.begin(newSeed());
    await fill(band, take, signal);
    if (!signal.aborted && band.fresh() && document.activeElement !== band.area) band.mode("said");
    controls();
  }
  if (signal.aborted) return;
  stream = null;
  paint();
}

// ---------------------------------------------------------------- the stroke and the clock

const pen = $("canvas", trace).getContext("2d");
let dragged = null; // the second under a finger or pointer that is held down
let stroke = null; // { path, width, height, spans, total }

function layoutStroke() {
  const width = trace.clientWidth, height = trace.clientHeight;
  const spans = [];
  let total = 0;
  for (const band of written()) {
    if (!band.take || (!band.fresh() && !playing.includes(band))) continue;
    if (spans.length) total += 0.45;
    spans.push({ band, take: band.take, from: total });
    total += seconds(band.take);
  }
  const path = new Path2D(), scale = width / Math.max(total, 0.1), middle = height / 2;
  for (const { take, from } of spans) {
    const count = take.loud.length, step = Math.max(1, Math.round(1.5 / scale / 0.01));
    const above = [], below = [];
    for (let i = 0; i < count; i += step) {
      let level = 0, rise = 0, n = 0;
      for (let k = Math.max(0, i - step); k < Math.min(count, i + step + 1); k++) {
        level += take.loud[k] || 0;
        rise += take.pitch[k] || 0;
        n++;
      }
      const x = (from + i / 100) * scale, half = 0.8 + (level / n) ** 1.5 * height * 0.24;
      const y = middle - Math.min(1, Math.max(-1, rise / n / 7)) * height * 0.22;
      above.push([x, y - half]);
      below.push([x, y + half]);
    }
    [...above, ...below.reverse()].forEach(([x, y], i) => (i ? path.lineTo(x, y) : path.moveTo(x, y)));
    path.closePath();
  }
  stroke = { path, width, height, spans, total, scale };
}

function place() {
  const at = player.position();
  if (!at || !playing.length) return null;
  const span = stroke?.spans.find((s) => s.band === playing[at.index]);
  return span ? span.from + Math.min(at.second, seconds(span.take)) : null;
}

const time = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

function paintStroke() {
  const { path, width, height, spans, total, scale } = stroke, dpr = devicePixelRatio || 1, canvas = pen.canvas;
  if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
  }
  pen.setTransform(dpr, 0, 0, dpr, 0, 0);
  pen.clearRect(0, 0, width, height);
  pen.fillStyle = dock.style.getPropertyValue("--i");
  const now = dragged ?? place();
  if (now === null) pen.fill(path);
  else {
    pen.globalAlpha = 0.4;
    pen.fill(path);
    pen.globalAlpha = 1;
    pen.save();
    pen.beginPath();
    pen.rect(0, 0, now * scale, height);
    pen.clip();
    pen.fill(path);
    pen.restore();
    pen.fillRect(now * scale - 1, height * 0.08, 2, height * 0.84);
  }
  const made = spans.reduce((sum, s) => sum + s.take.ms, 0);
  trace.style.visibility = spans.length ? "" : "hidden";
  trace.setAttribute("aria-valuemax", total.toFixed(1));
  trace.setAttribute("aria-valuenow", (now ?? 0).toFixed(1));
  trace.setAttribute("aria-valuetext", `${time(now ?? 0)} of ${time(total)}`);
  clock.textContent = now !== null ? `${time(now)} of ${time(total)}` : stream ? ""
    : unsaved() || `${total.toFixed(1)} s of speech, made in ${(made / 1000).toFixed(made < 1000 ? 2 : 1)} s`;
}

function paint() {
  layoutStroke();
  paintStroke();
}

let running = 0;
function frame() {
  if (running) return;
  const tick = () => {
    running = 0;
    if (!playing.length) return paint();
    const at = player.position();
    if (at) {
      const band = playing[at.index];
      playing.forEach((b, i) => b.light(i < at.index ? Infinity : i > at.index ? -1 : at.second));
      if (band !== active) activate(band);
      follow(band);
    } else playing.forEach((b) => b.light(-1));
    if (stroke) paintStroke();
    if (!player.paused) running = requestAnimationFrame(tick);
  };
  running = requestAnimationFrame(tick);
}

/** Keeps the spoken line in view, unless the person is reading elsewhere. */
function follow(band) {
  if (performance.now() - userScrolled < 3000) return;
  const line = band.letters[Math.max(0, band.lit - 1)]?.el.closest(".line");
  if (!line || line === follow.line) return;
  follow.line = line;
  const box = line.getBoundingClientRect(), bottom = innerHeight - dock.offsetHeight;
  if (box.top < 60 || box.bottom > bottom - box.height) scrollBy({ top: box.top - bottom * 0.4, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}

/** Why there is nothing to save yet, or "" when there is. */
function unsaved() {
  const list = written(), unsaid = list.find((b) => !b.fresh());
  if (!list.length) return "There is nothing to save yet.";
  if (unsaid) return `Speak ${bands.length > 1 ? `${unsaid.name}’s` : "these"} words to save them.`;
  return list.every((b) => b.take.done) ? "" : "You can save this when all of it is made.";
}

function controls() {
  speakButton.textContent = player.playing ? "Pause" : player.paused ? "Go on" : "Speak";
  $("#save").setAttribute("aria-disabled", !!unsaved()); // still pressable, to say why
}

// ---------------------------------------------------------------- bands on the page

function paintDock(band) {
  for (const name of ["--g", "--i"]) {
    dock.style.setProperty(name, band.el.style.getPropertyValue(name));
    $("#saves").style.setProperty(name, band.el.style.getPropertyValue(name));
    document.body.style.setProperty(name, band.el.style.getPropertyValue(name));
  }
  if (stroke) paintStroke();
}

function activate(band) {
  if (active === band) return;
  active = band;
  paintDock(band);
}

let added = 0;
function add(record) {
  const band = new Band(record);
  bands.push(band);
  stage.append(band.el);
  band.el.style.viewTransitionName = `band-${++added}`; // a name may never be on the page twice
  arrange();
  return band;
}

function remove(band) {
  halt();
  const at = bands.indexOf(band);
  bands.splice(at, 1);
  band.el.remove();
  keep();
  note(`${band.name} was removed.`, () => putBack(band, at));
  arrange();
  activate(bands[Math.max(0, at - 1)]);
  $(".who", active.el).focus();
}

function putBack(band, at) {
  halt();
  bands.splice(at, 0, band);
  stage.insertBefore(band.el, stage.children[at] ?? null);
  note("");
  keep();
  arrange();
  activate(band);
  $(".who", band.el).focus();
}

function arrange() {
  for (const band of bands) {
    $(".drop", band.el).hidden = bands.length < 2;
    band.size();
    band.typeset();
  }
  paint();
  controls();
}

function keep() {
  try {
    localStorage.setItem("utter", JSON.stringify(bands.map((b) => ({ voice: b.voice, text: b.area.value }))));
  } catch {
    note("This browser will not remember the text after you close the page.");
  }
}

function remembered() {
  try {
    const kept = JSON.parse(localStorage.getItem("utter")).filter((r) => voice(r.voice) && typeof r.text === "string");
    if (kept.length) return kept;
  } catch {}
  return [{ voice: "amelia", text: SAMPLES.en }];
}

export async function refresh() {
  Object.assign(app, await (await fetch("/api/state")).json());
}

$("#add").addEventListener("click", async () => {
  halt();
  const chosen = await openCast(null);
  if (!chosen) return;
  const band = add({ voice: chosen, text: "" });
  activate(band);
  keep();
  band.write();
  band.el.scrollIntoView({ block: "end" });
});
speakButton.addEventListener("click", speakAll);
$("#save").addEventListener("click", (e) => {
  const why = unsaved();
  if (!why) return;
  e.preventDefault();
  note(why);
});
$("#saves").addEventListener("click", async (e) => {
  const kind = e.target.closest("[data-save]")?.dataset.save;
  if (!kind) return;
  $("#saves").hidePopover();
  await save(kind, written(), active);
  note("Saved to your downloads.");
});

function seek(second) {
  const spans = stroke.spans, span = spans.findLast((s) => s.from <= second) || spans[0];
  if (span) playFrom(span.band, Math.min(second - span.from, seconds(span.take) - 0.05));
}
function drag(e) {
  const part = (e.clientX - trace.getBoundingClientRect().left) / stroke.width;
  dragged = Math.min(1, Math.max(0, part)) * stroke.total;
  paintStroke();
}
trace.addEventListener("pointerdown", (e) => {
  if (e.button) return;
  trace.setPointerCapture(e.pointerId);
  drag(e);
});
trace.addEventListener("pointermove", (e) => dragged !== null && drag(e));
trace.addEventListener("pointerup", () => {
  if (dragged === null) return;
  const second = dragged;
  dragged = null;
  seek(second);
});
trace.addEventListener("lostpointercapture", () => {
  if (dragged === null) return;
  dragged = null;
  paintStroke();
});
trace.addEventListener("keydown", (e) => {
  const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 5, PageDown: -5 }[e.key];
  if (!step && e.key !== "Home") return;
  e.preventDefault();
  seek(e.key === "Home" ? 0 : Math.max(0, Math.min(stroke.total - 0.1, (place() ?? 0) + step)));
});
document.addEventListener("keydown", (e) => {
  if ($("dialog[open]")) return;
  if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
    e.preventDefault();
    if (player.playing || player.paused) halt();
    speakAll();
  } else if (e.key === " " && !e.target.closest("textarea, button, input, select")) {
    e.preventDefault();
    speakAll();
  } else if (e.key === "Escape" && !$(":popover-open")) {
    if (e.target.matches("textarea")) e.target.blur();
    else if (playing.length) halt();
  }
});
for (const kind of ["wheel", "touchmove"]) addEventListener(kind, () => (userScrolled = performance.now()), { passive: true });
let resizing = 0;
addEventListener("resize", () => {
  cancelAnimationFrame(resizing);
  resizing = requestAnimationFrame(arrange);
});

await Promise.all([refresh(), document.fonts.load('500 100px "Flex"')]);
remembered().forEach(add);
activate(bands[0]);
if (bands.reduce((sum, b) => sum + b.area.value.length, 0) < 900) preview(bands);
else ask("/api/ready", { voice: bands[0].voice }).catch((error) => note(error.message));
