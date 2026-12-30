import { fileURLToPath } from 'url';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ChildProcess } from 'child_process';
import { SpeechProcess } from '../src/speech-process.js';

const FAKE_WORKER = fileURLToPath(new URL('./fake-worker.mjs', import.meta.url));
const job = { model: 'fake', voice: 'v', recording: null, language: 'en', cacheDir: '/none', options: { threads: 2, supertonicSteps: 5, zonosProgram: null, zonosGpu: false }, modelTtl: -1 };
const pidOf = (process: SpeechProcess) => (process as unknown as { child: ChildProcess | null }).child?.pid;

let speech: SpeechProcess;
beforeEach(() => { speech = new SpeechProcess(FAKE_WORKER); });
afterEach(async () => { await speech.unload(); });

it('collects the audio in order, and keeps the model for the next job', async () => {
  const onLoaded = vi.fn();
  const onAudio = vi.fn();
  const result = await speech.speak({ ...job, text: 'hello', onLoaded, onAudio });
  expect(onAudio.mock.calls).toEqual(result.pcm.map(pcm => [pcm, 1000]));
  expect(result.sampleRate).toBe(1000);
  expect(Buffer.concat(result.pcm)).toEqual(Buffer.from([0, 0, 1, 0]));
  expect(onLoaded).toHaveBeenCalledOnce();
  expect(speech.loadedModel()).toBe('fake');
  const pid = pidOf(speech);
  await speech.speak({ ...job, text: 'again' });
  expect(pidOf(speech)).toBe(pid);
});

it('says when a passage was cut off, for that job only', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  expect((await speech.speak({ ...job, text: 'cut off' })).cutOff).toBe(true);
  expect(warn).toHaveBeenCalledOnce();
  expect((await speech.speak({ ...job, text: 'hello' })).cutOff).toBe(false);
});

it.each([0, 1])('unloads the model after %i idle seconds, as asked', async modelTtl => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  await speech.speak({ ...job, text: 'hello', modelTtl });
  expect(speech.loadedModel()).toBe(modelTtl === 0 ? null : 'fake');
  await vi.waitFor(() => expect(speech.loadedModel()).toBeNull(), 2000);
});

it('reports a failure, and unloads after one too', async () => {
  await expect(speech.speak({ ...job, text: 'fail', modelTtl: 0 })).rejects.toThrow('engine broke');
  expect(pidOf(speech)).toBeUndefined();
});

it('turns off the usage reports ONNX Runtime sends', async () => {
  await expect(speech.speak({ ...job, text: 'telemetry' })).rejects.toThrow('off=1');
});

it('fails the job when the process is killed, and the next one still runs', async () => {
  await expect(speech.speak({ ...job, text: 'crash' })).rejects.toThrow(/SIGKILL.*run out of memory/);
  await expect(speech.speak({ ...job, text: 'hello' })).resolves.toBeDefined();
});

it('stops early when cancelled, and the next job is unaffected', async () => {
  const stop = new AbortController();
  const start = Date.now();
  const long = speech.speak({ ...job, text: 'long', signal: stop.signal, onLoaded: () => stop.abort(new Error('stopped')) });
  await expect(long).rejects.toThrow('stopped');
  expect(Date.now() - start).toBeLessThan(3000);
  expect((await speech.speak({ ...job, text: 'hello' })).pcm).toHaveLength(2);
});
