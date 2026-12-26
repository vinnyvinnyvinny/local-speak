const HEADER_BYTES = 44;
const BYTES_PER_SAMPLE = 2;

/** Mono audio from -1 to 1, as 16-bit PCM. */
export function toPcm16(samples: Float32Array): Buffer {
  const pcm = Buffer.alloc(samples.length * BYTES_PER_SAMPLE);
  samples.forEach((sample, i) => {
    pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, sample)) * 32767), i * BYTES_PER_SAMPLE);
  });
  return pcm;
}

export function durationMs(pcmBytes: number, sampleRate: number): number {
  return Math.round((pcmBytes / BYTES_PER_SAMPLE / sampleRate) * 1000);
}

/** Reads a file made by toWav(). */
export function readWav(file: Buffer): { samples: Float32Array; sampleRate: number } {
  const samples = new Float32Array((file.length - HEADER_BYTES) / BYTES_PER_SAMPLE);
  for (let i = 0; i < samples.length; i++) samples[i] = file.readInt16LE(HEADER_BYTES + i * BYTES_PER_SAMPLE) / 32768;
  return { samples, sampleRate: file.readUInt32LE(24) };
}

/** A complete WAV file from mono 16-bit PCM. */
export function toWav(pcm: Buffer[], sampleRate: number): Buffer {
  const dataBytes = pcm.reduce((sum, part) => sum + part.length, 0);
  const header = Buffer.alloc(HEADER_BYTES);
  header.write('RIFF', 0);
  header.writeUInt32LE(HEADER_BYTES - 8 + dataBytes, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16); // length of the format section
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // one channel
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * BYTES_PER_SAMPLE, 28);
  header.writeUInt16LE(BYTES_PER_SAMPLE, 32);
  header.writeUInt16LE(BYTES_PER_SAMPLE * 8, 34);
  header.write('data', 36);
  header.writeUInt32LE(dataBytes, 40);
  return Buffer.concat([header, ...pcm]);
}
