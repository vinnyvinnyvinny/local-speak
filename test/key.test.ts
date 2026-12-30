import { afterEach, describe, expect, it } from 'vitest';
import { noKeyWarning, readKeys } from '../src/access-level.js';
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

  it('without a main key, is needed for every request, and nobody can make changes', async () => {
    server = await buildServer({ ...await loadConfig(), apiKey: null, readApiKey: 'reader-key-2' });
    for (const url of ['/', '/health']) expect((await ask('GET', url)).status).toBe(200);
    expect((await ask('GET', '/access', 'reader-key-2')).body).toBe('{"access":"read_only"}');
    expect((await ask('GET', '/models', 'reader-key-2')).status).toBe(200);
    expect(await ask('DELETE', '/models/other', 'reader-key-2')).toMatchObject({ status: 403, code: 'read_only_key', body: expect.stringContaining('no main API key') });
    expect(await ask('GET', '/nothing-here', 'reader-key-2')).toMatchObject({ status: 404, code: 'not_found' });
    for (const key of [undefined, 'other']) {
      for (const url of ['/models', '/access', '/nothing-here']) expect((await ask('GET', url, key)).status).toBe(401);
      expect((await ask('DELETE', '/models/other', key)).status).toBe(401);
    }
  });

  it('the keys that the kit shares work beside its own of the same kind', async () => {
    server = await buildServer({ ...await loadConfig(), apiKey: 'own-main', readApiKey: 'own-reader', sharedApiKey: 'shared-main', sharedReadApiKey: 'shared-reader' });
    for (const [key, access, changing] of [['own-main', 'read_write', undefined], ['shared-main', 'read_write', undefined], ['own-reader', 'read_only', 'read_only_key'], ['shared-reader', 'read_only', 'read_only_key']] as const) {
      expect((await ask('GET', '/access', key)).body).toBe(`{"access":"${access}"}`);
      expect((await ask('GET', '/models', key)).status).toBe(200);
      const changed = await ask('DELETE', '/models/other', key);
      if (changing) expect(changed).toMatchObject({ status: 403, code: changing });
      else expect([401, 403]).not.toContain(changed.status);
      expect(changed.body).not.toMatch(/own-|shared-/);
    }
    for (const key of [undefined, 'other']) expect((await ask('GET', '/models', key)).status).toBe(401);
    for (const url of ['/', '/health']) expect((await ask('GET', url)).body).not.toMatch(/own-main|own-reader|shared-main|shared-reader/);
  });

  it('a shared key does not count for a kind that was turned off', async () => {
    server = await buildServer({ ...await loadConfig(), apiKey: 'own-main', readApiKey: null, sharedReadApiKey: 'shared-reader' });
    expect((await ask('GET', '/access', 'shared-reader')).status).toBe(401);
    await server.close();
    server = await buildServer({ ...await loadConfig(), apiKey: null, readApiKey: 'own-reader', sharedApiKey: 'shared-main' });
    expect((await ask('GET', '/access', 'shared-main')).status).toBe(401);
    await server.close();
    server = await buildServer({ ...await loadConfig(), apiKey: null, readApiKey: null, sharedApiKey: 'shared-main', sharedReadApiKey: 'shared-reader' });
    expect((await ask('GET', '/access')).body).toBe('{"access":"read_write"}');
  });

  it('shared keys are read from the settings, and a read-only one must differ from every main one', () => {
    const all = { API_KEY: 'a', READ_API_KEY: 'b', SHARED_API_KEY: 'c', SHARED_READ_API_KEY: 'd' };
    expect(readKeys(all)).toEqual({ apiKey: 'a', readApiKey: 'b', sharedApiKey: 'c', sharedReadApiKey: 'd' });
    // The kit passes on the shared ones as its own if those aren't set.
    expect(() => readKeys({ ...all, API_KEY: 'c', READ_API_KEY: 'd' })).not.toThrow();
    for (const wrong of [{ READ_API_KEY: 'c' }, { SHARED_READ_API_KEY: 'a' }, { SHARED_READ_API_KEY: 'c' }]) expect(() => readKeys({ ...all, ...wrong })).toThrow(/^READ_API_KEY must be different/);
    // An empty main key never opens the service: the shared one counts.
    expect(readKeys({ API_KEY: '', SHARED_API_KEY: 'c', OWN_KEYS: 'main' })).toMatchObject({ apiKey: 'c', sharedApiKey: 'c' });
    expect(readKeys({ API_KEY: '', READ_API_KEY: 'd', SHARED_READ_API_KEY: 'd', OWN_KEYS: 'main' })).toMatchObject({ apiKey: null, readApiKey: 'd' });
  });

  it('only the word "open" leaves the service without a key, and only instead of a main one', () => {
    const none = { apiKey: null, readApiKey: null, sharedApiKey: null, sharedReadApiKey: null };
    for (const API_KEY of ['open', 'OPEN']) expect(readKeys({ API_KEY, READ_API_KEY: 'b', SHARED_API_KEY: 'c', SHARED_READ_API_KEY: 'd' })).toEqual(none);
    // A tool's own key still counts if the shared one is "open".
    expect(readKeys({ API_KEY: 'a', SHARED_API_KEY: 'open' })).toEqual({ ...none, apiKey: 'a' });
    for (const name of ['READ_API_KEY', 'SHARED_READ_API_KEY']) expect(() => readKeys({ [name]: 'open' })).toThrow(`${name} can't be "open"`);
  });

  it('without a key, says so if others may connect, and refuses if it knows they can', () => {
    const say = (env: NodeJS.ProcessEnv, host = '0.0.0.0', others = 0) => noKeyWarning(env, readKeys(env), host, others);
    for (const BIND_ADDRESS of ['127.0.0.1', 'localhost', '::1', '[::1]']) expect(say({ BIND_ADDRESS })).toBeNull();
    expect(say({}, '127.0.0.1')).toBeNull();
    expect(say({})).toMatch(/^There is no key\. Anyone/);
    for (const BIND_ADDRESS of ['0.0.0.0', '192.168.1.5', '::', '127.example.com']) {
      expect(() => say({ BIND_ADDRESS })).toThrow(/^Other devices can connect/);
      expect(say({ BIND_ADDRESS, API_KEY: 'open' })).toContain('as API_KEY is "open"');
      for (const keys of [{ API_KEY: 'a' }, { READ_API_KEY: 'b' }, { API_KEY: '', SHARED_API_KEY: 'c' }]) expect(say({ BIND_ADDRESS, ...keys })).toBeNull();
      expect(say({ BIND_ADDRESS }, '0.0.0.0', 1)).toBeNull();
    }
  });

  it('is read from the settings, and must be different from the main key', async () => {
    const saved = { ...process.env };
    const load = (API_KEY: string) => {
      Object.assign(process.env, { API_KEY, READ_API_KEY: 'hush' });
      return loadConfig();
    };
    try {
      expect(await load('other')).toMatchObject({ apiKey: 'other', readApiKey: 'hush' });
      expect(await load('')).toMatchObject({ apiKey: null, readApiKey: 'hush' });
      await expect(load('hush')).rejects.toThrow(/^READ_API_KEY must be different(?!.*hush)/);
    } finally {
      process.env = saved;
    }
  });
});
