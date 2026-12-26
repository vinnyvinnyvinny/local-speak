import { describe, expect, it } from 'vitest';
import { refusalReason } from '../src/access.js';

describe('refusalReason', () => {
  it.each(['localhost:9879', '127.0.0.1:9879', '[::1]:9879', 'host.docker.internal:9879', 'local-speak:9879', '172.17.0.1:9879', 'LOCALHOST'])(
    'allows Host %s without an Origin', host => {
      expect(refusalReason(host, undefined)).toBeNull();
    });

  it.each([undefined, '', 'evil.example', 'localhost.evil.example', '127.0.0.1.evil.example', 'a b'])(
    'refuses Host %s', host => {
      expect(refusalReason(host, undefined)).toContain('Host not allowed');
    });

  it.each([
    ['localhost:9879', 'http://localhost:9879'],
    ['192.168.1.20:9879', 'http://192.168.1.20:9879'], // own page, opened by address
    ['localhost:9879', 'http://127.0.0.1:3000'],
  ])('allows Host %s from Origin %s', (host, origin) => {
    expect(refusalReason(host, origin)).toBeNull();
  });

  it.each(['https://evil.example', 'http://203.0.113.5:9879', 'null', '', 'http://localhost.evil.example'])(
    'refuses Origin %s', origin => {
      expect(refusalReason('localhost:9879', origin)).toContain('not allowed');
    });

  it('allows extra hosts, ignoring case', () => {
    expect(refusalReason('speak.lan:9879', 'http://app.lan', ['Speak.lan', 'app.lan'])).toBeNull();
  });
});
