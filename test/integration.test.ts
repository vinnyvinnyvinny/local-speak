import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'fs';
import { homedir, tmpdir } from 'os';
import { join } from 'path';
import { afterAll, describe, expect, it } from 'vitest';
import { DEFAULT_MODEL as MODEL, isModelDownloaded, modelByName } from '../src/models.js';
import { SpeechProcess } from '../src/speech-process.js';
import { durationMs, toWav } from '../src/wav.js';

const cacheDir = process.env['SPEAK_CACHE_DIR'] || join(homedir(), '.local-speak', 'models');

describe.skipIf(!isModelDownloaded(MODEL, cacheDir))('with the real model', () => {
  const speech = new SpeechProcess();
  afterAll(() => speech.unload());

  // Hugh used to fall silent after the first sentence, with the 8-bit version of the model.
  it.each(['edwin', 'hugh'])('speaks every sentence as %s', async voice => {
    const { pcm, sampleRate } = await speech.speak({
      text: 'Meeting notes.\n\nDr. Smith agreed to the plan. We start on Monday',
      model: MODEL.name, voice, recording: null, language: 'en', cacheDir, options: { threads: 2, supertonicSteps: 5, zonosProgram: null, zonosGpu: false }, modelTtl: -1,
    });
    const audio = Buffer.concat(pcm);
    const seconds = durationMs(audio.length, sampleRate) / 1000;
    expect(seconds).toBeGreaterThan(3);
    expect(seconds).toBeLessThan(8);

    let silence = 0;
    let longestSilence = 0;
    for (let i = 0; i < audio.length; i += 2) {
      silence = Math.abs(audio.readInt16LE(i)) < 300 ? silence + 1 : 0;
      longestSilence = Math.max(longestSilence, silence / sampleRate);
    }
    expect(longestSilence).toBeLessThan(2.5); // some voices pause for over a second
  }, 60_000);
});

const supertonic = modelByName('supertonic-3')!;
describe.skipIf(!isModelDownloaded(supertonic, cacheDir))('with the real Supertonic', () => {
  const speech = new SpeechProcess();
  afterAll(() => speech.unload());

  it.each([
    ['de', 'Die Besprechung ist am Donnerstag. Der Eintritt kostet 12,50 €.'],
    ['ja', '会議は木曜日です。署名した書類を持ってきてください。'],
  ])('speaks %s', async (language, text) => {
    const { pcm, sampleRate } = await speech.speak({
      text, model: supertonic.name, voice: 'f1', recording: null, language, cacheDir, options: { threads: 2, supertonicSteps: 5, zonosProgram: null, zonosGpu: false }, modelTtl: -1,
    });
    const seconds = durationMs(Buffer.concat(pcm).length, sampleRate) / 1000;
    expect(sampleRate).toBe(44_100);
    expect(seconds).toBeGreaterThan(3);
    expect(seconds).toBeLessThan(10);
  }, 60_000);
});

const pocket = modelByName('pocket-tts-en')!;
describe.skipIf(!isModelDownloaded(MODEL, cacheDir) || !isModelDownloaded(pocket, cacheDir))('with the real Pocket TTS', () => {
  const speech = new SpeechProcess();
  const folder = mkdtempSync(join(tmpdir(), 'speak-pocket-'));
  afterAll(async () => {
    await speech.unload();
    rmSync(folder, { recursive: true });
  });

  it('copies a voice, sends the sound in small pieces, and keeps what it learned', async () => {
    const common = { language: 'en', cacheDir, options: { threads: 2, supertonicSteps: 5, zonosProgram: null, zonosGpu: false }, modelTtl: -1 };
    const original = await speech.speak({
      ...common, model: MODEL.name, voice: 'hugh', recording: null,
      text: 'I took the early train into the city today, and the light over the river was wonderful.',
    });
    const recording = join(folder, 'recording.wav');
    writeFileSync(recording, toWav(original.pcm, original.sampleRate));

    const { pcm, sampleRate } = await speech.speak({
      ...common, model: pocket.name, voice: 'copy', recording, text: 'The meeting moved to Thursday. Please bring the signed forms, and tell the others.',
    });
    const seconds = durationMs(Buffer.concat(pcm).length, sampleRate) / 1000;
    expect(seconds).toBeGreaterThan(3);
    expect(seconds).toBeLessThan(9);
    expect(pcm.length).toBeGreaterThan(4);
    expect(readdirSync(folder)).toContain(`pocket-tts-en-${pocket.revision.slice(0, 8)}.learned`);
  }, 90_000);
});
