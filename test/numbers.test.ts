import { describe, expect, it } from 'vitest';
import { writeNumbers } from '../src/numbers.js';

describe('writeNumbers', () => {
  it.each([
    ['en', 'It is $1,280.50, or £5.', 'It is one thousand two hundred eighty dollars and fifty cents, or five pounds.'],
    ['en', 'Up 3.7% to 12,500', 'Up three point seven% to twelve thousand five hundred'],
    ['en', 'Pay €5 to 12 people', 'Pay five euro to 12 people'],
    ['de', 'Das kostet 12,50 € oder 1.280 €.', 'Das kostet zwölf Euro und fünfzig Cent oder eintausendzweihundertachtzig Euro.'],
    ['fr', 'Il y a 12 500 personnes', 'Il y a douze mille cinq cents personnes'],
    ['fr', 'Cela coûte 12 $', 'Cela coûte douze dollars des États-Unis'],
    ['es', 'Nació en 1995', 'Nació en mil novecientos noventa y cinco'],
    ['en', 'It was 1280 in 1995', 'It was one thousand two hundred eighty in 1995'],
    ['ja', '価格は1,280円です', '価格は千二百八十円です'],
    ['pl', 'Kosztuje 5 €.', 'Kosztuje pięć euro.'],
    ['pt', 'Custa €5', 'Custa cinco euros'],
  ])('%s: %s', async (language, text, expected) => {
    expect(await writeNumbers(text, language)).toBe(expected);
  });

  it.each([
    ['en', 'On March 14th at 3:45 p.m. in 1995, see 2024-12-26, 12/05/2026, 555-1234, 10.0.0.1 or B12.'],
    ['de', 'Am 14. März 1995 oder am 12.05.2026 um 8.30.15'],
    ['sk', 'Stojí to 12,50 €'], // not supported
  ])('leaves alone %s: %s', async (language, text) => {
    expect(await writeNumbers(text, language)).toBe(text);
  });
});
