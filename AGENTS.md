# Utter

A local speech tool around NeuTTS Mini 1 (official 8-bit files, CPU). `README.md` says what it does, `DESIGN.md` how it
looks, `docs/measurements.md` why the settings are what they are. This file only adds what a change needs.

## Commands

| Task | Command |
| --- | --- |
| Run | `python3 server.py --no-browser` (port 4860) |
| Tests (real model, about 2 s) | `python3 -m unittest discover -s tests` |
| Threads, latency | `python3 tools/bench.py 4 8`, `python3 tools/latency.py` (restart the server first: it remembers lines) |
| Names in the voice list | `node tools/cast.mjs` with the server running, after changing `delivery.js` or a greeting |

## Layout

- `engine.py`: ctypes to `libneutts.so`. `server.py`: HTTP, splitting text, cache, unloading. `packs.py`: pinned downloads.
- `web/delivery.js` (sound to shape) and `web/speech.js` have no DOM: `tools/cast.mjs` uses them in Node.
- `web/typeset.js` sets lines, `web/player.js` plays, `web/app.js` holds the bands, `web/cast.js` and `web/learn.js` the dialogs.

## Rules

- No packages, no build step, nothing from the internet at run time. Python is the standard library only.
- Use the publisher's 8-bit files. Do not quantize, convert or commit weights; `runtime/` is ignored by Git.
- The owner wants little disk use: the optional parts stay out unless asked for. Test them on a scratch copy of `runtime/`
  (point `engine.ROOT`, `LIB` and `MODELS` at it before importing `server`); the guard hook does not let weights be deleted.
- A new release means new pins in `packs.py`: revision, wheel address and both checksums together.
- The server lists `web/` once at start: restart it after adding a file. Edits to existing files show on reload.
- Every request passes `_trusted()`. Text, voice, seed and recordings are checked in `server.py` before the engine sees them.
- The engine speaks one request at a time. A closed connection must stop it; `test_leaving_stops_the_engine` guards that.
- Memory goes back after `IDLE` seconds through one timer that each use restarts. No polling.
- Words come back as spoken ("five dollars"), not as written ("$5"). `align()` in `delivery.js` maps them; test a change with
  numbers, abbreviations, French punctuation and Chinese.
- Only measured sound may change a letter's width, weight or height. Lines never break differently while speaking.
- Colours live in `web/voices.js`. A new pair needs 4.5:1.
