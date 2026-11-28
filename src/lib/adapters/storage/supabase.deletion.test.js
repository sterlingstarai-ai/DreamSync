import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(), invoke: vi.fn(), stopAutoRefresh: vi.fn(), createClient: vi.fn(),
}));
vi.mock('@supabase/supabase-js', () => ({ createClient: mocks.createClient }));

let adapter;
beforeEach(async () => {
  vi.resetModules();
  vi.clearAllMocks();
  vi.stubEnv('VITE_SUPABASE_URL', 'https://test-project.supabase.co');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'synthetic-public-key');
  mocks.getSession.mockResolvedValue({ data: { session: { user: { id: 'a' }, access_token: 'synthetic-jwt' } }, error: null });
  mocks.invoke.mockResolvedValue({ data: { success: true }, error: null });
  mocks.stopAutoRefresh.mockResolvedValue(undefined);
  mocks.createClient.mockReturnValue({ auth: { getSession: mocks.getSession, stopAutoRefresh: mocks.stopAutoRefresh }, functions: { invoke: mocks.invoke } });
  adapter = (await import('./supabase')).default;
});
afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers(); });

describe('authenticated account deletion adapter', () => {
  it('uses the current JWT without trusting a target id in the endpoint body', async () => {
    expect(await adapter.deleteAccount('a')).toEqual({ success: true });
    expect(mocks.invoke).toHaveBeenCalledWith('delete-account', {
      body: {}, headers: { Authorization: 'Bearer synthetic-jwt' }, timeout: 15000,
    });
  });

  it('rejects changed or missing sessions before invoking deletion', async () => {
    await expect(adapter.deleteAccount('b')).rejects.toThrow('본인 계정');
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it('times out an unresponsive session without sending a late deletion request', async () => {
    vi.useFakeTimers();
    let release;
    mocks.getSession.mockReturnValue(new Promise(resolve => { release = resolve; }));
    const deletion = expect(adapter.deleteAccount('a')).rejects.toThrow('본인 인증 확인이 지연');
    await vi.advanceTimersByTimeAsync(8000);
    await deletion;
    release({ data: { session: { user: { id: 'a' }, access_token: 'late-jwt' } } });
    await Promise.resolve();
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it('does not erase SDK credentials when the server rejects deletion', async () => {
    mocks.invoke.mockResolvedValue({ data: { success: false }, error: new Error('offline') });
    await expect(adapter.deleteAccount('a')).rejects.toThrow('서버 계정 삭제를 확인하지 못했습니다');
    expect(mocks.stopAutoRefresh).not.toHaveBeenCalled();
  });

  it('erases only the project session and fences off late SDK writes after confirmed deletion', async () => {
    await adapter.deleteAccount('a');
    const sessionStorage = mocks.createClient.mock.calls[0][2].auth.storage;
    const key = 'sb-test-project-auth-token';
    sessionStorage.setItem(key, JSON.stringify({ user: { id: 'a', email: 'private@example.test' } }));
    sessionStorage.setItem(`${key}-user`, 'private profile');
    sessionStorage.setItem(`${key}-code-verifier`, 'private verifier');
    localStorage.setItem('unrelated-app', 'keep');
    await adapter.clearDeletedSession('a');
    expect(mocks.stopAutoRefresh).toHaveBeenCalledOnce();
    for (const name of [key, `${key}-user`, `${key}-code-verifier`]) expect(localStorage.getItem(name)).toBeNull();
    sessionStorage.setItem(key, 'late refresh credentials');
    expect(localStorage.getItem(key)).toBeNull();
    expect(sessionStorage.getItem(key)).toBeNull();
    localStorage.setItem(key, 'next-account-session');
    sessionStorage.removeItem(key);
    expect(localStorage.getItem(key)).toBe('next-account-session');
    expect(localStorage.getItem('unrelated-app')).toBe('keep');
  });
});
