// Runs Zyphra's own program for the model, and talks to it over HTTP. The program listens only on this
// computer, and answers only to a password made up for the occasion.
import { spawn, type ChildProcess } from 'child_process';
import { randomBytes, randomUUID } from 'crypto';
import { once } from 'events';
import { readFile, writeFile } from 'fs/promises';
import { dirname, join } from 'path';
import { splitText } from '../text.js';
import type { EngineLoader, SpeechEngine, SpeechPart } from './types.js';
import { ZONOS_LANGUAGES } from './zonos-files.js';

export const ZONOS_PROGRAM_FILE = 'zonos3-server';
const SAMPLE_RATE = 44_100;
const PASSAGE_CHARACTERS = 250;
// Each character says more in these.
const PASSAGE_CHARACTERS_DENSE = 70;
const DENSE_LANGUAGES = ['ja', 'ko', 'zh', 'th'];
const PAUSE_SECONDS = 0.2;
const START_LIMIT_MS = 180_000;
const ILLEGAL_INSTRUCTION = 128 + 4;

// Runs a program for only as long as this process holds the other end of its input, so that it can't be
// left running, and holding gigabytes, however this process ends.
const LEASH = `
exec 3<&0
"$@" 3<&- </dev/null &
program=$!
{ cat <&3 >/dev/null; kill $program 2>/dev/null; } &
wait $program
`;

/** Wraps numbers in the file format the program expects: NumPy's. */
export function toNpy(values: number[]): Buffer {
  const description = `{'descr': '<f4', 'fortran_order': False, 'shape': (${values.length},), }`;
  const unpadded = 10 + description.length + 1;
  const header = `${description}${' '.repeat((64 - (unpadded % 64)) % 64)}\n`;
  const start = Buffer.from([0x93, 0x4e, 0x55, 0x4d, 0x50, 0x59, 1, 0, 0, 0]); // \x93NUMPY, version 1.0
  start.writeUInt16LE(header.length, 8);
  return Buffer.concat([start, Buffer.from(header, 'latin1'), Buffer.from(Float32Array.from(values).buffer)]);
}

/** Resolves with the program's address once it is ready. */
function whenReady(program: ChildProcess): Promise<string> {
  return new Promise((resolve, reject) => {
    // Only what it says while starting is kept, as later on it could include what people are saying.
    let said = '';
    const settle = (finish: () => void) => {
      clearTimeout(timer);
      program.stdout!.off('data', listen).resume();
      program.stderr!.off('data', listen).resume();
      program.off('exit', exited).off('error', reject);
      finish();
    };
    const listen = (chunk: Buffer) => {
      said = (said + chunk.toString()).slice(-4000);
      const address = /listening on (http:\/\/127\.0\.0\.1:\d+)/.exec(said);
      if (address) settle(() => resolve(address[1]));
    };
    const exited = (code: number | null) => settle(() => reject(new Error(code === ILLEGAL_INSTRUCTION
      ? 'This processor is too old for ZONOS3-Mini. Intel and AMD ones need AVX2, and ARM ones need dot product instructions.'
      : `ZONOS3-Mini's program could not start: ${said.trim().split('\n').at(-1) || `exit code ${code}`}`)));
    const timer = setTimeout(() => settle(() => reject(new Error('ZONOS3-Mini\'s program took too long to start'))), START_LIMIT_MS);
    program.stdout!.on('data', listen);
    program.stderr!.on('data', listen);
    program.on('exit', exited);
    program.on('error', reject);
  });
}

class ZonosEngine implements SpeechEngine {
  readonly sampleRate = SAMPLE_RATE;

  constructor(
    private readonly program: ChildProcess,
    private readonly address: string,
    private readonly password: string,
    /** Names the files that keep what this model has learned about a voice. */
    private readonly learnedAs: string,
  ) {}

  async *speak(text: string, voicePath: string, language: string): AsyncIterable<SpeechPart> {
    const voice = (await this.loadVoice(voicePath)).toString('base64');
    const target = DENSE_LANGUAGES.includes(language) ? PASSAGE_CHARACTERS_DENSE : PASSAGE_CHARACTERS;
    for (const [i, passage] of splitText(text, target, t => t.length).entries()) {
      if (i > 0) yield { samples: new Float32Array(Math.round(PAUSE_SECONDS * SAMPLE_RATE)), cutOff: false };
      yield* this.speakPassage(passage, voice, ZONOS_LANGUAGES[language]);
    }
  }

  async dispose(): Promise<void> {
    if (this.program.exitCode !== null || this.program.signalCode !== null) return;
    this.program.stdin!.end();
    await once(this.program, 'exit');
  }

  private async call(path: string, init: { method?: string; body?: object; session?: string; signal?: AbortSignal } = {}): Promise<Response> {
    const response = await fetch(this.address + path, {
      method: init.method ?? 'GET',
      headers: {
        authorization: `Bearer ${this.password}`,
        ...(init.body && { 'content-type': 'application/json' }),
        ...(init.session && { 'x-tts-session-id': init.session }),
      },
      body: init.body && JSON.stringify(init.body),
      signal: init.signal,
    });
    if (!response.ok) {
      const { detail } = await response.json().catch(() => ({})) as { detail?: unknown };
      throw new Error(typeof detail === 'string' ? detail : `ZONOS3-Mini's program answered ${response.status}`);
    }
    return response;
  }

  /** What the model knows about a voice: a short list of numbers, in a NumPy file. */
  private async loadVoice(path: string): Promise<Buffer> {
    if (path.endsWith('.npy')) return readFile(path);
    const saved = join(dirname(path), this.learnedAs);
    try {
      return await readFile(saved);
    } catch { /* not heard before */ }
    const session = randomUUID();
    const recording = (await readFile(path)).toString('base64');
    const { id } = await (await this.call('/v2/speakers', {
      method: 'POST', session, body: { speaker_audio_base64: recording, speaker_audio_name: 'recording.wav' },
    })).json() as { id: string };
    const { embedding } = await (await this.call(`/v2/speakers/${id}/embedding`, { session })).json() as { embedding: number[] };
    const learned = toNpy(embedding);
    await writeFile(saved, learned, { mode: 0o600 });
    return learned;
  }

  private async *speakPassage(text: string, voice: string, language: string): AsyncIterable<SpeechPart> {
    const stopped = new AbortController();
    try {
      const response = await this.call('/v2/generate', {
        method: 'POST',
        signal: stopped.signal,
        body: { text, language, stream: true, format: 'pcm', speaker_mode: 'embedding', speaker_embedding_base64: voice },
      });
      let left = Buffer.alloc(0); // pieces can end partway through a number
      for await (const chunk of response.body!) {
        const bytes = Buffer.concat([left, chunk as Uint8Array]);
        const whole = bytes.length - (bytes.length % Float32Array.BYTES_PER_ELEMENT);
        left = bytes.subarray(whole);
        if (whole) yield { samples: new Float32Array(Uint8Array.from(bytes.subarray(0, whole)).buffer), cutOff: false };
      }
    } finally {
      stopped.abort(); // if it was cancelled, the program stops too
    }
  }
}

export const loadZonos: EngineLoader = async (model, dir, { threads, zonosProgram, zonosGpu }) => {
  const password = randomBytes(24).toString('hex');
  const program = spawn('sh', [
    '-c', LEASH, 'sh', zonosProgram ?? join(dir, ZONOS_PROGRAM_FILE), join(dir, 'backbone-ptq.gguf'),
    '--zac', join(dir, 'zac-keep2.gguf'), '--spk-encoder', join(dir, 'spk-encoder.gguf'),
    '--host', '127.0.0.1', '--port', '0', '--batch', '1', zonosGpu ? '--gpu' : '--cpu',
  ], {
    env: { ...process.env, ZONOS3_ACCESS_TOKEN: password, ZONOS3_THREADS: String(threads), ZAC_THREADS: String(threads), SPK_THREADS: String(threads) },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  program.stdin.on('error', () => {}); // it has already gone
  const address = await whenReady(program).catch((err: unknown) => {
    program.stdin.end();
    throw err;
  });
  return new ZonosEngine(program, address, password, `${model.name}-${model.revision.slice(0, 8)}.learned`);
};
