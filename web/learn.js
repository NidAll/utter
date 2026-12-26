// A new voice from a few seconds of reading. The sentence is given, so its words are known.

import { app, refresh } from "./app.js";
import { addPack } from "./cast.js";
import { ask } from "./speech.js";
import { LANGUAGES } from "./voices.js";

const READ = {
  en: "I am reading this line in my own voice, at my usual speed, so it can learn how I sound.",
  fr: "Je lis cette phrase avec ma propre voix, à mon rythme habituel, pour qu’elle apprenne comment je parle.",
  de: "Ich lese diesen Satz mit meiner eigenen Stimme, in meinem üblichen Tempo, damit das Programm lernt, wie ich klinge.",
  es: "Leo esta frase con mi propia voz, a mi ritmo habitual, para que aprenda cómo sueno.",
  pt: "Leio esta frase com a minha própria voz, no meu ritmo habitual, para que aprenda como eu falo.",
  it: "Leggo questa frase con la mia voce, al mio ritmo abituale, così impara come parlo.",
  ko: "저는 제 목소리로, 평소 속도로 이 문장을 읽고 있습니다. 제 말투를 배우게 하려고요.",
  zh: "我用自己的声音，按平时的速度读这句话，让它学会我说话的样子。",
  ja: "私は自分の声で、いつもの速さでこの文を読んでいます。話し方を覚えてもらうためです。",
};
const NEEDS = { zh: "chinese", ja: "japanese" };
const LONGEST = 15; // seconds

const dialog = document.querySelector("#learn"), $ = (s) => dialog.querySelector(s);
const say = $("#learn-say"), words = $("#learn-text"), language = $("#learn-language"), name = $("#learn-name"), picker = $("input[type=file]");
let answer = null, mic = null, sound = null, fromFile = false, player = null;

const note = (text) => ($("#learn-note").textContent = text);
const button = (what) => $(`[data-do="${what}"]`);

function step(which) {
  for (const row of dialog.querySelectorAll("[data-step]")) row.hidden = row.dataset.step !== which;
  $("#learn-words").hidden = !(which === "keep" && fromFile);
  say.hidden = which === "keep" && fromFile;
  say.textContent = READ[language.value];
  say.lang = language.value;
}

function begin() {
  sound = null;
  fromFile = false;
  note("");
  button("record").textContent = "Record";
  step(app.packs.cloning.installed ? "record" : "get");
}

async function record() {
  if (mic) return stopRecording();
  note("");
  let input;
  try {
    input = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
  } catch {
    return note("The microphone is not available. Allow it in the browser, or use a recording.");
  }
  const ctx = new AudioContext(), chunks = [];
  await ctx.audioWorklet.addModule("tap.js");
  const tap = new AudioWorkletNode(ctx, "tap", { numberOfOutputs: 0 });
  let level = 0;
  tap.port.onmessage = ({ data }) => {
    chunks.push(data);
    let peak = 0;
    for (const v of data) peak = Math.max(peak, Math.abs(v));
    level += (Math.min(1, Math.sqrt(peak) * 1.3) - level) * 0.4;
    say.style.setProperty("--level", level.toFixed(3));
    const length = chunks.reduce((sum, c) => sum + c.length, 0) / ctx.sampleRate;
    note(`${length.toFixed(1)} s`);
    if (length > LONGEST && mic) stopRecording();
  };
  ctx.createMediaStreamSource(input).connect(tap);
  mic = { ctx, input, chunks };
  button("record").textContent = "Stop";
  language.disabled = button("file").disabled = true;
}

function release() {
  if (!mic) return null;
  const { ctx, input, chunks } = mic;
  mic = null;
  input.getTracks().forEach((t) => t.stop());
  ctx.close();
  language.disabled = button("file").disabled = false;
  say.style.removeProperty("--level");
  const samples = new Float32Array(chunks.reduce((sum, c) => sum + c.length, 0));
  let at = 0;
  for (const c of chunks) samples.set(c, at), (at += c.length);
  return { samples, rate: ctx.sampleRate };
}

function stopRecording() {
  sound = release();
  if (sound.samples.length / sound.rate < 1.5) {
    begin();
    return note("That was too short. Read the whole sentence.");
  }
  ready();
}

function ready() {
  step("keep");
  note(`${(sound.samples.length / sound.rate).toFixed(1)} s recorded.`);
  (fromFile ? words : name).focus();
}

async function readFile(file) {
  try {
    const rate = 48000, ctx = new OfflineAudioContext(1, 1, rate), heard = await ctx.decodeAudioData(await file.arrayBuffer());
    const samples = new Float32Array(heard.length);
    for (let c = 0; c < heard.numberOfChannels; c++) heard.getChannelData(c).forEach((v, i) => (samples[i] += v / heard.numberOfChannels));
    if (heard.duration > 20) return note(`This recording is ${Math.round(heard.duration)} s long. Cut it to 20 s or less; 5 to 8 s is best.`);
    sound = { samples, rate };
  } catch {
    return note("This file could not be read as sound. Try a WAV or MP3 file.");
  }
  fromFile = true;
  words.value = "";
  ready();
}

function hear() {
  player?.close();
  player = new AudioContext();
  const buffer = player.createBuffer(1, sound.samples.length, sound.rate), source = player.createBufferSource();
  buffer.copyToChannel(sound.samples, 0);
  source.buffer = buffer;
  source.connect(player.destination);
  source.start();
}

async function keep() {
  if (!name.value.trim()) {
    name.focus();
    return note("Give the voice a name.");
  }
  const transcript = fromFile ? words.value.trim() : READ[language.value];
  if (!transcript) {
    words.focus();
    return note("Write every word that is said in the recording.");
  }
  const card = JSON.stringify({ name: name.value.trim(), language: language.value, transcript, rate: sound.rate });
  button("keep").disabled = true;
  note("Learning the voice.");
  try {
    const made = await (await ask("/api/voices", new Blob([card, "\n", sound.samples]))).json();
    if (made.advice.length) await new Promise((next) => {
      note(`${made.name} is ready. ${made.advice.join(" ")}`);
      button("keep").textContent = "Done";
      button("keep").disabled = false;
      button("keep").addEventListener("click", next, { once: true });
      waiting = next;
    });
    close(made.id);
  } catch (error) {
    note(error.message);
  }
  button("keep").disabled = false;
  button("keep").textContent = "Keep this voice";
}
let waiting = null;

async function get() {
  button("get").disabled = true;
  try {
    await addPack("cloning", (part) => note(`${Math.round(part * 100)}% has arrived.`));
    await refresh();
    begin();
  } catch (error) {
    note(error.message);
  }
  button("get").disabled = false;
}

function close(id = null) {
  if (id === null && waiting) return waiting();
  waiting = null;
  release();
  player?.close();
  player = null;
  dialog.close();
  answer?.(id);
  answer = null;
}

export function openLearn() {
  language.replaceChildren(
    ...Object.entries(LANGUAGES)
      .filter(([code]) => !NEEDS[code] || app.packs[NEEDS[code]].installed)
      .map(([code, label]) => new Option(label, code)),
  );
  name.value = "";
  begin();
  dialog.showModal();
  return new Promise((resolve) => (answer = resolve));
}

language.addEventListener("change", () => step("record"));
picker.addEventListener("change", () => picker.files[0] && readFile(picker.files[0]).then(() => (picker.value = "")));
dialog.querySelector(".shut").addEventListener("click", () => close());
dialog.addEventListener("cancel", (e) => {
  e.preventDefault();
  close();
});
dialog.querySelector("form").addEventListener("submit", (e) => {
  e.preventDefault();
  if (!waiting && !button("keep").disabled && sound) keep();
});
dialog.addEventListener("click", (e) => {
  const what = e.target.closest("[data-do]")?.dataset.do;
  if (what === "get") get();
  else if (what === "record") record();
  else if (what === "file") picker.click();
  else if (what === "hear") hear();
  else if (what === "redo") begin();
  else if (what === "keep" && !waiting) keep();
});
