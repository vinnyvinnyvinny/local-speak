#!/usr/bin/env node
import { Command } from 'commander';
import { readFileSync } from 'fs';
import { writeFile } from 'fs/promises';
import { request, type IncomingHttpHeaders } from 'http';
import { extname } from 'path';
import { text as readAll } from 'stream/consumers';
import { setTimeout as sleep } from 'timers/promises';
import { loadConfig } from './config.js';
import { FORMAT_NAMES } from './formats.js';

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf-8')) as { version: string };

const POLL_MS = 1000;

interface Reply {
  status: number;
  headers: IncomingHttpHeaders;
  body: Buffer;
}

/** An error answer from the service. */
class ServiceError extends Error {
  constructor(readonly code: string | undefined, message: string) {
    super(message);
  }
}

async function serviceUrl(): Promise<string> {
  const { host, port } = await loadConfig();
  // Listening on every address includes this one, but it is not an address to connect to.
  const address = host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host;
  return `http://${address.includes(':') ? `[${address}]` : address}:${port}`;
}

// Not fetch(), which gives up after five minutes without an answer. A long text can take longer.
async function call(method: string, path: string, body?: object): Promise<Reply> {
  const url = await serviceUrl();
  const reply = await new Promise<Reply>((resolve, reject) => {
    const outgoing = request(url + path, { method, headers: body && { 'content-type': 'application/json' } }, response => {
      const chunks: Buffer[] = [];
      response.on('data', (chunk: Buffer) => chunks.push(chunk));
      response.on('error', reject);
      response.on('end', () => resolve({ status: response.statusCode ?? 0, headers: response.headers, body: Buffer.concat(chunks) }));
    });
    outgoing.on('error', reject);
    outgoing.end(body && JSON.stringify(body));
  }).catch((err: NodeJS.ErrnoException) => {
    if (err.code === 'ECONNREFUSED') throw new Error(`Could not reach the service at ${url}. Is it running? Use: speak start`);
    throw new Error(`Lost contact with the service at ${url}: ${err.message}`);
  });
  if (reply.status >= 400) {
    let answer: { error?: string; code?: string } = {};
    try {
      answer = JSON.parse(reply.body.toString()) as typeof answer;
    } catch { /* not from this service */ }
    throw new ServiceError(answer.code, answer.error ?? `The service at ${url} answered ${reply.status}`);
  }
  return reply;
}

async function getJson<T>(path: string): Promise<T> {
  return JSON.parse((await call('GET', path)).body.toString()) as T;
}

interface ModelState {
  name: string;
  size_mb: number;
  licence: string;
  languages: string[];
  restrictions: string | null;
  licence_url: string;
  downloaded: boolean;
  downloading: boolean;
  download_error: string | null;
}
const getModels = () => getJson<{ default: string; models: ModelState[] }>('/models');

const program = new Command();

program
  .name('speak')
  .description('Local text-to-speech service')
  .version(version);

program
  .command('start')
  .description('Start the service')
  .action(async () => {
    const { startServer } = await import('./server.js');
    await startServer();
  });

program
  .command('health')
  .description('Check that the service is running')
  .action(async () => {
    console.log(JSON.stringify(await getJson('/health'), null, 2));
  });

program
  .command('models')
  .description('List models and whether they are downloaded')
  .action(async () => {
    const { default: defaultModel, models } = await getModels();
    for (const m of models) {
      const state = m.downloading ? 'downloading' : m.downloaded ? 'downloaded' : 'not downloaded';
      console.log(`${m.name}${m.name === defaultModel ? ' (default)' : ''}  ${m.size_mb} MB  ${m.languages.join(' ')}  ${m.licence}  ${state}`);
    }
  });

program
  .command('pull <model>')
  .description('Download a model, or check and repair one')
  .action(async (name: string) => {
    const about = (await getModels()).models.find(m => m.name === name);
    if (about?.restrictions && !about.downloaded) console.log(`${about.restrictions}\n${about.licence_url}\n`);
    try {
      await call('POST', `/models/${encodeURIComponent(name)}/pull`);
    } catch (err) {
      if (!(err instanceof ServiceError && err.code === 'download_in_progress')) throw err;
    }
    console.log(about?.downloaded ? `Checking the files of ${name}…` : `Downloading ${name}…`);
    for (;;) {
      const model = (await getModels()).models.find(m => m.name === name);
      if (!model?.downloading) {
        if (!model?.downloaded || model.download_error) {
          throw new Error(`Download failed: ${model?.download_error ?? 'it stopped before finishing'}`);
        }
        console.log(`${name} is ready.`);
        return;
      }
      await sleep(POLL_MS);
    }
  });

program
  .command('voices')
  .description('List voices')
  .option('-m, --model <model>', 'only this model\'s voices')
  .action(async ({ model }: { model?: string }) => {
    const { voices } = await getJson<{ voices: { id: string; model: string; locale: string | null; gender: string | null; description: string; default: boolean }[] }>(
      `/voices${model ? `?model=${encodeURIComponent(model)}` : ''}`);
    const width = Math.max(...voices.map(v => v.id.length));
    let shown = '';
    for (const v of voices) {
      if (v.model !== shown) console.log(`${shown && '\n'}${v.model}`);
      shown = v.model;
      const kind = [v.locale, v.gender].filter(Boolean).join(' ') || 'character';
      console.log(`  ${v.id.padEnd(width)}  ${kind.padEnd(12)}  ${v.default ? '(default) ' : ''}${v.description}`);
    }
  });

program
  .command('say [text]')
  .description('Save text as speech. Without any text, reads it from standard input')
  .requiredOption('-o, --output <file>', `audio file to write. Its ending sets the format: ${FORMAT_NAMES.map(f => `.${f}`).join(', ')}`)
  .option('-v, --voice <voice>', 'voice to use, from: speak voices')
  .option('-m, --model <model>', 'model to use, from: speak models')
  .option('-l, --language <code>', 'language of the text, such as de. Defaults to the model\'s first, English')
  .option('-f, --format <format>', 'format, if the file\'s ending does not say')
  .action(async (given: string | undefined, options: { output: string; voice?: string; model?: string; language?: string; format?: string }) => {
    const { output, voice, model, language } = options;
    const format = options.format ?? extname(output).slice(1).toLowerCase();
    if (!format) throw new Error(`Give ${output} an ending such as .wav or .mp3, or set --format`);
    const text = given ?? await readAll(process.stdin);
    const { headers, body } = await call('POST', '/speak', { text, voice, model, language, format });
    await writeFile(output, body);
    console.log(`Saved ${Number(headers['x-speak-duration-ms']) / 1000}s of speech to ${output}`);
  });

program.parseAsync().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
