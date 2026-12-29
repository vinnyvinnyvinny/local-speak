import { cosmiconfig } from 'cosmiconfig';
import { availableParallelism, homedir } from 'os';
import { join } from 'path';
import { readKeys } from './access-level.js';
import { DEFAULT_MODEL, KNOWN_MODELS, modelByName, voiceById, type KnownModel } from './models.js';

export interface Config {
  port: number;
  host: string;
  model: string;
  /** Default voice. If null, each model uses its own. */
  voice: string | null;
  /** Seconds to keep an idle model in memory. 0 unloads it after each request, -1 never does. */
  modelTtl: number;
  /** Whether to download the default model at startup, if it isn't there. */
  autoDownload: boolean;
  maxChars: number;
  /** Processor threads for speaking. */
  threads: number;
  /** Supertonic's quality: more steps are slower, but can sound better. */
  supertonicSteps: number;
  cacheDir: string;
  /** A ZONOS3-Mini program to run instead of the one that comes with the model. */
  zonosProgram: string | null;
  zonosGpu: boolean;
  /** Whether people may add voices and speak with them. */
  cloning: boolean;
  voicesDir: string;
  /** Extra host names the service may be reached by, or called from by a web page. */
  allowedHosts: string[];
  /** If set, every request except for the page and /health needs it. Only read from the environment. */
  apiKey: string | null;
  /** If set, this key can use only the requests that change nothing. Only read from the environment. */
  readApiKey: string | null;
  /** Keys that local-ai-kit shares between its services. They work beside the two above. */
  sharedApiKey?: string | null;
  sharedReadApiKey?: string | null;
}

// setTimeout() treats anything longer than this as no wait at all.
const MAX_TTL_SECONDS = 2_147_483;

/**
 * Half the threads there are, from 2 to 4. Processors usually report two for each real core, and using
 * both made speech slower. Asking about the cores themselves doesn't help, as Docker can hide them. Small
 * models gain little from many threads, so going past 4 is left to SPEAK_THREADS.
 */
export function defaultThreads(available = availableParallelism()): number {
  return Math.min(available, Math.max(2, Math.min(4, Math.floor(available / 2))));
}

function wholeNumber(name: string, value: unknown, min: number, max: number): number {
  const n = /^-?\d+$/.test(String(value).trim()) ? Number(value) : NaN;
  if (!(n >= min && n <= max)) {
    throw new Error(`${name} must be a whole number from ${min} to ${max}, not "${String(value)}"`);
  }
  return n;
}

function trueOrFalse(name: string, value: unknown): boolean {
  const text = String(value);
  if (text !== 'true' && text !== 'false') throw new Error(`${name} must be true or false, not "${text}"`);
  return text === 'true';
}

function knownModel(name: string): KnownModel {
  const model = modelByName(name);
  if (!model) {
    throw new Error(`SPEAK_MODEL "${name}" is not available. Choose from: ${KNOWN_MODELS.map(m => m.name).join(', ')}`);
  }
  return model;
}

function knownVoice(id: string, model: KnownModel): string {
  if (model.clones) return id.toLowerCase(); // added by people, so checked when it is used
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
  const keys = readKeys(process.env);
  return {
    port: wholeNumber('PORT', env('PORT') ?? file.port ?? 9879, 1, 65535),
    host: env('HOST') ?? file.host ?? '127.0.0.1',
    model: model.name,
    voice: voice === null ? null : knownVoice(voice, model),
    modelTtl: wholeNumber('SPEAK_MODEL_TTL', env('SPEAK_MODEL_TTL') ?? file.modelTtl ?? 300, -1, MAX_TTL_SECONDS),
    autoDownload: trueOrFalse('SPEAK_AUTO_DOWNLOAD', env('SPEAK_AUTO_DOWNLOAD') ?? file.autoDownload ?? false),
    maxChars: wholeNumber('SPEAK_MAX_CHARS', env('SPEAK_MAX_CHARS') ?? file.maxChars ?? 10_000, 1, 1_000_000),
    threads: wholeNumber('SPEAK_THREADS', env('SPEAK_THREADS') ?? file.threads ?? defaultThreads(), 1, 256),
    supertonicSteps: wholeNumber('SPEAK_SUPERTONIC_STEPS', env('SPEAK_SUPERTONIC_STEPS') ?? file.supertonicSteps ?? 5, 1, 100),
    cacheDir: env('SPEAK_CACHE_DIR') ?? file.cacheDir ?? join(homedir(), '.local-speak', 'models'),
    zonosProgram: env('SPEAK_ZONOS_PROGRAM') ?? file.zonosProgram ?? null,
    zonosGpu: trueOrFalse('SPEAK_ZONOS_GPU', env('SPEAK_ZONOS_GPU') ?? file.zonosGpu ?? false),
    cloning: trueOrFalse('SPEAK_CLONING', env('SPEAK_CLONING') ?? file.cloning ?? false),
    voicesDir: env('SPEAK_VOICES_DIR') ?? file.voicesDir ?? join(homedir(), '.local-speak', 'voices'),
    allowedHosts: env('ALLOWED_HOSTS')?.split(',').map(h => h.trim()).filter(Boolean) ?? file.allowedHosts ?? [],
    ...keys,
  };
}
