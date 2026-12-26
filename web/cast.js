// Every voice at once: one band each, its name set the way that voice says it.

import { app, refresh } from "./app.js";
import { saidName, tokens } from "./delivery.js";
import { Player } from "./player.js";
import { ask, speech } from "./speech.js";
import { PLAIN, put, set } from "./typeset.js";
import { LANGUAGES, colours, greeting, nameOf } from "./voices.js";
import { openLearn } from "./learn.js";

const dialog = document.querySelector("#cast"), list = dialog.querySelector("ul");
const names = await (await fetch("cast.json")).json(); // tools/cast.mjs: how each stock voice said its name
const player = new Player();
const WIDE = 1.35; // names are set wider than running text, all by the same amount
const PACK = { zh: "chinese", ja: "japanese" };
let answer = null, listening = null;

const tell = (text) => (list.querySelector(".own p").textContent = text);
const size = (bytes) => `${Math.round(bytes / 1e6)} MB`;
const asleep = (v) => (PACK[v.language] && !app.packs[PACK[v.language]].installed ? PACK[v.language] : null);

function setName(host, v) {
  const text = nameOf(v), said = names[v.id];
  const words = tokens(text).map((word) => ({
    ...word,
    letters: [...word.text].map((char, i) => {
      const [weight, stretch, rise] = said?.[word.from + i] || [PLAIN, 1, 0];
      return { char, weight, stretch: stretch * WIDE, rise };
    }),
  }));
  host.style.setProperty("--n", text.length);
  put(host, set(text, words, 100), true);
}

function row(v) {
  const li = document.createElement("li"), [ground, ink] = colours(v.id), pack = asleep(v);
  li.dataset.voice = v.id;
  li.style.cssText = `--g:${ground};--i:${ink}`;
  li.innerHTML = '<button class="pick" type="button"><span class="said" aria-hidden="true"></span><span class="language"></span></button><button class="hear" type="button"></button>';
  const [pick, hear] = li.children;
  setName(pick.firstChild, v);
  pick.lastChild.textContent = LANGUAGES[v.language];
  pick.setAttribute("aria-label", `${nameOf(v)}, ${LANGUAGES[v.language]}`);
  hear.textContent = pack ? `Add ${size(app.packs[pack].bytes)}` : "Listen";
  hear.setAttribute("aria-label", pack ? `Add ${LANGUAGES[v.language]}, ${size(app.packs[pack].bytes)}` : `Listen to ${nameOf(v)}`);
  if (pack) {
    li.dataset.asleep = pack;
    pick.addEventListener("click", () => wake(pack));
    hear.addEventListener("click", () => wake(pack));
  } else {
    pick.addEventListener("click", () => close(v.id));
    hear.addEventListener("click", () => listen(v, hear));
  }
  return li;
}

function ownRow() {
  const li = document.createElement("li");
  li.style.cssText = "--g:#FFFFFF;--i:#17191A";
  li.className = "own";
  li.innerHTML = '<button class="pick" type="button"><span class="said" aria-hidden="true"></span></button><p role="status"></p><button class="shut" type="button" aria-label="Close the voices">Close</button>';
  li.lastChild.addEventListener("click", () => close());
  setName(li.firstChild.firstChild, { id: "own", name: "Your voice" });
  li.firstChild.setAttribute("aria-label", "Add your own voice");
  li.firstChild.addEventListener("click", async () => {
    quiet();
    const made = await openLearn();
    if (!made) return;
    await refresh();
    draw();
    list.querySelector(`[data-voice="${made}"] .pick`).focus();
  });
  return li;
}

function ownVoice(v) {
  const li = row(v), drop = document.createElement("button");
  drop.type = "button";
  drop.className = "forget";
  drop.textContent = "Delete";
  drop.setAttribute("aria-label", `Delete the voice ${nameOf(v)}`);
  drop.addEventListener("click", async () => {
    if (drop.textContent === "Delete") {
      drop.textContent = "Delete for good";
      drop.addEventListener("blur", () => (drop.textContent = "Delete"), { once: true });
      return;
    }
    await ask(`/api/voices/${v.id}`, undefined, { method: "DELETE" });
    await refresh();
    draw();
    list.lastChild.querySelector(".pick").focus();
  });
  li.append(drop);
  return li;
}

function draw() {
  const order = Object.keys(LANGUAGES), stock = app.voices.filter((v) => !v.mine);
  stock.sort((a, b) => order.indexOf(a.language) - order.indexOf(b.language));
  list.replaceChildren(...stock.map(row), ...app.voices.filter((v) => v.mine).map(ownVoice), ownRow());
}

function quiet() {
  listening?.abort();
  listening = null;
  player.stop();
}

async function listen(v, button) {
  quiet();
  const signal = (listening = new AbortController()).signal;
  const take = { chunks: [], done: false }, spoken = [];
  let samples = 0;
  player.start([take]);
  try {
    await speech({ text: greeting(v), voice: v.id, seed: 5 }, (kind, value) => {
      if (kind === "W") spoken.push({ text: value[0], start: value[1], end: value[2] });
      if (kind !== "A") return;
      take.chunks.push({ at: samples, data: value });
      samples += value.length;
      player.feed();
    }, signal);
    take.done = true;
    player.feed();
    const pcm = new Float32Array(samples);
    for (const { at, data } of take.chunks) pcm.set(data, at);
    names[v.id] = saidName(nameOf(v), greeting(v), spoken, pcm);
    setName(button.closest("li").querySelector(".said"), v);
  } catch (error) {
    if (error.name !== "AbortError") tell(error.message);
  }
}

/** Fetches a language's official data, showing how far it has come on its own rows. */
async function wake(pack) {
  const rows = [...list.querySelectorAll(`[data-asleep="${pack}"]`)], buttons = rows.map((r) => r.querySelector(".hear"));
  if (buttons[0].disabled) return;
  tell("");
  const say = (text) => buttons.forEach((b) => (b.textContent = text));
  buttons.forEach((b) => (b.disabled = true));
  try {
    await addPack(pack, (part) => say(`${Math.round(part * 100)}%`));
    await refresh();
    const focus = rows[0].dataset.voice;
    draw();
    list.querySelector(`[data-voice="${focus}"] .pick`).focus();
  } catch (error) {
    buttons.forEach((b) => (b.disabled = false));
    say("Try again");
    tell(error.message);
  }
}

export async function addPack(pack, progress) {
  const answer = await ask(`/api/packs/${pack}`, {}), whole = app.packs[pack].bytes;
  const reader = answer.body.pipeThrough(new TextDecoderStream()).getReader();
  let held = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    const lines = (held + value).split("\n");
    held = lines.pop();
    for (const line of lines) {
      const news = JSON.parse(line);
      if (news.error) throw new Error(news.error);
      if (news.bytes) progress(Math.min(0.99, news.bytes / whole));
    }
  }
}

/** The band and its row share one name, so the colour travels between them. */
function travel(change, from, to) {
  if (!document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) return change();
  if (from) from.style.viewTransitionName = "ground";
  const moving = document.startViewTransition(() => {
    if (from) from.style.viewTransitionName = "";
    change();
    const target = to();
    if (target) target.style.viewTransitionName = "ground";
  });
  moving.finished.finally(() => {
    for (const el of [from, to()]) if (el) el.style.viewTransitionName = "";
  });
}

let origin = null;

function close(id = null) {
  if (!answer) return;
  const done = answer;
  answer = null;
  quiet();
  const from = id && list.querySelector(`[data-voice="${id}"]`);
  travel(() => {
    dialog.close();
    done(id);
  }, from, () => (id ? origin?.el : null));
}

export function openCast(band) {
  draw();
  origin = band;
  const current = () => band && list.querySelector(`[data-voice="${band.voice}"]`);
  travel(() => {
    dialog.showModal();
    (current() || list.firstChild).querySelector(".pick").focus();
  }, band?.el, current);
  return new Promise((resolve) => (answer = resolve));
}

dialog.addEventListener("cancel", (e) => {
  e.preventDefault();
  close();
});
list.addEventListener("keydown", (e) => {
  const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
  if (!step) return;
  e.preventDefault();
  const picks = [...list.querySelectorAll(".pick")], at = picks.indexOf(e.target.closest("li").querySelector(".pick"));
  picks[(at + step + picks.length) % picks.length].focus();
});
