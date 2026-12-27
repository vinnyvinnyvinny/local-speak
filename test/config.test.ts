import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultThreads, loadConfig } from '../src/config.js';

const NAMES = ['PORT', 'HOST', 'ALLOWED_HOSTS', 'SPEAK_MODEL', 'SPEAK_VOICE', 'SPEAK_MODEL_TTL', 'SPEAK_MAX_CHARS', 'SPEAK_CACHE_DIR', 'SPEAK_THREADS', 'SPEAK_SUPERTONIC_STEPS', 'SPEAK_CLONING', 'SPEAK_VOICES_DIR', 'SPEAK_ZONOS_PROGRAM', 'SPEAK_ZONOS_GPU', 'SPEAK_AUTO_DOWNLOAD'];
let dir: string;

beforeEach(() => {
  for (const name of NAMES) vi.stubEnv(name, undefined);
  dir = mkdtempSync(join(tmpdir(), 'speak-config-'));
  vi.spyOn(process, 'cwd').mockReturnValue(dir);
  writeFileSync(join(dir, '.speakrc.json'), JSON.stringify({ port: 1111, modelTtl: 5 }));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true });
});

describe('loadConfig', () => {
  it('takes the environment first, then the config file, then defaults', async () => {
    vi.stubEnv('PORT', '2222');
    vi.stubEnv('SPEAK_VOICE', 'Easton');
    vi.stubEnv('SPEAK_THREADS', '12');
    vi.stubEnv('ALLOWED_HOSTS', ' a.lan, b.lan,');
    expect(await loadConfig()).toMatchObject({
      port: 2222, modelTtl: 5, host: '127.0.0.1', model: 'phonon-31m', voice: 'easton', threads: 12, supertonicSteps: 5, cloning: false, autoDownload: false, maxChars: 10_000, allowedHosts: ['a.lan', 'b.lan'], apiKey: null,
    });
  });

  it('treats empty variables, which Docker Compose passes for unset ones, as not set', async () => {
    for (const name of NAMES) vi.stubEnv(name, '');
    expect(await loadConfig()).toMatchObject({ port: 1111, modelTtl: 5, voice: null });
  });

  it.each([['PORT', '99999'], ['SPEAK_MODEL_TTL', '5m'], ['SPEAK_MODEL_TTL', '-2'], ['SPEAK_MAX_CHARS', '0'], ['SPEAK_THREADS', '0'], ['SPEAK_CLONING', 'yes'], ['SPEAK_AUTO_DOWNLOAD', 'yes'], ['SPEAK_SUPERTONIC_STEPS', '2.5'], ['SPEAK_MODEL', 'huge'], ['SPEAK_VOICE', 'nobody']])(
    'refuses %s=%s, naming it', async (name, value) => {
      vi.stubEnv(name, value);
      await expect(loadConfig()).rejects.toThrow(new RegExp(`${name}.*"${value}"`));
    });
});

it('accepts an added voice as the default for a model that copies voices', async () => {
  vi.stubEnv('SPEAK_MODEL', 'pocket-tts-en');
  vi.stubEnv('SPEAK_VOICE', 'Anna');
  expect(await loadConfig()).toMatchObject({ model: 'pocket-tts-en', voice: 'anna' });
});

describe('defaultThreads', () => {
  it.each([[1, 1], [2, 2], [3, 2], [4, 2], [6, 3], [8, 4], [32, 4]])('with %i available, uses %i', (available, expected) => {
    expect(defaultThreads(available)).toBe(expected);
  });
});
