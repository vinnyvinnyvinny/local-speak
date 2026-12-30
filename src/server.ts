import multipart from '@fastify/multipart';
import { Mutex } from 'async-mutex';
import Fastify, { type FastifyError, type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { existsSync, readFileSync } from 'fs';
import { readFile } from 'fs/promises';
import { join } from 'path';
import type { Readable } from 'stream';
import { refusalReason } from './access.js';
import { accessOf, checkAccess, READS, noKeyWarning } from './access-level.js';
import { downloadUntilReady } from './auto-download.js';
import { loadConfig, type Config } from './config.js';
import { deleteModel, downloadModel } from './download.js';
import { RequestError } from './errors.js';
import {
  FORMATS, FORMAT_NAMES, STREAMING_FORMATS, canEncode, encode, isFormat, startEncoder, type Encoder, type FormatName,
} from './formats.js';
import { KNOWN_MODELS, isModelDownloaded, modelByName, modelDir, runsHere, sizeMb, voiceById, type KnownModel, type Voice } from './models.js';
import { OPENAI_PCM_RATE, fromOpenAi, openAiModels, toOpenAiError } from './openai.js';
import { SpeechProcess, type SpeakRequest, type Speech } from './speech-process.js';
import { isSpeakable } from './text.js';
import { UI_HTML } from './ui.js';
import { CONSENT, RECORDING, VoiceStore, type AddedVoice, type Consent } from './voices.js';
import { durationMs } from './wav.js';

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf-8')) as { version: string };

const SLOW_REQUEST_MS = 10_000;
const MAX_RECORDING_BYTES = 50 * 1024 * 1024;
const SHUTDOWN_LIMIT_MS = 25_000;

/** The client went away, so there is no one to answer. */
class ClientGoneError extends Error {}

// Logs must never include the text being spoken, so failed and slow requests are described only by
// route, status and time.
function logRequest(request: FastifyRequest, reply: FastifyReply): void {
  if (reply.statusCode < 400 && reply.elapsedTime < SLOW_REQUEST_MS) return;
  const route = request.routeOptions.url ?? '(unknown path)';
  console.log(`[speak] ${request.method} ${route} ${reply.statusCode} in ${Math.round(reply.elapsedTime)}ms`);
}

function errorMessage(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  // Network errors often say only "terminated" or "fetch failed", with the reason in the cause.
  return err.cause instanceof Error ? `${err.message} (${err.cause.message})` : err.message;
}

/** The voice used when a request names none, if there is one. SPEAK_VOICE belongs to the default model. */
function defaultVoice(model: KnownModel, config: Config, language = model.languages[0]): string | null {
  return (model.name === config.model ? config.voice : null) ?? model.language_voices?.[language] ?? model.default_voice;
}

/** How GET /voices describes a voice. Added ones appear under every model that can speak in them. */
function describeVoice(voice: Voice | AddedVoice, model: KnownModel, config: Config) {
  const common = { id: voice.id, name: voice.name, model: model.name, default: voice.id === defaultVoice(model, config) };
  const defaultFor = model.languages.filter(language => voice.id === defaultVoice(model, config, language));
  if ('file' in voice) {
    const { file: _, ...details } = voice;
    return { ...details, ...common, default_for: defaultFor, added: false };
  }
  return {
    ...common, languages: model.languages, locale: null, gender: null, description: `Added on ${voice.added_at.slice(0, 10)}.`, default_for: defaultFor, added: true,
  };
}

function modelForRequest(name: string): KnownModel {
  const model = modelByName(name);
  if (!model) {
    throw new RequestError(400, 'unknown_model', `Unknown model: ${name}. Use GET /models to list available models.`);
  }
  return model;
}

const cloningIsOff = () => new RequestError(403, 'cloning_disabled',
  'Voice cloning is turned off. To turn it on, set SPEAK_CLONING=true and restart the service.');

async function parseSpeakRequest(body: unknown, config: Config, voices: VoiceStore) {
  const fields = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
  const optionalText = (name: string): string | undefined => {
    const value = fields[name];
    if (value === undefined || value === null) return undefined;
    if (typeof value !== 'string') throw new RequestError(400, 'invalid_parameter', `Field ${name} must be a string`);
    return value;
  };

  const text = optionalText('text');
  if (text === undefined) throw new RequestError(400, 'missing_text', 'Missing required field: text');
  if (text.length > config.maxChars) {
    throw new RequestError(400, 'text_too_long', `Text is too long: ${text.length} characters (max ${config.maxChars})`);
  }
  if (!isSpeakable(text)) throw new RequestError(400, 'nothing_to_say', 'The text must contain at least one letter or number');

  const model = modelForRequest(optionalText('model') ?? config.model);
  if (model.clones && !model.voices.length && !config.cloning) throw cloningIsOff();
  // A region, as in de-AT, makes no difference to any of the models.
  const language = (optionalText('language') ?? model.languages[0]).toLowerCase().split(/[-_]/)[0];
  if (!model.languages.includes(language)) {
    throw new RequestError(400, 'unsupported_language',
      `${model.name} does not speak this language: ${language}. Choose from: ${model.languages.join(', ')}`);
  }
  const voiceId = optionalText('voice') ?? defaultVoice(model, config, language);
  if (voiceId === null) {
    throw new RequestError(400, 'voice_required',
      `${model.name} has no voices of its own. Add one with POST /voices, then put its id in the voice field.`);
  }
  const added = model.clones && config.cloning ? await voices.get(voiceId.toLowerCase()) : null;
  const voice = added ?? voiceById(model, voiceId);
  if (!voice) {
    throw new RequestError(400, 'unknown_voice',
      `Unknown voice for ${model.name}: ${voiceId}. Use GET /voices to list available voices.`);
  }

  const format = optionalText('format') ?? 'wav';
  if (!isFormat(format)) {
    throw new RequestError(400, 'unsupported_format', `Unsupported format: ${format}. Choose from: ${FORMAT_NAMES.join(', ')}`);
  }
  const stream = fields['stream'] ?? false;
  if (typeof stream !== 'boolean') throw new RequestError(400, 'invalid_parameter', 'Field stream must be true or false');
  if (stream && !STREAMING_FORMATS.includes(format)) {
    throw new RequestError(400, 'unsupported_format', `${format} cannot be streamed. Set format to one of: ${STREAMING_FORMATS.join(', ')}`);
  }
  const recording = added && join(voices.folder(added), RECORDING);
  return { text, model, voice: voice.id, recording, language, format, stream };
}

export function buildServer(config: Config, speech = new SpeechProcess()): FastifyInstance {
  const server = Fastify({
    logger: false,
    // Room for the longest text with every character escaped, such as \u00e9.
    bodyLimit: Math.max(1024 * 1024, config.maxChars * 6 + 64 * 1024),
  });

  server.register(multipart, { limits: { fileSize: MAX_RECORDING_BYTES, files: 1, fields: 10 } });
  const voices = new VoiceStore(config.voicesDir);

  // One job at a time: a second one would only slow both down.
  const speaking = new Mutex();
  let waiting = 0;
  let status: 'idle' | 'loading' | 'speaking' = 'idle';

  // Downloads and deletions take turns, so that neither undoes the other's work halfway.
  const changingFiles = new Mutex();
  const downloading = new Set<string>();
  const downloadErrors = new Map<string, string>();

  /** The result settles once the download has finished or failed, and never rejects. */
  async function startDownload(model: KnownModel): Promise<void> {
    if (downloading.has(model.name)) return;
    downloading.add(model.name);
    downloadErrors.delete(model.name);
    console.log(`[speak] Downloading ${model.name}`);
    await changingFiles.runExclusive(() => downloadModel(model, config.cacheDir))
      .then(() => console.log(`[speak] Downloaded ${model.name}`))
      .catch((err: unknown) => {
        downloadErrors.set(model.name, errorMessage(err));
        console.error(`[speak] Download failed for ${model.name}: ${errorMessage(err)}`);
      })
      .finally(() => downloading.delete(model.name));
  }

  interface Job {
    text: string;
    model: KnownModel;
    voice: string;
    recording: string | null;
    language: string;
    signal: AbortSignal;
    onAudio?: SpeakRequest['onAudio'];
  }

  /** Waits for earlier jobs, then speaks. */
  async function speakInTurn({ text, model, voice, recording, language, signal, onAudio }: Job): Promise<Speech> {
    waiting++;
    const release = await speaking.acquire();
    waiting--;
    try {
      signal.throwIfAborted();
      if (!isModelDownloaded(model, config.cacheDir)) {
        throw new RequestError(503, 'model_not_downloaded',
          `Model ${model.name} is not downloaded. Run POST /models/${model.name}/pull first.`);
      }
      status = speech.loadedModel() === model.name ? 'speaking' : 'loading';
      return await speech.speak({
        text,
        model: model.name,
        voice,
        recording,
        language,
        cacheDir: config.cacheDir,
        options: {
          threads: config.threads, supertonicSteps: config.supertonicSteps, zonosProgram: config.zonosProgram, zonosGpu: config.zonosGpu,
        },
        modelTtl: config.modelTtl,
        signal,
        onLoaded: () => { status = 'speaking'; },
        onAudio,
      });
    } finally {
      status = 'idle';
      release();
    }
  }

  /**
   * Resolves when the first audio is ready, so that a failure before then can still be answered properly.
   * After that, all a failure can do is break off the output. The job carries on at its own pace, and
   * never waits for a slow listener.
   */
  function speakAsStream(job: Job, format: FormatName, pcmRate?: number): Promise<{ output: Readable; sampleRate: number }> {
    return new Promise((resolve, reject) => {
      let encoder: Encoder | undefined;
      speakInTurn({
        ...job,
        onAudio: (pcm, sampleRate) => {
          if (!encoder) {
            encoder = startEncoder(format, sampleRate, job.signal, pcmRate);
            resolve({ output: encoder.output, sampleRate: pcmRate ?? sampleRate });
          }
          encoder.write(pcm);
        },
      }).then(
        () => (encoder ? encoder.end() : reject(new Error('The model made no sound'))),
        (err: Error) => {
          if (!encoder) return reject(err);
          if (!(err instanceof ClientGoneError)) console.error(`[speak] Speaking failed partway: ${errorMessage(err)}`);
          encoder.fail(err);
        },
      );
    });
  }

  const defaultModel = modelForRequest(config.model);

  /** Whether it can run on this kind of computer. */
  const isAvailable = (model: KnownModel) => runsHere(model) || config.zonosProgram !== null;

  function requestedModel(request: FastifyRequest): KnownModel {
    const { name } = request.params as { name: string };
    const model = modelByName(name);
    if (!model) throw new RequestError(404, 'unknown_model', `Unknown model: ${name}`);
    if (downloading.has(model.name)) {
      throw new RequestError(409, 'download_in_progress', `${model.name} is still downloading`);
    }
    return model;
  }

  // Some HTTP helpers say that every request is JSON, even one with nothing in it, such as a delete.
  const parseJson = server.getDefaultJsonParser('error', 'error');
  server.addContentTypeParser('application/json', { parseAs: 'string' }, (request, body, done) => {
    if (body.length === 0) done(null, undefined);
    else void parseJson(request, body as string, done);
  });

  server.addHook('onRequest', async (request, reply) => {
    const reason = refusalReason(request.headers.host, request.headers.origin, config.allowedHosts);
    if (reason) throw new RequestError(403, 'forbidden', reason);
    try {
      checkAccess(config, request);
    } catch (err) {
      if (err instanceof RequestError && err.status === 401) reply.header('www-authenticate', 'Bearer');
      throw err;
    }
  });

  server.addHook('onResponse', async (request, reply) => logRequest(request, reply));

  function sendError(request: FastifyRequest, reply: FastifyReply, status: number, code: string, message: string) {
    return reply.status(status).send(request.url.startsWith('/v1/') ? toOpenAiError(status, code, message) : { error: message, code });
  }

  server.setErrorHandler((err: FastifyError | RequestError, request, reply) => {
    if (err instanceof RequestError) return sendError(request, reply, err.status, err.code, err.message);
    // Fastify's own refusals, such as for a body that is not JSON.
    if (err.statusCode && err.statusCode < 500) {
      return sendError(request, reply, err.statusCode, 'invalid_request', err.message);
    }
    console.error(`[speak] ${errorMessage(err)}`);
    return sendError(request, reply, 500, 'internal_error', errorMessage(err));
  });

  server.setNotFoundHandler((request, reply) => sendError(request, reply, 404, 'not_found', 'There is nothing at this address'));

  server.get('/', async (_request, reply) => reply.type('text/html; charset=utf-8').send(UI_HTML));

  server.get('/health', async () => ({
    status: 'ok',
    version,
    loaded_model: speech.loadedModel(),
    model_ready: isModelDownloaded(defaultModel, config.cacheDir),
  }));

  server.get('/access', READS, async request => ({ access: accessOf(config, request) }));

  server.get('/status', READS, async () => ({ status, queue_depth: waiting }));

  server.get('/models', READS, async () => ({
    default: config.model,
    max_chars: config.maxChars,
    cloning: config.cloning,
    consent: CONSENT,
    models: KNOWN_MODELS.map(m => ({
      name: m.name,
      size_mb: sizeMb(m),
      languages: m.languages,
      voices: m.voices.length,
      licence: m.licence,
      licence_url: m.licence_url,
      credit: m.credit,
      restrictions: m.restrictions,
      terms_url: m.terms_url,
      clones: m.clones,
      needs: m.needs,
      available: isAvailable(m),
      source: `https://huggingface.co/${m.repo}`,
      downloaded: isModelDownloaded(m, config.cacheDir),
      downloading: downloading.has(m.name),
      download_error: downloadErrors.get(m.name) ?? null,
      loaded: m.name === speech.loadedModel(),
    })),
  }));

  server.get('/voices', READS, async request => {
    // A parameter given twice arrives as a list; use the last, as if it replaced the others.
    const name = [(request.query as Record<string, string | string[]>)['model'] ?? []].flat().at(-1);
    const models = name ? [modelForRequest(name)] : KNOWN_MODELS;
    const stored = await voices.list();
    const usable = config.cloning ? stored : [];
    return {
      voices: models.flatMap(m => [...m.voices, ...(m.clones ? usable : [])].map(v => describeVoice(v, m, config))),
      // Even when cloning is off, so that people can see what is kept and delete it.
      stored,
    };
  });

  server.post('/voices', async (request, reply) => {
    if (!config.cloning) throw cloningIsOff();
    if (!request.isMultipart()) {
      throw new RequestError(400, 'invalid_request', 'Send the name, consent and recording as multipart form data');
    }
    const fields: Record<string, unknown> = {};
    let recording: Buffer | undefined;
    for await (const part of request.parts()) {
      if (part.type === 'file') recording = await part.toBuffer();
      else fields[part.fieldname] = part.value;
    }
    const { name, consent } = fields;
    if (typeof consent !== 'string' || !Object.hasOwn(CONSENT, consent)) {
      throw new RequestError(400, 'consent_required', 'Only copy a voice with its owner\'s consent. '
        + `Set consent to ${Object.entries(CONSENT).map(([value, meaning]) => `"${value}" (${meaning})`).join(' or ')}`);
    }
    if (typeof name !== 'string') throw new RequestError(400, 'invalid_name', 'Give the voice a name');
    if (!recording?.length) throw new RequestError(400, 'missing_recording', 'Send a recording of the voice');
    if (!await canEncode('mp3')) throw new RequestError(503, 'ffmpeg_missing', 'Reading a recording needs ffmpeg, which is not installed');
    return reply.status(201).send(await voices.add(name, consent as Consent, recording));
  });

  // For backups. A recording is of a person, so the read-only key can't get it.
  server.get('/voices/:id/recording', async (request, reply) => {
    const voice = await voices.get((request.params as { id: string }).id);
    if (!voice) throw new RequestError(404, 'unknown_voice', 'There is no added voice with this id');
    return reply.type('audio/wav').send(await readFile(join(voices.folder(voice), RECORDING)));
  });

  // Allowed even when cloning is off, so that people can always remove their voice.
  server.delete('/voices/:id', async request => speaking.runExclusive(async () => {
    const voice = await voices.get((request.params as { id: string }).id);
    if (!voice) throw new RequestError(404, 'unknown_voice', 'There is no added voice with this id');
    // The model may still have the voice in memory.
    if (modelByName(speech.loadedModel() ?? '')?.clones) await speech.unload();
    await voices.remove(voice);
    return { status: 'deleted', voice: voice.id };
  }));

  // Pulling a model that is already there checks it, and replaces any damaged files.
  server.post('/models/:name/pull', async (request, reply) => {
    const model = requestedModel(request);
    if (!isAvailable(model)) {
      throw new RequestError(501, 'not_available_here', `${model.name} has no program for this kind of computer. You can build one and set SPEAK_ZONOS_PROGRAM to its path.`);
    }
    void startDownload(model);
    return reply.status(202).send({ status: 'downloading', model: model.name });
  });

  // This and unloading wait for the current job rather than pulling the model out from under it.
  server.delete('/models/:name', async request => {
    requestedModel(request); // refuse straight away if it can't be deleted
    return speaking.runExclusive(async () => {
      const model = requestedModel(request); // a download may have started while waiting
      if (!existsSync(modelDir(model, config.cacheDir))) { // a partial download can be deleted too
        throw new RequestError(404, 'model_not_downloaded', `Model ${model.name} is not downloaded`);
      }
      await changingFiles.runExclusive(async () => {
        if (speech.loadedModel() === model.name) await speech.unload();
        await deleteModel(model, config.cacheDir);
      });
      downloadErrors.delete(model.name);
      return { status: 'deleted', model: model.name };
    });
  });

  server.post('/models/unload', async () => speaking.runExclusive(async () => {
    const model = speech.loadedModel();
    await speech.unload();
    return { status: model ? 'unloaded' : 'not_loaded', model };
  }));

  /** Raw audio is converted to `pcmRate`, if given. Otherwise it has the model's own rate. */
  async function answerWithSpeech(reply: FastifyReply, body: unknown, pcmRate?: number): Promise<FastifyReply> {
    const { text, model, voice, recording, language, format, stream } = await parseSpeakRequest(body, config, voices);
    // Checked first, as finding out after speaking would waste all that work.
    if (!await canEncode(format, format === 'pcm' && pcmRate !== undefined && pcmRate !== model.sample_rate)) {
      throw new RequestError(503, 'ffmpeg_missing', `Making ${format} files needs ffmpeg, which is not installed. Install it, or use wav.`);
    }

    const gone = new AbortController();
    reply.raw.once('close', () => {
      if (!reply.raw.writableFinished) gone.abort(new ClientGoneError('The client went away'));
    });

    const job = { text, model, voice, recording, language, signal: gone.signal };
    reply.header('X-Speak-Model', model.name).header('X-Speak-Voice', voice);
    try {
      if (stream) {
        const { output, sampleRate } = await speakAsStream(job, format, format === 'pcm' ? pcmRate : undefined);
        return await reply.type(FORMATS[format].contentType(sampleRate)).send(output);
      }
      const spoken = await speakInTurn(job);
      const audio = await encode(spoken, format, gone.signal);
      return await reply
        .type(FORMATS[format].contentType(spoken.sampleRate))
        .header('X-Speak-Duration-Ms', durationMs(spoken.pcm.reduce((sum, part) => sum + part.length, 0), spoken.sampleRate))
        .header('X-Speak-Cut-Off', String(spoken.cutOff))
        .send(audio);
    } catch (err) {
      if (err instanceof ClientGoneError) return reply.hijack();
      if (err instanceof RequestError) throw err;
      console.error(`[speak] Speaking failed: ${errorMessage(err)}`);
      throw new RequestError(500, 'speech_failed',
        `Speaking failed. If this keeps happening, download the model again with POST /models/${model.name}/pull. Details: ${errorMessage(err)}`);
    }
  }

  server.post('/speak', READS, (request, reply) => answerWithSpeech(reply, request.body));

  server.post('/v1/audio/speech', READS, (request, reply) =>
    answerWithSpeech(reply, fromOpenAi(request.body, config.model), OPENAI_PCM_RATE));

  server.get('/v1/models', READS, async () => openAiModels());

  const closing = new AbortController();
  server.addHook('onListen', async () => {
    if (!config.autoDownload) return;
    if (!isAvailable(defaultModel)) {
      console.error(`[speak] ${defaultModel.name} has no program for this kind of computer, so it was not downloaded`);
      return;
    }
    void downloadUntilReady(
      () => isModelDownloaded(defaultModel, config.cacheDir), () => startDownload(defaultModel), { signal: closing.signal },
    );
  });

  server.addHook('onClose', async () => {
    closing.abort();
    await speech.unload();
  });

  return server;
}

// Finishes requests already being handled, then exits. A second signal, or taking too long, exits
// straight away.
function stopOnSignal(server: FastifyInstance): void {
  let stopping = false;
  const stop = (signal: string) => {
    if (stopping) process.exit(1);
    stopping = true;
    console.log(`[speak] ${signal} received, finishing active requests`);
    setTimeout(() => {
      console.error('[speak] Requests still running, stopping anyway');
      process.exit(1);
    }, SHUTDOWN_LIMIT_MS);
    server.close().then(
      () => {
        console.log('[speak] Stopped');
        process.exit(0);
      },
      (err: unknown) => {
        console.error(`[speak] Stopping failed: ${errorMessage(err)}`);
        process.exit(1);
      },
    );
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

export async function startServer(): Promise<void> {
  const config = await loadConfig();
  const warning = noKeyWarning(process.env, config, config.host);
  const server = buildServer(config);
  stopOnSignal(server);
  await server.listen({ port: config.port, host: config.host });
  console.log(`[speak] Listening on ${config.host}:${config.port}, speaking with ${config.threads} processor thread${config.threads === 1 ? '' : 's'}`);
  if (warning) console.warn(`[speak] ${warning}`);
}
