import type { ModelFile } from '../models.js';

const RELEASE = 'https://github.com/vinnyvinnyvinny/local-speak/releases/download/zonos3-server-1';

const program = (computer: string, bytes: number, sha256: string): ModelFile =>
  ({ path: 'zonos3-server', url: `${RELEASE}/zonos3-server-${computer}`, bytes, sha256, executable: true });

/**
 * Zyphra's program that runs the model, as built by .github/workflows/zonos-program.yml, for each kind of
 * computer. The names are Node's platform and architecture.
 */
export const ZONOS_PROGRAMS: Partial<Record<string, ModelFile>> = {
  'linux-x64': program('linux-x64', 32455992, '82ad13c6bce705cbfcbd1ffa88138183c90b1a7ed7aa50fa453ccf185dcb617d'),
  'linux-arm64': program('linux-arm64', 27922208, 'b0780a36169b537c76391f48e9131dcc2cad4d28ed1dbc4553823279ec62aa04'),
  'darwin-arm64': program('darwin-arm64', 31598512, '8fd64ff680cc5ed496dc11d91ab678269002200b4c7a7446dbeafdfb462a591e'),
};
