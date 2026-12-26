import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { canEncode } from '../src/formats.js';
import { RECORDING, VoiceStore } from '../src/voices.js';
import { readWav, toPcm16, toWav } from '../src/wav.js';

const RATE = 16_000;
const recording = (seconds: number, loudness = 0.3) => toWav(
  [toPcm16(Float32Array.from({ length: seconds * RATE }, (_, i) => loudness * Math.sin((2 * Math.PI * 220 * i) / RATE)))], RATE);
const failure = (code: string) => expect.objectContaining({ code });

let dir: string;
let voices: VoiceStore;
beforeEach(() => {
  dir = join(mkdtempSync(join(tmpdir(), 'speak-voices-')), 'voices');
  voices = new VoiceStore(dir);
});
afterEach(() => rmSync(join(dir, '..'), { recursive: true }));

describe.skipIf(!await canEncode('mp3'))('adding a voice', () => {
  it('keeps the recording and what was said about consent, readable only by this user', async () => {
    const voice = await voices.add(' Zoë B. ', 'permission', recording(6));
    expect(voice).toEqual({ id: 'zoe-b', name: 'Zoë B.', added_at: expect.any(String), consent: 'permission' });
    expect(await voices.get('zoe-b')).toEqual(voice);
    expect(await voices.list()).toEqual([voice]);
    const file = join(voices.folder(voice), RECORDING);
    const { samples, sampleRate } = readWav(readFileSync(file));
    expect([sampleRate, Math.round(samples.length / sampleRate)]).toEqual([24_000, 6]);
    expect(statSync(file).mode & 0o077).toBe(0);
    expect(statSync(voices.folder(voice)).mode & 0o077).toBe(0);
    expect(readdirSync(voices.folder(voice)).sort()).toEqual([RECORDING, 'voice.json']);
  });

  it('uses only the first 15 seconds', async () => {
    const voice = await voices.add('Long', 'mine', recording(20));
    const { samples } = readWav(readFileSync(join(voices.folder(voice), RECORDING)));
    expect(samples.length).toBe(15 * 24_000);
  });

  it.each([
    ['too short', recording(3), 'recording_too_short'],
    ['silent', recording(6, 0.0005), 'recording_too_quiet'],
    ['not audio', Buffer.from('hello'), 'invalid_recording'],
    ['a playlist, which could open other files', Buffer.from('#EXTM3U\n#EXTINF:10,\nfile:///etc/hostname\n'), 'invalid_recording'],
  ])('refuses one that is %s, and leaves nothing behind', async (_name, audio, code) => {
    await expect(voices.add('Anna', 'mine', audio)).rejects.toEqual(failure(code));
    expect(readdirSync(dir)).toEqual([]);
  });

  it.each(['Hugh', 'F1', 'alloy', 'Anna'])('refuses the name %s when it is taken', async name => {
    await voices.add('Anna', 'mine', recording(6));
    await expect(voices.add(name, 'mine', recording(6))).rejects.toEqual(failure('voice_exists'));
  });

  it('gives names in other scripts an id', async () => {
    expect((await voices.add('花子', 'mine', recording(6))).id).toMatch(/^voice-[0-9a-f]{6}$/);
  });

  it('deletes everything', async () => {
    await voices.remove(await voices.add('Anna', 'mine', recording(6)));
    expect(readdirSync(dir)).toEqual([]);
  });
});

it('refuses names that are empty or too long', async () => {
  for (const name of ['  ', 'x'.repeat(61)]) await expect(voices.add(name, 'mine', Buffer.alloc(0))).rejects.toEqual(failure('invalid_name'));
});

it.each(['../secret', '.', '', 'a/b', '.draft-1', 'ANNA'])('never looks outside its folder for %j', async id => {
  expect(await voices.get(id)).toBeNull();
});
