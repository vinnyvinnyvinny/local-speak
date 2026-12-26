import { homedir } from 'os';
import { join } from 'path';
import { afterAll, describe, expect, it } from 'vitest';
import { DEFAULT_MODEL as MODEL, isModelDownloaded, modelByName } from '../src/models.js';
import { SpeechProcess } from '../src/speech-process.js';
import { durationMs } from '../src/wav.js';

const cacheDir = process.env['SPEAK_CACHE_DIR'] || join(homedir(), '.local-speak', 'models');

describe.skipIf(!isModelDownloaded(MODEL, cacheDir))('with the real model', () => {
  const speech = new SpeechProcess();
  afterAll(() => speech.unload());

  // Hugh used to fall silent after the first sentence, with the 8-bit version of the model.
  it.each(['edwin', 'hugh'])('speaks every sentence as %s', async voice => {
    const { pcm, sampleRate } = await speech.speak({
      text: 'Meeting notes.\n\nDr. Smith agreed to the plan. We start on Monday',
      model: MODEL.name, voice, language: 'en', cacheDir, options: { threads: 2, supertonicSteps: 5 }, modelTtl: -1,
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
      text, model: supertonic.name, voice: 'f1', language, cacheDir, options: { threads: 2, supertonicSteps: 5 }, modelTtl: -1,
    });
    const seconds = durationMs(Buffer.concat(pcm).length, sampleRate) / 1000;
    expect(sampleRate).toBe(44_100);
    expect(seconds).toBeGreaterThan(3);
    expect(seconds).toBeLessThan(10);
  }, 60_000);
});
