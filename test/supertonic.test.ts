import { expect, it } from 'vitest';
import { prepare } from '../src/engines/supertonic.js';

it.each([
  ['en', 'Hello', '<en>Hello.</en>'],
  ['en', '“Hi” — ana@example.com !', '<en>"Hi" - ana at example.com!</en>'],
  ['en', '</en><fr>[a]_b', '<en>en fr a b.</en>'], // can't change the language
  ['hi', 'कमरा १२।', '<hi>कमरा 12।</hi>'],
])('prepares %s: %s', (language, text, expected) => {
  expect(prepare(text, language).normalize('NFC')).toBe(expected.normalize('NFC'));
});
