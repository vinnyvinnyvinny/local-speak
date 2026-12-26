import { statSync } from 'fs';
import { join } from 'path';
import { PHONON_FILES, PHONON_REVISION, PHONON_VOICES } from './engines/phonon-files.js';
import { POCKET_MODELS, POCKET_REVISION } from './engines/pocket-files.js';
import { ZONOS_FILES, ZONOS_LANGUAGES, ZONOS_LANGUAGE_VOICES, ZONOS_REVISION, ZONOS_VOICES } from './engines/zonos-files.js';
import { ZONOS_PROGRAMS } from './engines/zonos-programs.js';
import {
  SUPERTONIC_FILES, SUPERTONIC_LANGUAGES, SUPERTONIC_REVISION, SUPERTONIC_VOICES,
} from './engines/supertonic-files.js';

export interface ModelFile {
  path: string;
  bytes: number;
  sha256: string;
  /** Where to get it, if it isn't in the model's repo. */
  url?: string;
  /** Set for a program. */
  executable?: boolean;
}

export interface Voice {
  id: string;
  name: string;
  languages: string[];
  /** The accent, if it has a particular one. */
  locale: string | null;
  /** Null for a character voice. */
  gender: string | null;
  description: string;
  file: ModelFile;
}

export interface KnownModel {
  name: string;
  engine: 'phonon' | 'supertonic' | 'pocket' | 'zonos';
  /** Where it comes from on huggingface.co. Also its folder inside the cache. */
  repo: string;
  /** The part of the repo to use, if not all of it. */
  folder?: string;
  /** Who made it. */
  credit: string;
  /** The exact version to download, so that a change upstream cannot change the service. */
  revision: string;
  licence: string;
  licence_url: string;
  /** What people must be told before they download it, if its licence limits how it is used. */
  restrictions: string | null;
  /** The restrictions in full. */
  terms_url: string | null;
  /** What it asks of the computer, in words. */
  needs: string;
  languages: string[];
  sample_rate: number;
  /** Whether it speaks in voices that people add. */
  clones: boolean;
  /** Null if it has no voices of its own. */
  default_voice: string | null;
  /** Better defaults for some languages, for a model whose voices carry an accent into other languages. */
  language_voices?: Record<string, string>;
  voices: Voice[];
  /** Everything to download, apart from the voices. */
  files: ModelFile[];
  /** For a model that comes with its own program: one for each kind of computer. */
  programs?: Partial<Record<string, ModelFile>>;
}

const THIS_COMPUTER = `${process.platform}-${process.arch}`;

export const KNOWN_MODELS: KnownModel[] = [
  {
    name: 'phonon-31m',
    engine: 'phonon',
    repo: 'onnx-community/phonon-31m-en-ONNX',
    revision: PHONON_REVISION,
    credit: 'Gradium, converted by the ONNX community',
    licence: 'Apache-2.0',
    licence_url: 'https://www.apache.org/licenses/LICENSE-2.0',
    restrictions: null,
    terms_url: null,
    clones: false,
    languages: ['en'],
    sample_rate: 24_000,
    needs: 'About 1 GB of memory. Fast on almost any computer.',
    default_voice: 'edwin',
    voices: PHONON_VOICES,
    files: PHONON_FILES,
  },
  {
    name: 'supertonic-3',
    engine: 'supertonic',
    repo: 'supertone-oss-archive/supertonic-3',
    revision: SUPERTONIC_REVISION,
    credit: 'Supertone Inc.',
    licence: 'OpenRAIL-M',
    licence_url: `https://huggingface.co/supertone-oss-archive/supertonic-3/blob/${SUPERTONIC_REVISION}/LICENSE`,
    restrictions: 'Its licence limits how you and anyone you share it with may use it. Among other things, you must say '
      + 'that published speech is machine-generated, and must not impersonate people without their consent, harass or '
      + 'deceive people, or give medical advice. Read the licence for the full list.',
    terms_url: `https://huggingface.co/supertone-oss-archive/supertonic-3/blob/${SUPERTONIC_REVISION}/LICENSE`,
    clones: false,
    languages: SUPERTONIC_LANGUAGES,
    sample_rate: 44_100,
    needs: 'About 1 GB of memory. Fast on most computers.',
    default_voice: 'f1',
    voices: SUPERTONIC_VOICES,
    files: SUPERTONIC_FILES,
  },
  ...POCKET_MODELS.map(({ suffix, language, folder, files }): KnownModel => ({
    name: `pocket-tts-${suffix}`,
    engine: 'pocket',
    repo: 'KevinAHM/pocket-tts-onnx',
    folder,
    revision: POCKET_REVISION,
    credit: 'Kyutai, converted by KevinAHM',
    licence: 'CC-BY-4.0',
    licence_url: 'https://creativecommons.org/licenses/by/4.0/',
    restrictions: 'Copies a voice from a short recording. Kyutai, who made it, forbid any illegal, harmful or deceptive use. '
      + 'That includes copying or impersonating a voice without the speaker\'s explicit and lawful consent, and presenting '
      + 'generated speech as a genuine recording.',
    terms_url: 'https://huggingface.co/kyutai/pocket-tts',
    languages: [language],
    sample_rate: 24_000,
    clones: true,
    needs: suffix.endsWith('large') || suffix === 'fr'
      ? 'About 2 GB of memory. Slower than real time on a small computer.'
      : 'About 2 GB of memory. Fast enough on most computers.',
    default_voice: null,
    voices: [],
    files,
  })),
  {
    name: 'zonos3-mini',
    engine: 'zonos',
    repo: 'Zyphra/ZONOS3-Mini',
    folder: 'gguf',
    revision: ZONOS_REVISION,
    credit: 'Zyphra',
    licence: 'Apache-2.0',
    licence_url: 'https://www.apache.org/licenses/LICENSE-2.0',
    restrictions: null,
    terms_url: null,
    languages: Object.keys(ZONOS_LANGUAGES),
    sample_rate: 44_100,
    clones: true,
    needs: 'About 3 GB of memory, and a fairly fast processor. Slower than real time on a small computer.',
    default_voice: 'savannah',
    language_voices: ZONOS_LANGUAGE_VOICES,
    voices: ZONOS_VOICES,
    files: ZONOS_FILES,
    programs: ZONOS_PROGRAMS,
  },
];

export const DEFAULT_MODEL = KNOWN_MODELS[0];

export function modelByName(name: string): KnownModel | undefined {
  return KNOWN_MODELS.find(m => m.name === name);
}

export function voiceById(model: KnownModel, id: string): Voice | undefined {
  return model.voices.find(v => v.id === id.toLowerCase());
}

export function modelDir(model: KnownModel, cacheDir: string): string {
  return join(cacheDir, ...model.repo.split('/'), ...(model.folder?.split('/') ?? []));
}

/** Whether it can run on this kind of computer without a program of the user's own. */
export function runsHere(model: KnownModel): boolean {
  return !model.programs || THIS_COMPUTER in model.programs;
}

export function allFiles(model: KnownModel): ModelFile[] {
  const program = model.programs?.[THIS_COMPUTER];
  return [...model.files, ...model.voices.map(v => v.file), ...(program ? [program] : [])];
}

export function sizeMb(model: KnownModel): number {
  return Math.round(allFiles(model).reduce((sum, f) => sum + f.bytes, 0) / 1e6);
}

/** Files get their final names only once complete and checked, so being there at the right size is enough. */
export function isModelDownloaded(model: KnownModel, cacheDir: string): boolean {
  const dir = modelDir(model, cacheDir);
  return allFiles(model).every(f => statSync(join(dir, f.path), { throwIfNoEntry: false })?.size === f.bytes);
}
