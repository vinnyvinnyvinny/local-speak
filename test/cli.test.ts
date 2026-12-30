import { spawn } from 'child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'http';
import type { AddressInfo } from 'net';
import { tmpdir } from 'os';
import { join } from 'path';
import { text } from 'stream/consumers';
import { fileURLToPath } from 'url';
import { afterEach, beforeEach, expect, it } from 'vitest';

const CLI = fileURLToPath(new URL('../src/cli.ts', import.meta.url));

/** Stands in for the service. */
let server: Server;
let answers: Record<string, (req: IncomingMessage, res: ServerResponse) => unknown>;
let dir: string;
let port: number;

const json = (status: number, body: object) => (_req: unknown, res: ServerResponse) => {
  res.statusCode = status;
  res.end(JSON.stringify(body));
};

function speak(args: string[], input = ''): Promise<{ code: number | null; out: string; err: string }> {
  const child = spawn(process.execPath, ['--import', 'tsx', CLI, ...args], {
    env: { ...process.env, PORT: String(port), HOST: '', NODE_EXTRA_CA_CERTS: '' },
  });
  child.stdin.end(input);
  return Promise.all([text(child.stdout), text(child.stderr), new Promise<number | null>(done => { child.on('close', done); })])
    .then(([out, err, code]) => ({ code, out, err }));
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'speak-cli-'));
  answers = {};
  server = createServer((req, res) => (answers[`${req.method} ${req.url}`] ?? json(404, { error: 'unexpected', code: 'x' }))(req, res));
  await new Promise<void>(resolve => { server.listen(0, '127.0.0.1', resolve); });
  port = (server.address() as AddressInfo).port;
});
afterEach(() => {
  server.close();
  rmSync(dir, { recursive: true });
});

it.each([
  ['the file\'s ending', ['-o', 'a.MP3'], 'mp3'],
  ['--format', ['-o', 'a', '-f', 'opus'], 'opus'],
])('say saves the audio, in the format from %s', async (_name, args, format) => {
  let sent: unknown;
  answers['POST /speak'] = async (req, res) => {
    sent = JSON.parse(await text(req));
    res.setHeader('x-speak-duration-ms', '1500');
    res.end('the audio');
  };
  const output = join(dir, args[1]);
  const result = await speak(['say', 'Hello', '-v', 'hugh', '-l', 'en', '-o', output, ...args.slice(2)]);
  expect(result).toEqual({ code: 0, out: `Saved 1.5s of speech to ${output}\n`, err: '' });
  expect(sent).toEqual({ text: 'Hello', voice: 'hugh', language: 'en', format });
  expect(readFileSync(output, 'utf-8')).toBe('the audio');
});

it('say warns when some of the text may be missing', async () => {
  answers['POST /speak'] = (_req, res) => {
    res.setHeader('x-speak-cut-off', 'true');
    res.end('the audio');
  };
  expect(await speak(['say', 'Hello', '-o', join(dir, 'a.wav')])).toMatchObject({ code: 0, err: expect.stringContaining('may be missing') });
});

it('say reads standard input, and saves nothing after an error', async () => {
  let sent: { text?: string } = {};
  answers['POST /speak'] = async (req, res) => {
    sent = JSON.parse(await text(req)) as typeof sent;
    json(503, { error: 'Not downloaded', code: 'model_not_downloaded' })(req, res);
  };
  const output = join(dir, 'a.wav');
  expect(await speak(['say', '-o', output], 'From a pipe')).toEqual({ code: 1, out: '', err: 'Not downloaded\n' });
  expect(sent.text).toBe('From a pipe');
  expect(existsSync(output)).toBe(false);
});

it.each([[null, 0], ['no network', 1]])('pull waits for a download already running, then reports how it ended (%s)', async (download_error, code) => {
  answers['POST /models/m/pull'] = json(409, { error: 'busy', code: 'download_in_progress' });
  let polls = 0;
  answers['GET /models'] = (req, res) => json(200, {
    default: 'm',
    // The first look is for the licence.
    models: [{ name: 'm', restrictions: 'No impersonation.', terms_url: 'https://l', downloading: ++polls < 3, downloaded: polls > 1 && !download_error, download_error }],
  })(req, res);
  const result = await speak(['pull', 'm']);
  expect(result.code).toBe(code);
  expect(polls).toBe(3);
  expect(result.out.indexOf('No impersonation.\nhttps://l')).toBe(0);
  expect(result.out + result.err).toContain(download_error ? 'Download failed: no network' : 'm is ready.');
});

it('pull says when it is only checking a model that is already there', async () => {
  answers['POST /models/m/pull'] = json(202, {});
  answers['GET /models'] = json(200, { default: 'm', models: [{ name: 'm', restrictions: 'Rules', downloaded: true, downloading: false }] });
  expect((await speak(['pull', 'm'])).out).toBe('Checking the files of m…\nm is ready.\n');
});

it('says so when the service is not running', async () => {
  server.close();
  const { code, err } = await speak(['health']);
  expect(code).toBe(1);
  expect(err).toContain('Is it running? Use: speak start');
});

it('add-voice sends the recording, but only with consent', async () => {
  const recording = join(dir, 'me.ogg');
  writeFileSync(recording, 'the recording');
  let sent = '';
  answers['POST /voices'] = async (req, res) => {
    sent = await text(req);
    json(201, { id: 'anna', name: 'Anna' })(req, res);
  };
  const refused = await speak(['add-voice', recording, '--name', 'Anna']);
  expect([refused.code, sent]).toEqual([1, '']);
  expect(refused.err).toContain('owner\'s consent');
  const result = await speak(['add-voice', recording, '--name', 'Anna', '--mine']);
  expect(result).toMatchObject({ code: 0, out: expect.stringContaining('--voice anna') });
  for (const part of ['name="consent"\r\n\r\nmine', 'name="name"\r\n\r\nAnna', 'filename="me.ogg"', 'the recording']) expect(sent).toContain(part);
});
