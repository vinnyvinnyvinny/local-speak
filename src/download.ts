import { createHash } from 'crypto';
import { createReadStream, createWriteStream } from 'fs';
import { chmod, mkdir, rename, rm } from 'fs/promises';
import { dirname, join } from 'path';
import { pipeline } from 'stream/promises';
import { setTimeout as sleep } from 'timers/promises';
import { allFiles, modelDir, type KnownModel, type ModelFile } from './models.js';

const STALL_MS = 60_000;
const PARALLEL_FILES = 4;
const ATTEMPTS = 3;
const RETRY_MS = 2000; // and twice that before the third

async function sha256(path: string): Promise<string> {
  const hash = createHash('sha256');
  await pipeline(createReadStream(path), hash);
  return hash.digest('hex');
}

async function isIntact(path: string, file: ModelFile): Promise<boolean> {
  try {
    return await sha256(path) === file.sha256;
  } catch {
    return false; // not there, or unreadable
  }
}

/** Gives a file its final name only once it has fully arrived and matches its checksum. */
async function downloadFile(url: string, path: string, file: ModelFile, cancelled: AbortSignal, stallMs: number): Promise<void> {
  const stalled = new AbortController();
  const signal = AbortSignal.any([cancelled, stalled.signal]);
  let timer: NodeJS.Timeout | undefined;
  const restartTimer = () => {
    clearTimeout(timer);
    timer = setTimeout(() => stalled.abort(new Error(`No data received for ${stallMs / 1000} seconds`)), stallMs);
  };

  const partial = `${path}.part`;
  await mkdir(dirname(path), { recursive: true });
  restartTimer();
  try {
    const response = await fetch(url, { signal });
    if (!response.ok || !response.body) {
      throw new Error(`${new URL(url).host} answered ${response.status} for ${file.path}`);
    }
    const hash = createHash('sha256');
    await pipeline(
      response.body,
      async function* (chunks: AsyncIterable<Uint8Array>) {
        for await (const chunk of chunks) {
          restartTimer();
          hash.update(chunk);
          yield chunk;
        }
      },
      createWriteStream(partial),
      { signal },
    );
    if (hash.digest('hex') !== file.sha256) throw new Error(`${file.path} arrived damaged. Try again.`);
    if (file.executable) await chmod(partial, 0o755);
    await rename(partial, path);
  } catch (err) {
    await rm(partial, { force: true });
    // The library reports only that it was aborted, not why.
    throw stalled.signal.aborted ? stalled.signal.reason : err;
  } finally {
    clearTimeout(timer);
  }
}

/** Fetches whatever is missing or damaged, so running it again resumes or repairs a download. */
export async function downloadModel(
  model: KnownModel,
  cacheDir: string,
  { host = 'https://huggingface.co', stallMs = STALL_MS, retryMs = RETRY_MS } = {},
): Promise<void> {
  const dir = modelDir(model, cacheDir);
  const waiting = allFiles(model);
  const failed = new AbortController();

  const worker = async () => {
    for (let file = waiting.shift(); file && !failed.signal.aborted; file = waiting.shift()) {
      const path = join(dir, file.path);
      if (await isIntact(path, file)) continue;
      const place = [model.folder, file.path].filter(Boolean).join('/').split('/').map(encodeURIComponent).join('/');
      const url = file.url ?? `${host}/${model.repo}/resolve/${model.revision}/${place}`;
      for (let attempt = 1; ; attempt++) {
        try {
          await downloadFile(url, path, file, failed.signal, stallMs);
          break;
        } catch (err) {
          if (attempt === ATTEMPTS || failed.signal.aborted) throw err;
          await sleep(retryMs * attempt);
        }
      }
    }
  };
  // When one file fails, stop the others, and wait for them so that nothing is still writing afterwards.
  let failure: unknown;
  await Promise.all(Array.from({ length: PARALLEL_FILES }, () => worker().catch((err: unknown) => {
    failure ??= err;
    failed.abort();
  })));
  if (failure) throw failure;
}

export async function deleteModel(model: KnownModel, cacheDir: string): Promise<void> {
  await rm(modelDir(model, cacheDir), { recursive: true, force: true });
}
