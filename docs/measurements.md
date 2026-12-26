# Measurements

Measured on 2026-12-26 with an 8-core, 16-thread laptop CPU (AVX2) and the official 8-bit files. No GPU is used.

## Threads (`python3 tools/bench.py`)

The engine alone: voice Amelia, 2 warm-up rounds, then 6 rounds of 3 lines. CPU time is for one second of speech.

| Threads | First sound (median) | Speech per second of work | CPU time |
| ------- | -------------------- | ------------------------- | -------- |
| 1       | 58.9 ms              | 9.9 s                     | 101 ms   |
| 2       | 35.5 ms              | 16.0 s                    | 124 ms   |
| 3       | 28.5 ms              | 19.3 s                    | 155 ms   |
| **4**   | **24.9 ms**          | **22.5 s**                | 178 ms   |
| 6       | 22.0 ms              | 23.0 s                    | 261 ms   |
| 8       | 20.4 ms              | 23.7 s                    | 336 ms   |
| 12      | 25.5 ms              | 17.2 s                    | 690 ms   |
| 16      | 30.0 ms              | 14.0 s                    | 1113 ms  |

Four threads is the setting: eight give 5% more speed for nearly twice the CPU time.

## Through the server (`python3 tools/latency.py`)

30 new lines over HTTP: the first sound leaves after 27 ms (median; slowest 33 ms), 18.8 s of speech per second of work.
The same lines again come from memory in 1.2 ms. The browser adds its own output delay, which is not in these numbers.

## Memory and disk

| Server                              | Memory |
| ----------------------------------- | ------ |
| Just started                        | 31 MB  |
| After six lines                     | 252 MB |
| After 60 lines (it keeps the audio) | 294 MB |
| After three minutes without speech  | 54 MB  |

Opening the model again takes about 0.16 s. On disk: 88 MB in `runtime/` (13 MB engine, voices and text rules, 75 MB model)
and under 0.3 MB for the program. No Python package is installed.

## The page

A script of 2,338 letters (3 minutes) plays at 59 to 60 frames a second in headless Chromium, at 1440 and at 390 px wide.
