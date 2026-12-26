import { cosmiconfig } from 'cosmiconfig';
import { homedir } from 'os';
import { join } from 'path';
import { DEFAULT_MODEL, KNOWN_MODELS, modelByName, voiceById, type KnownModel } from './models.js';

export interface Config {
  port: number;
  host: string;
  model: string;
  /** Default voice. If null, each model uses its own. */
  voice: string | null;
  /** Seconds to keep an idle model in memory. 0 unloads it after each request, -1 never does. */
  modelTtl: number;
  maxChars: number;
  cacheDir: string;
  /** Extra host names the service may be reached by, or called from by a web page. */
  allowedHosts: string[];
}

// setTimeout() treats anything longer than this as no wait at all.
const MAX_TTL_SECONDS = 2_147_483;

function wholeNumber(name: string, value: unknown, min: number, max: number): number {
  const n = /^-?\d+$/.test(String(value).trim()) ? Number(value) : NaN;
  if (!(n >= min && n <= max)) {
    throw new Error(`${name} must be a whole number from ${min} to ${max}, not "${String(value)}"`);
  }
  return n;
}

function knownModel(name: string): KnownModel {
  const model = modelByName(name);
  if (!model) {
    throw new Error(`SPEAK_MODEL "${name}" is not available. Choose from: ${KNOWN_MODELS.map(m => m.name).join(', ')}`);
  }
  return model;
}

function knownVoice(id: string, model: KnownModel): string {
  const voice = voiceById(model, id);
  if (!voice) {
    throw new Error(`SPEAK_VOICE "${id}" is not a voice of ${model.name}. Choose from: ${model.voices.map(v => v.id).join(', ')}`);
  }
  return voice.id;
}

/**
 * Environment variables take precedence over the config file, which takes precedence over defaults.
 * Throws if a setting is invalid, so a mistake stops the service instead of being ignored.
 */
export async function loadConfig(): Promise<Config> {
  const result = await cosmiconfig('speak').search();
  const file = (result?.config as Partial<Config> | undefined) ?? {};
  // Docker Compose passes an unset variable as an empty one, so both mean "not set".
  const env = (name: string) => process.env[name] || undefined;

  const model = knownModel(env('SPEAK_MODEL') ?? file.model ?? DEFAULT_MODEL.name);
  const voice = env('SPEAK_VOICE') ?? file.voice ?? null;
  return {
    port: wholeNumber('PORT', env('PORT') ?? file.port ?? 9879, 1, 65535),
    host: env('HOST') ?? file.host ?? '127.0.0.1',
    model: model.name,
    voice: voice === null ? null : knownVoice(voice, model),
    modelTtl: wholeNumber('SPEAK_MODEL_TTL', env('SPEAK_MODEL_TTL') ?? file.modelTtl ?? 300, -1, MAX_TTL_SECONDS),
    maxChars: wholeNumber('SPEAK_MAX_CHARS', env('SPEAK_MAX_CHARS') ?? file.maxChars ?? 10_000, 1, 1_000_000),
    cacheDir: env('SPEAK_CACHE_DIR') ?? file.cacheDir ?? join(homedir(), '.local-speak', 'models'),
    allowedHosts: env('ALLOWED_HOSTS')?.split(',').map(h => h.trim()).filter(Boolean) ?? file.allowedHosts ?? [],
  };
}
