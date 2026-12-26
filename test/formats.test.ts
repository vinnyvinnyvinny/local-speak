import { buffer } from 'stream/consumers';
import { finished } from 'stream/promises';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { toPcm16 } from '../src/wav.js';

afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });
const load = () => import('../src/formats.js');
const hasFfmpeg = await (await load()).canEncode('mp3');

// One second of a 440 Hz tone, in two pieces.
const tone = toPcm16(Float32Array.from({ length: 24_000 }, (_, i) => Math.sin((2 * Math.PI * 440 * i) / 24_000) / 2));
const speech = { pcm: [tone.subarray(0, 10_000), tone.subarray(10_000)], sampleRate: 24_000 };

describe.skipIf(!hasFfmpeg)('encode', () => {
  it('makes an MP3', async () => {
    const mp3 = await (await load()).encode(speech, 'mp3');
    expect(mp3.toString('latin1', 0, 3)).toBe('ID3');
    expect(mp3.length).toBeGreaterThan(7000); // 64 kbit/s is 8000 bytes a second
    expect(mp3.length).toBeLessThan(10_000);
  });

  it('sends MP3 out before the speech is finished', async () => {
    const { write, end, output } = (await load()).startEncoder('mp3', 24_000);
    write(tone);
    let received = 0;
    await new Promise<void>(resolve => {
      output.on('data', (chunk: Buffer) => { if ((received += chunk.length) > 6000) resolve(); }); // 0.75 of the 1 second
    });
    end();
    await finished(output);
  });

  it('changes the rate of raw audio', async () => {
    const { write, end, output } = (await load()).startEncoder('pcm', 48_000, undefined, 24_000);
    write(tone); // half a second at this rate
    end();
    expect(Math.abs((await buffer(output)).length - 24_000)).toBeLessThan(200);
  });

  it('makes an Opus file', async () => {
    const opus = await (await load()).encode(speech, 'opus');
    expect(opus.toString('latin1', 0, 4)).toBe('OggS');
    expect(opus.includes('OpusHead')).toBe(true);
    expect(opus.length).toBeLessThan(8000);
  });

  it('reports what went wrong', async () => {
    await expect((await load()).encode({ pcm: [], sampleRate: 0 }, 'mp3')).rejects.toThrow(/ffmpeg failed: .+/);
  });

  it('stops when cancelled', async () => {
    const reason = new Error('client left');
    await expect((await load()).encode(speech, 'mp3', AbortSignal.abort(reason))).rejects.toBe(reason);
  });
});

it('can still make WAV files without ffmpeg', async () => {
  vi.stubEnv('PATH', '/nowhere');
  vi.resetModules(); // forget that it was found
  const { canEncode, encode } = await load();
  expect(await canEncode('mp3')).toBe(false);
  expect(await canEncode('wav')).toBe(true);
  expect(await canEncode('pcm')).toBe(true);
  expect(await canEncode('pcm', true)).toBe(false);
  expect((await encode(speech, 'wav')).length).toBe(44 + 48_000);
});
