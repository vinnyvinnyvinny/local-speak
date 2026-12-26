import { spawn } from 'child_process';
import { PassThrough, type Readable } from 'stream';
import { buffer } from 'stream/consumers';
import type { Speech } from './speech-process.js';
import { toWav } from './wav.js';

interface Format {
  contentType: (sampleRate: number) => string;
  /** Whether it can be sent while the speech is still being made. */
  streams: boolean;
  /** How ffmpeg should write it. The others need no help. */
  ffmpegArgs?: string[];
}

export const FORMATS = {
  // The length comes first in a WAV file, so it can't be sent until the end is known.
  wav: { contentType: () => 'audio/wav', streams: false },
  mp3: {
    contentType: () => 'audio/mpeg',
    streams: true,
    // A pipe can't be rewound to fill in the Xing header, and players manage without one at a fixed bit rate.
    ffmpegArgs: ['-c:a', 'libmp3lame', '-b:a', '64k', '-write_xing', '0', '-flush_packets', '1', '-f', 'mp3'],
  },
  opus: { contentType: () => 'audio/ogg', streams: false, ffmpegArgs: ['-c:a', 'libopus', '-b:a', '32k', '-f', 'ogg'] },
  // 16-bit, little-endian.
  pcm: { contentType: sampleRate => `audio/pcm;rate=${sampleRate};channels=1`, streams: true },
} satisfies Record<string, Format>;

export type FormatName = keyof typeof FORMATS;

export const FORMAT_NAMES = Object.keys(FORMATS) as FormatName[];
export const STREAMING_FORMATS = FORMAT_NAMES.filter(name => FORMATS[name].streams);

export function isFormat(name: string): name is FormatName {
  return Object.hasOwn(FORMATS, name);
}

/** Turns PCM into another format as it arrives. */
export interface Encoder {
  write(pcm: Buffer): void;
  end(): void;
  /** Fails, rather than ending, if the audio is incomplete. */
  output: Readable;
  fail(err: Error): void;
}

function passThrough(): PassThrough {
  const output = new PassThrough();
  output.on('error', () => {}); // readers get it too; this only stops it being fatal when there are none
  return output;
}

function ffmpegEncoder(args: string[], signal?: AbortSignal): Encoder {
  const ffmpeg = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', ...args], { signal });
  const output = passThrough();
  let problem = '';
  ffmpeg.stdout.pipe(output, { end: false }); // only a good exit means it is complete
  ffmpeg.stderr.on('data', (chunk: Buffer) => { problem += chunk.toString(); });
  ffmpeg.on('error', err => output.destroy(signal?.aborted ? signal.reason as Error : err));
  ffmpeg.on('close', code => {
    if (code === 0) output.end();
    else output.destroy(new Error(`ffmpeg failed: ${problem.trim() || `exit code ${code}`}`));
  });
  ffmpeg.stdin.on('error', () => {}); // it stopped early, which 'close' reports
  return {
    write: pcm => { ffmpeg.stdin.write(pcm); },
    end: () => { ffmpeg.stdin.end(); },
    output,
    fail: err => {
      output.destroy(err);
      ffmpeg.kill();
    },
  };
}

/** For any format but WAV, which needs all of the audio at once. */
export function startEncoder(name: FormatName, sampleRate: number, signal?: AbortSignal, pcmRate = sampleRate): Encoder {
  const args = (FORMATS[name] as Format).ffmpegArgs
    ?? (pcmRate === sampleRate ? undefined : ['-ar', String(pcmRate), '-flush_packets', '1', '-f', 's16le']);
  if (args) {
    const input = ['-probesize', '32', '-f', 's16le', '-ar', String(sampleRate), '-ac', '1', '-i', 'pipe:0'];
    return ffmpegEncoder([...input, ...args, 'pipe:1'], signal);
  }
  const output = passThrough();
  return {
    write: pcm => { output.write(pcm); },
    end: () => { output.end(); },
    output,
    fail: err => { output.destroy(err); },
  };
}

let ffmpegFound = false;

/** Whether this format can be made here. Some need ffmpeg to be installed, as does changing the rate. */
export async function canEncode(name: FormatName, changingRate = false): Promise<boolean> {
  if (ffmpegFound || !(changingRate || (FORMATS[name] as Format).ffmpegArgs)) return true;
  ffmpegFound = await buffer(ffmpegEncoder(['-version']).output).then(() => true, () => false);
  return ffmpegFound;
}

export async function encode({ pcm, sampleRate }: Speech, name: FormatName, signal?: AbortSignal): Promise<Buffer> {
  if (name === 'wav') return toWav(pcm, sampleRate);
  const { write, end, output } = startEncoder(name, sampleRate, signal);
  pcm.forEach(write);
  end();
  return buffer(output);
}
