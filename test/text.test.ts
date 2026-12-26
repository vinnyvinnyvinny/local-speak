import { describe, expect, it } from 'vitest';
import { isSpeakable, spellOut, splitText } from '../src/text.js';

const words = (text: string) => text.split(/\s+/).length;

describe('spellOut', () => {
  it.each([
    ['It costs €5.50.', 'It costs 5 euros and 50 cents.'],
    ['€1,280.05', '1,280 euros and 5 cents'],
    ['€1 or £1.01', '1 euro or 1 pound and 1 penny'],
    ['£3.00', '3 pounds'],
    ['20€, or 20 €', '20 euros, or 20 euros'],
    ['€5 €6', '5 euros 6 euros'],
    ['€2.5 million and £3bn', '2.5 million euros and 3bn pounds'],
    ['€5 miles away', '5 euros miles away'],
    ['$1,280.50 stays', '$1,280.50 stays'],
    ['Write to anna@example.com', 'Write to anna at example.com'],
  ])('%s → %s', (text, expected) => {
    expect(spellOut(text)).toBe(expected);
  });
});

describe('isSpeakable', () => {
  it('needs a letter or number', () => {
    expect(['', ' \n', '...', '🎉'].some(isSpeakable)).toBe(false);
    expect(['a', '7', 'é'].every(isSpeakable)).toBe(true);
  });
});

describe('splitText', () => {
  it('joins short sentences up to the target length', () => {
    expect(splitText('One two. Three four. Five six.', 4, words)).toEqual(['One two. Three four.', 'Five six.']);
  });

  it('can join sentences less than it splits them', () => {
    expect(splitText('One two. Three four five six seven. Eight.', 5, words, 2)).toEqual(['One two.', 'Three four five six seven.', 'Eight.']);
  });

  it('does not end a sentence at an abbreviation or initial', () => {
    expect(splitText('Dr. Smith met J. Jones. They left.', 5, words)).toEqual(['Dr. Smith met J. Jones.', 'They left.']);
  });

  it('does not end a sentence at a day of the month', () => {
    expect(splitText('Am 14. März ist es so weit. Bis dann.', 7, words)).toEqual(['Am 14. März ist es so weit.', 'Bis dann.']);
  });

  it('knows how other languages end sentences', () => {
    const letters = (text: string) => text.length;
    expect(splitText('会議です。「はい。」どうぞ。', 1, () => 1)).toEqual(['会議です。', '「はい。」', 'どうぞ。']);
    expect(splitText('यह है। वह है।', 6, letters)).toEqual(['यह है।', 'वह है।']);
    expect(splitText('هل أنت؟ نعم.', 7, letters)).toEqual(['هل أنت؟', 'نعم.']);
  });

  it('ends a sentence at a blank line, but not at a line break', () => {
    expect(splitText('Notes\n\nWe met\ntoday', 1, words)).toEqual(['Notes.', 'We met today.'].flatMap(s => splitText(s, 1, words)));
    expect(splitText('Notes\n\nWe met', 9, words)).toEqual(['Notes. We met.']);
  });

  it('splits an overlong sentence at commas, then between words', () => {
    expect(splitText('a b c, d e f, g h i.', 3, words)).toEqual(['a b c,', 'd e f,', 'g h i.']);
    expect(splitText('a b c d e f g.', 3, words)).toEqual(['a b c', 'd e f', 'g.']);
  });

  it('never makes a passage over twice the target, and loses nothing', () => {
    const letters = (text: string) => text.length;
    const text = `${'x'.repeat(95)} ${'word '.repeat(50)}end.`;
    const passages = splitText(text, 10, letters);
    expect(Math.max(...passages.map(p => p.length))).toBeLessThanOrEqual(20);
    expect(passages.join('').replace(/\s/g, '')).toBe(text.replace(/\s/g, ''));
  });

  it('leaves out parts with nothing to say', () => {
    expect(splitText('Hello.\n\n* * *\n\nBye.', 1, words)).toEqual(['Hello.', 'Bye.']);
  });
});
