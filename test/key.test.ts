import { afterEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { keyRefusal, readKey } from '../src/key.js';
import { buildServer } from '../src/server.js';

describe('readKey', () => {
  it('treats unset and empty as none, and refuses keys that a header may not carry', () => {
    expect(readKey('API_KEY', undefined)).toBeNull();
    expect(readKey('API_KEY', '')).toBeNull();
    expect(readKey('API_KEY', 'a+/=1')).toBe('a+/=1');
    for (const value of [' ', 'two words', 'clé', 'line\nbreak']) {
      expect(() => readKey('API_KEY', value)).toThrow(/^API_KEY can only have/);
    }
  });
});

describe('keyRefusal', () => {
  it.each(['Bearer secret', 'bearer secret', 'Bearer  secret '])('allows "%s"', header => {
    expect(keyRefusal('secret', '/models', header)).toBeNull();
  });
  it.each([undefined, '', 'secret', 'Basic secret', 'Bearer', 'Bearer secre', 'Bearer secrets', 'Bearer SECRET', 'Bearer x secret'])('refuses "%s"', header => {
    expect(keyRefusal('secret', '/models', header)).toContain('API key');
  });
});

describe('server', () => {
  let server: ReturnType<typeof buildServer> | undefined;
  afterEach(() => server?.close());

  it('with a key, leaves only the page and /health open', async () => {
    server = buildServer({ ...await loadConfig(), apiKey: 'secret' });
    for (const url of ['/', '/health']) expect((await server.inject(url)).statusCode).toBe(200);
    for (const url of ['/models', '/nothing-here', '//health', '/health/']) {
      const refused = await server.inject(url);
      expect(refused.statusCode).toBe(401);
      expect(refused.headers['www-authenticate']).toBe('Bearer');
      expect(refused.body).not.toContain('secret');
    }
    expect((await server.inject({ url: '/models', headers: { authorization: 'Bearer wrong' } })).statusCode).toBe(401);
    expect((await server.inject({ url: '/models', headers: { authorization: 'Bearer secret' } })).statusCode).toBe(200);
    // A key doesn't let other sites in.
    expect((await server.inject({ url: '/models', headers: { authorization: 'Bearer secret', origin: 'https://evil.example' } })).statusCode).toBe(403);
  });

  it("answers in OpenAI's shape under /v1", async () => {
    server = buildServer({ ...await loadConfig(), apiKey: 'secret' });
    const refused = await server.inject('/v1/models');
    expect(refused.statusCode).toBe(401);
    expect(refused.json().error).toMatchObject({ code: 'invalid_api_key', type: 'invalid_request_error' });
  });

  it('without a key, needs none and ignores any that is sent', async () => {
    server = buildServer({ ...await loadConfig(), apiKey: null });
    expect((await server.inject('/models')).statusCode).toBe(200);
    expect((await server.inject({ url: '/models', headers: { authorization: 'Bearer unused' } })).statusCode).toBe(200);
  });
});

describe('read-only key', () => {
  let server: Awaited<ReturnType<typeof buildServer>> | undefined;
  afterEach(() => server?.close());
  const start = async () => (server = await buildServer({ ...await loadConfig(), apiKey: 'main-key-1', readApiKey: 'reader-key-2' }));
  const ask = async (method: 'GET' | 'HEAD' | 'POST' | 'DELETE', url: string, key?: string) => {
    const { statusCode, body } = await server!.inject({ method, url, ...(key && { headers: { authorization: `Bearer ${key}` } }) });
    const answer = body.startsWith('{') ? JSON.parse(body) as { code?: string; error?: { code?: string } } : {};
    return { status: statusCode, code: answer.code ?? answer.error?.code, body };
  };

  it.each([
    ['GET', '/status'],
    ['GET', '/models'],
    ['HEAD', '/models'],
    ['GET', '/voices'],
    ['POST', '/speak'],
    ['POST', '/v1/audio/speech'],
    ['GET', '/v1/models'],
  ] as const)('can use %s %s', async (method, url) => {
    await start();
    // Past the key, a request with nothing in it is refused for that.
    const answer = await ask(method, url, 'reader-key-2');
    expect([200, 400]).toContain(answer.status);
    expect(answer).toEqual(await ask(method, url, 'main-key-1'));
    expect((await ask(method, url)).status).toBe(401);
  });

  it.each([
    ['POST', '/voices'],
    ['DELETE', '/voices/x'],
    ['POST', '/models/other/pull'],
    ['DELETE', '/models/other'],
    ['POST', '/models/unload'],
  ] as const)("can't use %s %s", async (method, url) => {
    await start();
    const refused = await ask(method, url, 'reader-key-2');
    expect(refused).toMatchObject({ status: 403, code: 'read_only_key' });
    expect(refused.body).not.toMatch(/main-key-1|reader-key-2/);
    expect((await ask(method, url, 'main-key-1')).code).not.toBe('read_only_key');
    expect((await ask(method, url)).status).toBe(401);
  });

  it('says what each key allows, and answers as usual for an address that does not exist', async () => {
    await start();
    expect((await ask('GET', '/access', 'reader-key-2')).body).toBe('{"access":"read_only"}');
    expect((await ask('GET', '/access', 'main-key-1')).body).toBe('{"access":"read_write"}');
    expect((await ask('GET', '/access', 'other')).status).toBe(401);
    expect(await ask('GET', '/nothing-here', 'reader-key-2')).toMatchObject({ status: 404, code: 'not_found' });
    for (const url of ['/', '/health']) expect((await ask('GET', url)).body).not.toMatch(/main-key-1|reader-key-2/);
  });

  it('is refused if it protects nothing', async () => {
    const saved = { ...process.env };
    try {
      process.env['READ_API_KEY'] = 'hush';
      delete process.env['API_KEY'];
      await expect(loadConfig()).rejects.toThrow(/^READ_API_KEY needs API_KEY(?!.*hush)/);
      process.env['API_KEY'] = 'hush';
      await expect(loadConfig()).rejects.toThrow(/^READ_API_KEY must be different(?!.*hush)/);
      process.env['API_KEY'] = 'other';
      expect(await loadConfig()).toMatchObject({ apiKey: 'other', readApiKey: 'hush' });
    } finally {
      process.env = saved;
    }
  });
});
