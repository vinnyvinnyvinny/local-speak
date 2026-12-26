import { startServer } from './server.js';

startServer().catch((err: unknown) => {
  console.error('[speak] Could not start:', err instanceof Error ? err.message : err);
  process.exit(1);
});
