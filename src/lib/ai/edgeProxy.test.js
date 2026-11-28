import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { callAnthropic } from '../../../supabase/functions/ai-proxy/anthropic.ts';
import { handleRequest } from '../../../supabase/functions/ai-proxy/index.ts';
import { validateAnalysisResponse, validateForecastRequest, validateForecastResponse } from '../../../supabase/functions/ai-proxy/schemas.ts';
import { DreamAnalysisSchema, ForecastPredictionSchema } from './schemas';

const analysis = {
  symbols: [{ name: '바다', meaning: '넓은 감정의 흐름', frequency: 1 }],
  emotions: [{ name: '평온함', intensity: 5 }], themes: ['휴식'], intensity: 5,
  interpretation: '넓은 바다를 본 경험을 바탕으로 휴식의 필요성을 돌아볼 수 있어요.', actionSuggestion: '짧게 산책해 보세요.',
};
const forecast = { condition: 3, confidence: 40, summary: '최근 기록을 참고하면 무리 없이 쉬어가는 하루를 제안해요.', risks: [], suggestions: ['잠들기 전 화면을 잠시 꺼 보세요.'] };
const userId = 'b5d40fbb-4c91-4139-9f8b-6f16b1d3d026';
const response = data => new Response(JSON.stringify(data), { status: 200 });
const providerResponse = data => response({ stop_reason: 'tool_use', content: [{ type: 'tool_use', name: 'record_result', input: data }] });
let environment;
let requests;
let fetcher;

beforeEach(() => {
  environment = {
    ALLOWED_ORIGINS: 'https://dreamsync.test,capacitor://localhost',
    SUPABASE_URL: 'https://database.test', SUPABASE_ANON_KEY: 'public-test-key',
    SUPABASE_SERVICE_ROLE_KEY: 'server-test-key', ANTHROPIC_API_KEY: 'provider-test-key',
  };
  vi.stubGlobal('Deno', { env: { get: key => environment[key] } });
  requests = [];
  fetcher = vi.fn(async (url, options = {}) => {
    requests.push({ url, ...options });
    if (url.endsWith('/auth/v1/user')) return response({ id: userId });
    if (url.endsWith('/rpc/consume_ai_quota')) return response({ allowed: true });
    if (url.endsWith('/ai_audit_logs')) return new Response(null, { status: 201 });
    return providerResponse(analysis);
  });
  vi.stubGlobal('fetch', fetcher);
});
afterEach(() => vi.unstubAllGlobals());
const makeRequest = (url, options) => {
  const req = new Request(url, options);
  // happy-dom strips browser-forbidden Origin; the Edge runtime receives it.
  Object.defineProperty(req, 'headers', { value: new Headers(options.headers) });
  return req;
};
const request = (body = { type: 'analyzeDream', payload: { content: '어젯밤 넓은 바다에서 수영하는 꿈을 꾸었습니다.' } }, headers = {}) => makeRequest('https://edge.test', {
  method: 'POST', headers: { Origin: 'https://dreamsync.test', Authorization: 'Bearer access-token', ...headers },
  body: typeof body === 'string' ? body : JSON.stringify(body),
});

describe('Claude server integration', () => {
  it('sends the actual dream and returns schema-valid tool output', async () => {
    const result = await callAnthropic('analyzeDream', { content: '바다에서 수영했어요' }, { apiKey: 'test', fetcher });
    expect(DreamAnalysisSchema.safeParse(result).success).toBe(true);
    const sent = JSON.parse(requests[0].body);
    expect(sent.messages[0].content).toContain('바다에서 수영했어요');
    expect(sent.tool_choice).toEqual({ type: 'tool', name: 'record_result' });
    expect(sent.model).toBe('claude-sonnet-4-6');
  });
  it('supports forecast data and an explicit model override', async () => {
    fetcher.mockResolvedValue(providerResponse(forecast));
    const result = await callAnthropic('generateForecast', { recentCheckIns: [{ condition: 2 }] }, { apiKey: 'test', model: 'configured-model', fetcher });
    expect(ForecastPredictionSchema.safeParse(result).success).toBe(true);
    expect(JSON.parse(fetcher.mock.calls[0][1].body).model).toBe('configured-model');
  });
  it('fails without credentials instead of returning fabricated analysis', async () => {
    await expect(callAnthropic('analyzeDream', {}, {})).rejects.toMatchObject({ code: 'AI_UNAVAILABLE', status: 503 });
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('preserves upstream 429', async () => {
    fetcher.mockResolvedValue(new Response('private error', { status: 429 }));
    await expect(callAnthropic('analyzeDream', {}, { apiKey: 'test', fetcher })).rejects.toMatchObject({ code: 'AI_RATE_LIMIT', status: 429 });
  });
  it('never exposes the upstream response body on failure', async () => {
    fetcher.mockResolvedValue(new Response('secret dream/private API key', { status: 401 }));
    await expect(callAnthropic('analyzeDream', {}, { apiKey: 'test', fetcher })).rejects.not.toThrow(/secret|private/);
  });
  it.each([
    { stop_reason: 'max_tokens', content: [{ type: 'tool_use', name: 'record_result', input: analysis }] },
    { stop_reason: 'end_turn', content: [{ type: 'text', text: 'not a result' }] },
    { stop_reason: 'tool_use', content: [{ type: 'tool_use', name: 'record_result', input: { ...analysis, emotions: [null] } }] },
  ])('rejects incomplete or invalid provider output', async body => {
    fetcher.mockResolvedValue(response(body));
    await expect(callAnthropic('analyzeDream', {}, { apiKey: 'test', fetcher })).rejects.toMatchObject({ code: 'AI_PARSE_ERROR' });
  });
  it('aborts a slow provider request', async () => {
    fetcher.mockImplementation((_url, options) => new Promise((_resolve, reject) => {
      options.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
    }));
    await expect(callAnthropic('analyzeDream', {}, { apiKey: 'test', fetcher, timeoutMs: 1 })).rejects.toMatchObject({ status: 504 });
  });
});

describe('AI gateway boundaries', () => {
  it('authenticates, consumes persistent quota, calls provider, and audits metadata only', async () => {
    const result = await handleRequest(request());
    expect(result.status).toBe(200);
    expect((await result.json()).data).toEqual(analysis);
    expect(requests.map(item => item.url)).toEqual([
      'https://database.test/auth/v1/user', 'https://database.test/rest/v1/rpc/consume_ai_quota',
      'https://api.anthropic.com/v1/messages', 'https://database.test/rest/v1/ai_audit_logs',
    ]);
    const audit = JSON.parse(requests[3].body);
    expect(audit.user_id).toBe(userId);
    expect(audit.content_hash).toMatch(/^[a-f0-9]{16}$/);
    expect(audit.success).toBe(true);
    expect(JSON.stringify(audit)).not.toMatch(/바다|수영|interpretation|provider-test-key/);
  });
  it.each(['', '*', 'null'])('fails closed when origins are unsafe: %s', async origins => {
    environment.ALLOWED_ORIGINS = origins;
    const result = await handleRequest(request());
    expect(result.status).toBe(403);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('rejects an unlisted origin without reflecting it', async () => {
    const result = await handleRequest(request(undefined, { Origin: 'https://attacker.test' }));
    expect(result.status).toBe(403);
    expect(result.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });
  it('allows configured Capacitor preflight', async () => {
    const result = await handleRequest(makeRequest('https://edge.test', { method: 'OPTIONS', headers: { Origin: 'capacitor://localhost' } }));
    expect(result.status).toBe(204);
    expect(result.headers.get('Access-Control-Allow-Origin')).toBe('capacitor://localhost');
  });
  it('rejects invalid JSON before charging quota', async () => {
    expect((await handleRequest(request('not-json'))).status).toBe(400);
    expect(requests).toHaveLength(1);
  });
  it('rejects oversized requests before charging quota', async () => {
    expect((await handleRequest(request('x'.repeat(65537)))).status).toBe(413);
    expect(requests).toHaveLength(1);
  });
  it('rejects malformed payloads before charging quota', async () => {
    expect((await handleRequest(request({ type: 'generateForecast', payload: [] }))).status).toBe(400);
    expect(requests).toHaveLength(1);
  });
  it('does not call AI when the persistent quota is exhausted', async () => {
    fetcher.mockImplementation(async url => {
      if (url.endsWith('/auth/v1/user')) return response({ id: userId });
      if (url.endsWith('/rpc/consume_ai_quota')) return response({ allowed: false });
      return new Response(null, { status: 201 });
    });
    const result = await handleRequest(request());
    expect(result.status).toBe(429);
    expect(fetcher.mock.calls.some(([url]) => url.includes('anthropic.com'))).toBe(false);
    expect(JSON.parse(fetcher.mock.calls.at(-1)[1].body)).toMatchObject({ success: false, error_code: 'AI_RATE_LIMIT' });
  });
  it('fails closed if the quota database is unavailable', async () => {
    fetcher.mockImplementation(async url => url.endsWith('/auth/v1/user') ? response({ id: userId }) : new Response(null, { status: 503 }));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const result = await handleRequest(request());
    expect(result.status).toBe(503);
    expect(fetcher.mock.calls.some(([url]) => url.includes('anthropic.com'))).toBe(false);
    log.mockRestore();
  });
});

describe('server schemas mirror client boundaries', () => {
  it.each([null, [], { recentCheckIns: 'bad' }, { recentDreams: [null] }, { recentCheckIns: Array(15).fill({}) }, { avgCondition: Infinity }])('rejects malformed forecasts', payload => {
    expect(validateForecastRequest(payload).valid).toBe(false);
  });
  it('rejects malformed nested output without throwing', () => {
    expect(validateAnalysisResponse({ ...analysis, symbols: [null] }).valid).toBe(false);
    expect(validateAnalysisResponse({ ...analysis, symbols: [{ name: '물', meaning: '', frequency: -1 }] }).valid).toBe(false);
    expect(validateAnalysisResponse({ ...analysis, themes: [12] }).valid).toBe(false);
    expect(validateForecastResponse({ ...forecast, risks: [{}] }).valid).toBe(false);
  });
});
