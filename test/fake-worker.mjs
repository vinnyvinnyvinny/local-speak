// Stands in for speech-worker.ts. The text tells it what to do.
let cancelled = false;
process.on('disconnect', () => process.exit(0));
process.on('message', async ({ type, text }) => {
  if (type === 'cancel') { cancelled = true; return; }
  cancelled = false;
  if (text.startsWith('crash')) process.kill(process.pid, 'SIGKILL');
  if (text.startsWith('fail')) { process.send({ type: 'error', message: 'engine broke' }); return; }
  if (text === 'telemetry') { process.send({ type: 'error', message: `off=${process.env.ORT_DISABLE_TELEMETRY}` }); return; }
  process.send({ type: 'loaded' });
  for (let i = 0; i < (text.startsWith('long') ? 500 : 2) && !cancelled; i++) {
    process.send({ type: 'audio', pcm: Buffer.from([i, 0]), sampleRate: 1000, cutOff: text === 'cut off' && i === 0 });
    if (text.startsWith('long')) await new Promise(resolve => setTimeout(resolve, 10));
  }
  process.send({ type: 'done' });
});
