#!/usr/bin/env node
// Stands in for Zyphra's program. It keeps a note of its process and of each request in the file named by FAKE_ZONOS_LOG.
import { appendFileSync } from 'fs';
import { createServer } from 'http';

const note = entry => appendFileSync(process.env.FAKE_ZONOS_LOG, `${JSON.stringify(entry)}\n`);
note({ pid: process.pid, args: process.argv.slice(2), threads: process.env.ZONOS3_THREADS });
if (process.env.FAKE_ZONOS_FAILS) {
  console.error('model file is damaged');
  process.exit(1);
}
const server = createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  note({ url: req.url, body: body && JSON.parse(body) });
  if (req.headers.authorization !== `Bearer ${process.env.ZONOS3_ACCESS_TOKEN}`) return res.writeHead(401).end();
  if (req.url === '/v2/speakers') return res.end('{"id":"one"}');
  if (req.url === '/v2/speakers/one/embedding') return res.end('{"id":"one","embedding":[0.5,-1]}');
  if (body.includes('trouble')) return res.writeHead(400).end('{"detail":"no such voice"}');
  // Three numbers, in pieces that end partway through one.
  const audio = Buffer.from(Float32Array.of(0.25, -0.5, 1).buffer);
  res.write(audio.subarray(0, 5));
  setTimeout(() => res.end(audio.subarray(5)), 30);
});
server.listen(0, '127.0.0.1', () => console.log(`zonos3-server: listening on http://127.0.0.1:${server.address().port}  (studio: not built)`));
