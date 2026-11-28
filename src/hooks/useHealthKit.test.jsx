import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useHealthKit } from './useHealthKit';
import useAuthStore from '../store/useAuthStore';
import useSleepStore from '../store/useSleepStore';
import * as health from '../lib/health/healthkit';

vi.mock('./useFeatureFlags', () => ({ default: () => ({ isEnabled: () => true }) }));
vi.mock('../lib/health/healthkit', () => ({
  getHealthPlatform: vi.fn(() => 'healthkit'),
  checkHealthConnection: vi.fn(), requestHealthPermissions: vi.fn(), disconnectHealth: vi.fn(),
  syncHealthData: vi.fn(), getTodaySleepData: vi.fn(), getSleepData: vi.fn(),
}));
const summary = { date: '2026-09-08', totalSleepMinutes: 480, sleepQualityScore: 7, remMinutes: null, deepMinutes: null, hrvMs: null, source: 'healthkit', fetchedAt: '2026-09-08T00:00:00Z' };

beforeEach(() => {
  vi.clearAllMocks();
  useAuthStore.setState({ user: { id: 'health-user' } });
  useSleepStore.setState({ summaries: [] });
  health.checkHealthConnection.mockResolvedValue({ connected: false, lastSync: null });
  health.requestHealthPermissions.mockResolvedValue({ granted: true });
  health.disconnectHealth.mockResolvedValue(undefined);
  health.syncHealthData.mockResolvedValue({ success: true, syncedAt: new Date(), summaries: [summary] });
  health.getTodaySleepData.mockResolvedValue(summary);
});

describe('useHealthKit connection lifecycle', () => {
  it('imports sleep on the first connection without a stale disconnected guard', async () => {
    const { result } = renderHook(() => useHealthKit());
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    await act(() => result.current.connect());
    expect(result.current.isConnected).toBe(true);
    expect(result.current.todaySleep).toEqual(summary);
    expect(useSleepStore.getState().getSummaryByDate(summary.date, 'health-user')).toMatchObject({ source: 'healthkit', userId: 'health-user' });
  });
  it('disconnects the provider and clears the displayed state', async () => {
    health.checkHealthConnection.mockResolvedValue({ connected: true, lastSync: new Date().toISOString() });
    const { result } = renderHook(() => useHealthKit());
    await waitFor(() => expect(result.current.isConnected).toBe(true));
    await act(() => result.current.disconnect());
    expect(health.disconnectHealth).toHaveBeenCalledOnce();
    expect(result.current.isConnected).toBe(false);
    expect(result.current.todaySleep).toBeNull();
  });
  it('reports native support unavailable instead of accepting fake permissions', async () => {
    health.checkHealthConnection.mockResolvedValue({ connected: false, error: '이 빌드에는 연동이 없습니다.' });
    health.requestHealthPermissions.mockResolvedValue({ granted: false, reason: '이 빌드에는 연동이 없습니다.' });
    const { result } = renderHook(() => useHealthKit());
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.isSupported).toBe(false);
    await act(async () => { await expect(result.current.connect()).rejects.toThrow('연동이 없습니다'); });
    expect(health.syncHealthData).not.toHaveBeenCalled();
  });
  it('does not import an old account synchronization into a newly signed-in account', async () => {
    let complete;
    health.syncHealthData.mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
    const { result } = renderHook(() => useHealthKit());
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    let connecting;
    await act(async () => { connecting = result.current.connect().catch(error => error); });
    await act(async () => { useAuthStore.setState({ user: { id: 'new-user' } }); });
    await act(async () => { complete({ success: true, syncedAt: new Date(), summaries: [summary] }); await connecting; });
    expect(useSleepStore.getState().summaries).toEqual([]);
    await waitFor(() => expect(result.current.isConnected).toBe(false));
  });
});
