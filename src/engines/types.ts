import type { KnownModel } from '../models.js';

export interface SpeechPart {
  /** Mono audio, from -1 to 1. */
  samples: Float32Array;
  /** The model reached its length limit before it finished speaking. */
  cutOff: boolean;
}

/** A loaded voice model, running in the current process. */
export interface SpeechEngine {
  readonly sampleRate: number;
  /** Speaks the text a sentence or two at a time. Calls must not overlap. */
  speak(text: string, voicePath: string, language: string): AsyncIterable<SpeechPart>;
  dispose(): Promise<void>;
}

/** Settings for the machine it runs on. */
export interface EngineOptions {
  /** Processor threads to use. */
  threads: number;
  supertonicSteps: number;
  /** The ZONOS3-Mini program to run instead of the downloaded one. */
  zonosProgram: string | null;
  /** Whether that program should use a graphics card. */
  zonosGpu: boolean;
}

export type EngineLoader = (model: KnownModel, dir: string, options: EngineOptions) => Promise<SpeechEngine>;
