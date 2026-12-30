# Local Speech Service

An HTTP API that turns text into speech on your own machine, using open-source voice models. No cloud calls and no GPU needed. The network is used only to download a model.

It is part of [local-ai-kit](https://github.com/vinnyvinnyvinny/local-ai-kit), the local building blocks for AI apps. The kit can put it inside your Docker Compose app, or run it alongside transcription, search by meaning and links between things.

**Port:** 9879  
**Models:** [Phonon 31m](https://huggingface.co/onnx-community/phonon-31m-en-ONNX) (default; English, 42 voices) and [Supertonic 3](https://huggingface.co/supertone-oss-archive/supertonic-3) (31 languages, 10 voices), and [Pocket TTS](https://huggingface.co/KevinAHM/pocket-tts-onnx) (6 languages, in voices you copy), and [ZONOS3-Mini](https://huggingface.co/Zyphra/ZONOS3-Mini) (up to 43 languages, 27 voices and voices you copy; for faster computers)  
**Requires:** Docker

---

## Quick start

### 1. Start the service

In a new folder:

```bash
curl -fO https://raw.githubusercontent.com/vinnyvinnyvinny/local-speak/v1.10.0/docker-compose.yml
docker compose up -d
```

To change any [settings](#configuration), also download [.env.example](.env.example) and save it as `.env`.

### 2. Download the model (once, about 65 MB)

Click **Download** in the browser page at [http://localhost:9879](http://localhost:9879), or run:

```bash
docker compose exec local-speak speak pull phonon-31m
```

The model is kept in a Docker volume, so this is only needed once. No Hugging Face account is needed.

To skip this step, set `SPEAK_AUTO_DOWNLOAD=true` in `.env` before starting. The service then downloads the model by itself, and `model_ready` in `GET /health` becomes `true` once it has arrived.

### 3. Turn text into speech

Use the browser page to try voices, listen and save audio. Or run:

```bash
curl http://localhost:9879/speak \
  -H 'Content-Type: application/json' \
  -d '{"text": "Your report is ready.", "format": "mp3"}' \
  -o speech.mp3
```

---

## Models

| | Phonon 31m | Supertonic 3 | Pocket TTS | ZONOS3-Mini |
|---|---|---|---|---|
| Name | `phonon-31m` | `supertonic-3` | `pocket-tts-en` and others | `zonos3-mini` |
| Languages | English | 31 | 6, each its own download | 43, [some doubtful](#zonos3-mini) |
| Voices | 42, including 12 characters | 10 | Only [ones you copy](#copying-a-voice) | 27, and ones you copy |
| Download | 65 MB | 401 MB | 165 or 394 MB | 1.2 GB |
| Memory | 1 GB | 1 GB | 2 GB | 3 GB |
| Speed on a small laptop | 5× real time | 3× | 2×, or 0.8× if large | 0.7× |
| Licence | Apache 2.0 | OpenRAIL-M, which limits use | CC BY 4.0, with uses Kyutai forbid | Apache 2.0 |

`GET /models` lists each model's languages. The small laptop has a two-core Intel i3-10110U. Below 1× real time, speech can't play smoothly while it is being made.

Phonon is the default. For another language, download Supertonic and name it in the request:

```bash
docker compose exec local-speak speak pull supertonic-3
curl http://localhost:9879/speak \
  -H 'Content-Type: application/json' \
  -d '{"text": "Ihr Bericht ist fertig.", "model": "supertonic-3", "language": "de", "format": "mp3"}' \
  -o bericht.mp3
```

**Read [Supertonic's licence](https://huggingface.co/supertone-oss-archive/supertonic-3/blob/main/LICENSE) before using it.** Among other things, you must say that published speech is machine-generated, and must not impersonate people without their consent, harass or deceive people, or give medical advice. If you let others use Supertonic through this service, the same limits apply to them, and you must tell them so.

Supertonic's authors no longer maintain it. It misreads some long numbers, so the service writes out amounts, decimals and numbers from 1,000 in words first. It can't do that in Bulgarian, Estonian, Slovak or Slovenian: write those numbers as words yourself.

### ZONOS3-Mini

This is the choice for a faster computer. It made the closest copies of a voice in our tests. It comes with its own program, made by its authors, which `speak pull` downloads along with it. There is one for Linux on Intel, AMD and ARM, and one for Macs with Apple silicon and macOS 14 or newer. Intel and AMD processors need AVX2, which almost all have had since 2015. The first request after a while takes longer, about 20 seconds on the small laptop above, as the model has to load.

Its authors list 43 languages. We had each voice we thought might suit a language read one to three sentences, and a transcription model write down what it heard. That shows whether the words can be understood, not whether they sound natural:

| Result | Languages |
|---|---|
| Understood well | Arabic, Bulgarian, Czech, Dutch, Finnish, Greek, Hebrew, Hungarian, Indonesian, Japanese, Malay, Norwegian, Polish, Romanian, Russian, Slovak, Tagalog, Tamil, Turkish, Ukrainian, Vietnamese |
| Partly understood | Danish, Kannada, Marathi, Swedish, Thai, Urdu |
| Unknown, as the transcription model couldn't judge them | Bengali, Georgian, Gujarati, Malayalam, Punjabi |
| Not tested | Odia |

English and the nine languages with native voices (Chinese, French, German, Hindi, Italian, Korean, Portuguese, Spanish and Telugu) aren't in the table. Have someone who speaks the language listen before you rely on any of them, above all those in the last three rows.

The voice matters. Each carries its own accent into other languages: in Russian, the American voice couldn't be understood, but the Spanish one could. So if you name no voice, the service picks one for the language, going by these tests. `GET /voices` shows which.

To use a graphics card, build [Zyphra's program](https://github.com/Zyphra/ZONOS3-Mini/tree/main/servers/ggml) with support for yours, then set `SPEAK_ZONOS_PROGRAM` to its path and `SPEAK_ZONOS_GPU=true`. On a Mac, `SPEAK_ZONOS_GPU=true` is enough. We haven't been able to test either.

### Copying a voice

The `pocket-tts` models and `zonos3-mini` speak in a voice copied from a short recording. **Only copy a voice with its owner's consent.** The service asks you to confirm this for every voice.

1. Set `SPEAK_CLONING=true` in `.env` and run `docker compose up -d`. It is off by default because anyone who can reach the service can then add voices and speak with them, unless you [set an API key](#api-key).
2. Download a model, such as `pocket-tts-en`, in the browser page or with `speak pull`.
3. Add a voice in the browser page under **Your voices**, from a file or your microphone, or run:

   ```bash
   curl http://localhost:9879/voices -F name=Anna -F consent=mine -F recording=@anna.m4a
   ```

   `consent` is `mine` for your own voice, or `permission` if the speaker has explicitly agreed to have their voice copied and used here.
4. Speak with it:

   ```bash
   curl http://localhost:9879/speak \
     -H 'Content-Type: application/json' \
     -d '{"text": "Your report is ready.", "model": "pocket-tts-en", "voice": "anna", "format": "mp3"}' \
     -o anna.mp3
   ```

Use 10 to 15 seconds of clear speech (the rest is ignored) with little background noise, in the language you want it to speak. The result resembles the speaker, but isn't a perfect copy.

Browsers allow the microphone only at `http://localhost` or over HTTPS. If you open the page from another device by its IP address, choose a file instead.

These are the `pocket-tts` models:

| Language | Models | Download |
|---|---|---|
| English | `pocket-tts-en` | 165 MB |
| French | `pocket-tts-fr` (large) | 394 MB |
| German, Italian, Portuguese, Spanish | `pocket-tts-de`, `-it`, `-pt`, `-es` | 165 MB each |
| The same, more accurate | `pocket-tts-de-large`, `-it-large`, `-pt-large`, `-es-large` | 394 MB each |

On the small laptop above, the small models speak about twice as fast as real time, but the large ones are slower than real time, so they need a faster processor to play as they speak. Small Spanish sometimes gets a word wrong, so use the large one if you can.

Recordings stay on the computer running the service, in a folder only it can read. Deleting a voice, in the browser page or with `speak remove-voice`, deletes its recording and everything learned from it. You can do that even after turning `SPEAK_CLONING` off.

Pocket TTS is made by [Kyutai](https://huggingface.co/kyutai/pocket-tts) and licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), so credit them if you share the models or build on them. They forbid any illegal, harmful or deceptive use, including copying or impersonating a voice without the speaker's explicit and lawful consent, and presenting generated speech as a genuine recording. [Read their terms](https://huggingface.co/kyutai/pocket-tts) before using it.

---

## API overview

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/` | GET | Browser page |
| `/speak` | POST | Turn text into an audio file |
| `/v1/audio/speech` | POST | The same, for apps written for OpenAI. See [below](#apps-written-for-openai) |
| `/voices` | GET | Voices, with accent, gender and description |
| `/voices` | POST | Copy a voice from a recording |
| `/voices/:id` | DELETE | Delete an added voice and its recording |
| `/models` | GET | Models, with size, licence and download state |
| `/models/:name/pull` | POST | Download or repair a model |
| `/models/:name` | DELETE | Remove a downloaded model |
| `/models/unload` | POST | Free the model's memory now |
| `/health` | GET | Version, and the model in memory |
| `/status` | GET | What the service is doing, and how many requests are waiting |

Full API reference: [API.md](API.md)

### Key fields for `/speak`

| Field | Default | Notes |
|-------|---------|-------|
| `text` | required | Up to 10,000 characters |
| `voice` | `edwin` | An `id` from `GET /voices` |
| `model` | `phonon-31m` | A name from `GET /models` |
| `language` | `en` | A code such as `de` |
| `format` | `wav` | `wav`, `mp3`, `opus` or `pcm` |
| `stream` | `false` | Send audio as it is made. Only for `mp3` and `pcm` |

### Apps written for OpenAI

Apps that use OpenAI's speech API can use this service instead. In the app's settings, set:

| Setting | Value |
|---------|-------|
| Base URL | `http://localhost:9879/v1`, or the address in [Network access](#network-access) if the app runs in a container |
| API key | Anything, unless you [set one](#api-key) |
| Model | `tts-1` or `phonon-31m` for the default model, or `supertonic-3` |
| Voice | An OpenAI name such as `alloy`, or an `id` from `GET /voices` |

OpenAI's voice names work, but each is a stand-in and doesn't sound like the original. The speed can't be changed. [More details](API.md#post-v1audiospeech).

---

## Configuration

Copy `.env.example` to `.env` and edit as needed, then run `docker compose up -d` to apply:

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `9879` | Service port (the host port with Docker) |
| `BIND_ADDRESS` | `127.0.0.1` | Host address to listen on, with Docker. Another one needs an [API key](#api-key) |
| `HOST` | `127.0.0.1` | The same, without Docker |
| `ALLOWED_HOSTS` | — | Extra host names to accept, comma-separated |
| `API_KEY` | — | A key that every request must send, or `open` for none. See [API key](#api-key) |
| `READ_API_KEY` | — | A second key that can't change anything. See [Read-only key](#read-only-key) |
| `SPEAK_MODEL` | `phonon-31m` | Default model |
| `SPEAK_VOICE` | the model's own | Default voice: `edwin` for Phonon, `f1` for Supertonic |
| `SPEAK_AUTO_DOWNLOAD` | `false` | Download the default model at startup, if it isn't there yet |
| `SPEAK_MODEL_TTL` | `300` | Seconds to keep an idle model in memory. `0` unloads it after each request, `-1` never does |
| `SPEAK_MAX_CHARS` | `10000` | Longest text accepted |
| `SPEAK_THREADS` | half of those available, from 2 to 4 | Processor threads to speak with. See [Speed and quality](#speed-and-quality) |
| `SPEAK_SUPERTONIC_STEPS` | `5` | Supertonic's quality. More steps are slower, but can sound better |
| `SPEAK_CACHE_DIR` | `~/.local-speak/models` | Where models are kept; without Docker only |
| `SPEAK_ZONOS_PROGRAM` | — | Your own build of ZONOS3-Mini's program, to run instead of the downloaded one |
| `SPEAK_ZONOS_GPU` | `false` | Whether that program uses a graphics card |
| `SPEAK_CLONING` | `false` | Whether people can copy voices. See [Copying a voice](#copying-a-voice) |
| `SPEAK_VOICES_DIR` | `~/.local-speak/voices` | Where recordings of added voices are kept; without Docker only |
| `SPEAK_MEMORY_LIMIT` | `4g` | Memory limit, with Docker |

### Speed and quality

The defaults suit a small computer. On a faster one, try:

- **More threads:** set `SPEAK_THREADS` to the number of processor cores, not counting hyper-threads. Too many can be slower: on a processor with two cores, 4 threads were slower than 2.
- **Better Supertonic:** set `SPEAK_SUPERTONIC_STEPS=8`, which its authors use. On that same processor, it took about 40% longer than 5 steps.

---

## Running it

```bash
docker compose ps        # is it healthy?
docker compose logs -t   # errors, refused requests, and requests over 10 seconds
docker compose down      # stop; the models and voices are kept
```

The text you send and the names of added voices are never logged, and ONNX Runtime's usage reports to Microsoft are turned off. Stopping waits up to 25 seconds for active requests to finish.

## Updating

`docker-compose.yml` names an exact version, so nothing changes until you choose to update. The [changelog](CHANGELOG.md) says what is different.

To update, download `docker-compose.yml` from the new version's tag, as in step 1, and run `docker compose up -d`.

---

## Network access

By default only this machine can connect, no key is needed, and web pages on other sites are refused.

### API key

To let in only apps that know a key, make one:

```bash
openssl rand -hex 32
```

Put it in `.env` as `API_KEY=...` and run `docker compose up -d`. Then send it with every request:

```bash
curl http://localhost:9879/models -H "Authorization: Bearer YOUR_KEY"
```

Apps written for OpenAI send it this way already: put it in their API key setting. The browser page asks for it, and forgets it when you close the tab. To check that it is on, the same command without the header should answer `401`.

- `GET /health` and the page itself stay open, so that Docker and apps can see the service is running. Neither shows your data or the key.
- Whoever has this key can do anything the service can. For apps that only need to use it, there is a [read-only key](#read-only-key).
- **If other devices can connect, it needs a key.** With `BIND_ADDRESS=0.0.0.0` and no key at all, the service doesn't start. If you want to let anyone who can connect do everything, set `API_KEY=open`.
- **The key isn't encrypted on its way,** and nor is anything else. Beyond this computer, use a network you trust, or put a proxy with HTTPS in front.

The `speak` command reads the same setting.

### Read-only key

An app or person that only uses the service can have a key that can't change it. Make another key, and put it in `.env` as `READ_API_KEY=...`, beside `API_KEY`. Then give them this key instead.

- It can speak, and see which models and voices there are. It can't download, unload or delete a model, or add or delete a voice: those answer `403`, with the code `read_only_key`. The browser page works with it, and hides what it can't do.
- It must be different from `API_KEY`, or the service refuses to start.
- **With only this key, and no `API_KEY`, the service is read-only for everyone.** Every request then needs it, and nobody can make changes until you set `API_KEY`.

### From another container

| Docker setup | What to do | URL |
|---|---|---|
| Docker Desktop | Nothing | `http://host.docker.internal:9879` |
| Docker Engine on Linux | Download [docker-compose.linux.yml](docker-compose.linux.yml) next to `docker-compose.yml`, then uncomment `COMPOSE_FILE` in `.env` | `http://host.docker.internal:9879` |
| Any | Attach the calling container to the `local-speak` network | `http://local-speak:9879` |

On Docker Engine, the calling container also needs `--add-host host.docker.internal:host-gateway` (`extra_hosts` in Compose). If your bridge address isn't `172.17.0.1`, set `DOCKER_BRIDGE_IP` to the result of:

```bash
docker network inspect bridge -f '{{(index .IPAM.Config 0).Gateway}}'
```

A host firewall such as `ufw` may also need to allow containers to reach the port. The `local-speak` network avoids all of this.

### From another device

Set `BIND_ADDRESS=0.0.0.0` and [an API key](#api-key), and leave `COMPOSE_FILE` commented out, as that address already covers the bridge. Without a key, the service doesn't start, unless you set `API_KEY=open`. Anyone on your network can then use it and delete models. If `SPEAK_CLONING` is on, they can also add voices, and speak with, download and delete everyone's. To connect by name rather than IP address, add the name to `ALLOWED_HOSTS`.

---

## Without Docker

Needs Node.js 24 and pnpm 11. MP3, Opus and copying voices also need [ffmpeg](https://ffmpeg.org) to be installed.

```bash
pnpm install
pnpm build
pnpm speak start
```

`start` runs until you press Ctrl+C. In another terminal, in the same folder:

```bash
pnpm speak pull phonon-31m
pnpm speak voices
pnpm speak say "Your report is ready." -o report.mp3 --voice hugh
pnpm speak say -o notes.opus < notes.txt
```

The file's ending sets the format. `pnpm speak --help` lists every command.

---

## Development

Its errors, field names and settings follow [the rules that all of local-ai-kit's tools share](https://github.com/vinnyvinnyvinny/local-ai-kit/blob/main/CONVENTIONS.md).

```bash
pnpm install
pnpm dev    # run from source
pnpm test
```

Tests that need a real model are skipped unless it is in `~/.local-speak/models`, or the folder named by `SPEAK_CACHE_DIR`.

To run your changes in Docker beside an installed copy, on port 9881:

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build
```

To check an image, including whether its speech can be understood:

```bash
scripts/smoke-test.sh local-speak:dev
```

This downloads about 2.4 GB of models, and needs `jq`.

### Releasing

1. Set the new version in `package.json`, `docker-compose.yml` and the README's download link, and describe it in `CHANGELOG.md`. `scripts/check-version.sh` says if one is missing.
2. Once that is on `main` and its checks pass, push a matching tag such as `v1.0.1`.

GitHub then tests the image on Intel/AMD and ARM, and publishes it only if both pass.

ZONOS3-Mini's program is built separately, and only when it needs to change. Run the **ZONOS3-Mini program** workflow on GitHub, then copy the new release's name, checksums and sizes into `src/engines/zonos-programs.ts`.

---

## Licence

[MIT](LICENSE). Models are downloaded separately, under their own licences: Phonon 31m is Apache 2.0, Supertonic 3 is OpenRAIL-M, which limits how it may be used, Pocket TTS is CC BY 4.0, with uses that Kyutai forbid, and ZONOS3-Mini is Apache 2.0, with a program under the MIT licence. Work by others included here, and in the Docker image, is listed in [the notices](THIRD-PARTY-NOTICES.txt).
