# Changelog

## 1.10.1

- Phonon sometimes fell silent partway through a sentence or two and left out the rest. Such a passage is now tried again, up to twice.
- `POST /speak` says whether the end of a sentence may still be missing, in the new `X-Speak-Cut-Off` header, except when streaming. `speak say` warns about it too.

## 1.10.0

- `GET /voices/:id/recording` gives back the recording of a voice you added, for backups. It needs the main key.
- **If other devices can connect, the service now needs a key to start.** That is with `BIND_ADDRESS=0.0.0.0`, and the new `docker-compose.yml`. To let anyone who can connect do everything, as before, set `API_KEY=open`.
- Without a key, the log now says so if other devices may be able to connect.
- In [local-ai-kit](https://github.com/vinnyvinnyvinny/local-ai-kit), a main key that was left empty no longer turns off the shared one. Only `open` does.

## 1.9.0

- In [local-ai-kit](https://github.com/vinnyvinnyvinny/local-ai-kit), the keys that all the tools share now work here even if this tool has its own. Before, its own replaced them. Outside the kit, nothing changes.

## 1.8.0

- `READ_API_KEY` now works without `API_KEY`. Every request then needs it, and nobody can make changes. Before, the service refused to start.

## 1.7.0

- An optional read-only key. Set `READ_API_KEY` as well as `API_KEY`, and give it to apps and people who should use the service but not change its models or voices. The browser page works with it, and hides what it can't do. With Docker, download the new `docker-compose.yml`: older ones don't pass it on. `GET /access` says which kind of key was sent.

## 1.6.1

- Requests that say they are JSON but are empty, such as deletes from some HTTP helpers, are no longer refused for that.

## 1.6.0

- An optional API key. Set `API_KEY`, and every request except `GET /health` and the browser page must send it, in the header OpenAI's libraries use. The page asks for it. With Docker, download the new `docker-compose.yml`: older ones don't pass the key on, so the service would stay open.

## 1.5.0

- `SPEAK_AUTO_DOWNLOAD=true` downloads the default model at startup. If that fails, it is tried again, less and less often. With Docker, download the new `docker-compose.yml` to use it.
- `GET /health` says whether the default model is downloaded, in `model_ready`.

## 1.4.0

- You can record a voice to copy with your microphone, in the browser page, and listen to it before you add it. Browsers allow this only at `http://localhost` or over HTTPS.

## 1.3.1

- Added voices can be seen and deleted in the browser page after `SPEAK_CLONING` is turned off. Before, the page hid them, although their recordings were still stored. `speak voices` and `GET /voices` list them too, the latter in a new `stored` field.

## 1.3.0

- **ZONOS3-Mini**, a larger model for faster computers, with up to 43 languages, 27 voices, and voices you copy. It picks a voice to suit each language. Some languages work less well, or couldn't be tested: see the README. It runs in a program of its own, which is downloaded with it. `SPEAK_ZONOS_PROGRAM` and `SPEAK_ZONOS_GPU` let you use your own build and a graphics card.
- Each model now says what it needs from the computer, in the page and in `GET /models`.
- With Docker, the default memory limit is now 4 GB instead of 3 GB. Download the new `docker-compose.yml` when you update. It also clears up after the program ZONOS3-Mini runs in.

## 1.2.0

- **Voice copying.** Ten new `pocket-tts` models speak English, French, German, Italian, Portuguese and Spanish in a voice copied from a short recording. It is off until you set `SPEAK_CLONING=true`, and needs the owner's consent for every voice.
- With Docker, a new `voices` volume keeps the recordings, and the default memory limit is now 3 GB instead of 2 GB. Download the new `docker-compose.yml` when you update.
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
