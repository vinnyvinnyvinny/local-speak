// Generated from Zyphra/ZONOS3-Mini at ZONOS_REVISION. A new revision needs new checksums.
import type { ModelFile, Voice } from '../models.js';

export const ZONOS_REVISION = '8843977b1f3340c2bd8d7082692809ad5189e33c';

/** Each language's code, and the model's own code for it. */
export const ZONOS_LANGUAGES: Record<string, string> = {
  en: 'en_us', fr: 'fr_fr', de: 'de', es: 'es', it: 'it', pt: 'pt_br',
  ja: 'ja', zh: 'cmn', ko: 'ko', ru: 'ru', ar: 'ar', bn: 'bn',
  bg: 'bg', cs: 'cs', da: 'da', nl: 'nl', fi: 'fi', ka: 'ka',
  el: 'el', gu: 'gu', he: 'he', hi: 'hi', hu: 'hu', id: 'id',
  kn: 'kn', ms: 'ms', ml: 'ml', mr: 'mr', no: 'no', or: 'or',
  pl: 'pl', pa: 'pa', ro: 'ro', sk: 'sk', sv: 'sv', tl: 'tl',
  ta: 'ta', te: 'te', th: 'th', tr: 'tr', uk: 'uk', ur: 'ur',
  vi: 'vi',
};

/**
 * The voice to use for each language but English, unless a request names one. A native speaker where there
 * is one, and otherwise the voice whose speech was understood best when transcribed.
 */
export const ZONOS_LANGUAGE_VOICES: Record<string, string> = {
  fr: 'gaspard', de: 'liesel', es: 'ximena', it: 'ginevra', pt: 'leonor', ko: 'seoyeon', zh: 'meilin', hi: 'ananya', te: 'sravya',
  ru: 'ximena', uk: 'ximena', bg: 'ximena', pl: 'ximena', sk: 'ximena', cs: 'ginevra', ro: 'ginevra', hu: 'ginevra',
  nl: 'ximena', sv: 'ginevra', no: 'ginevra', da: 'ginevra', fi: 'ginevra', el: 'liesel',
  ja: 'seoyeon', vi: 'ximena', th: 'ximena', id: 'ananya', ms: 'ananya', tl: 'ananya',
  tr: 'ximena', ar: 'liesel', he: 'liesel', ur: 'sravya', ta: 'arjun', kn: 'sravya', mr: 'ananya',
  // Guesses, as the transcriber could not judge these: a voice from a related language where there is one.
  bn: 'ananya', gu: 'ananya', pa: 'ananya', or: 'ananya', ml: 'sravya', ka: 'ximena',
};

export const ZONOS_FILES: ModelFile[] = [
  { path: 'backbone-ptq.gguf', bytes: 663150624, sha256: '66fceb6d73a8c30bde80249e4112bb308380ab7f3384fa11c8e4048115e4ceec' },
  { path: 'zac-keep2.gguf', bytes: 452325440, sha256: '834e5b70b88294afc3c702a478487e0664dcc6b574c16fc6167d72444aabeafd' },
  { path: 'spk-encoder.gguf', bytes: 45385728, sha256: '9539f340b70be246005403b9c254732e180e85e0b3c57fb1973f0d6bc6c59bdc' },
];

const voice = (name: string, locale: string | null, gender: string, description: string, file: ModelFile): Voice => ({
  id: name.toLowerCase(), name, languages: Object.keys(ZONOS_LANGUAGES), locale, gender, description: `${description} ${locale === 'en' ? 'Meant for English.' : 'Carries that accent into other languages.'}`, file,
});

export const ZONOS_VOICES: Voice[] = [
  voice('Cillian', 'en-IE', 'male', 'An Irish voice.',
    { path: 'voices/English/Cillian_en-Irish_M_1.embedding.npy', bytes: 896, sha256: 'f3125fae2f679fb5c8128d308ddd02986fd7d914975d17cc6dadf9eb130b1061' }),
  voice('Imogen', 'en-GB', 'female', 'A British voice.',
    { path: 'voices/English/Imogen_en-British_F_1.embedding.npy', bytes: 896, sha256: '683424b91faeade48c8a92e05e1c3679366abbba443ef62eccba8dc40de48e9e' }),
  voice('Jett', 'en', 'male', 'An energetic voice.',
    { path: 'voices/English/Jett_en-energetic_M_1.embedding.npy', bytes: 896, sha256: '624b749d220dac7fdcda479b1964cb8f7de58c838c1357f2f0161dac06e34f48' }),
  voice('Morgana', 'en', 'female', 'A witch.',
    { path: 'voices/English/Morgana_en-witch_F_1.embedding.npy', bytes: 896, sha256: 'a817387697c43138639aa1e52a9e42d9f3a629655e0faea5ac8565eb8e57c091' }),
  voice('Rupert', 'en-GB', 'male', 'A British voice.',
    { path: 'voices/English/Rupert_en-British_M_1.embedding.npy', bytes: 896, sha256: '0c68e699376dbafdc1ab0fadc133f48e7df9cb33b3a7b80b05f42c5c0aad8fa7' }),
  voice('Sakura', 'en', 'female', 'An anime character.',
    { path: 'voices/English/Sakura_en-anime_F_1.embedding.npy', bytes: 896, sha256: 'daf3e82d2e6f2ce2fe90c73473a312a721295ae7f85763f99c87ee2f861063a9' }),
  voice('Savannah', 'en-US', 'female', 'An American voice.',
    { path: 'voices/English/Savannah_en-American_F_1.embedding.npy', bytes: 896, sha256: 'dd81587e66f96fb62da47ef13d5d867de464ca386a83f01b4403cdd19629ca6c' }),
  voice('Thaddeus', 'en', 'male', 'An announcer.',
    { path: 'voices/English/Thaddeus_en-announcervoice_M_1.embedding.npy', bytes: 896, sha256: 'fc8e21356730988aa20da70123991404345e0bdbfe3afe31e6371d8d93095461' }),
  voice('Willow', 'en', 'female', 'A soft, whispering voice.',
    { path: 'voices/English/Willow_en-asrm_F_1.embedding.npy', bytes: 896, sha256: '6ebb84309f21f1dcbe6371e2355dc98f8ee3d0aee5850c305d06a73fe0a7c222' }),
  voice('Wyatt', 'en-US', 'male', 'An American voice.',
    { path: 'voices/English/Wyatt_en-American_M_1.embedding.npy', bytes: 896, sha256: 'b39d377b653ebaca6bbd4ecd13c382fe16d81f0cfae27217d9b626e5589a0511' }),
  voice('Gaspard', 'fr', 'male', 'A native speaker of French.',
    { path: 'voices/French/Gaspard_fr_M_1.embedding.npy', bytes: 896, sha256: '6e19a9a545af6a263c00b997368d8396ff8abc761b53dce2a6d4df735f0766e9' }),
  voice('Liesel', 'de', 'female', 'A native speaker of German.',
    { path: 'voices/German/Liesel_de_F_1.embedding.npy', bytes: 896, sha256: '2d44e40f8c1f43fcabaabf301e14bfc48325bf4596cb04e076d662d8b2724c5d' }),
  voice('Wolfgang', 'de', 'male', 'A native speaker of German.',
    { path: 'voices/German/Wolfgang_de_M_1.embedding.npy', bytes: 896, sha256: '3a0e305b2789f79b843d96628b275b5d8f3f877f89c80e87fe57bf6078901467' }),
  voice('Ananya', 'hi', 'female', 'A native speaker of Hindi.',
    { path: 'voices/Hindi/Ananya_hi_F_1.embedding.npy', bytes: 896, sha256: 'f7acf756273d86131de701d51b25a7e0b3323d724b7e98a0c890fcf176f85a14' }),
  voice('Arjun', 'hi', 'male', 'A native speaker of Hindi.',
    { path: 'voices/Hindi/Arjun_hi_M_1.embedding.npy', bytes: 896, sha256: '9cb0eb4cc81b79acadedb173e1fbbc0203bf71ea9ae66e56bd76393386f25815' }),
  voice('Ginevra', 'it', 'female', 'A native speaker of Italian.',
    { path: 'voices/Italian/Ginevra_it_F_1.embedding.npy', bytes: 896, sha256: '950ecf44f57fd053effd83c65f7f35059df0dcd1bb99dbc197b6649507171621' }),
  voice('Lorenzo', 'it', 'male', 'A native speaker of Italian.',
    { path: 'voices/Italian/Lorenzo_it_M_1.embedding.npy', bytes: 896, sha256: 'a355bb33b907130985b74eae3fa05e4aa19d7fe7233f26c0416afad0726c2367' }),
  voice('Minjun', 'ko', 'male', 'A native speaker of Korean.',
    { path: 'voices/Korean/Minjun_ko_M_1.embedding.npy', bytes: 896, sha256: 'ab3d9c60c3f36080fd7e9eebd20c8ece42059236dd83f19980e5e4dbca94fc4e' }),
  voice('Seoyeon', 'ko', 'female', 'A native speaker of Korean.',
    { path: 'voices/Korean/Seoyeon_ko_F_1.embedding.npy', bytes: 896, sha256: 'dddb6aa68c3febe83ca656c959f4d78246c72e011cde72c3745d1a46a37d8345' }),
  voice('Haoran', 'zh', 'male', 'An energetic native speaker of Mandarin Chinese.',
    { path: 'voices/Mandarin Chinese/Haoran_zh-energetic_M_1.embedding.npy', bytes: 896, sha256: 'b056f91bcbf4ffda432459f8c6a80b37cdc98cd82fd296e29cf2584325809c6c' }),
  voice('Meilin', 'zh', 'female', 'An energetic native speaker of Mandarin Chinese.',
    { path: 'voices/Mandarin Chinese/Meilin_zh-energetic_F_1.embedding.npy', bytes: 896, sha256: '8430a2852291d874f327666d05bd15ee854a009cc54b9d3cdba9005d6bc7f59b' }),
  voice('Leonor', 'pt', 'female', 'A native speaker of Portuguese.',
    { path: 'voices/Portuguese/Leonor_pt_F_1.embedding.npy', bytes: 896, sha256: 'c4074805d713ac20444253f1b98f814b7f27c43b6ab29bb2f0feeaaae8f7e4b2' }),
  voice('Thiago', 'pt', 'male', 'A native speaker of Portuguese.',
    { path: 'voices/Portuguese/Thiago_pt_M_1.embedding.npy', bytes: 896, sha256: 'fd1eee487091ef60636fe08cbafc15133c34a3f697629e1057e749c5b9893dc0' }),
  voice('Rodrigo', 'es', 'male', 'A native speaker of Spanish.',
    { path: 'voices/Spanish/Rodrigo_es_M_1.embedding.npy', bytes: 896, sha256: '0305b7ab40d5d4a1df07ed7aa1c164f64ede1ac4b6250fa56383b4c3ae03e1e1' }),
  voice('Ximena', 'es', 'female', 'A native speaker of Spanish.',
    { path: 'voices/Spanish/Ximena_es_F_1.embedding.npy', bytes: 896, sha256: 'b9cc1284c52003705619b37f2c25c59e170d2c70650af39e5692b2fe91782bd6' }),
  voice('Chaitanya', 'te', 'male', 'A native speaker of Telugu.',
    { path: 'voices/Telugu/Chaitanya_te_M_1.embedding.npy', bytes: 896, sha256: 'ca818012cf5656d12eb3bccdfad4086831a6a892f8e7bf2277ca11bf921e5eb7' }),
  voice('Sravya', 'te', 'female', 'A native speaker of Telugu.',
    { path: 'voices/Telugu/Sravya_te_F_1.embedding.npy', bytes: 896, sha256: 'a62e330ccfe900dbc4caac3e57d661adf284da8c967072dbe91bab154df79c0f' }),
];
