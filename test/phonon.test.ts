import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import * as ort from 'onnxruntime-node';
import { afterAll, expect, it } from 'vitest';
import { PhononEngine, type PhononTokenizer } from '../src/engines/phonon.js';

const folder = mkdtempSync(join(tmpdir(), 'speak-phonon-'));
const voice = join(folder, 'voice.bin');
writeFileSync(voice, Buffer.alloc(512 * 4)); // one frame
afterAll(() => rmSync(folder, { recursive: true }));

/** An engine whose model never finishes its first `silent` attempts. Each attempt's audio is its number. */
function engine(silent: number) {
  let attempts = 0;
  const model = {
    inputNames: [],
    run: async ({ input_ids: ids }: Record<string, ort.Tensor>) => {
      if (ids.dims[1] > 0) attempts++; // only the first step of an attempt has the text
      return {
        audio_latents: new ort.Tensor('float32', new Float32Array(32), [1, 1, 32]),
        eos_logits: new ort.Tensor('float32', new Float32Array(8).fill(attempts > silent ? 5 : 0), [1, 8]),
      };
    },
  };
  const decoder = {
    run: async () => ({
      audio_values: new ort.Tensor('float32', Float32Array.of(attempts), [1, 1]),
      audio_lengths: new ort.Tensor('int64', BigInt64Array.of(1n), [1]),
    }),
  };
  const tokenizer = { encode: (text: string) => text.split(' ').map(() => 1) };
  return new PhononEngine(
    tokenizer as unknown as PhononTokenizer, model as unknown as ort.InferenceSession, decoder as unknown as ort.InferenceSession,
  );
}

it.each([
  ['keeps a whole passage', 0, 1, false],
  ['tries a passage again if it was cut off', 1, 2, false],
  ['gives up after three attempts, and says so', 9, 3, true],
])('%s', async (_name, silent, attempt, cutOff) => {
  const parts = await Array.fromAsync(engine(silent).speak('Hello there.', voice));
  expect(parts).toEqual([{ samples: Float32Array.of(attempt), cutOff }]);
});
