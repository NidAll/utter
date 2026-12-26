# Inspiration

Looked at on 2026-12-26. Screens are from Mobbin (account needed); nothing was copied, only relationships.

## What speech tools do, and what this one leaves out

[ElevenLabs](https://mobbin.com/screens/1a3c780a-415a-4c15-9978-7207c497d8ee),
[Hume](https://mobbin.com/screens/4bde4c5f-d079-49d3-9019-7138b99be5fe),
[Mistral](https://mobbin.com/screens/b04619ea-4467-47a7-9067-200b5c26ffef),
[OpenAI Platform](https://mobbin.com/screens/9be463dc-c1fa-4053-a046-84830e184d05) and
[Krea](https://mobbin.com/screens/c5951fe9-7f13-46ab-a83b-8b95d79ce08e) share one layout: sidebar, text box, settings rail,
small player. The text is an input there. Here it is the whole page.
[Google AI Studio](https://mobbin.com/screens/b8198157-97b7-4ef6-a18a-c7bfe9d56fb6) stacks speakers in one script: borrowed as
bands.

## What was borrowed

| From | Relationship |
| --- | --- |
| Lyrics in [Spotify](https://mobbin.com/screens/45151021-58d3-42e8-9fc4-472608aef784), [YouTube Music](https://mobbin.com/screens/9f870e67-8546-49b6-8786-e479e6b87256), [Deezer](https://mobbin.com/screens/15045f56-2f8d-413d-913d-214f5885c792) | A flat colour ground, very large words, the current one stronger |
| [Instagram lyrics](https://mobbin.com/screens/337ff1ae-f176-43c6-9933-55f9f817d9d2) | Words of different sizes in one line |
| [Careem](https://mobbin.com/screens/7d9bd3be-1ec5-4509-b014-13878623a804), [Spotify genres](https://mobbin.com/screens/492d9e8d-415a-46fe-b026-4c250bd6b18a) | A list as full-width colour bands with big type |
| [Speechify](https://mobbin.com/screens/fed530bb-bb3e-47ac-86d9-8720c0ba45ed), [Character AI](https://mobbin.com/screens/cc148ee0-f628-49ad-8c4f-fbec2c26a152), [Meta AI](https://mobbin.com/screens/bd96b097-5c27-43e0-a3f6-a95159165424) | Give a sentence to read, so its words are known |

## Used

| What | Licence | Note |
| --- | --- | --- |
| [NeuTTS Mini 1](https://huggingface.co/neuphonic/neutts-mini-1) | see `runtime/models/LICENSE` | Gated: each person accepts the terms. Files are fetched, never committed |
| [neutts 2.0.1](https://pypi.org/project/neutts/2.0.1/) | see `runtime/lib/licenses/` | Only the C library, voices and text rules are taken from the package |
| [Google Sans Flex](https://github.com/googlefonts/googlesans-flex) | OFL 1.1, `web/font/OFL.txt` | The Latin file as Google Fonts serves it, 116 KB |

Speed and quality claims on the model page were not reproduced here; `docs/measurements.md` has our own numbers.
