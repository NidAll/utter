"""NeuTTS Mini 1's C library (libneutts), called directly. Standard library only.

Audio leaves here as the raw little-endian float32 bytes the library made: mono, 24 kHz.
"""

import ctypes as C
import json
import os
import threading
from pathlib import Path

os.environ["NEUTTS_TELEMETRY"] = "0"  # read by the library: no usage counts

RATE = 24_000
ROOT = Path(__file__).resolve().parent / "runtime"
LIB, MODELS = ROOT / "lib", ROOT / "models"
WEIGHTS = ("neutts-backbone-q8_0.gguf", "neutts-decoder-q8_0.gguf")  # the official 8-bit files
CPU_ONLY = 2  # neutts_neural_engine: NEUTTS_NEURAL_ENGINE_OFF

# neutts_voice_create_ex's warnings, by bit, as advice
ADVICE = (
    (1, "Under 3 seconds of speech: it will sound less like you. Aim for 5 to 8 seconds."),
    (2, "A long recording makes every line slower. 5 to 8 seconds is enough."),
    (4, "There is a sound just before the first word or after the last."),
    (8, "Some word timings may be off for this voice."),
    (16, "The recording doesn’t seem to match the sentence. Read every word, and only those."),
    (32, "The recording is noisy, and the voice will be too."),
    (64, "The recording sounds like a phone call, and the voice will too."),
    (128, "There is a lot of echo. Record closer to the microphone."),
)


class EngineError(Exception):
    """A request the library refused; the message is its own explanation."""


class _Options(C.Structure):
    _fields_ = [
        ("n_threads", C.c_int),
        ("data_dir", C.c_char_p),
        ("neural_engine", C.c_int),
        ("telemetry", C.c_int),
        ("reserved", C.c_int * 4),
    ]


_ON_AUDIO = C.CFUNCTYPE(C.c_int, C.c_void_p, C.c_size_t, C.c_void_p)
_ON_WORD = C.CFUNCTYPE(None, C.c_int, C.c_char_p, C.c_double, C.c_double, C.c_void_p)
_P, _S, _OUT = C.c_void_p, C.c_char_p, C.POINTER(C.c_void_p)
_SIGNATURES = {
    "neutts_version": (_S, []),
    "neutts_last_error": (_S, []),
    "neutts_options_default": (_Options, []),
    "neutts_model_open": (C.c_int, [_S, _S, C.POINTER(_Options), _OUT]),
    "neutts_model_close": (None, [_P]),
    "neutts_supports_language": (C.c_int, [_P, _S]),
    "neutts_voice_open": (C.c_int, [_P, _S, _S, _S, _OUT]),
    "neutts_voice_close": (None, [_P]),
    "neutts_voice_create_ex": (
        C.c_int,
        [_P, _S, _S, C.c_size_t, C.c_int, _S, _S, _S, C.POINTER(C.c_uint32)],
    ),
    "neutts_synthesize_stream_words": (
        C.c_int,
        [_P, _P, _S, _S, C.c_uint64, _ON_AUDIO, _ON_WORD, _P, _OUT],
    ),
    "neutts_audio_cut_short": (C.c_int, [_P]),
    "neutts_audio_free": (None, [_P]),
}


def _load():
    lib = C.CDLL(str(LIB / "libneutts.so"))
    for name, (result, arguments) in _SIGNATURES.items():
        f = getattr(lib, name)
        f.restype, f.argtypes = result, arguments
    return lib


class Engine:
    """One model. Calls take turns; the model opens on first use and can be closed when idle."""

    def __init__(self, threads):
        self._lib = _load()
        self._threads = threads
        self._model = None
        self._voices = {}
        self._turn = threading.Lock()

    @property
    def loaded(self):
        return self._model is not None

    def _check(self, status):
        if status:
            raise EngineError(self._lib.neutts_last_error().decode("utf-8", "replace"))

    def _open(self):
        if self._model is not None:
            return
        options = self._lib.neutts_options_default()
        options.n_threads = self._threads
        options.data_dir = os.fsencode(LIB / "neutts-data")
        options.neural_engine = CPU_ONLY
        options.telemetry = 0
        model = C.c_void_p()
        self._check(
            self._lib.neutts_model_open(
                *(os.fsencode(MODELS / name) for name in WEIGHTS),
                C.byref(options),
                C.byref(model),
            )
        )
        self._model = model

    def close(self):
        """Give the model's memory back. The next call opens it again."""
        with self._turn:
            for voice in self._voices.values():
                self._lib.neutts_voice_close(voice)
            self._voices.clear()
            if self._model is not None:
                self._lib.neutts_model_close(self._model)
                self._model = None

    def _voice(self, path, transcript, language):
        if path not in self._voices:
            voice = C.c_void_p()
            self._check(
                self._lib.neutts_voice_open(
                    self._model, os.fsencode(path), transcript.encode(), language.encode(), C.byref(voice)
                )
            )
            self._voices[path] = voice
        return self._voices[path]

    def forget(self, path):
        """Close a voice whose file is about to go."""
        with self._turn:
            if path in self._voices:
                self._lib.neutts_voice_close(self._voices.pop(path))

    def prepare(self, path, transcript, language):
        """Open the model and one voice now, so the next line starts at once."""
        with self._turn:
            self._open()
            self._voice(path, transcript, language)

    def speak(self, text, language, seed, voice, on_audio, on_word):
        """Speak text. on_audio(bytes) returns False to stop; on_word(text, start, end) in seconds.
        True: the 30 s limit cut the audio short."""
        failure = []

        def audio_callback(samples, n, _):
            try:
                return int(on_audio(C.string_at(samples, n * 4)))
            except BaseException as error:  # must not cross the C frame
                failure.append(error)
                return 0

        def word_callback(_, word, start, end, __):
            try:
                on_word(word.decode("utf-8", "replace"), max(0.0, start), end)
            except BaseException as error:
                failure.append(error)

        with self._turn:
            self._open()
            audio = C.c_void_p()
            try:
                self._check(
                    self._lib.neutts_synthesize_stream_words(
                        self._model,
                        self._voice(*voice),
                        text.encode(),
                        language.encode(),
                        seed,
                        _ON_AUDIO(audio_callback),
                        _ON_WORD(word_callback),
                        None,
                        C.byref(audio),
                    )
                )
                if failure:
                    raise failure[0]
                return bool(self._lib.neutts_audio_cut_short(audio))
            finally:
                self._lib.neutts_audio_free(audio)

    def create_voice(self, encoder, samples, rate, transcript, language, out):
        """Make a voice file from mono float32 bytes. Returns advice about the recording."""
        found = C.c_uint32()
        with self._turn:
            self._open()
            self._check(
                self._lib.neutts_voice_create_ex(
                    self._model, os.fsencode(encoder), samples, len(samples) // 4, rate,
                    transcript.encode(), language.encode(), os.fsencode(out), C.byref(found),
                )
            )
        return [text for bit, text in ADVICE if found.value & bit]


def stock_voices():
    """name -> {language, transcript} for the voices that ship with the library."""
    return json.loads((LIB / "voices" / "voices.json").read_text(encoding="utf-8"))
