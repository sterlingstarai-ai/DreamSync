/** Service-role requests stay inside Edge Functions. */
export async function databaseRequest(path: string, body: unknown): Promise<Response> {
  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) throw new Error('Server database configuration missing');
  const response = await fetch(`${url}/rest/v1/${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: key,
      Authorization: `Bearer ${key}`,
      Prefer: 'return=minimal',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error('Server database request failed');
  return response;
}

export async function consumeAIQuota(userId: string): Promise<{
  allowed: boolean;
  remaining: { minute: number; day: number };
  resetAt: { minute: string; day: string };
}> {
  const response = await databaseRequest('rpc/consume_ai_quota', { p_user_id: userId });
  const result = await response.json();
  if (typeof result?.allowed !== 'boolean') throw new Error('Invalid quota response');
  return result;
}

export async function saveAuditEntry(entry: Record<string, unknown>): Promise<void> {
  await databaseRequest('ai_audit_logs', {
    user_id: entry.userId,
    action: entry.action,
    content_length: entry.contentLength,
    content_hash: entry.contentHash,
    latency_ms: Math.round(Number(entry.latencyMs) || 0),
    success: entry.success,
    error_code: entry.errorCode ?? null,
  });
}
