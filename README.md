# Utter

Write a line and hear it spoken, on your own computer. The voice sets the type: long words stretch, loud letters thicken,
high ones rise.

![Amelia speaking: the words said so far are set wide, thick and raised as they were heard, the rest still wait in light letters](docs/screenshots/speaking.png)

It runs [NeuTTS Mini 1](https://huggingface.co/neuphonic/neutts-mini-1) in its official 8-bit version on the CPU. There is
nothing to install besides Python: the server uses the standard library and the page is plain HTML, CSS and JavaScript.
The page loads nothing from the internet.

| A conversation, one band for each voice | 22 voices, each name set as that voice says it |
| --- | --- |
| ![Oscar asks in English and Lena answers in German](docs/screenshots/dialogue.png) | ![The voice list as full-width colour bands](docs/screenshots/voices.png) |

<p align="center">
  <img src="docs/screenshots/phone-speaking.png" width="260" alt="Chloé speaking French in a window as narrow as a phone">
  <img src="docs/screenshots/phone-help.png" width="260" alt="The Help panel, which explains the type">
</p>

## Start

Needs 64-bit Linux, Python 3.11 or newer, and the `hf` tool signed in to an account that has accepted the terms on the
model's page.

```bash
./setup
python3 server.py
```

`./setup` fetches 88 MB into `runtime/` and checks every file. The server opens the page at http://127.0.0.1:4860
(`--port`, `--no-browser`) and answers only this computer.

## Use

| Do | How |
| --- | --- |
| Speak, pause | the button, or Space outside the text; Ctrl+Enter from the text |
| Play from a word | press the word, or drag the stroke |
| Edit | Edit text, or double-click a word |
| Another delivery | New take; the arrows go back to earlier ones |
| Another voice | press the voice's name |
| A conversation | Add a voice, one band for each; Undo brings a removed one back until you write again |
| Keep it | Save: sound (WAV), captions (SRT) or a picture (PNG) |

Help explains the type and lists the keys. Texts can be long: they are spoken a sentence or two at a time, and an edit re-speaks only what changed.

## More languages and your own voice

English, French, German, Spanish, Portuguese, Italian and Korean work at once. The page offers the rest where you need it:

| Part | Size | Or |
| --- | --- | --- |
| Chinese | 14 MB | `./setup chinese` |
| Japanese | 107 MB | `./setup japanese` |
| Learning a voice from a few seconds of reading | 49 MB | `./setup cloning` |

Only use a voice you have permission for. Learned voices are stored in `runtime/voices/`.

The model does not speak Arabic, and one request to it is at most 30 seconds, which is why long texts are split.

## Licences

The code is under the [MIT License](LICENSE). The model and its engine are not in this repository. They come under the
[NeuTTS Open License](https://huggingface.co/neuphonic/neutts-mini-1), which limits commercial use of the model and its speech by large companies;
`./setup` puts the full text in `runtime/models/LICENSE`. The font is Google Sans Flex, under the
[SIL Open Font License](web/font/OFL.txt).
