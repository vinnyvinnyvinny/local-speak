import { expect, it } from 'vitest';
import { durationMs, toPcm16, toWav } from '../src/wav.js';

it('makes a WAV file from samples, limiting any that are too loud', () => {
  const pcm = toPcm16(Float32Array.of(0, 1, -1, 2));
  const wav = toWav([pcm.subarray(0, 4), pcm.subarray(4)], 24_000);
  expect(wav.length).toBe(44 + 8);
  expect(wav.toString('latin1', 0, 4) + wav.toString('latin1', 8, 16)).toBe('RIFFWAVEfmt ');
  expect(wav.readUInt32LE(4)).toBe(wav.length - 8);
  expect(wav.readUInt32LE(24)).toBe(24_000);
  expect(wav.readUInt32LE(40)).toBe(8);
  expect([0, 1, 2, 3].map(i => wav.readInt16LE(44 + i * 2))).toEqual([0, 32767, -32767, 32767]);
  expect(durationMs(48_000, 24_000)).toBe(1000);
});
