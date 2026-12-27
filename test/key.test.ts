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
