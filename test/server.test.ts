import { mkdirSync, mkdtempSync, rmSync, truncateSync, writeFileSync } from 'fs';
import type { AddressInfo } from 'net';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Config } from '../src/config.js';
import { downloadModel } from '../src/download.js';
import { DEFAULT_MODEL as MODEL, KNOWN_MODELS, allFiles, isModelDownloaded, modelByName, modelDir } from '../src/models.js';
import { canEncode, encode } from '../src/formats.js';
import { buildServer } from '../src/server.js';
import { toPcm16, toWav } from '../src/wav.js';
import type { SpeakRequest, Speech, SpeechProcess } from '../src/speech-process.js';

vi.mock('../src/download.js', async original => ({
  ...(await original<typeof import('../src/download.js')>()),
  downloadModel: vi.fn(),
}));

vi.mock('../src/formats.js', async original => {
  const real = await original<typeof import('../src/formats.js')>();
  return { ...real, canEncode: vi.fn(async () => true), encode: vi.fn(real.encode) };
});

const SECRET = 'my-private-text';
const PULL = `/models/${MODEL.name}/pull`;
let config: Config;
let server: FastifyInstance;
let logged: string[];
let loaded: string | null;
const speak = vi.fn<(request: SpeakRequest) => Promise<Speech>>();

/** Files of the right size, with nothing in them. */
function installModel(model = MODEL): void {
  for (const file of allFiles(model)) {
    const path = join(modelDir(model, config.cacheDir), file.path);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, '');
    truncateSync(path, file.bytes);
  }
}
const say = (body: object | string) => server.inject({
  method: 'POST', url: '/speak', payload: typeof body === 'string' ? body : JSON.stringify(body), headers: { 'content-type': 'application/json' },
});

beforeEach(() => {
  logged = [];
  for (const method of ['log', 'warn', 'error'] as const) {
    vi.spyOn(console, method).mockImplementation((...args) => { logged.push(args.join(' ')); });
  }
  loaded = null;
  speak.mockReset().mockImplementation(async ({ model }) => {
    loaded = model;
    return { pcm: [Buffer.alloc(48_000)], sampleRate: 24_000, cutOff: false };
  });
  vi.mocked(downloadModel).mockReset().mockImplementation(async () => installModel());
  config = {
    port: 0, host: '127.0.0.1', model: MODEL.name, voice: null, modelTtl: 300, autoDownload: false, maxChars: 100, threads: 3, supertonicSteps: 7, zonosProgram: null, zonosGpu: false, cloning: true, allowedHosts: [], apiKey: null, readApiKey: null,
    cacheDir: mkdtempSync(join(tmpdir(), 'speak-server-')),
    voicesDir: mkdtempSync(join(tmpdir(), 'speak-server-voices-')),
  };
  const speech = { speak, loadedModel: () => loaded, unload: async () => { loaded = null; } };
  server = buildServer(config, speech as unknown as SpeechProcess);
});
afterEach(async () => {
  await server.close();
  rmSync(config.cacheDir, { recursive: true });
  rmSync(config.voicesDir, { recursive: true });
  vi.restoreAllMocks();
});

describe('POST /speak', () => {
  it('returns a WAV file, with the model, voice and duration in headers', async () => {
    installModel();
    const res = await say({ text: 'Hello' });
    expect(res.statusCode).toBe(200);
    expect(res.headers).toMatchObject({
      'content-type': 'audio/wav', 'x-speak-model': 'phonon-31m', 'x-speak-voice': 'edwin', 'x-speak-duration-ms': '1000',
    });
    expect(res.rawPayload.length).toBe(44 + 48_000);
    expect(speak.mock.calls[0][0]).toMatchObject({ text: 'Hello', voice: 'edwin', modelTtl: 300, options: { threads: 3, supertonicSteps: 7, zonosProgram: null, zonosGpu: false } });
  });

  it('says whether the ending may be missing', async () => {
    installModel();
    expect((await say({ text: 'Hello' })).headers['x-speak-cut-off']).toBe('false');
    speak.mockResolvedValueOnce({ pcm: [Buffer.alloc(48_000)], sampleRate: 24_000, cutOff: true });
    const res = await say({ text: 'Hello' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['x-speak-cut-off']).toBe('true');
  });

  it('uses the configured voice, unless the request names one', async () => {
    installModel();
    config.voice = 'hugh';
    expect((await say({ text: 'Hello' })).headers['x-speak-voice']).toBe('hugh');
    expect((await say({ text: 'Hello', voice: 'Easton', language: 'en', format: 'wav', stream: false })).headers['x-speak-voice']).toBe('easton');
  });

  it.each<[string, object | string, string]>([
    ['no text', {}, 'missing_text'],
    ['a list', '[]', 'missing_text'],
    ['text that is not a string', { text: 5 }, 'invalid_parameter'],
    ['nothing to say', { text: ' ... ' }, 'nothing_to_say'],
    ['too much text', { text: 'x'.repeat(101) }, 'text_too_long'],
    ['an unknown model', { text: 'a', model: 'b' }, 'unknown_model'],
    ['an unknown voice', { text: 'a', voice: 'b' }, 'unknown_voice'],
    ['a language the model does not speak', { text: 'a', language: 'fr' }, 'unsupported_language'],
    ['another format', { text: 'a', format: 'flac' }, 'unsupported_format'],
    ['streaming a WAV file', { text: 'a', stream: true }, 'unsupported_format'],
    ['an unclear stream setting', { text: 'a', format: 'pcm', stream: 'yes' }, 'invalid_parameter'],
    ['a body that is not JSON', '{', 'invalid_request'],
  ])('refuses %s', async (_name, body, code) => {
    const res = await say(body);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: expect.any(String), code });
  });

  it.each([['mp3', 'audio/mpeg'], ['opus', 'audio/ogg']])('returns %s as %s', async (format, type) => {
    installModel();
    vi.mocked(encode).mockResolvedValueOnce(Buffer.from('encoded'));
    const res = await say({ text: 'Hello', format });
    expect(res.headers).toMatchObject({ 'content-type': type, 'x-speak-duration-ms': '1000' });
    expect(res.body).toBe('encoded');
    expect(vi.mocked(encode).mock.lastCall![1]).toBe(format);
  });

  it('passes the language on, without any region', async () => {
    const supertonic = modelByName('supertonic-3')!;
    installModel(supertonic);
    config.voice = 'hugh'; // belongs to the default model only
    expect((await say({ text: 'Hallo', model: supertonic.name, language: 'de-AT' })).headers['x-speak-voice']).toBe('f1');
    expect(speak.mock.calls[0][0]).toMatchObject({ model: 'supertonic-3', language: 'de' });
    await say({ text: 'Hello', model: supertonic.name });
    expect(speak.mock.calls[1][0].language).toBe('en');
  });

  it('says ffmpeg is missing before doing any work', async () => {
    installModel();
    vi.mocked(canEncode).mockResolvedValueOnce(false);
    const res = await say({ text: 'Hello', format: 'mp3' });
    expect([res.statusCode, res.json().code]).toEqual([503, 'ffmpeg_missing']);
    expect(speak).not.toHaveBeenCalled();
  });

  it('says how to get a missing model', async () => {
    const res = await say({ text: 'Hello' });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toMatchObject({ code: 'model_not_downloaded', error: expect.stringContaining(PULL) });
  });

  it('speaks one request at a time, and counts those waiting', async () => {
    installModel();
    const finish: (() => void)[] = [];
    speak.mockImplementation(() => new Promise(resolve => {
      finish.push(() => resolve({ pcm: [], sampleRate: 24_000, cutOff: false }));
    }));
    const both = Promise.all([say({ text: 'One' }), say({ text: 'Two' })]);
    await vi.waitFor(async () => expect((await server.inject('/status')).json()).toEqual({ status: 'loading', queue_depth: 1 }));
    expect(speak).toHaveBeenCalledOnce();
    finish[0]();
    await vi.waitFor(() => expect(finish).toHaveLength(2));
    finish[1]();
    expect((await both).map(r => r.statusCode)).toEqual([200, 200]);
    expect((await server.inject('/status')).json()).toEqual({ status: 'idle', queue_depth: 0 });
  });

  it('stops the job when the client goes away', async () => {
    installModel();
    let signal: AbortSignal | undefined;
    speak.mockImplementationOnce(request => new Promise((_resolve, reject) => {
      signal = request.signal;
      signal!.addEventListener('abort', () => reject(signal!.reason));
    }));
    await server.listen({ port: 0, host: '127.0.0.1' });
    const client = new AbortController();
    const request = fetch(`http://127.0.0.1:${(server.server.address() as AddressInfo).port}/speak`, {
      method: 'POST', body: '{"text":"Hello"}', headers: { 'content-type': 'application/json' }, signal: client.signal,
    });
    await vi.waitFor(() => expect(signal).toBeDefined());
    client.abort();
    await expect(request).rejects.toThrow();
    await vi.waitFor(() => expect(signal!.aborted).toBe(true));
    expect((await say({ text: 'Next' })).statusCode).toBe(200);
  });
});

describe('streaming', () => {
  const body = JSON.stringify({ text: 'Hello', format: 'pcm', stream: true });
  const start = async () => {
    installModel();
    await server.listen({ port: 0, host: '127.0.0.1' });
    return fetch(`http://127.0.0.1:${(server.server.address() as AddressInfo).port}/speak`, {
      method: 'POST', body, headers: { 'content-type': 'application/json' },
    });
  };

  it('sends audio as it is made', async () => {
    let finish!: () => void;
    speak.mockImplementationOnce(async ({ onAudio }) => {
      onAudio!(Buffer.from('first'), 24_000);
      await new Promise<void>(resolve => { finish = resolve; });
      onAudio!(Buffer.from('second'), 24_000);
      return { pcm: [], sampleRate: 24_000, cutOff: false };
    });
    const res = await start();
    expect(res.headers.get('content-type')).toBe('audio/pcm;rate=24000;channels=1');
    expect(res.headers.get('x-speak-voice')).toBe('edwin');
    const reader = res.body!.getReader();
    expect(Buffer.from((await reader.read()).value!).toString()).toBe('first'); // while still speaking
    finish();
    expect(Buffer.from((await reader.read()).value!).toString()).toBe('second');
    expect((await reader.read()).done).toBe(true);
  });

  it('breaks off, rather than ending normally, after a failure partway', async () => {
    speak.mockImplementationOnce(async ({ onAudio }) => {
      onAudio!(Buffer.from('first'), 24_000);
      await new Promise(resolve => { setTimeout(resolve, 50); });
      throw new Error('engine broke');
    });
    const res = await start();
    expect(res.status).toBe(200);
    await expect(res.arrayBuffer()).rejects.toThrow();
    expect(logged).toContain('[speak] Speaking failed partway: engine broke');
    expect((await say({ text: 'Next' })).statusCode).toBe(200);
  });

  it('answers a failure before any audio like any other', async () => {
    speak.mockRejectedValueOnce(new Error('engine broke'));
    const res = await start();
    expect([res.status, (await res.json() as { code: string }).code]).toEqual([500, 'speech_failed']);
  });
});

describe('OpenAI-compatible addresses', () => {
  const ask = (body: object) => server.inject({ method: 'POST', url: '/v1/audio/speech', payload: body, headers: { authorization: 'Bearer anything' } });

  it('answers with audio', async () => {
    installModel();
    const res = await ask({ model: 'tts-1', input: 'Hello', voice: 'onyx', response_format: 'wav' });
    expect([res.statusCode, res.headers['content-type'], res.headers['x-speak-voice']]).toEqual([200, 'audio/wav', 'russell']);
  });

  it.each([
    [{ input: 'Hello' }, 503, 'server_error', 'model_not_downloaded'],
    [{ input: 'Hello', voice: 'nobody' }, 400, 'invalid_request_error', 'unknown_voice'],
    [{ input: 'Hello', response_format: 'flac' }, 400, 'invalid_request_error', 'unsupported_format'],
  ])('reports errors the way OpenAI does: %j', async (body, status, type, code) => {
    const res = await ask(body);
    expect(res.statusCode).toBe(status);
    expect(res.json()).toEqual({ error: { message: expect.any(String), type, param: null, code } });
  });

  it('lists the models', async () => {
    const { object, data } = (await server.inject('/v1/models')).json();
    expect([object, data.map((m: { id: string }) => m.id)]).toEqual(['list', KNOWN_MODELS.map(m => m.name)]);
    expect((await server.inject('/v1/other')).json().error.code).toBe('not_found');
  });

  it('refuses other web sites here too', async () => {
    const res = await server.inject({ method: 'POST', url: '/v1/audio/speech', payload: { input: 'Hello' }, headers: { origin: 'https://evil.example' } });
    expect([res.statusCode, res.json().error.code]).toEqual([403, 'forbidden']);
  });
});

it('serves a page whose script is valid', async () => {
  const res = await server.inject('/');
  expect(res.headers['content-type']).toContain('text/html');
  const scripts = [...res.body.matchAll(/<script>([^]*?)<\/script>/g)];
  expect(scripts).toHaveLength(3); // asking for the key, what it allows, then the page itself
  for (const [, script] of scripts) expect(() => new Function(script!)).not.toThrow();
});

describe('models', () => {
  const state = async () => (await server.inject('/models')).json().models[0];

  it('downloads in the background, reporting progress and failure', async () => {
    let fail!: (err: Error) => void;
    vi.mocked(downloadModel).mockImplementationOnce(() => new Promise((_resolve, reject) => { fail = reject; }));
    expect((await server.inject({ method: 'POST', url: PULL })).statusCode).toBe(202);
    expect(await state()).toMatchObject({ downloading: true, downloaded: false });
    const again = await server.inject({ method: 'POST', url: PULL });
    expect([again.statusCode, again.json().code]).toEqual([409, 'download_in_progress']);
    fail(new Error('fetch failed', { cause: new Error('no network') }));
    await vi.waitFor(async () => expect(await state()).toMatchObject({ downloading: false, download_error: 'fetch failed (no network)' }));
    await server.inject({ method: 'POST', url: PULL });
    await vi.waitFor(async () => expect(await state()).toMatchObject({ downloading: false, downloaded: true, download_error: null }));
  });

  it('deletes and unloads', async () => {
    installModel();
    await say({ text: 'Hello' });
    expect(await state()).toMatchObject({ loaded: true, size_mb: 65, voices: 42, licence: 'Apache-2.0', restrictions: null });
    expect((await server.inject('/models')).json().models[1]).toMatchObject({
      name: 'supertonic-3', licence: 'OpenRAIL-M', restrictions: expect.stringContaining('machine-generated'), downloaded: false,
    });
    expect((await server.inject({ method: 'POST', url: '/models/unload' })).json()).toEqual({ status: 'unloaded', model: MODEL.name });
    expect((await server.inject({ method: 'POST', url: '/models/unload' })).json()).toEqual({ status: 'not_loaded', model: null });
    const remove = () => server.inject({ method: 'DELETE', url: `/models/${MODEL.name}` });
    expect((await remove()).json()).toEqual({ status: 'deleted', model: MODEL.name });
    expect(isModelDownloaded(MODEL, config.cacheDir)).toBe(false);
    expect((await remove()).json().code).toBe('model_not_downloaded');
  });

  it('will not download a model with no program for this kind of computer', async () => {
    const zonos = modelByName('zonos3-mini')!;
    const programs = zonos.programs;
    zonos.programs = {};
    try {
      const pull = () => server.inject({ method: 'POST', url: '/models/zonos3-mini/pull' });
      expect([(await pull()).statusCode, (await pull()).json().code]).toEqual([501, 'not_available_here']);
      config.zonosProgram = '/my/program';
      expect((await pull()).statusCode).toBe(202);
    } finally {
      zonos.programs = programs;
    }
  });

  it('knows only its own models and addresses', async () => {
    expect((await server.inject({ method: 'POST', url: '/models/nope/pull' })).json().code).toBe('unknown_model');
    expect((await server.inject('/nope')).json().code).toBe('not_found');
  });
});

describe('added voices', () => {
  const pocket = modelByName('pocket-tts-en')!;
  const recording = toWav([toPcm16(Float32Array.from({ length: 6 * 24_000 }, (_, i) => Math.sin(i / 20) / 3))], 24_000);
  const add = async (fields: Record<string, string>, audio: Buffer | null = recording) => {
    const form = new FormData();
    for (const [name, value] of Object.entries(fields)) form.append(name, value);
    if (audio) form.append('recording', new Blob([audio]), 'me.wav');
    const encoded = new Response(form);
    return server.inject({
      method: 'POST', url: '/voices', payload: Buffer.from(await encoded.arrayBuffer()), headers: { 'content-type': encoded.headers.get('content-type')! },
    });
  };
  const added = async () => (await server.inject('/voices')).json().voices.filter((v: { added: boolean }) => v.added);

  it('can be added, spoken with, listed and deleted', async () => {
    installModel(pocket);
    const res = await add({ name: 'Anna', consent: 'mine' });
    expect([res.statusCode, res.json()]).toEqual([201, { id: 'anna', name: 'Anna', consent: 'mine', added_at: expect.any(String) }]);
    expect((await added()).map((v: { model: string }) => v.model)).toEqual(KNOWN_MODELS.filter(m => m.clones).map(m => m.name));

    expect((await say({ text: 'Hello', model: pocket.name, voice: 'Anna' })).headers['x-speak-voice']).toBe('anna');
    expect(speak.mock.calls[0][0].recording).toBe(join(config.voicesDir, 'anna', 'recording.wav'));
    expect((await say({ text: 'Hello', voice: 'anna' })).json().code).toBe('unknown_voice'); // another model
    const openAi = await server.inject({ method: 'POST', url: '/v1/audio/speech', payload: { input: 'Hello', model: pocket.name, voice: 'anna', response_format: 'wav' } });
    expect(speak.mock.calls[1][0].voice).toBe('anna');
    expect(openAi.statusCode).toBe(200);

    // What a backup keeps is enough to add the voice again.
    const kept = await server.inject('/voices/anna/recording');
    expect(kept.headers['content-type']).toBe('audio/wav');
    expect((await add({ name: 'Anna again', consent: 'mine' }, kept.rawPayload)).statusCode).toBe(201);
    expect((await server.inject({ method: 'DELETE', url: '/voices/anna-again' })).statusCode).toBe(200);
    for (const id of ['hugh', '..%2Fanna']) expect((await server.inject(`/voices/${id}/recording`)).json().code).toBe('unknown_voice');

    config.cloning = false; // people can still see and remove their voice
    expect((await server.inject('/voices')).json().stored.map((v: { id: string }) => v.id)).toEqual(['anna']);
    expect((await server.inject({ method: 'DELETE', url: '/voices/anna' })).json()).toEqual({ status: 'deleted', voice: 'anna' });
    expect((await server.inject('/voices')).json().stored).toEqual([]);
    expect(loaded).toBeNull(); // nor is it left in memory
    expect((await server.inject({ method: 'DELETE', url: '/voices/anna' })).json().code).toBe('unknown_voice');
    expect((await server.inject({ method: 'DELETE', url: '/voices/hugh' })).json().code).toBe('unknown_voice');
  });

  it.each<[string, Record<string, string>, Buffer | null, string]>([
    ['no consent', { name: 'Anna' }, recording, 'consent_required'],
    ['vague consent', { name: 'Anna', consent: 'true' }, recording, 'consent_required'],
    ['no name', { consent: 'mine' }, recording, 'invalid_name'],
    ['no recording', { name: 'Anna', consent: 'mine' }, null, 'missing_recording'],
  ])('refuses %s', async (_name, fields, audio, code) => {
    const res = await add(fields, audio);
    expect([res.statusCode, res.json().code]).toEqual([400, code]);
    expect(await added()).toEqual([]);
  });

  it('are off unless turned on', async () => {
    await add({ name: 'Anna', consent: 'mine' });
    config.cloning = false;
    installModel(pocket);
    for (const res of [await add({ name: 'Ben', consent: 'mine' }), await say({ text: 'Hello', model: pocket.name, voice: 'anna' })]) {
      expect([res.statusCode, res.json().code]).toEqual([403, 'cloning_disabled']);
    }
    expect(await added()).toEqual([]);
  });

  it('are not needed by a model that also has its own', async () => {
    config.cloning = false;
    const zonos = modelByName('zonos3-mini')!;
    installModel(zonos);
    expect((await say({ text: 'Hello', model: zonos.name })).headers['x-speak-voice']).toBe('savannah');
    expect((await say({ text: '你好', model: zonos.name, language: 'zh' })).headers['x-speak-voice']).toBe('meilin');
    expect((await say({ text: 'Hello', model: zonos.name, voice: 'anna' })).json().code).toBe('unknown_voice');
  });

  it('are needed by a model that has none of its own', async () => {
    const res = await say({ text: 'Hello', model: pocket.name });
    expect([res.statusCode, res.json().code]).toEqual([400, 'voice_required']);
  });

  it('are never named in the log', async () => {
    await add({ name: SECRET, consent: 'mine' });
    await add({ name: SECRET, consent: 'no' });
    await server.inject({ method: 'DELETE', url: `/voices/${SECRET}` });
    expect(logged.join('\n')).not.toContain(SECRET);
  });

  it('keep models in the same repo apart', () => {
    const folders = KNOWN_MODELS.map(m => modelDir(m, '/cache'));
    expect(new Set(folders).size).toBe(folders.length);
    expect(folders.some(a => folders.some(b => b.startsWith(`${a}/`)))).toBe(false);
  });
});

describe('GET /voices', () => {
  const voices = async (query = '') => (await server.inject(`/voices${query}`)).json().voices;

  it('describes every voice, marking the default', async () => {
    const all = await voices();
    expect(all).toHaveLength(79);
    expect(all.find((v: { id: string }) => v.id === 'hugh')).toEqual({
      id: 'hugh', name: 'Hugh', model: 'phonon-31m', languages: ['en'], locale: 'en-GB', gender: 'male', description: expect.any(String), default: false, default_for: [], added: false,
    });
    const defaults = async () => (await voices()).filter((v: { default: boolean }) => v.default).map((v: { id: string }) => v.id);
    expect(await defaults()).toEqual(['edwin', 'f1', 'savannah']);
    config.voice = 'hugh';
    expect(await defaults()).toEqual(['hugh', 'f1', 'savannah']);
  });

  it('can be limited to one model', async () => {
    expect(await voices('?model=phonon-31m')).toHaveLength(42);
    expect((await voices('?model=supertonic-3'))[0]).toMatchObject({ id: 'f1', gender: 'female', default: true });
    const res = await server.inject('/voices?model=nope');
    expect([res.statusCode, res.json().code]).toEqual([400, 'unknown_model']);
  });
});

it('refuses other web sites before the route runs', async () => {
  const res = await server.inject({ method: 'POST', url: PULL, headers: { origin: 'https://evil.example' } });
  expect([res.statusCode, res.json().code]).toEqual([403, 'forbidden']);
  expect(downloadModel).not.toHaveBeenCalled();
});

it('never logs the text, even when something fails', async () => {
  installModel();
  await say({ text: SECRET });
  expect(logged).toEqual([]);
  speak.mockRejectedValueOnce(new Error('engine broke'));
  expect((await say({ text: SECRET })).json().code).toBe('speech_failed');
  await say({ text: SECRET, voice: SECRET });
  await say(`{"text": ${SECRET}`);
  await server.inject(`/${SECRET}?q=${SECRET}`);
  expect(logged[0]).toBe('[speak] Speaking failed: engine broke');
  expect(logged).toHaveLength(5);
  expect(logged.join('\n')).not.toContain(SECRET);
});

describe('SPEAK_AUTO_DOWNLOAD', () => {
  const ready = async () => (await server.inject('/health')).json().model_ready;

  it('downloads the default model at startup, and /health says when it is there', async () => {
    let arrive!: () => void;
    vi.mocked(downloadModel).mockImplementation(() => new Promise(resolve => { arrive = () => { installModel(); resolve(); }; }));
    config.autoDownload = true;
    await server.listen({ port: 0, host: '127.0.0.1' });
    await vi.waitFor(() => expect(downloadModel).toHaveBeenCalledWith(MODEL, config.cacheDir));
    expect(await ready()).toBe(false);
    expect((await server.inject({ method: 'POST', url: PULL })).json().code).toBe('download_in_progress');
    arrive();
    await vi.waitFor(async () => expect(await ready()).toBe(true));
    expect(downloadModel).toHaveBeenCalledTimes(1);
  });

  it.each([[false, false], [true, true]])('downloads nothing when set to %s and the model is there: %s', async (autoDownload, installed) => {
    config.autoDownload = autoDownload;
    if (installed) installModel();
    await server.listen({ port: 0, host: '127.0.0.1' });
    expect(await ready()).toBe(installed);
    expect(downloadModel).not.toHaveBeenCalled();
  });
});

it('accepts a delete that says it is JSON', async () => {
  const send = (method: 'DELETE' | 'POST', url: string) => server.inject({ method, url, headers: { 'content-type': 'application/json' } });
  expect((await send('DELETE', '/models/none')).json()).toMatchObject({ code: 'unknown_model' });
  expect((await send('DELETE', '/voices/none')).json()).toMatchObject({ code: 'unknown_voice' });
  expect((await send('POST', '/models/unload')).statusCode).toBe(200);
  expect((await send('POST', '/speak')).json()).toMatchObject({ code: 'missing_text' });
});
