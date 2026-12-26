// Adapted from Supertonic's Node.js example, https://github.com/supertone-oss-archive/supertonic
// MIT License, Copyright (c) 2025 Supertone Inc. See THIRD-PARTY-NOTICES.txt.
import { readFile } from 'fs/promises';
import * as ort from 'onnxruntime-node';
import { join } from 'path';
import type { Voice } from '../models.js';
import { writeNumbers } from '../numbers.js';
import { splitText } from '../text.js';
import type { EngineLoader, SpeechEngine, SpeechPart } from './types.js';

// Two was faster than four on a processor with two cores and four threads.
const SESSION_OPTIONS = { intraOpNumThreads: 2, interOpNumThreads: 1 };

// More steps are slower. The example uses 8, which barely kept ahead of playback on a small machine.
const STEPS = 5;
const SPEED = 1.05;
const PAUSE_SECONDS = 0.3;
const PASSAGE_CHARACTERS = 150;
// Each character says more in these.
const PASSAGE_CHARACTERS_DENSE = 60;
const DENSE_LANGUAGES = ['ja', 'ko'];

interface Settings {
  ae: { sample_rate: number; base_chunk_size: number };
  ttl: { chunk_compress_factor: number; latent_dim: number };
}

interface Style {
  ttl: ort.Tensor;
  dp: ort.Tensor;
}

const floats = (data: Float32Array, dims: number[]) => new ort.Tensor('float32', data, dims);
const ones = (count: number) => floats(new Float32Array(count).fill(1), [1, 1, count]);

function randomNormal(count: number): Float32Array {
  return Float32Array.from({ length: count }, () =>
    Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random()));
}

/** Tidies text into what the model was trained to read. */
export function prepare(text: string, language: string): string {
  const tidy = text
    .normalize('NFKD')
    .replace(/[०-९]/g, digit => String(digit.charCodeAt(0) - 0x966))
    .replace(/[–‑—]/g, '-')
    .replace(/[“”„]/g, '"')
    .replace(/[‘’´`]/g, "'")
    // The model marks languages with tags such as <en>, so typed text must not contain any.
    .replace(/[<>_[\]|/#→←]/g, ' ')
    .replace(/@/g, ' at ')
    .replace(/\s+/g, ' ')
    .replace(/ (?=[,.!?;:'])/g, '')
    .replace(/"{2,}/g, '"')
    .replace(/'{2,}/g, "'")
    .trim();
  const ended = /[.!?;:,'")}…。」』】〉》›»؟।]$/.test(tidy) ? tidy : `${tidy}.`;
  return `<${language}>${ended}</${language}>`;
}

class SupertonicEngine implements SpeechEngine {
  readonly sampleRate: number;
  private readonly samplesPerFrame: number;
  private readonly latentSize: number;

  constructor(
    private readonly dir: string,
    settings: Settings,
    /** The model's number for each character, or -1 for those it doesn't know. */
    private readonly characterIds: number[],
    private readonly durationPredictor: ort.InferenceSession,
    private readonly textEncoder: ort.InferenceSession,
    private readonly estimator: ort.InferenceSession,
    private readonly vocoder: ort.InferenceSession,
  ) {
    this.sampleRate = settings.ae.sample_rate;
    this.samplesPerFrame = settings.ae.base_chunk_size * settings.ttl.chunk_compress_factor;
    this.latentSize = settings.ttl.latent_dim * settings.ttl.chunk_compress_factor;
  }

  async *speak(text: string, voice: Voice, language: string): AsyncIterable<SpeechPart> {
    const style = await this.loadVoice(voice);
    const target = DENSE_LANGUAGES.includes(language) ? PASSAGE_CHARACTERS_DENSE : PASSAGE_CHARACTERS;
    let first = true;
    for (const passage of splitText(await writeNumbers(text, language), target, t => t.length)) {
      const spoken = await this.speakPassage(prepare(passage, language), style);
      const pause = first ? 0 : Math.round(PAUSE_SECONDS * this.sampleRate);
      const samples = new Float32Array(pause + spoken.length);
      samples.set(spoken, pause);
      first = false;
      yield { samples, cutOff: false };
    }
  }

  async dispose(): Promise<void> {
    await Promise.all([this.durationPredictor, this.textEncoder, this.estimator, this.vocoder].map(s => s.release()));
  }

  private async loadVoice(voice: Voice): Promise<Style> {
    const file = JSON.parse(await readFile(join(this.dir, voice.file.path), 'utf-8')) as
      Record<'style_ttl' | 'style_dp', { data: number[][][]; dims: number[] }>;
    const tensor = ({ data, dims }: { data: number[][][]; dims: number[] }) => floats(Float32Array.from(data.flat(2)), dims);
    return { ttl: tensor(file.style_ttl), dp: tensor(file.style_dp) };
  }

  private async speakPassage(text: string, style: Style): Promise<Float32Array> {
    // split() rather than spread, as the table covers only single UTF-16 units.
    const ids = text.split('').map(c => this.characterIds[c.charCodeAt(0)] ?? -1).filter(id => id >= 0);
    const textIds = new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]);
    const textMask = ones(ids.length);

    const [{ duration }, { text_emb: textEmbedding }] = [
      await this.durationPredictor.run({ text_ids: textIds, style_dp: style.dp, text_mask: textMask }),
      await this.textEncoder.run({ text_ids: textIds, style_ttl: style.ttl, text_mask: textMask }),
    ];
    const samples = Math.floor(((duration.data as Float32Array)[0] / SPEED) * this.sampleRate);
    const frames = Math.ceil(samples / this.samplesPerFrame);

    // Starts as noise, and each step brings it closer to speech.
    let latent = floats(randomNormal(this.latentSize * frames), [1, this.latentSize, frames]);
    for (let step = 0; step < STEPS; step++) {
      const output = await this.estimator.run({
        noisy_latent: latent,
        text_emb: textEmbedding,
        style_ttl: style.ttl,
        text_mask: textMask,
        latent_mask: ones(frames),
        total_step: floats(Float32Array.of(STEPS), [1]),
        current_step: floats(Float32Array.of(step), [1]),
      });
      latent = output['denoised_latent'] as typeof latent;
    }
    const { wav_tts: audio } = await this.vocoder.run({ latent });
    return (audio.data as Float32Array).slice(0, samples);
  }
}

export const loadSupertonic: EngineLoader = async (_model, dir) => {
  const json = async <T>(name: string) => JSON.parse(await readFile(join(dir, 'onnx', name), 'utf-8')) as T;
  const session = (name: string) => ort.InferenceSession.create(join(dir, 'onnx', name), SESSION_OPTIONS);
  return new SupertonicEngine(dir, ...await Promise.all([
    json<Settings>('tts.json'),
    json<number[]>('unicode_indexer.json'),
    session('duration_predictor.onnx'),
    session('text_encoder.onnx'),
    session('vector_estimator.onnx'),
    session('vocoder.onnx'),
  ]));
};
