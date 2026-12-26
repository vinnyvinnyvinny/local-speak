import type { KnownModel } from '../models.js';
import { loadPhonon } from './phonon.js';
import { loadSupertonic } from './supertonic.js';
import type { EngineLoader } from './types.js';

export const ENGINES: Record<KnownModel['engine'], EngineLoader> = {
  phonon: loadPhonon,
  supertonic: loadSupertonic,
};
