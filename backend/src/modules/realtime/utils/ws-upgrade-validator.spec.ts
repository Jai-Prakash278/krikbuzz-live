import { validateWsUpgradeRequest } from './ws-upgrade-validator';

const ALLOWED = ['http://localhost:5173'];

describe('validateWsUpgradeRequest', () => {
  it('accepts valid native client request without Origin header', () => {
    const res = validateWsUpgradeRequest('/ws?matchId=demo&since=0', undefined, ALLOWED);
    expect(res).toStrictEqual({ ok: true, matchId: 'demo', since: 0 });
  });

  it('defaults since to 0 when omitted', () => {
    const res = validateWsUpgradeRequest('/ws?matchId=demo', undefined, ALLOWED);
    expect(res).toStrictEqual({ ok: true, matchId: 'demo', since: 0 });
  });

  it('accepts allowed browser Origin and rejects disallowed Origin', () => {
    expect(
      validateWsUpgradeRequest('/ws?matchId=demo', 'http://localhost:5173', ALLOWED),
    ).toStrictEqual({ ok: true, matchId: 'demo', since: 0 });

    const denied = validateWsUpgradeRequest('/ws?matchId=demo', 'https://evil.example', ALLOWED);
    expect(denied.ok).toBe(false);
    if (!denied.ok) {
      expect(denied.statusCode).toBe(403);
    }
  });

  it('rejects non-exact paths', () => {
    for (const badPath of ['/api/ws?matchId=demo', '/ws/?matchId=demo', '/other?matchId=demo']) {
      const res = validateWsUpgradeRequest(badPath, undefined, ALLOWED);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.statusCode).toBe(404);
      }
    }
  });

  it('rejects missing/duplicate matchId and invalid/duplicate since', () => {
    const invalidUrls = [
      '/ws',
      '/ws?matchId=demo&matchId=other',
      '/ws?matchId=demo&since=-1',
      '/ws?matchId=demo&since=1.5',
      '/ws?matchId=demo&since=abc',
      '/ws?matchId=demo&since=1e2',
      '/ws?matchId=demo&since=1&since=2',
      '/ws?matchId=bad%20id!',
      '/ws?matchId=demo&since=99999999999999999999',
    ];
    for (const url of invalidUrls) {
      const res = validateWsUpgradeRequest(url, undefined, ALLOWED);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.statusCode).toBe(400);
      }
    }
  });
});
