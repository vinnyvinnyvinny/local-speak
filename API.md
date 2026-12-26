# Local Speech Service — API Reference

Base URL: `http://localhost:9879`  
From another Docker container: `http://host.docker.internal:9879`

Requests with an unrecognised `Host`, or from a web page on another site, get `403`. See "Network access" in the README.

---

## Workflow

Models must be downloaded before use. On first run:

1. `GET /models` — see what's available, its licence, and whether it's downloaded
2. `POST /models/phonon-31m/pull` — download the model (about 65 MB)
3. Poll `GET /models` until `downloading` is `false`, then check `download_error`
4. `POST /speak` — turn text into speech

---

## Errors

Every error is JSON, with a message for people in `error` and a fixed name for programs in `code`:

```json
{ "error": "Model phonon-31m is not downloaded. Run POST /models/phonon-31m/pull first.", "code": "model_not_downloaded" }
```

| Status | `code` | Meaning |
|--------|--------|---------|
| `400` | `missing_text` | No `text` field |
| `400` | `nothing_to_say` | The text has no letters or numbers |
| `400` | `text_too_long` | Over `SPEAK_MAX_CHARS` characters |
| `400` | `invalid_parameter` | A field has the wrong type |
| `400` | `unknown_model`, `unknown_voice` | Not a name or id from `GET /models` or `GET /voices` |
| `400` | `unsupported_language` | The model doesn't speak it. The message lists those it does |
| `400` | `unsupported_format` | Not a known format, or one that can't be streamed |
| `4xx` | `invalid_request` | The body is not JSON, is too large, or similar |
| `400` | `unsupported_speed` | From `/v1/audio/speech`: the speed can't be changed |
| `403` | `forbidden` | Refused `Host` or `Origin` |
| `404` | `unknown_model`, `model_not_downloaded` | From the `/models/:name` addresses, and `/v1/audio/speech` for an unknown model |
| `404` | `not_found` | No such address |
| `409` | `download_in_progress` | The model is still downloading |
| `500` | `speech_failed` | The model failed. If it keeps happening, pull it again |
| `500` | `internal_error` | Something else went wrong |
| `503` | `model_not_downloaded` | From `/speak`: pull the model first |
| `503` | `ffmpeg_missing` | MP3 and Opus need ffmpeg. The Docker image includes it |

---

## Endpoints

### POST /speak

Turns text into speech. The response body is the audio itself.

```json
{
  "text": "Your report is ready.",
  "model": "phonon-31m",
  "voice": "hugh",
  "language": "en",
  "format": "mp3",
  "stream": false
}
```

| Field | Type | Default | Notes |
|-------|------|---------|-------|
| `text` | string | required | Up to `SPEAK_MAX_CHARS` characters (10,000) |
| `model` | string | `SPEAK_MODEL` | A name from `GET /models` |
| `voice` | string | the model's default | An `id` from `GET /voices`. Capitals don't matter |
| `language` | string | `en` | A code from the model's `languages`. A region is ignored, so `de-AT` means `de` |
| `format` | string | `wav` | See below |
| `stream` | boolean | `false` | Only for `mp3` and `pcm` |

| Format | Content type | Details |
|--------|--------------|---------|
| `wav` | `audio/wav` | 16-bit |
| `mp3` | `audio/mpeg` | 64 kbit/s |
| `opus` | `audio/ogg` | 32 kbit/s, in an Ogg file |
| `pcm` | `audio/pcm;rate=24000;channels=1` | 16-bit samples alone, lowest byte first. The rate depends on the model |

All have one channel. Phonon makes 24 kHz audio, and Supertonic 44.1 kHz.

Response headers:

| Header | Meaning |
|--------|---------|
| `X-Speak-Model`, `X-Speak-Voice` | What was used |
| `X-Speak-Duration-Ms` | Length of the audio. Left out when streaming |

The same text sounds slightly different each time.

Requests are spoken one at a time, in order. If the client disconnects, its request is dropped. A long text can take minutes without `stream`, so allow for that in the client's timeout.

#### Streaming

With `"stream": true`, audio starts arriving once the first sentence or two are ready. To listen as it speaks:

```bash
curl -sN http://localhost:9879/speak \
  -H 'Content-Type: application/json' \
  -d '{"text": "This starts playing before it is finished.", "format": "mp3", "stream": true}' \
  | ffplay -nodisp -autoexit -loglevel error -
```

A problem before the first audio gets a normal error. After that, the status has already been sent, so the connection breaks off instead: treat an incomplete response as an error.

---

### POST /v1/audio/speech

Accepts the same request as OpenAI's speech API, for apps and libraries written for it. Set their base URL to `http://localhost:9879/v1`. They may insist on an API key: any will do, as it is ignored.

```python
from openai import OpenAI

client = OpenAI(base_url="http://localhost:9879/v1", api_key="unused")
with client.audio.speech.with_streaming_response.create(
    model="phonon-31m", voice="hugh", input="Your report is ready."
) as response:
    response.stream_to_file("report.mp3")
```

| Field | Notes |
|-------|-------|
| `input` | The text. Up to `SPEAK_MAX_CHARS` characters |
| `model` | A name from `GET /models`. Names starting with `tts-` or `gpt-` mean the default model |
| `voice` | An `id` from `GET /voices`, or one of OpenAI's names (see below). The model's default if left out |
| `response_format` | `mp3` (default), `opus`, `wav` or `pcm`. `aac` and `flac` are refused. `pcm` is always 24 kHz, as OpenAI's is |
| `speed` | Refused unless it is `1` |
| `stream_format` | Only `audio`. `sse` is refused |
| `instructions` | Ignored |
| `language` | Not part of OpenAI's API. Needed for `supertonic-3` to speak anything but English. In OpenAI's Python library, pass it in `extra_body` |

`mp3` and `pcm` are streamed as they are made.

OpenAI's voice names are stand-ins for voices here, and don't sound like the originals:

| Name | `phonon-31m` | `supertonic-3` | | Name | `phonon-31m` | `supertonic-3` |
|---|---|---|---|---|---|---|
| `alloy` | `harper` | `f1` | | `marin` | `maeve` | `f3` |
| `ash` | `preston` | `m1` | | `nova` | `zoey` | `f4` |
| `ballad` | `toby` | `m2` | | `onyx` | `russell` | `m1` |
| `cedar` | `edwin` | `m3` | | `sage` | `hadley` | `f5` |
| `coral` | `juniper` | `f2` | | `shimmer` | `delia` | `f1` |
| `echo` | `miles` | `m4` | | `verse` | `trevor` | `m2` |
| `fable` | `alfie` | `m5` | | | | |

Under `/v1`, errors have OpenAI's shape, with the same `code` values as above:

```json
{ "error": { "message": "Unknown model: other. Choose from: phonon-31m, supertonic-3", "type": "invalid_request_error", "param": null, "code": "unknown_model" } }
```

### GET /v1/models

Lists the models in OpenAI's format. `GET /models` says more, including whether each is downloaded.

---

### GET /voices

Lists voices. `?model=phonon-31m` limits it to one model.

```json
{
  "voices": [
    {
      "id": "edwin",
      "name": "Edwin",
      "languages": ["en"],
      "locale": "en-GB",
      "gender": "male",
      "description": "Efficient and firm, sincere in attention, with tidy articulation that holds up at phone bandwidth.",
      "model": "phonon-31m",
      "default": true
    }
  ]
}
```

`locale` is the accent, or `null` if it has no particular one. `gender` is `null` for character voices. `default` marks the voice each model uses when a request names none.

---

### GET /models

```json
{
  "default": "phonon-31m",
  "max_chars": 10000,
  "models": [
    {
      "name": "phonon-31m",
      "size_mb": 65,
      "languages": ["en"],
      "voices": 42,
      "licence": "Apache-2.0",
      "licence_url": "https://www.apache.org/licenses/LICENSE-2.0",
      "restrictions": null,
      "source": "https://huggingface.co/onnx-community/phonon-31m-en-ONNX",
      "downloaded": true,
      "downloading": false,
      "download_error": null,
      "loaded": false
    }
  ]
}
```

`restrictions` is a summary to show people before they download the model, or `null` if its licence doesn't limit how it is used. `loaded` says whether it is in memory.

---

### POST /models/:name/pull

Starts a download and returns `202` immediately:

```json
{ "status": "downloading", "model": "phonon-31m" }
```

Poll `GET /models` until `downloading` is `false`. The download worked if `downloaded` is `true` and `download_error` is `null`.

Every file is checked against a known checksum. Calling this again fetches only what is missing or damaged, so it also resumes a failed download and repairs a complete one. A file that fails, or receives no data for 60 seconds, is tried up to three times before the download is reported as failed.

---

### DELETE /models/:name

Deletes a downloaded model, or clears up after a partial download. Waits for the current request to finish.

```json
{ "status": "deleted", "model": "phonon-31m" }
```

---

### POST /models/unload

Frees the model's memory now, after the current request. The next request loads it again.

```json
{ "status": "unloaded", "model": "phonon-31m" }
```

`status` is `not_loaded`, and `model` is `null`, if there was nothing to unload.

---

### GET /health

```json
{ "status": "ok", "version": "1.1.0", "loaded_model": null }
```

`loaded_model` is `null` until the first request, and again after `SPEAK_MODEL_TTL` idle seconds.

---

### GET /status

```json
{ "status": "speaking", "queue_depth": 2 }
```

`status` is `idle`, `loading` or `speaking`. `queue_depth` counts the requests waiting behind the current one.
