// Writes numbers as words, for models that misread digits.

interface Words {
  toCardinal(value: string): string;
  toCurrency(value: string, options: { currency: string }): string;
  currencyValues: { currency: readonly string[] };
}

// The library has nothing for Bulgarian, Estonian, Slovak or Slovenian.
const SUPPORTED = [
  'ar', 'cs', 'da', 'de', 'el', 'en', 'es', 'fi', 'fr', 'hi', 'hr', 'hu', 'id', 'it',
  'ja', 'ko', 'lt', 'lv', 'nl', 'pl', 'pt', 'ro', 'ru', 'sv', 'tr', 'uk', 'vi',
];

// These read some years in pairs, as in nineteen ninety-five. Most languages read them like any number.
const PAIRED_YEARS: Record<string, [number, number]> = {
  en: [1500, 2099], de: [1500, 1999], nl: [1500, 1999], sv: [1500, 1999], da: [1500, 1999],
};

const CURRENCIES: Record<string, string> = { '$': 'USD', '€': 'EUR', '£': 'GBP', '¥': 'JPY', '₹': 'INR', '₩': 'KRW', '₽': 'RUB' };
const SYMBOL = `[${Object.keys(CURRENCIES).join('')}]`;
const SPACE = '[ \\u00a0\\u202f]?';

const escape = (text: string) => text.replace(/[.\s]/g, c => (c === '.' ? '\\.' : '[ \\u00a0\\u202f]'));

/** How a language writes the thousands and decimals in 1,234.5. */
function separators(language: string): { thousands: string; decimal: string } {
  const parts = new Intl.NumberFormat(`${language}-u-nu-latn`, { minimumIntegerDigits: 5 }).formatToParts(1234.5);
  const find = (type: string) => parts.find(p => p.type === type)!.value;
  return { thousands: find('group'), decimal: find('decimal') };
}

function currencyName(currency: string, language: string): string {
  return new Intl.NumberFormat(language, { style: 'currency', currency, currencyDisplay: 'name' })
    .formatToParts(5).find(p => p.type === 'currency')!.value;
}

/**
 * Writes amounts of money, decimals and numbers from 1,000 in words. Smaller whole numbers stay as
 * they are, which keeps dates and "14th" right, and so do numbers joined to others, as in 3:45,
 * 2024-12-26 or a phone number.
 */
export async function writeNumbers(text: string, language: string): Promise<string> {
  if (!SUPPORTED.includes(language)) return text;
  const words = await import(`n2words/${language === 'pt' ? 'pt-BR' : language}`) as Words;
  const { thousands, decimal } = separators(language);
  const number = `(\\d{1,3}(?:${escape(thousands)}\\d{3})+(?!\\d)|\\d+)(?:${escape(decimal)}(\\d+))?`;
  const joined = '[.,:/\\-–]';
  // As in B12 and 14th. Japanese and Korean put no space between a number and the next word.
  const letter = '\\p{Script=Latin}\\p{Script=Cyrillic}\\p{Script=Greek}';
  const pattern = new RegExp(
    `(${SYMBOL})?${SPACE}(?<![${letter}\\d]|\\d${joined})${number}(?!\\d|[${letter}]|${joined}\\d)(?:${SPACE}(${SYMBOL})(?!${SPACE}\\d))?`, 'gu');

  return text.replace(pattern, (match, before: string | undefined, whole: string, decimals: string | undefined, after: string | undefined) => {
    const digits = whole.replace(/\D/g, '');
    const value = decimals ? `${digits}.${decimals}` : digits;
    const currency = CURRENCIES[before ?? after ?? ''];
    const lead = /^\s/.test(match) ? ' ' : '';
    if (currency) {
      const amount = words.currencyValues.currency.includes(currency) && (decimals ?? '').length <= 2
        ? words.toCurrency(value, { currency })
        : `${words.toCardinal(value)} ${currencyName(currency, language)}`;
      return lead + amount;
    }
    const [from, to] = PAIRED_YEARS[language] ?? [Infinity, 0];
    const isYear = whole.length === 4 && Number(digits) >= from && Number(digits) <= to;
    return decimals || (Number(digits) >= 1000 && !isYear) ? lead + words.toCardinal(value) : match;
  });
}
