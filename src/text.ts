/** Whether there is anything here to say, rather than only spaces, punctuation or emoji. */
export function isSpeakable(text: string): boolean {
  return /[\p{L}\p{N}]/u.test(text);
}

const CURRENCIES: Record<string, { one: string; many: string; cents: [string, string] }> = {
  '€': { one: 'euro', many: 'euros', cents: ['cent', 'cents'] },
  '£': { one: 'pound', many: 'pounds', cents: ['penny', 'pence'] },
};

/** Writes out symbols that voice models misread or skip. */
export function spellOut(text: string): string {
  return text
    .replace(/(\d+(?:,\d{3})*(?:\.\d+)?)\s?([€£])(?!\s?\d)/g, '$2$1') // 5€ is the same as €5
    .replace(
      /([€£])\s?(\d+(?:,\d{3})*)(?:\.(\d+))?(?:(\s?)(k|m|bn|thousand|million|billion|trillion)\b)?/gi,
      (_match, symbol: string, whole: string, decimals = '', gap = '', scale = '') => {
        const { one, many, cents: [cent, cents] } = CURRENCIES[symbol];
        if (scale || (decimals && decimals.length !== 2)) {
          return `${whole}${decimals && `.${decimals}`}${gap}${scale} ${many}`;
        }
        const amount = `${whole} ${whole === '1' ? one : many}`;
        const small = Number(decimals);
        return small ? `${amount} and ${small} ${small === 1 ? cent : cents}` : amount;
      },
    )
    .replace(/\s*@\s*/g, ' at ');
}

const ABBREVIATION = /(?:^|\s)(?:Mr|Mrs|Ms|Dr|Prof|St|Sr|Jr|vs|e\.g|i\.e|No|\p{Lu}|\d{1,2})\.$/u; // the number is for dates such as 14. März

// Chinese and Japanese put no space after a sentence.
const SENTENCE_END = /(?<=[.!?…؟।]["'”’»)]*)\s+|(?<=[。！？][」』”）]*)(?![」』”）。！？])\s*/u;

/** The text's sentences. Blank lines end one too, so a heading doesn't run into what follows it. */
function sentences(text: string): string[] {
  const found: string[] = [];
  for (const paragraph of text.split(/\n\s*\n/)) {
    let current = '';
    for (const piece of paragraph.trim().split(SENTENCE_END)) {
      current += (current && ' ') + piece;
      if (ABBREVIATION.test(current)) continue;
      found.push(current);
      current = '';
    }
    if (current) found.push(current);
    const last = found.at(-1);
    if (last && /[\p{L}\p{N}]$/u.test(last)) found[found.length - 1] = `${last}.`;
  }
  return found.filter(isSpeakable);
}

/** Joins neighbouring pieces while they stay within `limit`. */
function pack(pieces: string[], limit: number, lengthOf: (text: string) => number): string[] {
  const packed: string[] = [];
  let length = Infinity;
  for (const piece of pieces) {
    const extra = lengthOf(piece);
    if (length + extra <= limit) {
      packed[packed.length - 1] += ` ${piece}`;
      length += extra;
    } else {
      packed.push(piece);
      length = extra;
    }
  }
  return packed;
}

/**
 * Splits text into passages for a model that speaks best a sentence or two at a time.
 * Sentences stay whole unless they are over twice the target length. Those are split at commas
 * and similar, or failing that between words or even characters, so no passage is ever longer.
 * Short sentences are joined up to `joinTo`.
 */
export function splitText(text: string, target: number, lengthOf: (text: string) => number, joinTo = target): string[] {
  const max = target * 2;
  const breakUp = (piece: string, separators: RegExp[]): string[] => {
    if (lengthOf(piece) <= max) return [piece];
    const [separator, ...rest] = separators;
    if (separator) return pack(piece.split(separator).flatMap(p => breakUp(p, rest)), target, lengthOf);
    const letters = [...piece];
    if (letters.length === 1) return [piece];
    const middle = Math.ceil(letters.length / 2);
    return [letters.slice(0, middle), letters.slice(middle)].flatMap(half => breakUp(half.join(''), []));
  };
  return pack(sentences(text).flatMap(s => breakUp(s, [/(?<=[,;:،])\s+|(?<=[、，；：])/, /\s+/])), joinTo, lengthOf)
    .filter(isSpeakable);
}
