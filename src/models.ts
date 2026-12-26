import { statSync } from 'fs';
import { join } from 'path';
import { PHONON_FILES, PHONON_REVISION, PHONON_VOICES } from './engines/phonon-files.js';

export interface ModelFile {
  path: string;
  bytes: number;
  sha256: string;
}

export interface Voice {
  id: string;
  name: string;
  language: string;
  /** Null for a character voice, which has no particular accent. */
  locale: string | null;
  gender: string | null;
  description: string;
  file: ModelFile;
}

export interface KnownModel {
  name: string;
  engine: 'phonon';
  /** Where it comes from on huggingface.co. Also its folder inside the cache. */
  repo: string;
  /** The exact version to download, so that a change upstream cannot change the service. */
  revision: string;
  licence: string;
  languages: string[];
  default_voice: string;
  voices: Voice[];
  /** Everything to download, apart from the voices. */
  files: ModelFile[];
}

export const KNOWN_MODELS: KnownModel[] = [
  {
    name: 'phonon-31m',
    engine: 'phonon',
    repo: 'onnx-community/phonon-31m-en-ONNX',
    revision: PHONON_REVISION,
    licence: 'Apache-2.0',
    languages: ['en'],
    default_voice: 'edwin',
    voices: PHONON_VOICES,
    files: PHONON_FILES,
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
  return join(cacheDir, ...model.repo.split('/'));
}

export function allFiles(model: KnownModel): ModelFile[] {
  return [...model.files, ...model.voices.map(v => v.file)];
}

export function sizeMb(model: KnownModel): number {
  return Math.round(allFiles(model).reduce((sum, f) => sum + f.bytes, 0) / 1e6);
}

/** Files get their final names only once complete and checked, so being there at the right size is enough. */
export function isModelDownloaded(model: KnownModel, cacheDir: string): boolean {
  const dir = modelDir(model, cacheDir);
  return allFiles(model).every(f => statSync(join(dir, f.path), { throwIfNoEntry: false })?.size === f.bytes);
}
