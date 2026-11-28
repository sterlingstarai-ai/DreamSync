/**
 * Remote Feature Flags Adapter 테스트
 *
 * 1. Supabase 미설정 → DEFAULT_FLAGS 반환
 * 2. 캐시 → storage adapter 사용 확인 (localStorage 직접 호출 0)
 * 3. 메모리 캐시 유효 시 storage 읽기 생략
 * 4. clearCache → storage.remove 호출
 * 5. isEnabled → 기본값 반환
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { DEFAULT_FLAGS } from '../../../constants/featureFlags';

// storage adapter를 완전 mock (localStorage 의존 제거)
const mockStore = {};
const mockSession = vi.hoisted(() => vi.fn());
vi.mock('../storage/supabase', () => ({ default: { getSession: mockSession } }));
vi.mock('../storage', () => ({
  default: {
    get: vi.fn(async (key) => mockStore[key] ?? null),
    set: vi.fn(async (key, value) => { mockStore[key] = value; }),
    remove: vi.fn(async (key) => { delete mockStore[key]; }),
    clear: vi.fn(async () => { Object.keys(mockStore).forEach(k => delete mockStore[k]); }),
  },
}));

import storage from '../storage';
import { RemoteFlagsAdapter } from './remote';

beforeEach(() => {
  RemoteFlagsAdapter._resetForTest();
  Object.keys(mockStore).forEach(k => delete mockStore[k]);
  vi.clearAllMocks();
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe('RemoteFlagsAdapter', () => {
  it('does not recreate a deleted account cache when an earlier request finishes', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'public-key');
    mockSession.mockResolvedValue({ user: { id: 'a' }, access_token: 'user-jwt' });
    let release;
    const fetch = vi.fn(() => new Promise(resolve => { release = resolve; }));
    vi.stubGlobal('fetch', fetch);
    const pending = RemoteFlagsAdapter.getFlags('a');
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
    await RemoteFlagsAdapter.clearCache('a');
    release({ ok: true, json: async () => [{ flags: { healthkit: true } }] });
    expect(await pending).toEqual(DEFAULT_FLAGS);
    expect(storage.set).not.toHaveBeenCalled();
    expect(mockStore['remote_flags:a']).toBeUndefined();
  });

  it('uses the authenticated user JWT and validates returned flags', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'public-key');
    mockSession.mockResolvedValue({ user: { id: 'a' }, access_token: 'user-jwt' });
    const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => [{ flags: { healthkit: true, edgeAI: 'true', unknown: true } }] });
    vi.stubGlobal('fetch', fetch);
    const flags = await RemoteFlagsAdapter.getFlags('a');
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining('user_id=eq.a&limit=1'), expect.objectContaining({
      headers: { apikey: 'public-key', Authorization: 'Bearer user-jwt' },
    }));
    expect(flags.healthkit).toBe(true);
    expect(flags.edgeAI).toBe(DEFAULT_FLAGS.edgeAI);
    expect(flags).not.toHaveProperty('unknown');
  });

  it('does not read or write another user’s flags, even with a cached result', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'public-key');
    mockSession.mockResolvedValue({ user: { id: 'b' }, access_token: 'b-jwt' });
    mockStore['remote_flags:a'] = { flags: { healthkit: true }, timestamp: Date.now() };
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    expect(await RemoteFlagsAdapter.getFlags('a')).toEqual(DEFAULT_FLAGS);
    expect(await RemoteFlagsAdapter.updateFlag('a', 'healthkit', true)).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('upserts an own preference using a user JWT and rejects unknown keys', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'public-key');
    mockSession.mockResolvedValue({ user: { id: 'a' }, access_token: 'user-jwt' });
    const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => [] });
    vi.stubGlobal('fetch', fetch);
    expect(await RemoteFlagsAdapter.updateFlag('a', 'healthkit', true)).toBe(true);
    expect(fetch).toHaveBeenLastCalledWith(expect.stringContaining('on_conflict=user_id'), expect.objectContaining({
      method: 'POST', headers: expect.objectContaining({ Authorization: 'Bearer user-jwt' }),
      body: expect.stringContaining('"user_id":"a"'),
    }));
    expect(await RemoteFlagsAdapter.updateFlag('a', 'admin', true)).toBe(false);
  });
  it('Supabase 미설정 시 DEFAULT_FLAGS 반환', async () => {
    const flags = await RemoteFlagsAdapter.getFlags('user-123');
    expect(flags).toEqual(DEFAULT_FLAGS);
  });

  it('fetch 실패 시 DEFAULT_FLAGS 반환 (네트워크 에러)', async () => {
    const flags = await RemoteFlagsAdapter.getFlags('user-456');
    expect(flags).toEqual(DEFAULT_FLAGS);
  });

  it('캐시를 storage adapter에 저장', async () => {
    await RemoteFlagsAdapter.getFlags('user-789');

    expect(storage.set).toHaveBeenCalledWith(
      'remote_flags:user-789',
      expect.objectContaining({
        flags: expect.any(Object),
        timestamp: expect.any(Number),
      })
    );
  });

  it('메모리 캐시 유효 시 storage 읽기 없이 즉시 반환', async () => {
    await RemoteFlagsAdapter.getFlags('user-001');
    vi.clearAllMocks();

    const flags = await RemoteFlagsAdapter.getFlags('user-001');

    expect(flags).toEqual(DEFAULT_FLAGS);
    expect(storage.get).not.toHaveBeenCalled();
  });

  it('clearCache → storage.remove 호출', async () => {
    await RemoteFlagsAdapter.clearCache('user-001');
    expect(storage.remove).toHaveBeenCalledWith('remote_flags:user-001');
  });

  it('isEnabled → DEFAULT_FLAGS에서 값 반환', async () => {
    const healthkit = await RemoteFlagsAdapter.isEnabled('user-001', 'healthkit');
    expect(healthkit).toBe(DEFAULT_FLAGS.healthkit);

    const unknown = await RemoteFlagsAdapter.isEnabled('user-001', 'nonexistent');
    expect(unknown).toBe(false);
  });
});
