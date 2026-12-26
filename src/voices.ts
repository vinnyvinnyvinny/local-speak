import { randomBytes } from 'crypto';
import { existsSync } from 'fs';
import { mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'fs/promises';
import { join } from 'path';
import { RequestError } from './errors.js';
import { KNOWN_MODELS, voiceById } from './models.js';
import { OPENAI_VOICES } from './openai.js';
import { RECORDING_RATE, checkRecording, readRecording } from './recording.js';
import { toWav } from './wav.js';

/** What the person adding a voice says about it. */
export const CONSENT = {
  mine: 'This is my own voice.',
  permission: 'The speaker has explicitly agreed to have their voice copied and used here.',
} as const;
export type Consent = keyof typeof CONSENT;

export interface AddedVoice {
  id: string;
  name: string;
  added_at: string;
  consent: Consent;
}

const DETAILS = 'voice.json';
export const RECORDING = 'recording.wav';
const MAX_NAME = 60;
const ID = /^[a-z0-9][a-z0-9-]*$/;

function idFor(name: string): string {
  const id = name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return id || `voice-${randomBytes(3).toString('hex')}`; // a name in another script
}

function isTaken(id: string): boolean {
  return KNOWN_MODELS.some(m => voiceById(m, id)) || Object.hasOwn(OPENAI_VOICES, id);
}

/** The voices people have added. Each has a folder that only this user can read. */
export class VoiceStore {
  constructor(private readonly dir: string) {}

  /** Null if there is no such voice. */
  async get(id: string): Promise<AddedVoice | null> {
    if (!ID.test(id)) return null;
    try {
      return JSON.parse(await readFile(join(this.dir, id, DETAILS), 'utf-8')) as AddedVoice;
    } catch {
      return null;
    }
  }

  async list(): Promise<AddedVoice[]> {
    const ids = await readdir(this.dir).catch(() => []);
    const voices = await Promise.all(ids.map(id => this.get(id)));
    return voices.filter(v => v !== null).sort((a, b) => a.name.localeCompare(b.name));
  }

  folder(voice: AddedVoice): string {
    return join(this.dir, voice.id);
  }

  async add(name: string, consent: Consent, recording: Buffer): Promise<AddedVoice> {
    const trimmed = name.trim();
    if (!trimmed || trimmed.length > MAX_NAME) {
      throw new RequestError(400, 'invalid_name', `Give the voice a name of up to ${MAX_NAME} characters`);
    }
    const voice: AddedVoice = { id: idFor(trimmed), name: trimmed, added_at: new Date().toISOString(), consent };
    const taken = () => new RequestError(409, 'voice_exists', `There is already a voice called ${voice.id}. Choose another name.`);
    if (isTaken(voice.id) || existsSync(this.folder(voice))) throw taken();

    await mkdir(this.dir, { recursive: true, mode: 0o700 });
    // Built under another name, so that a voice is never seen half finished.
    const draft = await mkdtemp(join(this.dir, '.draft-'));
    try {
      const upload = join(draft, 'upload');
      await writeFile(upload, recording, { mode: 0o600 });
      const pcm = await readRecording(upload);
      await rm(upload);
      checkRecording(pcm);
      await writeFile(join(draft, RECORDING), toWav([pcm], RECORDING_RATE), { mode: 0o600 });
      await writeFile(join(draft, DETAILS), JSON.stringify(voice, null, 2), { mode: 0o600 });
      await rename(draft, this.folder(voice)).catch((err: NodeJS.ErrnoException) => {
        throw err.code === 'ENOTEMPTY' || err.code === 'EEXIST' ? taken() : err; // added meanwhile
      });
    } catch (err) {
      await rm(draft, { recursive: true, force: true });
      throw err;
    }
    return voice;
  }

  /** Deletes the recording and everything learned from it. */
  async remove(voice: AddedVoice): Promise<void> {
    await rm(this.folder(voice), { recursive: true, force: true });
  }
}
