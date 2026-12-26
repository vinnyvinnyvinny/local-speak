import { expect, it } from 'vitest';
import { preparePassage } from '../src/engines/pocket.js';
import { loadSentencePiece } from '../src/engines/sentencepiece.js';

it.each([
  ['hello world', 'Hello world.'],
  ['“Yes” — it’s fine; really…', '"Yes", it\'s fine, really...'],
  ['one\n two 🎉 three!', 'One two three!'],
])('prepares %j', (text, expected) => {
  expect(preparePassage(text)).toBe(expected);
});

/** A SentencePiece model file with these pieces: [text, score, type]. */
function modelFile(pieces: [string, number, number][]): Buffer {
  return Buffer.concat(pieces.map(([text, score, type]) => {
    const name = Buffer.from(text);
    const number = Buffer.alloc(4);
    number.writeFloatLE(score);
    const piece = Buffer.concat([Buffer.from([10, name.length]), name, Buffer.from([21]), number, Buffer.from([24, type])]);
    return Buffer.concat([Buffer.from([10, piece.length]), piece]);
  }).concat(Buffer.from([18, 2, 8, 1]))); // some training settings, to be skipped
}

it('splits text into the likeliest pieces, and unknown characters into bytes', () => {
  const encode = loadSentencePiece(modelFile([
    ['<unk>', 0, 2], ['<s>', 0, 3], ['<0xC3>', 0, 6], ['<0xA9>', 0, 6], ['▁he', -1, 1], ['▁', -3, 1], ['he', -3, 1], ['llo', -1, 1], ['l', -9, 1], ['<', -5, 1], ['s', -5, 1], ['>', -5, 1],
  ]));
  expect(encode('hello')).toEqual([4, 7]);
  expect(encode('é')).toEqual([5, 2, 3]);
  expect(encode('<s>')).toEqual([5, 9, 10, 11]); // not the control token
});
