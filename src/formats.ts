import { spawn } from 'child_process';
import type { Speech } from './speech-process.js';
import { toWav } from './wav.js';

interface Format {
  contentType: string;
  /** How ffmpeg should write it. WAV needs no help. */
  ffmpegArgs?: string[];
}

export const FORMATS = {
  wav: { contentType: 'audio/wav' },
  // A pipe can't be rewound to fill in the Xing header, and players manage without one at a fixed bit rate.
  mp3: { contentType: 'audio/mpeg', ffmpegArgs: ['-c:a', 'libmp3lame', '-b:a', '64k', '-write_xing', '0', '-f', 'mp3'] },
  opus: { contentType: 'audio/ogg', ffmpegArgs: ['-c:a', 'libopus', '-b:a', '32k', '-f', 'ogg'] },
} satisfies Record<string, Format>;

export type FormatName = keyof typeof FORMATS;

export const FORMAT_NAMES = Object.keys(FORMATS) as FormatName[];

export function isFormat(name: string): name is FormatName {
  return Object.hasOwn(FORMATS, name);
}

function runFfmpeg(args: string[], input: Buffer[], signal?: AbortSignal): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const ffmpeg = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', ...args], { signal });
    const output: Buffer[] = [];
    let problem = '';
    ffmpeg.stdout.on('data', (chunk: Buffer) => output.push(chunk));
    ffmpeg.stderr.on('data', (chunk: Buffer) => { problem += chunk.toString(); });
    ffmpeg.on('error', err => reject(signal?.aborted ? signal.reason : err));
    ffmpeg.on('close', code => {
      if (code === 0) resolve(Buffer.concat(output));
      else reject(new Error(`ffmpeg failed: ${problem.trim() || `exit code ${code}`}`));
    });
    ffmpeg.stdin.on('error', () => {}); // it stopped early, which 'close' reports
    for (const part of input) ffmpeg.stdin.write(part);
    ffmpeg.stdin.end();
  });
}

let ffmpegFound = false;

/** Whether this format can be made here. All but WAV need ffmpeg to be installed. */
export async function canEncode(name: FormatName): Promise<boolean> {
  if (name === 'wav' || ffmpegFound) return true;
  ffmpegFound = await runFfmpeg(['-version'], []).then(() => true, () => false);
  return ffmpegFound;
}

export async function encode({ pcm, sampleRate }: Speech, name: FormatName, signal?: AbortSignal): Promise<Buffer> {
  const format: Format = FORMATS[name];
  if (!format.ffmpegArgs) return toWav(pcm, sampleRate);
  const input = ['-f', 's16le', '-ar', String(sampleRate), '-ac', '1', '-i', 'pipe:0'];
  return runFfmpeg([...input, ...format.ffmpegArgs, 'pipe:1'], pcm, signal);
}
