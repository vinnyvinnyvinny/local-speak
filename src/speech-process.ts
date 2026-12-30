import { fork, type ChildProcess } from 'child_process';
import { extname } from 'path';
import { fileURLToPath } from 'url';
import type { EngineOptions } from './engines/types.js';
import type { WorkerReply, WorkerRequest } from './speech-worker.js';

// .ts when run from source, .js once built.
const EXTENSION = extname(import.meta.url);
const WORKER = fileURLToPath(new URL(`./speech-worker${EXTENSION}`, import.meta.url));
const KILL_AFTER_MS = 5000;

export interface SpeakRequest {
  text: string;
  model: string;
  voice: string;
  /** The recording to copy, if the voice isn't one of the model's own. */
  recording: string | null;
  language: string;
  cacheDir: string;
  /** Take effect when the model is next loaded. */
  options: EngineOptions;
  /** Seconds to keep the model afterwards. 0 unloads it at once, -1 never does. */
  modelTtl: number;
  /** Stops the job after the passage being spoken. speak() then rejects. */
  signal?: AbortSignal;
  onLoaded?: () => void;
  /** Called with each piece of audio as it is made. */
  onAudio?: (pcm: Buffer, sampleRate: number) => void;
}

export interface Speech {
  /** Mono 16-bit PCM, in order. */
  pcm: Buffer[];
  sampleRate: number;
  /** A passage reached the model's length limit, so its ending may be missing. */
  cutOff: boolean;
}

function run(child: ChildProcess, { signal, onLoaded, onAudio, modelTtl: _, ...request }: SpeakRequest): Promise<Speech> {
  return new Promise((resolve, reject) => {
    const speech: Speech = { pcm: [], sampleRate: 0, cutOff: false };
    const settle = (finish: () => void) => {
      child.off('message', onMessage);
      child.off('exit', onExit);
      child.off('error', onError);
      signal?.removeEventListener('abort', onAbort);
      finish();
    };
    const send = (message: WorkerRequest) => child.send(message, err => { if (err) onError(err); });
    const onMessage = (reply: WorkerReply) => {
      if (reply.type === 'loaded') {
        onLoaded?.();
      } else if (reply.type === 'audio') {
        const pcm = Buffer.from(reply.pcm);
        speech.pcm.push(pcm);
        speech.sampleRate = reply.sampleRate;
        onAudio?.(pcm, reply.sampleRate);
        if (reply.cutOff) {
          speech.cutOff = true;
          console.warn('[speak] A passage reached the length limit, so its ending may be missing');
        }
      } else if (reply.type === 'done') {
        settle(() => (signal?.aborted ? reject(signal.reason) : resolve(speech)));
      } else {
        settle(() => reject(new Error(reply.message)));
      }
    };
    const onExit = (code: number | null, killedBy: string | null) => settle(() => reject(new Error(
      `The voice model stopped unexpectedly (${killedBy ?? `exit code ${code}`})${killedBy === 'SIGKILL' ? '. It may have run out of memory' : ''}`,
    )));
    const onError = (err: Error) => settle(() => reject(err));
    const onAbort = () => send({ type: 'cancel' });

    child.on('message', onMessage);
    child.on('exit', onExit);
    child.on('error', onError);
    signal?.addEventListener('abort', onAbort);
    send({ type: 'speak', ...request });
  });
}

function terminate(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null || child.pid === undefined) return Promise.resolve();
  return new Promise(resolve => {
    const force = setTimeout(() => child.kill('SIGKILL'), KILL_AFTER_MS);
    child.once('exit', () => {
      clearTimeout(force);
      resolve();
    });
    child.kill('SIGTERM');
  });
}

/**
 * A voice model in a child process, so the HTTP server stays responsive while it works.
 * The process lives as long as the model should stay in memory: ending it is what unloads the model.
 * Callers must not overlap speak() calls.
 */
export class SpeechProcess {
  private child: ChildProcess | null = null;
  private currentModel: string | null = null;
  private idleTimer: NodeJS.Timeout | undefined;

  constructor(private readonly worker = WORKER) {}

  loadedModel(): string | null {
    return this.currentModel;
  }

  async speak(request: SpeakRequest): Promise<Speech> {
    clearTimeout(this.idleTimer);
    try {
      const child = this.ensureChild();
      return await run(child, {
        ...request,
        onLoaded: () => {
          this.currentModel = request.model;
          request.onLoaded?.();
        },
      });
    } finally {
      // Applies after failures too, so a failed job never leaves a model in memory.
      if (request.modelTtl === 0) await this.unload();
      else if (request.modelTtl > 0) this.scheduleUnload(request.modelTtl);
    }
  }

  async unload(): Promise<void> {
    clearTimeout(this.idleTimer);
    const child = this.child;
    this.child = null;
    this.currentModel = null;
    if (child) await terminate(child);
  }

  private ensureChild(): ChildProcess {
    if (this.child) return this.child;
    const child = fork(this.worker, {
      // ONNX Runtime otherwise sends usage events to Microsoft. It must be told before it starts.
      env: { ...process.env, ORT_DISABLE_TELEMETRY: '1' },
      serialization: 'advanced', // sends audio as bytes rather than as JSON
      execArgv: EXTENSION === '.ts' ? ['--import', 'tsx'] : [],
    });
    const forget = () => {
      if (this.child !== child) return;
      this.child = null;
      this.currentModel = null;
    };
    child.on('exit', forget);
    child.on('error', forget);
    this.child = child;
    return child;
  }

  private scheduleUnload(ttlSeconds: number): void {
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      console.log(`[speak] Idle for ${ttlSeconds}s, unloading the model`);
      void this.unload();
    }, ttlSeconds * 1000);
    this.idleTimer.unref();
  }
}
