# Local Speech Service

An HTTP API that turns text into speech on your own machine, using open-source voice models. No cloud calls and no GPU needed. The network is used only to download a model.

**Port:** 9879  
**Model:** [Phonon 31m](https://huggingface.co/onnx-community/phonon-31m-en-ONNX) (English, 42 voices)  
**Requires:** Node.js 24 and pnpm. MP3 and Opus also need [ffmpeg](https://ffmpeg.org) to be installed

This is an early version. Other languages, streaming, a browser page and a Docker image are still to come.

---

## Quick start

### 1. Start the service

```bash
pnpm install
pnpm build
pnpm start
```

### 2. Download the model (once, about 65 MB)

```bash
curl -X POST http://localhost:9879/models/phonon-31m/pull
```

Then check progress until `downloading` is `false`. If it failed, `download_error` says why:

```bash
curl http://localhost:9879/models
```

Running the same `pull` again resumes a failed download. It also checks a finished one, and replaces any damaged files.

### 3. Turn text into speech

```bash
curl http://localhost:9879/speak \
  -H 'Content-Type: application/json' \
  -d '{"text": "Your report is ready."}' \
  -o speech.wav
```

For an MP3, add `"format": "mp3"`. The [command line](#command-line) can do all of this too.

---

## API

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/speak` | POST | Turn text into an audio file |
| `/voices` | GET | Voices, with accent, gender and description. `?model=` limits it to one model |
| `/health` | GET | Version, and the model in memory |
| `/status` | GET | `idle`, `loading` or `speaking`, and how many requests are waiting |
| `/models` | GET | Models, with size, licence and download state |
| `/models/:name/pull` | POST | Download or repair a model |
| `/models/:name` | DELETE | Remove a downloaded model |
| `/models/unload` | POST | Free the model's memory now |

### Fields for `/speak`

| Field | Default | Notes |
|-------|---------|-------|
| `text` | required | Up to `SPEAK_MAX_CHARS` characters |
| `model` | `SPEAK_MODEL` | A name from `GET /models` |
| `voice` | `SPEAK_VOICE` | An `id` from `GET /voices`, such as `edwin`, `easton` or `hugh` |
| `language` | `en` | Refused if the model doesn't speak it |
| `format` | `wav` | `wav` (16-bit), `mp3` (64 kbit/s) or `opus` (32 kbit/s, in an Ogg file). All have one channel |

The response body is the audio. `X-Speak-Model`, `X-Speak-Voice` and `X-Speak-Duration-Ms` describe it. The same text sounds slightly different each time.

Requests are spoken one at a time, in order. If the client disconnects, its request is dropped.

Errors are JSON, with a message in `error` and a fixed name in `code`:

```json
{ "error": "Model phonon-31m is not downloaded. Run POST /models/phonon-31m/pull first.", "code": "model_not_downloaded" }
```

---

## Command line

Run these from this folder. All but `start` need the service to be running, and use the same [settings](#configuration) to find it.

```bash
pnpm speak start
pnpm speak health
pnpm speak models
pnpm speak pull phonon-31m
pnpm speak voices
pnpm speak say "Your report is ready." -o report.mp3 --voice hugh
```

The file's ending sets the format. Without any text, `say` reads it from standard input:

```bash
pnpm speak say -o notes.opus < notes.txt
```

---

## Configuration

Set these as environment variables, or copy [.env.example](.env.example) to `.env` and start with `node --env-file=.env dist/index.js`.

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `9879` | Port to listen on |
| `HOST` | `127.0.0.1` | Address to listen on. `0.0.0.0` lets other devices in |
| `ALLOWED_HOSTS` | — | Extra host names to accept, comma-separated |
| `SPEAK_MODEL` | `phonon-31m` | Default model |
| `SPEAK_VOICE` | the model's own (`edwin`) | Default voice |
| `SPEAK_MODEL_TTL` | `300` | Seconds to keep an idle model in memory. `0` unloads it after each request, `-1` never does |
| `SPEAK_MAX_CHARS` | `10000` | Longest text accepted |
| `SPEAK_CACHE_DIR` | `~/.local-speak/models` | Where models are kept |

There is no login. By default only this machine can connect, and web pages on other sites are refused.

The text you send is never logged.

---

## Development

```bash
pnpm dev    # run from source
pnpm test
```

Tests that need the real model are skipped unless it is in `~/.local-speak/models`, or the folder named by `SPEAK_CACHE_DIR`.

---

## Licence

[MIT](LICENSE). Models are downloaded separately, under their own licences: `GET /models` shows each one. Phonon 31m is Apache 2.0.
