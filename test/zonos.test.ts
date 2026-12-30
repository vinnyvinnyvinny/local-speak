import { spawn } from 'child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { fileURLToPath } from 'url';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { SpeechEngine } from '../src/engines/types.js';
import { loadZonos, toNpy } from '../src/engines/zonos.js';
import { modelByName, voiceById } from '../src/models.js';

const model = modelByName('zonos3-mini')!;
const zonosProgram = fileURLToPath(new URL('./fake-zonos.mjs', import.meta.url));
const options = { threads: 6, supertonicSteps: 5, zonosProgram, zonosGpu: false };
let dir: string;
let engine: SpeechEngine | null;
const notes = () => readFileSync(join(dir, 'log'), 'utf-8').trim().split('\n').map(line => JSON.parse(line));
const isAlive = (pid: number) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};
const speak = async (text: string, voice: string, language = 'en') => {
  const samples: number[] = [];
  for await (const part of engine!.speak(text, voice, language)) samples.push(...part.samples);
  return samples;
};

beforeEach(() => {
  vi.stubEnv('NODE_EXTRA_CA_CERTS', ''); // a wrong path here makes Node print a warning, which could hide the program's own message
  chmodSync(zonosProgram, 0o755);
  dir = mkdtempSync(join(tmpdir(), 'speak-zonos-'));
  vi.stubEnv('FAKE_ZONOS_LOG', join(dir, 'log'));
  engine = null;
});
afterEach(async () => {
  await engine?.dispose();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true });
});

it('has a voice for every language', () => {
  const unvoiced = model.languages.filter(language => language !== 'en' && !voiceById(model, model.language_voices![language] ?? ''));
  expect(unvoiced).toEqual([]);
  expect(Object.keys(model.language_voices!).filter(language => !model.languages.includes(language))).toEqual([]);
});

it('speaks with one of the model\'s own voices', async () => {
  writeFileSync(join(dir, 'voice.npy'), 'a voice');
  engine = await loadZonos(model, '/models', options);
  expect(await speak('สวัสดี', join(dir, 'voice.npy'), 'zh')).toEqual([0.25, -0.5, 1]);
  const [start, request] = notes();
  expect(start).toMatchObject({ threads: '6', args: expect.arrayContaining(['/models/backbone-ptq.gguf', '--cpu', '127.0.0.1']) });
  expect(request.body).toMatchObject({ language: 'cmn', speaker_embedding_base64: Buffer.from('a voice').toString('base64') });
});

it('learns an added voice once', async () => {
  writeFileSync(join(dir, 'recording.wav'), 'a recording');
  engine = await loadZonos(model, '/models', { ...options, zonosGpu: true });
  await speak('Hello.', join(dir, 'recording.wav'));
  await speak('Hello.', join(dir, 'recording.wav'));
  expect(notes()[0].args).toContain('--gpu');
  expect(notes().map(n => n.url).filter(Boolean)).toEqual(['/v2/speakers', '/v2/speakers/one/embedding', '/v2/generate', '/v2/generate']);
  const learned = readFileSync(join(dir, `zonos3-mini-${model.revision.slice(0, 8)}.learned`));
  expect(learned).toEqual(toNpy([0.5, -1]));
  expect(notes().at(-1).body.speaker_embedding_base64).toBe(learned.toString('base64'));
});

it('writes NumPy files', () => {
  const file = toNpy([0.5, -1]);
  const header = 10 + file.readUInt16LE(8);
  expect(header % 64).toBe(0);
  expect(file.toString('latin1', 1, 6)).toBe('NUMPY');
  expect(file.toString('latin1', 10, header)).toMatch(/^\{'descr': '<f4', 'fortran_order': False, 'shape': \(2,\), \} *\n$/);
  expect([file.readFloatLE(header), file.readFloatLE(header + 4), file.length - header]).toEqual([0.5, -1, 8]);
});

it('passes on what went wrong', async () => {
  writeFileSync(join(dir, 'voice.npy'), '');
  engine = await loadZonos(model, '/models', options);
  await expect(speak('trouble', join(dir, 'voice.npy'))).rejects.toThrow('no such voice');
  vi.stubEnv('FAKE_ZONOS_FAILS', '1');
  await expect(loadZonos(model, '/models', options)).rejects.toThrow('could not start: model file is damaged');
});

it('ends the program with the engine', async () => {
  const loaded = await loadZonos(model, '/models', options);
  const { pid } = notes()[0];
  expect(isAlive(pid)).toBe(true);
  await loaded.dispose();
  await vi.waitFor(() => expect(isAlive(pid)).toBe(false));
});

it('does not leave the program running when its own process is killed', async () => {
  const script = `import('${new URL('../src/engines/zonos.ts', import.meta.url).href}').then(async ({ loadZonos }) => {
    await loadZonos(${JSON.stringify(model)}, '/models', ${JSON.stringify(options)}); console.log('ready'); setInterval(() => {}, 1000); })`;
  const owner = spawn(process.execPath, ['--import', 'tsx', '-e', script], { stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise(resolve => { owner.stdout.once('data', resolve); });
  const { pid } = notes()[0];
  owner.kill('SIGKILL');
  await vi.waitFor(() => expect(isAlive(pid)).toBe(false), 5000);
}, 20_000);
