// Runs the voice models in a child process (see speech-process.ts). Inference would otherwise hold
// up the HTTP server, and ending the process is what frees a model's memory.
import { ENGINES } from './engines/engines.js';
import type { EngineOptions, SpeechEngine } from './engines/types.js';
import { join } from 'path';
import { modelByName, modelDir, voiceById } from './models.js';
import { toPcm16 } from './wav.js';

export type WorkerRequest =
  /** `recording` is the voice to copy, if it isn't one of the model's own. */
  | { type: 'speak'; text: string; model: string; voice: string; recording: string | null; language: string; cacheDir: string; options: EngineOptions }
  | { type: 'cancel' };

export type WorkerReply =
  | { type: 'loaded' }
  | { type: 'audio'; pcm: Uint8Array; sampleRate: number; cutOff: boolean }
  | { type: 'done' }
  | { type: 'error'; message: string };

let current: { model: string; engine: SpeechEngine } | null = null;
let cancelled = false;
const reply = (message: WorkerReply) => { process.send?.(message); };

async function speak(request: Extract<WorkerRequest, { type: 'speak' }>): Promise<void> {
  const model = modelByName(request.model);
  const own = model && voiceById(model, request.voice);
  if (!model || !(request.recording || own)) throw new Error(`Unknown model or voice: ${request.model}, ${request.voice}`);
  const dir = modelDir(model, request.cacheDir);
  const voicePath = request.recording ?? join(dir, own!.file.path);

  if (current?.model !== model.name) {
    await current?.engine.dispose(); // only one model stays in memory
    current = null;
    const engine = await ENGINES[model.engine](model, dir, request.options);
    current = { model: model.name, engine };
  }
  reply({ type: 'loaded' });
  for await (const { samples, cutOff } of current.engine.speak(request.text, voicePath, request.language)) {
    if (cancelled) break;
    reply({ type: 'audio', pcm: toPcm16(samples), sampleRate: current.engine.sampleRate, cutOff });
  }
}

// Ctrl+C in a terminal reaches this process too. The parent ends it once the current job is done.
process.on('SIGINT', () => {});
// The parent has gone away, so do not outlive it.
process.on('disconnect', () => process.exit(0));

process.on('message', async (request: WorkerRequest) => {
  if (request.type === 'cancel') {
    cancelled = true;
    return;
  }
  cancelled = false;
  try {
    await speak(request);
    reply({ type: 'done' });
  } catch (err) {
    reply({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
});
