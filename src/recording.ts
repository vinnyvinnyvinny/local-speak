import { spawn } from 'child_process';
import { RequestError } from './errors.js';

export const RECORDING_RATE = 24_000;
const MIN_SECONDS = 5;
/** Longer ones copied a voice no better, and need far more memory: 1.8 GB for 15 seconds, but 5.5 GB for 30. */
const MAX_SECONDS = 15;
const MIN_LOUDNESS = 0.003; // about -50 dB

// Playlists are left out on purpose: they can make ffmpeg open other files.
const CONTAINERS = 'wav,mp3,ogg,flac,aac,aiff,caf,matroska,webm,mov,mp4,m4a,3gp,amr,w64';

/** Reads a recording in any common format, as mono 16-bit PCM at RECORDING_RATE. */
export function readRecording(path: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const ffmpeg = spawn('ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-nostdin',
      '-protocol_whitelist', 'file', '-format_whitelist', CONTAINERS, '-i', path,
      '-vn', '-ac', '1', '-ar', String(RECORDING_RATE), '-t', String(MAX_SECONDS), '-f', 's16le', 'pipe:1',
    ], { stdio: ['ignore', 'pipe', 'ignore'] });
    const chunks: Buffer[] = [];
    ffmpeg.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
    ffmpeg.on('error', reject);
    ffmpeg.on('close', code => {
      if (code === 0) resolve(Buffer.concat(chunks));
      else reject(new RequestError(400, 'invalid_recording', 'The recording could not be read as audio'));
    });
  });
}

/** Throws if there isn't enough here to copy a voice from. */
export function checkRecording(pcm: Buffer): void {
  const samples = new Int16Array(pcm.buffer, pcm.byteOffset, Math.floor(pcm.length / 2));
  if (samples.length < MIN_SECONDS * RECORDING_RATE) {
    throw new RequestError(400, 'recording_too_short', `The recording must be at least ${MIN_SECONDS} seconds long. 10 to 15 seconds works well.`);
  }
  const power = samples.reduce((sum, s) => sum + (s / 32768) ** 2, 0) / samples.length;
  if (Math.sqrt(power) < MIN_LOUDNESS) {
    throw new RequestError(400, 'recording_too_quiet', 'The recording is almost silent. Record it again, closer to the microphone.');
  }
}
