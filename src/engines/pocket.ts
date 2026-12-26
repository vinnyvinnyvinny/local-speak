// Based on the example in KevinAHM/pocket-tts-onnx, a conversion of Kyutai's Pocket TTS, rewritten for
// Node.js. See THIRD-PARTY-NOTICES.txt.
import { readFile, writeFile } from 'fs/promises';
import * as ort from 'onnxruntime-node';
import { dirname, join } from 'path';
import { writeNumbers } from '../numbers.js';
import { splitText } from '../text.js';
import { readWav } from '../wav.js';
import { loadSentencePiece } from './sentencepiece.js';
import type { EngineLoader, SpeechEngine, SpeechPart } from './types.js';

// The model's own settings, from its example.
const PASSAGE_TOKENS = 50;
// Its example joins sentences up to 50, but the 8-bit files then repeat or skip words in some languages.
const JOIN_TOKENS = 30;
const PAUSE_SECONDS = 0.25;
const TEMPERATURE = 0.7;
const END_THRESHOLD = -4;
const SHORT_WORDS = 4;

// Sound is made from this many frames at a time. The first go sooner, so that speech starts quickly.
const FIRST_FRAMES = 2;
const LATER_FRAMES = 12;

interface StateEntry {
  dtype: 'float32' | 'int64' | 'bool';
  fill: string;
  input_name: string;
  output_name: string;
  shape: number[];
}

interface Bundle {
  sample_rate: number;
  frame_rate: number;
  latent_dim: number;
  conditioning_dim: number;
  model_recommended_frames_after_eos: number | null;
  flow_lm_state_manifest: StateEntry[];
  mimi_state_manifest: StateEntry[];
}

type State = Record<string, ort.Tensor>;

const floats = (data: Float32Array, dims: number[]) => new ort.Tensor('float32', data, dims);

function randomNormal(count: number, scale: number): Float32Array {
  return Float32Array.from({ length: count }, () =>
    scale * Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random()));
}

// The main model remembers this many positions, and copies them all for every frame. Most sentences need
// far fewer, so it is given room for only those. That is much faster, and the results are the same.
const POSITIONS = 1000;

/**
 * Lets the main model take a memory of any length. Nothing inside it depends on the length, but its inputs
 * and outputs are labelled with POSITIONS. This swaps each label for a name, which takes as many bytes.
 */
function withAnyMemoryLength(model: Buffer): Buffer {
  const fixed = Buffer.from([0x0a, 0x03, 0x08, 0xe8, 0x07]); // a dimension of 1000
  const named = Buffer.from([0x0a, 0x03, 0x12, 0x01, 0x4e]); // a dimension called N
  for (let at = model.indexOf(fixed); at !== -1; at = model.indexOf(fixed, at + named.length)) named.copy(model, at);
  return model;
}

/** Copies a memory into one with room for `positions`. */
function withRoomFor(state: State, positions: number): State {
  return Object.fromEntries(Object.entries(state).map(([name, tensor]) => {
    if (tensor.dims.length !== 5) return [name, tensor]; // not a memory
    const [parts, batch, used, ...rest] = tensor.dims;
    const width = rest.reduce((product, n) => product * n, 1);
    const from = tensor.data as Float32Array;
    const to = new Float32Array(parts * batch * positions * width).fill(NaN);
    for (let part = 0; part < parts * batch; part++) {
      to.set(from.subarray(part * used * width, (part + 1) * used * width), part * positions * width);
    }
    return [name, floats(to, [parts, batch, positions, ...rest])];
  }));
}

function startingState(manifest: StateEntry[], positions = POSITIONS): State {
  return Object.fromEntries(manifest.map(({ dtype, fill, input_name: name, shape: usual }) => {
    const shape = usual.map(n => (n === POSITIONS ? positions : n));
    const size = shape.reduce((product, n) => product * n, 1);
    if (dtype === 'int64') return [name, new ort.Tensor(dtype, new BigInt64Array(size).fill(fill === 'ones' ? 1n : 0n), shape)];
    if (dtype === 'bool') return [name, new ort.Tensor(dtype, new Uint8Array(size).fill(fill === 'ones' ? 1 : 0), shape)];
    return [name, floats(new Float32Array(size).fill(fill === 'nan' ? NaN : fill === 'ones' ? 1 : 0), shape)];
  }));
}

function nextState(manifest: StateEntry[], output: ort.InferenceSession.OnnxValueMapType): State {
  return Object.fromEntries(manifest.map(e => [e.input_name, output[e.output_name] as ort.Tensor]));
}

/** Tidies a passage into what the model was trained to read. */
export function preparePassage(text: string): string {
  const tidy = text
    .normalize('NFC')
    .replace(/[“”„«»]/g, '"')
    .replace(/[‘’´`]/g, "'")
    .replace(/…/g, '...')
    .replace(/\s*[–—]\s*/g, ', ')
    .replace(/;/g, ',')
    .replace(/[\p{Extended_Pictographic}\p{Cc}\s]+/gu, ' ')
    .trim();
  const capitalised = tidy.charAt(0).toUpperCase() + tidy.slice(1);
  return /[\p{L}\p{N}]$/u.test(capitalised) ? `${capitalised}.` : capitalised;
}

class PocketEngine implements SpeechEngine {
  readonly sampleRate: number;
  private lastVoice: { path: string; positions: number; state: State } | null = null;

  constructor(
    private readonly dir: string,
    /** Names the files that keep what this model has learned about a voice. */
    private readonly learnedAs: string,
    private readonly bundle: Bundle,
    private readonly encode: (text: string) => number[],
    /** Goes before every voice. */
    private readonly voiceStart: Float32Array,
    private readonly textConditioner: ort.InferenceSession,
    private readonly main: ort.InferenceSession,
    private readonly flow: ort.InferenceSession,
    private readonly decoder: ort.InferenceSession,
  ) {
    this.sampleRate = bundle.sample_rate;
  }

  async *speak(text: string, voicePath: string, language: string): AsyncIterable<SpeechPart> {
    const voice = await this.voiceState(voicePath);
    const readable = await writeNumbers(text.replace(/\s*@\s*/g, ' at '), language);
    const passages = splitText(readable, PASSAGE_TOKENS, t => this.encode(t).length, JOIN_TOKENS);
    for (const [i, passage] of passages.entries()) {
      if (i > 0) yield { samples: new Float32Array(Math.round(PAUSE_SECONDS * this.sampleRate)), cutOff: false };
      yield* this.speakPassage(preparePassage(passage), voice);
    }
  }

  async dispose(): Promise<void> {
    await Promise.all([this.textConditioner, this.main, this.flow, this.decoder].map(s => s.release()));
  }

  /** The model's memory after hearing the voice. */
  private async voiceState(path: string): Promise<{ positions: number; state: State }> {
    if (this.lastVoice?.path === path) return this.lastVoice;
    const heard = await this.learn(path);
    const size = this.bundle.conditioning_dim;
    const prompt = new Float32Array(size + heard.length);
    prompt.set(this.voiceStart);
    prompt.set(heard, size);
    const state = nextState(this.bundle.flow_lm_state_manifest, await this.main.run({
      ...startingState(this.bundle.flow_lm_state_manifest, prompt.length / size),
      sequence: floats(new Float32Array(0), [1, 0, this.bundle.latent_dim]),
      text_embeddings: floats(prompt, [1, prompt.length / size, size]),
    }));
    this.lastVoice = { path, positions: prompt.length / size, state };
    return this.lastVoice;
  }

  /** Listens to a recording. This takes the most memory, so the result is kept beside it for next time. */
  private async learn(path: string): Promise<Float32Array> {
    const saved = join(dirname(path), this.learnedAs);
    try {
      const file = await readFile(saved);
      return new Float32Array(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
    } catch { /* not heard before */ }
    const { samples } = readWav(await readFile(path));
    const encoder = await ort.InferenceSession.create(join(this.dir, 'mimi_encoder.onnx'), { enableCpuMemArena: false });
    try {
      const output = await encoder.run({ audio: floats(samples, [1, 1, samples.length]) });
      const heard = Float32Array.from(output[encoder.outputNames[0]].data as Float32Array);
      await writeFile(saved, Buffer.from(heard.buffer), { mode: 0o600 });
      return heard;
    } finally {
      await encoder.release();
    }
  }

  private async *speakPassage(text: string, voice: { positions: number; state: State }): AsyncIterable<SpeechPart> {
    const { flow_lm_state_manifest: manifest, latent_dim: latentSize, conditioning_dim: size } = this.bundle;
    const ids = this.encode(text);
    const maxFrames = Math.ceil((ids.length / 3 + 2) * this.bundle.frame_rate);
    const conditioned = await this.textConditioner.run({
      token_ids: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]),
    });
    const words = conditioned[this.textConditioner.outputNames[0]].data as Float32Array;
    let state = nextState(manifest, await this.main.run({
      ...withRoomFor(voice.state, voice.positions + ids.length + maxFrames),
      sequence: floats(new Float32Array(0), [1, 0, latentSize]),
      text_embeddings: floats(words, [1, ids.length, size]),
    }));

    const framesAfterEnd = this.bundle.model_recommended_frames_after_eos ?? (text.split(/\s+/).length <= SHORT_WORDS ? 5 : 3);
    const noText = floats(new Float32Array(0), [1, 0, size]);
    const [from, to] = [floats(Float32Array.of(0), [1, 1]), floats(Float32Array.of(1), [1, 1])];

    let decoderState = startingState(this.bundle.mimi_state_manifest);
    const decode = async (frames: Float32Array[]): Promise<Float32Array> => {
      const latent = new Float32Array(frames.length * latentSize);
      frames.forEach((frame, i) => latent.set(frame, i * latentSize));
      const output = await this.decoder.run({ ...decoderState, latent: floats(latent, [1, frames.length, latentSize]) });
      decoderState = nextState(this.bundle.mimi_state_manifest, output);
      return Float32Array.from(output[this.decoder.outputNames[0]].data as Float32Array);
    };

    let waiting: Float32Array[] = [];
    let wanted = FIRST_FRAMES;
    let previous = new Float32Array(latentSize).fill(NaN); // marks the start
    let end: number | null = null;
    for (let frame = 0; frame < maxFrames; frame++) {
      const output = await this.main.run({ ...state, sequence: floats(previous, [1, 1, latentSize]), text_embeddings: noText });
      state = nextState(manifest, output);
      if (end === null && (output['eos_logit'].data as Float32Array)[0] > END_THRESHOLD) end = frame;
      if (end !== null && frame >= end + framesAfterEnd) break;

      const noise = randomNormal(latentSize, Math.sqrt(TEMPERATURE));
      const direction = await this.flow.run({ c: output['conditioning'], s: from, t: to, x: floats(noise, [1, latentSize]) });
      const step = direction[this.flow.outputNames[0]].data as Float32Array;
      previous = noise.map((value, i) => value + step[i]);
      waiting.push(previous);
      if (waiting.length === wanted) {
        yield { samples: await decode(waiting), cutOff: false };
        waiting = [];
        wanted = LATER_FRAMES;
      }
    }
    yield { samples: waiting.length ? await decode(waiting) : new Float32Array(0), cutOff: end === null };
  }
}

export const loadPocket: EngineLoader = async (model, dir, { threads }) => {
  // It works in many small steps, which gain less from threads than the other models' few large ones.
  // Without the memory arena, it needs less than half the memory and is no slower.
  const options = { intraOpNumThreads: Math.max(1, Math.floor(threads / 2)), interOpNumThreads: 1, enableCpuMemArena: false };
  const session = (name: string) => ort.InferenceSession.create(join(dir, name), options);
  const mainSession = async () =>
    ort.InferenceSession.create(withAnyMemoryLength(await readFile(join(dir, 'flow_lm_main_int8.onnx'))), options);
  const [bundle, tokenizer, voiceStart, ...sessions] = await Promise.all([
    readFile(join(dir, 'bundle.json'), 'utf-8').then(json => JSON.parse(json) as Bundle),
    readFile(join(dir, 'tokenizer.model')),
    readFile(join(dir, 'bos_before_voice.npy')),
    session('text_conditioner.onnx'),
    mainSession(),
    session('flow_lm_flow_int8.onnx'),
    session('mimi_decoder_int8.onnx'),
  ]);
  const bytes = bundle.conditioning_dim * Float32Array.BYTES_PER_ELEMENT; // the numbers come after a header
  const start = new Float32Array(Uint8Array.from(voiceStart.subarray(-bytes)).buffer);
  const learnedAs = `${model.name}-${model.revision.slice(0, 8)}.learned`;
  return new PocketEngine(dir, learnedAs, bundle, loadSentencePiece(tokenizer), start, ...sessions);
};
