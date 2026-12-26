// Lets apps written for OpenAI's speech API use this service, by changing only the address.
import { RequestError } from './errors.js';
import { STREAMING_FORMATS, isFormat } from './formats.js';
import { KNOWN_MODELS, modelByName, voiceById, type KnownModel } from './models.js';

/** Raw audio has no header to say its rate, so apps rely on OpenAI's. */
export const OPENAI_PCM_RATE = 24_000;

// Many apps offer only OpenAI's own voice names. These are stand-ins, not imitations.
export const OPENAI_VOICES: Record<string, Partial<Record<KnownModel['engine'], string>>> = {
  alloy: { phonon: 'harper', supertonic: 'f1', zonos: 'savannah' },
  ash: { phonon: 'preston', supertonic: 'm1', zonos: 'wyatt' },
  ballad: { phonon: 'toby', supertonic: 'm2', zonos: 'rupert' },
  cedar: { phonon: 'edwin', supertonic: 'm3', zonos: 'rupert' },
  coral: { phonon: 'juniper', supertonic: 'f2', zonos: 'imogen' },
  echo: { phonon: 'miles', supertonic: 'm4', zonos: 'jett' },
  fable: { phonon: 'alfie', supertonic: 'm5', zonos: 'cillian' },
  marin: { phonon: 'maeve', supertonic: 'f3', zonos: 'imogen' },
  nova: { phonon: 'zoey', supertonic: 'f4', zonos: 'savannah' },
  onyx: { phonon: 'russell', supertonic: 'm1', zonos: 'thaddeus' },
  sage: { phonon: 'hadley', supertonic: 'f5', zonos: 'imogen' },
  shimmer: { phonon: 'delia', supertonic: 'f1', zonos: 'willow' },
  verse: { phonon: 'trevor', supertonic: 'm2', zonos: 'wyatt' },
};

/** Turns the body of an OpenAI speech request into one for /speak. */
export function fromOpenAi(body: unknown, defaultModel: string): Record<string, unknown> {
  const fields = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
  const { input, speed, language } = fields;
  if (input === undefined || input === null) throw new RequestError(400, 'missing_text', 'Missing required field: input');
  if (typeof input !== 'string') throw new RequestError(400, 'invalid_parameter', 'Field input must be a string');

  // Apps often have OpenAI's model names built in, such as tts-1 and gpt-4o-mini-tts.
  const requested = String(fields['model'] ?? defaultModel);
  const name = /^(tts|gpt)-/.test(requested) ? defaultModel : requested;
  const model = modelByName(name);
  if (!model) {
    throw new RequestError(404, 'unknown_model', `Unknown model: ${name}. Choose from: ${KNOWN_MODELS.map(m => m.name).join(', ')}`);
  }

  const given = fields['voice'];
  const voice = typeof given === 'object' && given !== null ? (given as { id?: unknown }).id : given;
  // Stand-ins speak English best. In another language, a voice picked for it is better.
  const pickForLanguage = model.language_voices && typeof language === 'string' && !/^en\b/i.test(language);
  const standIn = typeof voice === 'string' && !voiceById(model, voice) && Object.hasOwn(OPENAI_VOICES, voice.toLowerCase())
    ? (pickForLanguage ? null : OPENAI_VOICES[voice.toLowerCase()][model.engine]) : undefined;

  if (speed !== undefined && speed !== null && speed !== 1) {
    throw new RequestError(400, 'unsupported_speed', 'The speed cannot be changed. Leave out speed, or set it to 1.');
  }
  const format = fields['response_format'] ?? 'mp3';
  if (fields['stream_format'] === 'sse') {
    throw new RequestError(400, 'unsupported_format', 'Audio cannot be sent as events. Leave out stream_format, or set it to audio.');
  }
  return {
    text: input,
    model: name,
    voice: standIn === undefined ? voice : standIn,
    language,
    format,
    stream: typeof format === 'string' && isFormat(format) && STREAMING_FORMATS.includes(format),
  };
}

/** The shape OpenAI's libraries expect an error to have. */
export function toOpenAiError(status: number, code: string, message: string): object {
  return { error: { message, type: status < 500 ? 'invalid_request_error' : 'server_error', param: null, code } };
}

export function openAiModels(): object {
  return { object: 'list', data: KNOWN_MODELS.map(m => ({ id: m.name, object: 'model', created: 0, owned_by: 'local-speak' })) };
}
