// Talks to the server. Also used by tools/cast.mjs.

/** Asks the server; an error carries the server's own words. */
export async function ask(path, body, options = {}) {
  let answer;
  try {
    answer = await fetch(path, {
      method: "POST",
      headers: { "X-Utter": "1" },
      body: body instanceof Blob ? body : JSON.stringify(body),
      ...options,
    });
  } catch (error) {
    if (error.name === "AbortError") throw error;
    throw new Error("Utter has stopped. Start it again, then try once more.");
  }
  if (!answer.ok) throw new Error((await answer.json()).error);
  return answer;
}

/** Speech for one text. `on` gets each frame as it arrives. */
export async function speech({ text, voice: id, seed }, on, signal) {
  const reader = (await ask("/api/speak", { text, voice: id, seed }, { signal })).body.getReader();
  let held = new Uint8Array(0);
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    const joined = new Uint8Array(held.length + value.length);
    joined.set(held);
    joined.set(value, held.length);
    let at = 0;
    const view = new DataView(joined.buffer);
    while (joined.length - at >= 5) {
      const size = view.getUint32(at + 1, true);
      if (joined.length - at - 5 < size) break;
      const kind = String.fromCharCode(joined[at]), bytes = joined.slice(at + 5, at + 5 + size);
      on(kind, kind === "A" ? new Float32Array(bytes.buffer) : JSON.parse(new TextDecoder().decode(bytes)));
      at += 5 + size;
    }
    held = joined.slice(at);
  }
}
