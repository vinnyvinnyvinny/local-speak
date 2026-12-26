// Based on Phonon support in Hugging Face's transformers.js, rewritten to run the model directly.
// Apache License 2.0. See THIRD-PARTY-NOTICES.txt.
import { Tokenizer } from '@huggingface/tokenizers';
import { readFile } from 'fs/promises';
import * as ort from 'onnxruntime-node';
import { join } from 'path';
import type { Voice } from '../models.js';
import { spellOut, splitText } from '../text.js';
import type { EngineLoader, SpeechEngine, SpeechPart } from './types.js';

const SAMPLE_RATE = 24_000;
// Two was faster than four on a processor with two cores and four threads.
const SESSION_OPTIONS = { intraOpNumThreads: 2, interOpNumThreads: 1 };

// The rest are the model's own settings, from its config files.
const PASSAGE_TOKENS = 50;
const BLOCK_FRAMES = 8;
const FRAMES_PER_SECOND = 12.5;
const LATENT_SIZE = 32;
const VOICE_SIZE = 512;
const TEMPERATURE = 0.3;
const END_THRESHOLD = 4;
const FRAMES_AFTER_END = 1;
const FRAMES_AFTER_END_SHORT = 3;
const SHORT_WORDS = 4;

const floats = (data: Float32Array, dims: number[]) => new ort.Tensor('float32', data, dims);
const integers = (data: number[], dims: number[]) => new ort.Tensor('int64', BigInt64Array.from(data, BigInt), dims);

function randomNormal(count: number, scale: number): Float32Array {
  return Float32Array.from({ length: count }, () =>
    scale * Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random()));
}

export class PhononTokenizer {
  constructor(private readonly tokenizer: Tokenizer) {}

  static async load(dir: string): Promise<PhononTokenizer> {
    const [vocabulary, config] = await Promise.all(['tokenizer.json', 'tokenizer_config.json']
      .map(async name => JSON.parse(await readFile(join(dir, name), 'utf-8')) as object));
    return new PhononTokenizer(new Tokenizer(vocabulary, config));
  }

  encode(text: string): number[] {
    // Keep typed text from being taken for the model's control tokens, such as <|audio_bos|> and \0<s>.
    const plain = text.replace(/\p{Cc}/gu, ' ').replaceAll('<|', '< |');
    return this.tokenizer.tokenize(plain).flatMap((token: string) => {
      const id: number | undefined = this.tokenizer.token_to_id(token);
      if (id !== undefined) return [id];
      // Characters it doesn't know are spelled out as bytes.
      return [...new TextEncoder().encode(token)]
        .map((byte): number | undefined => this.tokenizer.token_to_id(`<0x${byte.toString(16).toUpperCase().padStart(2, '0')}>`))
        .filter(byteId => byteId !== undefined);
    });
  }
}

class PhononEngine implements SpeechEngine {
  readonly sampleRate = SAMPLE_RATE;
  private readonly cacheNames: string[];

  constructor(
    private readonly dir: string,
    private readonly tokenizer: PhononTokenizer,
    private readonly model: ort.InferenceSession,
    private readonly decoder: ort.InferenceSession,
  ) {
    this.cacheNames = model.inputNames.filter(name => name.startsWith('past_key_values.'));
  }

  async *speak(text: string, voice: Voice): AsyncIterable<SpeechPart> {
    const prompt = await this.loadVoice(voice);
    for (const passage of splitText(spellOut(text), PASSAGE_TOKENS, t => this.tokenizer.encode(t).length)) {
      yield await this.speakPassage(passage, prompt);
    }
  }

  async dispose(): Promise<void> {
    await Promise.all([this.model.release(), this.decoder.release()]);
  }

  private async loadVoice(voice: Voice): Promise<ort.Tensor> {
    const file = await readFile(join(this.dir, voice.file.path));
    const stored = new Float32Array(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
    // Stored one feature at a time, but the model wants one frame at a time.
    const frames = stored.length / VOICE_SIZE;
    const prompt = new Float32Array(stored.length);
    for (let feature = 0; feature < VOICE_SIZE; feature++) {
      for (let frame = 0; frame < frames; frame++) {
        prompt[frame * VOICE_SIZE + feature] = stored[feature * frames + frame];
      }
    }
    return floats(prompt, [1, frames, VOICE_SIZE]);
  }

  private async speakPassage(text: string, prompt: ort.Tensor): Promise<SpeechPart> {
    const ids = this.tokenizer.encode(text);
    const maxFrames = Math.ceil((ids.length / 3 + 2) * FRAMES_PER_SECOND);
    const framesAfterEnd = text.split(/\s+/).length <= SHORT_WORDS ? FRAMES_AFTER_END_SHORT : FRAMES_AFTER_END;

    let cache: Record<string, ort.Tensor> = Object.fromEntries(this.cacheNames.map(name =>
      [name, floats(new Float32Array(0), name.endsWith('audio_latents') ? [1, 0, LATENT_SIZE] : [1, 8, 0, 64])]));
    let latents: ort.Tensor | undefined;
    let seen = 0;
    let frames = 0;
    let end: number | null = null;

    while (frames < Math.min(end ?? maxFrames, maxFrames)) {
      const first = frames === 0;
      const steps = BLOCK_FRAMES + (first ? prompt.dims[1] + ids.length : 0);
      const output = await this.model.run({
        ...cache,
        input_ids: integers(first ? ids : [], [1, first ? ids.length : 0]),
        audio_prompt_latents: first ? prompt : floats(new Float32Array(0), [1, 0, VOICE_SIZE]),
        attention_mask: integers(new Array<number>(seen + steps).fill(1), [1, seen + steps]),
        position_ids: integers(Array.from({ length: steps }, (_, i) => seen + i), [1, steps]),
        noise: floats(randomNormal(BLOCK_FRAMES * LATENT_SIZE, Math.sqrt(TEMPERATURE)), [1, BLOCK_FRAMES, LATENT_SIZE]),
      });
      cache = Object.fromEntries(this.cacheNames.map(name => [name, output[name.replace('past_key_values', 'present')]]));
      latents = output['audio_latents']; // everything so far, not only this block
      seen += steps;
      if (end === null) {
        const endOffset = (output['eos_logits'].data as Float32Array).findIndex(score => score > END_THRESHOLD);
        if (endOffset !== -1) end = frames + endOffset + framesAfterEnd + 1;
      }
      frames += BLOCK_FRAMES;
    }

    const spoken = Math.min(frames, end ?? maxFrames, maxFrames);
    const audio = await this.decoder.run({ audio_latents: latents!, num_frames: integers([spoken], [1]) });
    const length = Number((audio['audio_lengths'].data as BigInt64Array)[0]);
    return { samples: (audio['audio_values'].data as Float32Array).slice(0, length), cutOff: end === null };
  }
}

export const loadPhonon: EngineLoader = async (_model, dir) => {
  const [tokenizer, model, decoder] = await Promise.all([
    PhononTokenizer.load(dir),
    // Not the 8-bit version (model_int8): it often falls silent partway and skips the rest.
    ort.InferenceSession.create(join(dir, 'onnx', 'model_q4.onnx'), SESSION_OPTIONS),
    ort.InferenceSession.create(join(dir, 'onnx', 'mimi_decoder_int8.onnx'), SESSION_OPTIONS),
  ]);
  return new PhononEngine(dir, tokenizer, model, decoder);
};
