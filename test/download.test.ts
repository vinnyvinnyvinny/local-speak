import { createHash } from 'crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'fs';
import { createServer, type RequestListener, type Server } from 'http';
import type { AddressInfo } from 'net';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { downloadModel } from '../src/download.js';
import { DEFAULT_MODEL, isModelDownloaded, modelDir, type KnownModel } from '../src/models.js';

const CONTENT: Record<string, string> = { 'a.json': 'first file', 'onnx/b.onnx': 'second file' };
const model: KnownModel = {
  ...DEFAULT_MODEL,
  repo: 'org/fake',
  revision: 'abc123',
  voices: [],
  files: Object.entries(CONTENT).map(([path, text]) =>
    ({ path, bytes: text.length, sha256: createHash('sha256').update(text).digest('hex') })),
};

let cache: string;
let server: Server;
let host: string;
let requested: string[];
let answer: RequestListener;
const contentFor = (url = '') => CONTENT[url.replace('/org/fake/resolve/abc123/', '')];
const pathOf = (file: string) => join(modelDir(model, cache), file);

beforeEach(async () => {
  cache = mkdtempSync(join(tmpdir(), 'speak-download-'));
  requested = [];
  answer = (req, res) => res.end(contentFor(req.url));
  server = createServer((req, res) => { requested.push(req.url!); answer(req, res); });
  await new Promise<void>(resolve => { server.listen(0, '127.0.0.1', resolve); });
  host = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(() => {
  server.closeAllConnections();
  server.close();
  rmSync(cache, { recursive: true });
});

it('downloads the pinned version of every file', async () => {
  expect(isModelDownloaded(model, cache)).toBe(false);
  await downloadModel(model, cache, { host, retryMs: 1 });
  expect(isModelDownloaded(model, cache)).toBe(true);
  expect(readFileSync(pathOf('onnx/b.onnx'), 'utf-8')).toBe('second file');
});

it('fetches a program from its own address, and makes it runnable', async () => {
  const [file] = model.files;
  const program = { ...file, path: 'my program', url: `${host}/org/fake/resolve/abc123/a.json`, executable: true };
  await downloadModel({ ...model, files: [program] }, cache, { host });
  expect(statSync(pathOf('my program')).mode & 0o111).toBe(0o111);
});

it('escapes awkward names, and looks in the model\'s own folder', async () => {
  CONTENT['part/a b.json'] = CONTENT['a.json'];
  answer = (req, res) => res.end(contentFor(decodeURIComponent(req.url!)));
  await downloadModel({ ...model, folder: 'part', files: [{ ...model.files[0], path: 'a b.json' }] }, cache, { host });
  expect(requested).toEqual(['/org/fake/resolve/abc123/part/a%20b.json']);
  delete CONTENT['part/a b.json'];
});

it('fetches only missing and damaged files', async () => {
  await downloadModel(model, cache, { host, retryMs: 1 });
  requested = [];
  await downloadModel(model, cache, { host, retryMs: 1 });
  expect(requested).toEqual([]);
  writeFileSync(pathOf('a.json'), 'FIRST file'); // same size
  await downloadModel(model, cache, { host, retryMs: 1 });
  expect(requested).toEqual(['/org/fake/resolve/abc123/a.json']);
  expect(readFileSync(pathOf('a.json'), 'utf-8')).toBe('first file');
});

it.each<[string, RequestListener, RegExp]>([
  ['the wrong contents', (_req, res) => res.end('not the file'), /arrived damaged/],
  ['an error', (_req, res) => { res.statusCode = 404; res.end(); }, /127\.0\.0\.1:\d+ answered 404/],
  ['nothing more', (_req, res) => { res.write('fir'); }, /No data received for 0\.1 seconds/],
  ['a cut connection', (_req, res) => { res.setHeader('content-length', 99); res.write('fir'); setTimeout(() => res.destroy(), 20); }, /terminated/],
])('keeps no file when the server sends %s', async (_name, listener, message) => {
  answer = listener;
  await expect(downloadModel(model, cache, { host, stallMs: 100, retryMs: 1 })).rejects.toThrow(message);
  expect(isModelDownloaded(model, cache)).toBe(false);
  for (const { path } of model.files) {
    expect(existsSync(pathOf(path)) || existsSync(`${pathOf(path)}.part`)).toBe(false);
  }
});

it('tries a file again after a passing problem', async () => {
  let failures = 2;
  answer = (req, res) => (failures-- > 0 ? res.destroy() : res.end(contentFor(req.url)));
  await downloadModel(model, cache, { host, retryMs: 1 });
  expect(isModelDownloaded(model, cache)).toBe(true);
});

it('keeps an old file when its replacement fails', async () => {
  mkdirSync(dirname(pathOf('a.json')), { recursive: true });
  writeFileSync(pathOf('a.json'), 'old');
  answer = (_req, res) => { res.statusCode = 500; res.end(); };
  await expect(downloadModel(model, cache, { host, retryMs: 1 })).rejects.toThrow();
  expect(readFileSync(pathOf('a.json'), 'utf-8')).toBe('old');
});
