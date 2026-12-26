import { Tokenizer } from '@huggingface/tokenizers';

interface Piece {
  text: string;
  score: number;
  type: number;
}

const UNKNOWN = 2;
const CONTROL = 3;

/** Reads the pieces from a SentencePiece model file, which is a protocol buffer. */
function readPieces(file: Buffer): Piece[] {
  let at = 0;
  const varint = (): number => {
    let value = 0;
    for (let scale = 1; ; scale *= 128) {
      const byte = file[at++];
      value += (byte & 127) * scale;
      if (byte < 128) return value;
    }
  };
  const pieces: Piece[] = [];
  while (at < file.length) {
    const field = varint();
    const end = varint() + at;
    if (field === 10) { // a piece; the other fields are training settings
      const piece: Piece = { text: '', score: 0, type: 1 };
      while (at < end) {
        const part = varint();
        if (part === 10) {
          const length = varint();
          piece.text = file.toString('utf-8', at, at + length);
          at += length;
        } else if (part === 21) {
          piece.score = file.readFloatLE(at);
          at += 4;
        } else {
          piece.type = varint();
        }
      }
      pieces.push(piece);
    }
    at = end;
  }
  return pieces;
}

/** Returns a function that turns text into token numbers. */
export function loadSentencePiece(file: Buffer): (text: string) => number[] {
  const pieces = readPieces(file);
  const tokenizer = new Tokenizer({
    version: '1.0',
    added_tokens: [],
    normalizer: null,
    pre_tokenizer: { type: 'Metaspace', replacement: '▁', prepend_scheme: 'always', split: false },
    post_processor: null,
    decoder: null,
    model: {
      type: 'Unigram',
      unk_id: pieces.findIndex(p => p.type === UNKNOWN),
      byte_fallback: true,
      // Typed text such as <s> must not turn into a control token.
      vocab: pieces.map(p => [p.type === CONTROL ? `\0${p.text}` : p.text, p.score]),
    },
  }, {});
  return text => tokenizer.tokenize(text).flatMap((token: string) => {
    const id: number | undefined = tokenizer.token_to_id(token);
    if (id !== undefined) return [id];
    // Characters it doesn't know are spelled out as bytes.
    return [...new TextEncoder().encode(token)]
      .map((byte): number | undefined => tokenizer.token_to_id(`<0x${byte.toString(16).toUpperCase().padStart(2, '0')}>`))
      .filter(byteId => byteId !== undefined);
  });
}
