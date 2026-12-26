// Records how each stock voice says its own name, for the voice list: node tools/cast.mjs [address]
// Utter must be running. Voices whose language data is missing are left as they are.

import { readFile, writeFile } from "node:fs/promises";
import { saidName } from "../web/delivery.js";
import { speech } from "../web/speech.js";
import { greeting, nameOf } from "../web/voices.js";

const address = process.argv[2] || "http://127.0.0.1:4860", file = new URL("../web/cast.json", import.meta.url);
const get = globalThis.fetch;
globalThis.fetch = (path, options) => get(new URL(path, address), options);

const names = JSON.parse(await readFile(file, "utf8"));
for (const v of (await (await fetch("/api/state")).json()).voices.filter((v) => !v.mine)) {
  const spoken = [], audio = [];
  try {
    await speech({ text: greeting(v), voice: v.id, seed: 5 }, (kind, value) => {
      if (kind === "W") spoken.push({ text: value[0], start: value[1], end: value[2] });
      if (kind === "A") audio.push(...value);
    });
  } catch (error) {
    console.log(`${v.id}: ${error.message}`);
    continue;
  }
  names[v.id] = saidName(nameOf(v), greeting(v), spoken, Float32Array.from(audio));
  console.log(v.id, JSON.stringify(names[v.id]));
}
await writeFile(file, `{\n${Object.entries(names).map(([k, v]) => `  "${k}": ${JSON.stringify(v)}`).join(",\n")}\n}\n`);
