"""Speed of the engine on this computer: python3 tools/bench.py [threads ...]"""

import statistics as st
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import engine

LINES = (
    "The quick start is what people notice first.",
    "It costs $5 on 3 May, and the doors open at half past seven in the evening.",
    "Every voice leaves a shape behind it, and this one is no different from the others.",
)


def rss():
    for line in Path("/proc/self/status").read_text().splitlines():
        if line.startswith("VmRSS"):
            return int(line.split()[1]) / 1024


def run(threads, rounds=6):
    voices = engine.stock_voices()
    voice = (engine.LIB / "voices" / "amelia.mtv", voices["amelia"]["transcript"], "en")
    e = engine.Engine(threads)
    t = time.perf_counter()
    e.prepare(*voice)
    opened = time.perf_counter() - t
    first, rate, cpu = [], [], []
    for r in range(rounds + 2):  # the first two rounds warm up
        for line in LINES:
            state = {"first": None, "bytes": 0}
            c0, t0 = time.process_time(), time.perf_counter()

            def audio(b):
                state["first"] = state["first"] or time.perf_counter() - t0
                state["bytes"] += len(b)
                return True

            e.speak(line, "en", r, voice, audio, lambda *_: None)
            wall, used = time.perf_counter() - t0, time.process_time() - c0
            seconds = state["bytes"] / 4 / engine.RATE
            if r >= 2:
                first.append(state["first"] * 1000)
                rate.append(seconds / wall)
                cpu.append(used / seconds)
    print(
        f"{threads:>2} threads  open {opened * 1000:4.0f} ms  first audio {st.median(first):5.1f} ms "
        f"(max {max(first):5.1f})  {st.median(rate):5.1f}x real time  "
        f"{st.median(cpu) * 1000:4.0f} ms CPU per second of speech  {rss():4.0f} MB",
        flush=True,
    )
    e.close()


for n in [int(a) for a in sys.argv[1:]] or [0]:
    run(n)
