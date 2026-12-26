// Every voice has a ground and an ink. Neighbours in a language share a colour family.

export const LANGUAGES = {
  en: "English", fr: "French", de: "German", es: "Spanish", pt: "Portuguese",
  it: "Italian", ko: "Korean", zh: "Chinese", ja: "Japanese",
};

export const COLOURS = {
  amelia: ["#F2553D", "#2A0705"], oscar: ["#5A1220", "#FFB5A2"],
  camille: ["#F7A6B4", "#4E0A24"], chloe: ["#B81D4F", "#FFE4EA"], louis: ["#3A1029", "#F6A3C4"],
  jonas: ["#1C43C4", "#D6E4FF"], lena: ["#8FC6F2", "#0B2A55"], felix: ["#0E203D", "#86BDFF"],
  lucia: ["#F7B322", "#3A1F00"], carmen: ["#EE7A1C", "#2C0F00"], diego: ["#4A2409", "#FFC583"],
  rafael: ["#0A4C50", "#93E6D7"], beatriz: ["#63CFC4", "#04312F"],
  giulia: ["#1B7A45", "#E6FFD6"], marco: ["#123A22", "#A2E681"],
  minji: ["#DCE84F", "#2B3400"], junho: ["#474F10", "#E8F28C"],
  wei: ["#9E2F1B", "#FFDCC0"], mei: ["#FFB192", "#50180A"], hao: ["#2B1512", "#FF9073"],
  haruka: ["#E4E6E1", "#1A1D1B"], kenji: ["#1E2326", "#D9DFE1"],
};
// Learned voices are neutral: the colours belong to the voices that come with the model.
const LEARNED = [["#FFFFFF", "#17191A"], ["#B7C9AE", "#17230F"], ["#AEBFCB", "#101E28"], ["#46535C", "#EAF2F7"]];

const NAMES = { chloe: "Chloé", lucia: "Lucía" };
export const nameOf = (v) => NAMES[v.id] || v.name;
export const greeting = (v) => HELLO[v.language](nameOf(v));

/** Ground and ink. A learned voice keeps its colour: it comes from its id. */
export function colours(id) {
  return COLOURS[id] || LEARNED[parseInt(id.slice(-4), 16) % LEARNED.length];
}

// Each opening text says how to read it, in the voice's own language.
export const SAMPLES = {
  en: "Every voice leaves a shape. Long words stretch, loud words thicken, and high words rise.",
  fr: "Chaque voix laisse une forme. Les mots longs s’étirent, les mots forts s’épaississent et les mots aigus montent.",
  de: "Jede Stimme hinterlässt eine Form. Lange Wörter dehnen sich, laute werden dicker und hohe steigen.",
  es: "Cada voz deja una forma. Las palabras largas se estiran, las fuertes se engrosan y las agudas suben.",
  pt: "Cada voz deixa uma forma. As palavras longas se esticam, as fortes engrossam e as agudas sobem.",
  it: "Ogni voce lascia una forma. Le parole lunghe si allungano, quelle forti si ispessiscono e quelle acute salgono.",
  ko: "모든 목소리는 모양을 남깁니다. 긴 말은 늘어나고, 큰 말은 굵어지고, 높은 말은 올라갑니다.",
  zh: "每个声音都会留下形状。长的字变宽，响的字变粗，高的字上升。",
  ja: "どの声にも形があります。長い言葉は伸び、大きい言葉は太くなり、高い言葉は上がります。",
};

const HELLO = {
  en: (n) => `Hello, I’m ${n}.`, fr: (n) => `Bonjour, je m’appelle ${n}.`, de: (n) => `Hallo, ich bin ${n}.`,
  es: (n) => `Hola, me llamo ${n}.`, pt: (n) => `Olá, eu sou ${n}.`, it: (n) => `Ciao, mi chiamo ${n}.`,
  ko: (n) => `안녕하세요, 저는 ${n}입니다.`, zh: (n) => `你好，我叫 ${n}。`, ja: (n) => `こんにちは、${n}です。`,
};
