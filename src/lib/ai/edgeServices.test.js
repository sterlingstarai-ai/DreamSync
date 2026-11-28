import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handleRequest as rateLimit } from '../../../supabase/functions/rate-limit/index.ts';
import { handleRequest as auditLog } from '../../../supabase/functions/audit-log/index.ts';

const userId = '9e3c70f6-dc51-44c1-a57d-d960cd9017c3';
let environment;
beforeEach(() => {
  environment = { SUPABASE_URL: 'https://database.test', SUPABASE_SERVICE_ROLE_KEY: 'server-key', RATE_LIMIT_SHARED_SECRET: 'rate-secret', AUDIT_LOG_SHARED_SECRET: 'audit-secret' };
  vi.stubGlobal('Deno', { env: { get: key => environment[key] } });
  vi.stubGlobal('fetch', vi.fn());
});
afterEach(() => vi.unstubAllGlobals());
const request = (body, header, secret) => new Request('https://service.test', {
  method: 'POST', headers: { [header]: secret }, body: JSON.stringify(body),
});

describe('persistent internal AI services', () => {
  it('denies public rate-limit calls when a shared secret is not configured', async () => {
    delete environment.RATE_LIMIT_SHARED_SECRET;
    const result = await rateLimit(request({ userId }, 'X-Rate-Limit-Secret', 'rate-secret'));
    expect(result.status).toBe(401);
    expect(fetch).not.toHaveBeenCalled();
  });
  it('uses the database quota result instead of an instance-local counter', async () => {
    fetch.mockResolvedValue(new Response(JSON.stringify({ allowed: false }), { status: 200 }));
    const result = await rateLimit(request({ userId }, 'X-Rate-Limit-Secret', 'rate-secret'));
    expect(result.status).toBe(429);
    expect(fetch.mock.calls[0][0]).toBe('https://database.test/rest/v1/rpc/consume_ai_quota');
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ p_user_id: userId });
  });
  it('fails closed on quota storage errors', async () => {
    fetch.mockResolvedValue(new Response(null, { status: 503 }));
    const result = await rateLimit(request({ userId }, 'X-Rate-Limit-Secret', 'rate-secret'));
    expect(result.status).toBe(503);
  });
  it('requires a configured audit shared secret', async () => {
    delete environment.AUDIT_LOG_SHARED_SECRET;
    const result = await auditLog(request({}, 'X-Audit-Log-Secret', 'audit-secret'));
    expect(result.status).toBe(401);
    expect(fetch).not.toHaveBeenCalled();
  });
  it('persists only validated metadata and strips sensitive input', async () => {
    fetch.mockResolvedValue(new Response(null, { status: 201 }));
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const result = await auditLog(request({ userId, action: 'analyzeDream', contentLength: 150, contentHash: 'abc123abc123abc1', latencyMs: 100, success: true, content: 'private dream', extra: { private: 'secret' } }, 'X-Audit-Log-Secret', 'audit-secret'));
    expect(result.status).toBe(200);
    const sent = JSON.parse(fetch.mock.calls[0][1].body);
    expect(sent).toMatchObject({ user_id: userId, content_length: 150, success: true });
    expect(JSON.stringify(sent)).not.toMatch(/private|secret|extra/);
    warning.mockRestore();
  });
  it('rejects nested or non-finite metadata before persistence', async () => {
    const result = await auditLog(request({ userId, action: 'analyzeDream', contentLength: 150, contentHash: {}, latencyMs: 100, success: true }, 'X-Audit-Log-Secret', 'audit-secret'));
    expect(result.status).toBe(400);
    expect(fetch).not.toHaveBeenCalled();
  });
});
