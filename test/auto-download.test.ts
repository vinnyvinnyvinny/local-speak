import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { downloadUntilReady } from '../src/auto-download.js';

beforeEach(() => { vi.spyOn(console, 'log').mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });

it('tries again until the model is there, then stops', async () => {
  let attempts = 0;
  await downloadUntilReady(() => attempts === 3, async () => { attempts++; }, { retryMs: 1 });
  expect(attempts).toBe(3);
  expect(vi.mocked(console.log)).toHaveBeenCalledTimes(2);
});

it('does nothing if the model is already there', async () => {
  const download = vi.fn();
  await downloadUntilReady(() => true, download);
  expect(download).not.toHaveBeenCalled();
});

it('stops waiting when the service stops', async () => {
  const stop = new AbortController();
  const download = vi.fn(async () => { setTimeout(() => stop.abort(), 5); });
  await downloadUntilReady(() => false, download, { signal: stop.signal });
  expect(download).toHaveBeenCalledTimes(1);
});
