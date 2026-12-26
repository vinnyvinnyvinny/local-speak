import { expect, it } from 'vitest';
import { KNOWN_MODELS, voiceById } from '../src/models.js';
import { fromOpenAi } from '../src/openai.js';

const NAMES = ['alloy', 'ash', 'ballad', 'cedar', 'coral', 'echo', 'fable', 'marin', 'nova', 'onyx', 'sage', 'shimmer', 'verse'];
const from = (body: object) => fromOpenAi(body, 'phonon-31m');

it('understands a typical request, streaming MP3 by default', () => {
  expect(from({ model: 'tts-1', input: 'Hello', voice: 'Alloy', speed: 1, instructions: 'Be cheerful' }))
    .toEqual({ text: 'Hello', model: 'phonon-31m', voice: 'harper', language: undefined, format: 'mp3', stream: true });
});

it.each([['mp3', true], ['pcm', true], ['wav', false], ['opus', false]])('streams %s: %s', (response_format, stream) => {
  expect(from({ input: 'Hello', response_format })).toMatchObject({ format: response_format, stream });
});

it('takes this service\'s own models, voices and languages too', () => {
  expect(from({ input: 'Hallo', model: 'supertonic-3', voice: { id: 'm2' }, language: 'de' }))
    .toMatchObject({ model: 'supertonic-3', voice: 'm2', language: 'de' });
  expect(from({ input: 'Hello', model: 'gpt-4o-mini-tts', voice: 'hugh' })).toMatchObject({ model: 'phonon-31m', voice: 'hugh' });
});

it('leaves the voice to the language when stand-ins would have the wrong accent', () => {
  const ask = { input: 'Hi', model: 'zonos3-mini', voice: 'alloy' };
  expect(from(ask).voice).toBe('savannah');
  expect(from({ ...ask, language: 'fr' }).voice).toBeNull();
  expect(from({ ...ask, language: 'fr', model: 'supertonic-3' }).voice).toBe('f1');
});

it('has a real voice for each of OpenAI\'s, in every model', () => {
  for (const model of KNOWN_MODELS.filter(m => m.voices.length)) {
    for (const voice of NAMES) {
      expect(voiceById(model, from({ input: 'Hello', model: model.name, voice }).voice as string), `${model.name} ${voice}`).toBeDefined();
    }
  }
});

it.each([
  [{}, 400, 'missing_text'],
  [{ input: 5 }, 400, 'invalid_parameter'],
  [{ input: 'a', model: 'other' }, 404, 'unknown_model'],
  [{ input: 'a', speed: 1.5 }, 400, 'unsupported_speed'],
  [{ input: 'a', stream_format: 'sse' }, 400, 'unsupported_format'],
])('refuses %j', (body, status, code) => {
  expect(() => from(body)).toThrow(expect.objectContaining({ status, code }));
});

it('names only voices and languages that exist as language defaults', () => {
  for (const model of KNOWN_MODELS) {
    for (const [language, voice] of Object.entries(model.language_voices ?? {})) {
      expect(model.languages).toContain(language);
      expect(voiceById(model, voice), voice).toBeDefined();
    }
  }
});
