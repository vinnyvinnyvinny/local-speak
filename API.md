# Local Speech Service — API Reference

Base URL: `http://localhost:9879`  
From another Docker container: `http://host.docker.internal:9879`

Requests with an unrecognised `Host`, or from a web page on another site, get `403`. See "Network access" in the README.

If the service has a key, send it with every request except `GET /` and `GET /health`, as `Authorization: Bearer YOUR_KEY`. Otherwise the answer is `401`. That is its `API_KEY`. Its `READ_API_KEY`, if it has one, works too, except for changing models and voices, which answers `403` with the code `read_only_key`.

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
| `400` | `voice_required` | The model only speaks in voices you add, and the request names none |
| `400` | `consent_required`, `invalid_name`, `missing_recording`, `invalid_recording`, `recording_too_short`, `recording_too_quiet` | From `POST /voices`. The message says what to change |
| `400` | `unknown_model`, `unknown_voice` | Not a name or id from `GET /models` or `GET /voices` |
| `400` | `unsupported_language` | The model doesn't speak it. The message lists those it does |
| `400` | `unsupported_format` | Not a known format, or one that can't be streamed |
| `4xx` | `invalid_request` | The body is not JSON, is too large, or similar |
| `400` | `unsupported_speed` | From `/v1/audio/speech`: the speed can't be changed |
| `401` | `invalid_api_key` | An `API_KEY` is set, and the request didn't send it |
| `403` | `cloning_disabled` | Copying voices is off. Set `SPEAK_CLONING=true` to turn it on |
| `403` | `forbidden` | Refused `Host` or `Origin` |
| `403` | `read_only_key` | The request would change something, and was sent with the `READ_API_KEY` |
| `404` | `unknown_model`, `model_not_downloaded` | From the `/models/:name` addresses, and `/v1/audio/speech` for an unknown model |
| `404` | `not_found` | No such address |
| `404` | `unknown_voice` | From the `/voices/:id` addresses |
| `409` | `voice_exists` | The name is taken |
| `409` | `download_in_progress` | The model is still downloading |
| `500` | `speech_failed` | The model failed. If it keeps happening, pull it again |
| `500` | `internal_error` | Something else went wrong |
| `501` | `not_available_here` | From `POST /models/:name/pull`: the model has no program for this kind of computer |
| `503` | `model_not_downloaded` | From `/speak`: pull the model first |
| `503` | `ffmpeg_missing` | MP3, Opus and reading a recording need ffmpeg. The Docker image includes it |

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

All have one channel. Phonon and Pocket TTS make 24 kHz audio, and Supertonic and ZONOS3-Mini 44.1 kHz.

Response headers:

| Header | Meaning |
|--------|---------|
| `X-Speak-Model`, `X-Speak-Voice` | What was used |
| `X-Speak-Duration-Ms` | Length of the audio. Left out when streaming |
| `X-Speak-Cut-Off` | `true` if the end of a sentence may be missing, so it is worth asking again. Otherwise `false`. Left out when streaming, where only the service's log says so |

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

Accepts the same request as OpenAI's speech API, for apps and libraries written for it. Set their base URL to `http://localhost:9879/v1`. They may insist on an API key: any will do, unless the service has an `API_KEY`.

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

`zonos3-mini` has stand-ins too: `savannah` for `alloy` and `nova`, `imogen` for `coral`, `marin` and `sage`, `wyatt` for `ash` and `verse`, `rupert` for `ballad` and `cedar`, `cillian` for `fable`, `jett` for `echo`, `thaddeus` for `onyx`, and `willow` for `shimmer`. The `pocket-tts` models have none, as they only speak in voices you add.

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
      "default": true,
      "default_for": ["en"],
      "added": false
    }
  ],
  "stored": [
    { "id": "anna", "name": "Anna", "added_at": "2026-12-26T12:00:00.000Z", "consent": "mine" }
  ]
}
```

`locale` is the accent, or `null` if it has no particular one. `gender` is `null` for character voices. `default` marks the voice each model uses when a request names none. ZONOS3-Mini's voices carry their accent into other languages, so it has a different default for most of them: `default_for` lists the languages each voice is used for.

`added` marks voices people have added. Each is listed once for every model that can speak in it, and only while `SPEAK_CLONING` is on. `stored` lists every added voice once, even when it is off, so that people can see what is kept and delete it.

---

### POST /voices

Copies a voice from a recording, for the `pocket-tts` models and `zonos3-mini`. Needs `SPEAK_CLONING=true`. Send it as multipart form data:

```bash
curl http://localhost:9879/voices -F name=Anna -F consent=mine -F recording=@anna.m4a
```

| Field | Notes |
|-------|-------|
| `name` | Up to 60 characters. The `id` is made from it |
| `consent` | `mine` (this is my own voice) or `permission` (the speaker has explicitly agreed to have their voice copied and used here). Kept with the voice |
| `recording` | An audio file of at least 5 seconds and up to 50 MB, in any common format. Only the first 15 seconds are used |

Response `201`:

```json
{ "id": "anna", "name": "Anna", "added_at": "2026-12-26T12:00:00.000Z", "consent": "mine" }
```

The first request with a new voice takes a few seconds longer, while the model listens to the recording.

---

### GET /voices/:id/recording

The recording of an added voice, as a WAV file, for backups. Needs the main key, as it is a recording of a person. To add the voice again, send it to [`POST /voices`](#post-voices) with the same `name` and `consent`, which `GET /voices` lists under `stored`.

---

### DELETE /voices/:id

Deletes an added voice, its recording, and everything learned from it. Works even when `SPEAK_CLONING` is off.

```json
{ "status": "deleted", "voice": "anna" }
```

---

### GET /models

```json
{
  "default": "phonon-31m",
  "max_chars": 10000,
  "cloning": false,
  "consent": { "mine": "This is my own voice.", "permission": "The speaker has explicitly agreed to have their voice copied and used here." },
  "models": [
    {
      "name": "phonon-31m",
      "size_mb": 65,
      "languages": ["en"],
      "voices": 42,
      "licence": "Apache-2.0",
      "licence_url": "https://www.apache.org/licenses/LICENSE-2.0",
      "credit": "Gradium, converted by the ONNX community",
      "restrictions": null,
      "terms_url": null,
      "clones": false,
      "needs": "About 1 GB of memory. Fast on almost any computer.",
      "available": true,
      "source": "https://huggingface.co/onnx-community/phonon-31m-en-ONNX",
      "downloaded": true,
      "downloading": false,
      "download_error": null,
      "loaded": false
    }
  ]
}
```

`restrictions` is a summary to show people before they download the model, or `null` if there are no limits on how it is used, and `terms_url` has them in full. `clones` says whether the model speaks in voices that people add. `needs` says what the model asks of the computer, and `available` whether it can run on this kind at all. `cloning` says whether copying voices is turned on, and `consent` lists what `POST /voices` accepts. `loaded` says whether it is in memory.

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

### GET /access

```json
{ "access": "read_only" }
```

`read_only` if the request was sent with the `READ_API_KEY`, and `read_write` if it can also make changes, including when the service has no key.

### GET /health

```json
{ "status": "ok", "version": "1.9.0", "loaded_model": null, "model_ready": true }
```

`loaded_model` is `null` until the first request, and again after `SPEAK_MODEL_TTL` idle seconds.

`model_ready` says whether the default model is downloaded, so an app can wait for it. With `SPEAK_AUTO_DOWNLOAD=true` that happens by itself. `status` is `ok` either way.

---

### GET /status

```json
{ "status": "speaking", "queue_depth": 2 }
```

`status` is `idle`, `loading` or `speaking`. `queue_depth` counts the requests waiting behind the current one.
