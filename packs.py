"""Official files Utter can fetch: the model and engine (./setup), and three parts that stay out until asked for.

Every file is pinned to a release and checked against a published SHA-256 before it is used.
"""

import hashlib
import io
import os
import re
import shutil
import subprocess
import time
import urllib.request
import zipfile

import engine

REPO = "neuphonic/neutts-mini-1"
REVISION = "0d00c58515ae2063ef41a9781a64005a0bab6ed0"  # the one neutts 2.0.1 was released with
WHEEL = (
    "https://files.pythonhosted.org/packages/1a/12/829998f8c98b59d02ef16d8d37abf54298c004bf969e349a823a224c41ff/"
    "neutts-2.0.1-py3-none-manylinux_2_27_x86_64.manylinux_2_28_x86_64.whl"
)
WHEEL_SHA256 = "fcd679b7a0c96fd3c76f417a00dfbf998758d9ea111354b85f90563f12f3c3d9"
CHINESE_SHA256 = "07db49a42334a808513a469bdc49d0b710fbabf855e69af0b8482a3f8c2aee30"

LANGUAGES = ("en", "fr", "de", "es", "pt", "it", "ko", "zh", "ja")
ENCODER = engine.MODELS / "neutts-voice-encoder-q8_0.gguf"
_CHINESE = engine.LIB / "neutts-data" / "zh_g2p.bin"
_JAPANESE = engine.MODELS / "japanese" / "sys.dic"

PACKS = {
    "chinese": {"name": "Chinese", "bytes": 14_364_384, "file": _CHINESE, "language": "zh"},
    "japanese": {"name": "Japanese", "bytes": 107_295_000, "file": _JAPANESE, "language": "ja"},
    "cloning": {"name": "Voice learning", "bytes": 49_207_712, "file": ENCODER, "language": None},
}


class PackError(Exception):
    """A download that did not work; the message says what to do."""


def installed(name):
    return PACKS[name]["file"].is_file()


def for_language(language):
    return next((k for k, p in PACKS.items() if p["language"] == language), None)


def state():
    return {k: {"installed": installed(k), "bytes": p["bytes"]} for k, p in PACKS.items()}


def install(name):
    """Fetch one part, yielding the bytes that have arrived."""
    if installed(name):
        return
    if name == "chinese":
        yield from _chinese()
    elif name == "japanese":
        yield from from_hugging_face("japanese/*")
    else:
        yield from from_hugging_face(ENCODER.name)


# ---------------------------------------------------------------- Hugging Face, through its own tool


def from_hugging_face(*patterns):
    """The model's page asks each person to accept its terms, so the download runs as them: the `hf`
    tool holds the sign-in and this program never sees it."""
    hf = shutil.which("hf")
    if not hf:
        raise PackError("The Hugging Face tool is missing. Install it with: uv tool install huggingface_hub")
    command = [hf, "download", REPO, "--revision", REVISION, "--local-dir", str(engine.MODELS)]
    for pattern in patterns:
        command += ["--include", pattern]
    before = _bytes_here()
    process = subprocess.Popen(command, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)
    while True:  # ends with the download, which has a time limit of its own
        try:
            _, said = process.communicate(timeout=0.3)
            break
        except subprocess.TimeoutExpired:
            yield max(0, _bytes_here() - before)
    if process.returncode:
        if re.search(r"401|403|gated|restricted|log in", said, re.I):
            raise PackError(f"Hugging Face said no. Accept the terms at huggingface.co/{REPO}, then run: hf auth login")
        raise PackError("The download stopped. Check the connection and try again.")
    _check(patterns)


def _bytes_here():
    total = 0
    for folder, _, names in os.walk(engine.MODELS):
        for name in names:
            try:
                total += os.stat(os.path.join(folder, name)).st_size
            except FileNotFoundError:  # renamed by the download between the two calls
                pass
    return total


def _check(patterns):
    """The files that arrived, against the list the publisher signs them with."""
    listed = {}
    for line in (engine.MODELS / "SHA256SUMS").read_text().splitlines():
        digest, _, path = line.partition(" ")
        listed[path.strip(" *").removeprefix("./")] = digest
    for pattern in patterns:
        for path in engine.MODELS.glob(pattern):
            name = path.relative_to(engine.MODELS).as_posix()
            if name not in ("SHA256SUMS", "LICENSE") and path.is_file() and listed.get(name) != _sha256(path):
                raise PackError(f"{name} arrived damaged. Delete it and try again.")


def _sha256(path):
    with open(path, "rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


# ---------------------------------------------------------------- the engine, from its Python package


class _Remote(io.RawIOBase):
    """A file on a web server, read in ranges: one entry of a zip without the rest of it."""

    def __init__(self, url):
        self._url, self._at = url, 0
        with urllib.request.urlopen(urllib.request.Request(url, method="HEAD"), timeout=30) as answer:
            self._length = int(answer.headers["Content-Length"])
        self.received = 0

    def seekable(self):
        return True

    def readable(self):
        return True

    def tell(self):
        return self._at

    def seek(self, offset, whence=0):
        self._at = (0, self._at, self._length)[whence] + offset
        return self._at

    def readinto(self, buffer):
        if self._at >= self._length or not len(buffer):
            return 0
        last = min(self._at + len(buffer), self._length) - 1
        asked = urllib.request.Request(self._url, headers={"Range": f"bytes={self._at}-{last}"})
        with urllib.request.urlopen(asked, timeout=60) as answer:
            data = answer.read()
        buffer[: len(data)] = data
        self._at += len(data)
        self.received += len(data)
        return len(data)


def _chinese():
    part = _CHINESE.with_suffix(".part")
    digest = hashlib.sha256()
    try:
        remote = io.BufferedReader(_Remote(WHEEL), 512 * 1024)
        with zipfile.ZipFile(remote) as wheel, wheel.open("neutts/neutts-data/zh_g2p.bin") as source:
            with open(part, "wb") as out:
                while block := source.read(1 << 20):
                    digest.update(block)
                    out.write(block)
                    yield out.tell()
    except (OSError, zipfile.BadZipFile) as error:
        raise PackError("The download stopped. Check the connection and try again.") from error
    if digest.hexdigest() != CHINESE_SHA256:
        raise PackError("The Chinese data arrived damaged. Try again.")
    part.rename(_CHINESE)


def engine_from_wheel():
    """The engine, its voices and its small text data: 13 of the package's 27 MB."""
    with urllib.request.urlopen(WHEEL, timeout=60) as answer:
        data = answer.read()
    if hashlib.sha256(data).hexdigest() != WHEEL_SHA256:
        raise PackError("The engine arrived damaged. Try again.")
    with zipfile.ZipFile(io.BytesIO(data)) as wheel:
        for entry in wheel.infolist():
            name = entry.filename
            if entry.is_dir() or name.endswith("zh_g2p.bin"):
                continue
            if name == "neutts/libneutts.so" or name.startswith(("neutts/voices/", "neutts/neutts-data/")):
                out = engine.LIB / name.removeprefix("neutts/")
            elif "/licenses/" in name:
                out = engine.LIB / "licenses" / name.partition("/licenses/")[2]
            else:
                continue
            out.parent.mkdir(parents=True, exist_ok=True)
            out.write_bytes(wheel.read(entry))
