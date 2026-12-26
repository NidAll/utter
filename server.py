#!/usr/bin/env python3
"""Utter's server: the page, and speech as a stream. Standard library only, this computer only.

POST /api/speak answers with frames: one type byte, a little-endian u32 length, the payload.
  P  json   a piece of the text begins: {"from", "to"} (characters), {"at"} (samples)
  W  json   a word: [text, start, end] in seconds, counted from its piece's start
  A  bytes  audio: float32, mono, 24 kHz, exactly as the engine made it
  E  json   the end: {"ms", "seconds", "reused", "cut"}
  X  json   it failed: {"error"}
"""

import argparse
import collections
import ctypes
import json
import re
import struct
import sys
import threading
import time
import uuid
import webbrowser
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import engine
import packs

WEB = Path(__file__).resolve().parent / "web"
MINE = engine.ROOT / "voices"
PORT = 4860
THREADS = 4  # measured (docs/measurements.md): 8 threads give 5% more speed for twice the CPU time
IDLE = 180  # seconds without speech before the model's memory is given back
MAX_TEXT = 20_000
MAX_RECORDING = 30 * 192_000 * 4  # bytes: 30 s at the highest rate the engine takes
KEEP = 48 * 1024 * 1024  # bytes of finished pieces kept, so an edit re-speaks only what changed
GAP, PARAGRAPH = 0.26, 0.55  # seconds of silence between pieces

TYPES = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json",
    ".woff2": "font/woff2",
    ".svg": "image/svg+xml",
    ".txt": "text/plain; charset=utf-8",
}
PAGES = {
    "/" + p.relative_to(WEB).as_posix(): p for p in WEB.rglob("*") if p.is_file() and p.suffix in TYPES
}
PAGES["/"] = WEB / "index.html"
CSP = (
    "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; "
    "connect-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; base-uri 'none'; "
    "form-action 'none'; frame-ancestors 'none'"
)


class Refused(Exception):
    """A request this server will not carry out; the message is for the person."""

    def __init__(self, message, status=HTTPStatus.BAD_REQUEST):
        super().__init__(message)
        self.status = status


# ---------------------------------------------------------------- text into pieces

_SENTENCE = re.compile(r"[^\n]*?(?:[.!?…]+[\"'”’»)\]]*(?=\s|$)|[。！？]+[”’」』）]*|(?=\n)|$)", re.S)
_WIDE = re.compile(r"[\u1100-\u11ff\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]")
_SAYS = re.compile(r"\w", re.U)


def _size(text):
    """Rough length in Latin letters: one wide character takes about as long as three."""
    return len(text) + 2 * len(_WIDE.findall(text))


def pieces(text, short=36, long=230):
    """[(from, to)]: sentences, short ones joined to a neighbour, long ones split at a pause.
    The engine takes 30 s a call; 230 letters are about 16 s."""
    spans, at = [], 0
    while at < len(text):
        end = max(_SENTENCE.match(text, at).end(), at + 1)
        spans.append((at, end))
        at = end
    joined = []
    for start, end in spans:
        last = joined[-1] if joined else None
        fits = last and "\n" not in text[last[0] : end].strip("\n")
        small = last and min(_size(text[last[0] : last[1]]), _size(text[start:end])) < short
        if fits and small and _size(text[last[0] : end]) <= long:
            joined[-1] = (last[0], end)
        else:
            joined.append((start, end))
    out = []
    for start, end in joined:
        while _size(text[start:end]) > long:
            stop = start + 1
            while stop < end and _size(text[start:stop]) < long:
                stop += 1
            window = text[start:stop]
            cut = max((m.end() for m in re.finditer(r"[,;:—–、，；：]\s*", window)), default=0)
            if cut < len(window) // 3:
                cut = window.rfind(" ") + 1 or len(window)
            out.append((start, start + cut))
            start += cut
        out.append((start, end))
    return [(a, b) for a, b in out if _SAYS.search(text[a:b])]


# ---------------------------------------------------------------- voices


def voices():
    """id -> name, language, transcript, path, mine. Read each time: the folder is the only record."""
    found = {}
    for key, info in engine.stock_voices().items():
        path = engine.LIB / "voices" / f"{key}.mtv"
        found[key] = {"name": key.capitalize(), "path": path, "mine": False, **info}
    if MINE.is_dir():
        for card in sorted(MINE.glob("*.json"), key=lambda p: p.stat().st_mtime):
            found[card.stem] = {**json.loads(card.read_text("utf-8")), "path": card.with_suffix(".mtv"), "mine": True}
    return found


# ---------------------------------------------------------------- the model, kept warm while in use


class Speech:
    def __init__(self):
        self.engine = engine.Engine(THREADS)
        self._kept = collections.OrderedDict()  # (voice, language, seed, text) -> (words, audio)
        self._bytes = 0
        self._lock = threading.Lock()
        self._timer = None

    def _touch(self):
        """One timer, started again by each use: nothing runs while nobody speaks."""
        with self._lock:
            if self._timer:
                self._timer.cancel()
            self._timer = threading.Timer(IDLE, self._rest)
            self._timer.daemon = True
            self._timer.start()

    def _rest(self):
        self.engine.close()
        ctypes.CDLL(None).malloc_trim(0)

    def prepare(self, voice):
        self.engine.prepare(voice["path"], voice["transcript"], voice["language"])
        self._touch()

    def _keep(self, key, words, audio):
        with self._lock:
            if len(audio) > KEEP // 4 or key in self._kept:
                return
            self._kept[key] = (words, audio)
            self._bytes += len(audio)
            while self._bytes > KEEP:
                self._bytes -= len(self._kept.popitem(last=False)[1][1])

    def speak(self, text, voice, seed, send):
        """Every piece of text, through send(type, payload). send raises when the listener has gone."""
        spans = pieces(text)
        if not spans:
            raise Refused("There is nothing to say yet. Write a few words first.")
        started, at, reused, cut_short = time.perf_counter(), 0, 0, False
        speaker = (voice["path"], voice["transcript"], voice["language"])
        for i, (start, end) in enumerate(spans):
            if i:
                pause = PARAGRAPH if "\n" in text[spans[i - 1][0] : start] else GAP
                silence = bytes(int(pause * engine.RATE) * 4)
                send(b"A", silence)
                at += len(silence) // 4
            send(b"P", {"from": start, "to": end, "at": at})
            words, audio = [], []
            line = text[start:end].strip()
            key = (str(voice["path"]), voice["language"], seed, line)
            with self._lock:
                kept = self._kept.get(key)
                if kept:
                    self._kept.move_to_end(key)
            if kept:
                reused += 1
                for word in kept[0]:
                    send(b"W", word)
                send(b"A", kept[1])
                at += len(kept[1]) // 4
                continue

            def on_audio(samples):
                audio.append(samples)
                send(b"A", samples)
                return True

            def on_word(*word):
                words.append(word)
                send(b"W", word)

            cut = self.engine.speak(line, voice["language"], seed, speaker, on_audio, on_word)
            cut_short = cut_short or cut
            whole = b"".join(audio)
            at += len(whole) // 4
            if not cut:
                self._keep(key, words, whole)
        self._touch()
        ms = (time.perf_counter() - started) * 1000
        send(b"E", {"ms": round(ms), "seconds": at / engine.RATE, "reused": reused, "cut": cut_short})


SPEECH = None  # made in main, once the library is known to be there


# ---------------------------------------------------------------- http


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    disable_nagle_algorithm = True
    timeout = 60

    def log_message(self, *_):
        pass

    # -- answers

    def _head(self, status, kind, length=None, cache="no-store"):
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Cache-Control", cache)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy", CSP)
        if length is None:
            self.send_header("Transfer-Encoding", "chunked")
        else:
            self.send_header("Content-Length", str(length))
        self.end_headers()

    def _json(self, value, status=HTTPStatus.OK):
        body = json.dumps(value, ensure_ascii=False).encode()
        self._head(status, TYPES[".json"], len(body))
        self.wfile.write(body)

    def _chunk(self, data):
        self.wfile.write(b"%x\r\n%b\r\n" % (len(data), data))

    def _frame(self, kind, payload):
        if not isinstance(payload, bytes):
            payload = json.dumps(payload, ensure_ascii=False).encode()
        self._chunk(kind + struct.pack("<I", len(payload)) + payload)

    # -- checks

    def _trusted(self):
        """Only this page may ask: another site can reach a local port, but not under these names."""
        port = self.server.server_address[1]
        names = {f"127.0.0.1:{port}", f"localhost:{port}"}
        origin = self.headers.get("Origin")
        if self.headers.get("Host") not in names or (origin and origin.removeprefix("http://") not in names):
            raise Refused("This address is not Utter’s own.", HTTPStatus.FORBIDDEN)
        if self.command != "GET" and self.headers.get("X-Utter") != "1":  # a header other sites cannot add
            raise Refused("This request did not come from Utter’s page.", HTTPStatus.FORBIDDEN)

    def _body(self, limit):
        length = self.headers.get("Content-Length", "")
        if not length.isdigit():
            raise Refused("The request has no length.", HTTPStatus.LENGTH_REQUIRED)
        if int(length) > limit:
            self.close_connection = True
            raise Refused("That is too much at once.", HTTPStatus.REQUEST_ENTITY_TOO_LARGE)
        return self.rfile.read(int(length))

    def _request(self, limit=4 * MAX_TEXT + 1000):
        try:
            asked = json.loads(self._body(limit))
        except ValueError:
            raise Refused("The request could not be read.") from None
        if not isinstance(asked, dict):
            raise Refused("The request could not be read.")
        return asked

    @staticmethod
    def _voice(key):
        voice = voices().get(key) if isinstance(key, str) else None
        if voice is None:
            raise Refused("That voice is not here any more. Choose another.", HTTPStatus.NOT_FOUND)
        need = packs.for_language(voice["language"])
        if need and not packs.installed(need):
            raise Refused(f"{packs.PACKS[need]['name']} is not on this computer yet.", HTTPStatus.CONFLICT)
        return voice

    # -- routes

    def _answer(self, routes):
        try:
            self._trusted()
            path = self.path.partition("?")[0]
            for pattern, action in routes:
                match = re.fullmatch(pattern, path)
                if match:
                    return action(*match.groups())
            raise Refused("There is nothing here.", HTTPStatus.NOT_FOUND)
        except Refused as error:
            self._json({"error": str(error)}, error.status)
        except engine.EngineError as error:
            self._json({"error": str(error)}, HTTPStatus.UNPROCESSABLE_ENTITY)
        except (BrokenPipeError, ConnectionResetError, TimeoutError):
            self.close_connection = True

    def do_GET(self):
        if self.path.partition("?")[0] in PAGES:
            self._answer([(r"(.*)", self._page)])
        else:
            self._answer([(r"/api/state", self._state)])

    def do_POST(self):
        self._answer(
            [
                (r"/api/speak", self._speak),
                (r"/api/ready", self._ready),
                (r"/api/voices", self._add_voice),
                (r"/api/packs/([a-z]+)", self._add_pack),
            ]
        )

    def do_DELETE(self):
        self._answer([(r"/api/voices/(mine-[0-9a-f]{12})", self._remove_voice)])

    def _page(self, path):
        body = PAGES[path].read_bytes()
        fixed = path.endswith(".woff2")
        self._head(
            HTTPStatus.OK, TYPES[PAGES[path].suffix], len(body),
            "max-age=31536000, immutable" if fixed else "no-cache",
        )
        self.wfile.write(body)

    def _state(self):
        self._json(
            {
                "voices": [
                    {"id": k, "name": v["name"], "language": v["language"], "mine": v["mine"]}
                    for k, v in voices().items()
                ],
                "packs": packs.state(),
            }
        )

    def _ready(self):
        SPEECH.prepare(self._voice(self._request().get("voice")))
        self._json({"ready": True})

    def _speak(self):
        asked = self._request()
        text, seed = asked.get("text"), asked.get("seed")
        if not isinstance(text, str) or "\0" in text:
            raise Refused("The text could not be read.")
        if len(text) > MAX_TEXT:
            raise Refused(f"This part is over {MAX_TEXT:,} characters. Split it in two.")
        if type(seed) is not int or not 0 <= seed < 2**32:
            raise Refused("The take number could not be read.")
        voice = self._voice(asked.get("voice"))
        begun = False

        def send(kind, payload):
            nonlocal begun
            if not begun:
                self._head(HTTPStatus.OK, "application/octet-stream")
                begun = True
            self._frame(kind, payload)

        try:
            SPEECH.speak(text, voice, seed, send)
        except engine.EngineError as error:
            if not begun:
                raise
            send(b"X", {"error": str(error)})
        self.wfile.write(b"0\r\n\r\n")

    def _add_voice(self):
        """Body: one line of JSON (name, language, transcript, rate), then float32 mono samples."""
        if not packs.installed("cloning"):
            raise Refused("The part that learns voices is not on this computer yet.", HTTPStatus.CONFLICT)
        card, _, samples = self._body(MAX_RECORDING + 4000).partition(b"\n")
        try:
            card = json.loads(card)
            name, language = card["name"].strip(), card["language"]
            transcript, rate = card["transcript"].strip(), card["rate"]
        except (ValueError, KeyError, TypeError, AttributeError):
            raise Refused("The recording could not be read.") from None
        if not name or len(name) > 24:
            raise Refused("Give the voice a name of up to 24 letters.")
        if language not in packs.LANGUAGES or not transcript or len(transcript) > 600:
            raise Refused("The sentence for this recording is missing.")
        if type(rate) is not int or not 8000 <= rate <= 192_000 or not samples or len(samples) % 4:
            raise Refused("The recording could not be read.")
        MINE.mkdir(exist_ok=True)
        key = f"mine-{uuid.uuid4().hex[:12]}"
        advice = SPEECH.engine.create_voice(
            packs.ENCODER, samples, rate, transcript, language, MINE / f"{key}.mtv"
        )
        info = {"name": name, "language": language, "transcript": transcript}
        (MINE / f"{key}.json").write_text(json.dumps(info, ensure_ascii=False), "utf-8")
        self._json({"id": key, "name": name, "language": language, "mine": True, "advice": advice})

    def _remove_voice(self, key):
        card = MINE / f"{key}.json"
        if not card.is_file():
            raise Refused("That voice is already gone.", HTTPStatus.NOT_FOUND)
        SPEECH.engine.forget(card.with_suffix(".mtv"))
        card.unlink()
        card.with_suffix(".mtv").unlink(missing_ok=True)
        self._json({"removed": key})

    def _add_pack(self, name):
        if name not in packs.PACKS:
            raise Refused("There is no such part.", HTTPStatus.NOT_FOUND)
        self._request()
        self._head(HTTPStatus.OK, "application/x-ndjson")
        try:
            for done in packs.install(name):
                self._chunk(json.dumps({"bytes": done}).encode() + b"\n")
            self._chunk(b'{"done": true}\n')
        except packs.PackError as error:
            self._chunk(json.dumps({"error": str(error)}).encode() + b"\n")
        self.wfile.write(b"0\r\n\r\n")


class Server(ThreadingHTTPServer):
    daemon_threads = True

    def handle_error(self, request, address):
        if not isinstance(sys.exception(), (ConnectionError, TimeoutError)):
            super().handle_error(request, address)


def main():
    options = argparse.ArgumentParser(description="Utter: speech on this computer.")
    options.add_argument("--port", type=int, default=PORT)
    options.add_argument("--no-browser", action="store_true", help="only serve; don't open the page")
    options = options.parse_args()
    address = f"http://127.0.0.1:{options.port}"
    try:
        server = Server(("127.0.0.1", options.port), Handler)
    except OSError:
        print(f"Port {options.port} is taken. If Utter already runs, open {address}")
        return 1
    global SPEECH
    try:
        SPEECH = Speech()
    except OSError as error:
        print(f"The engine is not here ({error}). Run ./setup first.")
        return 1
    print(f"Utter is at {address}  (Ctrl+C stops it)", flush=True)
    if not options.no_browser:
        webbrowser.open(address)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
