# Changelog

## Unreleased

- `SPEAK_THREADS` sets how many processor threads to speak with. It was always 2. The default is now half of those available, from 2 to 4.
- `SPEAK_SUPERTONIC_STEPS` sets Supertonic's quality. It was always 5, which is still the default.

## 1.1.0

- Apps written for OpenAI's speech API can use this service by changing the address: `POST /v1/audio/speech` and `GET /v1/models`.
- `speak pull` says when it is only checking a model that is already downloaded.

## 1.0.0

First public release.

- Turns text into WAV, MP3, Opus or raw PCM audio, on the CPU.
- Two models to download: Phonon 31m, with 42 English voices, and Supertonic 3, with 31 languages.
- Streams MP3 and PCM, so long texts start playing within seconds.
- A browser page to download models, try voices, listen and save audio.
- A `speak` command.
