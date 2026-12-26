#!/usr/bin/env python3
"""From pressing Speak to the first sound leaving the server, over real HTTP: python3 tools/latency.py
Utter must be running, with nothing else heavy on the computer."""

import http.client
import json
import statistics
import struct
import time

TEXTS = [
    "The harbour wakes before the town does.",
    "She walks home the long way, past the old cinema and over the footbridge.",
    "Nobody ever painted over it, and nobody asked why.",
]


def speak(text, seed):
    link = http.client.HTTPConnection("127.0.0.1", 4860, timeout=30)
    body = json.dumps({"text": text, "voice": "amelia", "seed": seed}).encode()
    started = time.perf_counter()
    link.request("POST", "/api/speak", body, {"X-Utter": "1"})
    answer, first = link.getresponse(), None
    while head := answer.read(5):
        kind, size = head[:1], struct.unpack("<I", head[1:])[0]
        payload = answer.read(size)
        if kind == b"A" and first is None:
            first = time.perf_counter() - started
        if kind == b"E":
            end = json.loads(payload)
    link.close()
    return first * 1000, (time.perf_counter() - started) * 1000, end["seconds"]


for i in range(3):  # warm up
    speak(TEXTS[i], 900 + i)
rows = [speak(text, seed) for seed in range(100, 110) for text in TEXTS]
first, whole, seconds = zip(*rows)
print(f"{len(rows)} new lines: first sound {statistics.median(first):.0f} ms (slowest {max(first):.0f}), "
      f"{sum(seconds) / sum(whole) * 1000:.1f} s of speech for each second of work")
again = [speak(text, seed)[1] for seed in range(100, 110) for text in TEXTS]
print(f"the same {len(again)} lines again, from memory: {statistics.median(again):.1f} ms for the whole line")
