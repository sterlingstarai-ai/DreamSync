/** Authenticated AI gateway. Secrets and raw provider responses remain on the server. */
import { validateAnalyzeDreamRequest, validateForecastRequest } from './schemas.ts';
import type { AIProxyResponse } from './schemas.ts';
import { AIServiceError, callAnthropic } from './anthropic.ts';
import { consumeAIQuota, saveAuditEntry } from '../_shared/database.ts';

function corsHeaders(origin: string | null): Record<string, string> {
  return {
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, apikey, x-client-info',
    'Access-Control-Max-Age': '86400',
    ...(origin ? { 'Access-Control-Allow-Origin': origin } : {}),
    Vary: 'Origin',
  };
}

function jsonResponse(body: AIProxyResponse, status: number, origin: string | null): Response {
  return new Response(JSON.stringify(body), {
    status, headers: { ...corsHeaders(origin), 'Content-Type': 'application/json' },
  });
}

async function resolveUserId(authHeader: string): Promise<string | null> {
  const url = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  if (!url || !anonKey) return null;
  try {
    const response = await fetch(`${url}/auth/v1/user`, {
      headers: { apikey: anonKey, Authorization: authHeader }, signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return null;
    const user = await response.json().catch(() => null);
    return typeof user?.id === 'string' ? user.id : null;
  } catch {
    return null;
  }
}

async function readBody(req: Request): Promise<Record<string, unknown>> {
  const reader = req.body?.getReader();
  if (!reader) throw new AIServiceError('VALIDATION_ERROR', '요청 내용이 필요합니다.', 400);
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 65536) {
      await reader.cancel();
      throw new AIServiceError('VALIDATION_ERROR', '요청 내용이 너무 큽니다.', 413);
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try {
    const body = JSON.parse(new TextDecoder().decode(bytes));
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
    return body;
  } catch {
    throw new AIServiceError('VALIDATION_ERROR', '올바른 JSON 요청이 필요합니다.', 400);
  }
}

async function contentHash(text: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('').slice(0, 16);
}

export async function handleRequest(req: Request): Promise<Response> {
  const requestId = crypto.randomUUID();
  const start = performance.now();
  const origin = req.headers.get('Origin');
  const origins = (Deno.env.get('ALLOWED_ORIGINS') || '').split(',').map(value => value.trim()).filter(Boolean);
  const allowed = origins.length > 0 && !origins.includes('*') && !origins.includes('null')
    && (!origin || origins.includes(origin));
  const responseOrigin = allowed ? origin : null;
  const respond = (status: number, code: string, message: string) => jsonResponse({
    success: false, error: { code, message }, meta: { requestId, latencyMs: Math.round(performance.now() - start) },
  }, status, responseOrigin);
  if (!allowed) return respond(403, 'CORS_FORBIDDEN', 'Origin is not allowed');
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(origin) });
  if (req.method !== 'POST') return respond(405, 'METHOD_NOT_ALLOWED', 'POST only');

  let audit: Record<string, unknown> | null = null;
  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader || !/^Bearer\s+\S+$/i.test(authHeader)) return respond(401, 'AUTH_REQUIRED', '로그인이 필요합니다.');
    const userId = await resolveUserId(authHeader);
    if (!userId) return respond(401, 'AUTH_INVALID', '인증이 만료되었습니다. 다시 로그인해주세요.');
    const { type, payload } = await readBody(req);
    if (type !== 'analyzeDream' && type !== 'generateForecast') {
      return respond(400, 'VALIDATION_ERROR', '지원하지 않는 요청입니다.');
    }
    const validation = type === 'analyzeDream' ? validateAnalyzeDreamRequest(payload) : validateForecastRequest(payload);
    if (validation.valid === false) return respond(400, 'VALIDATION_ERROR', validation.error);
    const content = type === 'analyzeDream' ? (payload as { content: string }).content : JSON.stringify(payload);
    audit = { userId, action: type, contentLength: content.length, contentHash: await contentHash(content), success: false };
    if (!Deno.env.get('ANTHROPIC_API_KEY')) {
      throw new AIServiceError('AI_UNAVAILABLE', 'AI 서비스가 아직 설정되지 않았습니다.', 503);
    }
    let quota;
    try {
      quota = await consumeAIQuota(userId);
    } catch {
      throw new AIServiceError('AI_UNAVAILABLE', '요청 한도를 확인할 수 없습니다. 잠시 후 다시 시도해주세요.', 503);
    }
    if (!quota.allowed) throw new AIServiceError('AI_RATE_LIMIT', '요청 한도를 초과했습니다. 잠시 후 다시 시도해주세요.', 429);
    const data = await callAnthropic(type, payload as Record<string, unknown>, {
      apiKey: Deno.env.get('ANTHROPIC_API_KEY'), model: Deno.env.get('ANTHROPIC_MODEL'),
    });
    audit.success = true;
    return jsonResponse({ success: true, data, meta: { requestId, latencyMs: Math.round(performance.now() - start) } }, 200, origin);
  } catch (error) {
    const failure = error instanceof AIServiceError ? error : new AIServiceError('SERVER_ERROR', '요청을 처리할 수 없습니다. 잠시 후 다시 시도해주세요.', 500);
    if (audit) audit.errorCode = failure.code;
    return respond(failure.status, failure.code, failure.message);
  } finally {
    if (audit) {
      try {
        await saveAuditEntry({ ...audit, latencyMs: Math.round(performance.now() - start) });
      } catch {
        // Only an opaque request ID is logged; no provider error, dream text, or health data.
        console.error('[ai-proxy] Audit persistence failed', { requestId });
      }
    }
  }
}

if (import.meta.main) Deno.serve(handleRequest);
