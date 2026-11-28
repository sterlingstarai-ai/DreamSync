import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Network } from '@capacitor/network';
import storage from '../lib/adapters/storage';
import analytics from '../lib/adapters/analytics';
import useAuthStore from './useAuthStore';
import useDreamStore from './useDreamStore';
import useSettingsStore from './useSettingsStore';
import { clearQueue, disposeSyncQueue, enqueue, initSyncQueue } from '../lib/offline/syncQueue';
import { getSourceDeviceId } from '../lib/sync/metadata';

const mocks = vi.hoisted(() => ({ deleteAccount: vi.fn(), clearDeletedSession: vi.fn() }));
vi.mock('../lib/adapters/api', () => ({ getAPIAdapter: () => ({ name: 'supabase', ...mocks }) }));

const user = { id: 'a', email: 'private@example.test', name: '비공개 이름', passwordHash: 'synthetic-hash', passwordSalt: 'synthetic-salt', authProvider: 'local' };
const dream = { id: 'dream-a', userId: 'a', date: '2026-09-08', content: '비공개 꿈' };

beforeEach(async () => {
  vi.clearAllMocks();
  vi.stubEnv('VITE_BACKEND', 'local');
  Network.getStatus.mockResolvedValue({ connected: false });
  await disposeSyncQueue();
  await clearQueue();
  await initSyncQueue();
  useSettingsStore.getState().resetSettings();
  useAuthStore.setState({ user: { ...user }, token: 'synthetic-token', isAuthenticated: true, isLoading: false, signedOutLocally: false, pendingAccountDeletion: null, pendingMetadataByUser: { a: { name: '비공개 이름' } } });
  useDreamStore.setState({ dreams: [dream] });
  mocks.deleteAccount.mockResolvedValue({ success: true });
  mocks.clearDeletedSession.mockResolvedValue(undefined);
});
afterEach(() => vi.unstubAllEnvs());

describe('account deletion', () => {
  it('removes local credentials, records, queued content, settings and telemetry identity', async () => {
    const reset = vi.spyOn(analytics, 'reset');
    const deviceBefore = getSourceDeviceId();
    useSettingsStore.getState().setTheme('light');
    await enqueue({ entity: 'dreams', op: 'upsert', payload: dream, recordId: dream.id });
    await storage.set('remote_flags:a', { flags: { edgeAI: true } });
    expect(await useAuthStore.getState().deleteAccount()).toEqual({ success: true });
    expect(useAuthStore.getState()).toMatchObject({ user: null, token: null, isAuthenticated: false, pendingMetadataByUser: {} });
    expect(useDreamStore.getState().dreams).toEqual([]);
    expect(await storage.get('auth')).toBeNull();
    expect(await storage.get('settings')).toBeNull();
    expect(await storage.get('remote_flags:a')).toBeNull();
    expect(await storage.get('sync_queue')).toEqual([]);
    expect(useSettingsStore.getState().theme).toBe('dark');
    expect(reset).toHaveBeenCalled();
    expect(getSourceDeviceId()).not.toBe(deviceBefore);
    expect(mocks.deleteAccount).not.toHaveBeenCalled();
  });

  it('preserves the account and records when remote deletion fails', async () => {
    vi.stubEnv('VITE_BACKEND', 'supabase');
    useAuthStore.setState({ user: { ...user, authProvider: 'supabase' } });
    mocks.deleteAccount.mockRejectedValue(new Error('서버 연결 실패'));
    const result = await useAuthStore.getState().deleteAccount();
    expect(result).toMatchObject({ success: false, remoteDeleted: false, error: '서버 연결 실패' });
    expect(useAuthStore.getState()).toMatchObject({ user: { id: 'a' }, token: 'synthetic-token', isAuthenticated: true, signedOutLocally: false });
    expect(useDreamStore.getState().dreams).toEqual([dream]);
    expect(mocks.clearDeletedSession).not.toHaveBeenCalled();
  });

  it('clears a confirmed remote account while keeping only a content-free restoration fence', async () => {
    vi.stubEnv('VITE_BACKEND', 'supabase');
    useAuthStore.setState({ user: { ...user, authProvider: 'supabase' } });
    expect(await useAuthStore.getState().deleteAccount()).toEqual({ success: true });
    expect(mocks.deleteAccount).toHaveBeenCalledWith('a');
    expect(mocks.clearDeletedSession).toHaveBeenCalledWith('a');
    expect(await storage.get('auth')).toEqual({ state: { user: null, token: null, isAuthenticated: false, pendingMetadataByUser: {}, signedOutLocally: true, pendingAccountDeletion: null }, version: 2 });
    expect(await useAuthStore.getState().restoreSession()).toEqual({ mode: 'signed_out' });
  });

  it('resumes a persisted confirmed deletion after an app restart without another server request', async () => {
    vi.stubEnv('VITE_BACKEND', 'supabase');
    useAuthStore.setState({ user: { ...user, id: 'resumed-a', authProvider: 'supabase' }, pendingAccountDeletion: 'resumed-a', signedOutLocally: true });
    expect(await useAuthStore.getState().deleteAccount()).toEqual({ success: true });
    expect(mocks.deleteAccount).not.toHaveBeenCalled();
    expect(mocks.clearDeletedSession).toHaveBeenCalledWith('resumed-a');
  });

  it('retries local cleanup after confirmed remote deletion without deleting the server account twice', async () => {
    vi.stubEnv('VITE_BACKEND', 'supabase');
    useAuthStore.setState({ user: { ...user, authProvider: 'supabase' } });
    mocks.clearDeletedSession.mockRejectedValueOnce(new Error('device cleanup failed'));
    expect(await useAuthStore.getState().deleteAccount()).toMatchObject({ success: false, remoteDeleted: true });
    expect(useAuthStore.getState().isAuthenticated).toBe(true);
    expect((await storage.get('auth')).state.pendingAccountDeletion).toBe('a');
    expect(await useAuthStore.getState().deleteAccount()).toEqual({ success: true });
    expect(mocks.deleteAccount).toHaveBeenCalledTimes(1);
  });
});
