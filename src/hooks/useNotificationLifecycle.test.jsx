import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import useNotificationLifecycle from './useNotificationLifecycle';
import useAuthStore from '../store/useAuthStore';
import useSettingsStore from '../store/useSettingsStore';
import { applySchedules, cancelOwnedNotifications } from '../lib/notifications/scheduler';

const app = vi.hoisted(() => ({ addListener: vi.fn().mockResolvedValue({ remove: vi.fn().mockResolvedValue(undefined) }) }));
vi.mock('@capacitor/app', () => ({ App: app }));
vi.mock('../lib/notifications/scheduler', () => ({
  applySchedules: vi.fn().mockResolvedValue(true), cancelOwnedNotifications: vi.fn().mockResolvedValue(true),
}));
beforeEach(() => {
  globalThis.__setCapacitorPlatform('ios');
  vi.clearAllMocks();
  vi.spyOn(useAuthStore.persist, 'hasHydrated').mockReturnValue(true);
  vi.spyOn(useSettingsStore.persist, 'hasHydrated').mockReturnValue(true);
  useAuthStore.setState({ user: { id: 'user-a', name: '민수' }, isAuthenticated: true });
});
afterEach(() => vi.restoreAllMocks());

describe('notification account lifecycle', () => {
  it('cancels on sign-out even when the auth store retains the user profile', async () => {
    renderHook(() => useNotificationLifecycle(true));
    await waitFor(() => expect(applySchedules).toHaveBeenCalled());
    await act(async () => { useAuthStore.setState({ isAuthenticated: false }); });
    await waitFor(() => expect(cancelOwnedNotifications).toHaveBeenCalledOnce());
    expect(useAuthStore.getState().user.id).toBe('user-a');
    expect(applySchedules).toHaveBeenCalledTimes(1);
  });
  it('updates the account context when a new user signs in', async () => {
    renderHook(() => useNotificationLifecycle(true));
    await act(async () => { useAuthStore.setState({ user: { id: 'user-b' }, isAuthenticated: true }); });
    expect(applySchedules.mock.calls.at(-1)[1].userId).toBe('user-b');
  });
  it('reapplies disabled settings to clear pending reminders', async () => {
    const previous = useSettingsStore.getState().notifications;
    renderHook(() => useNotificationLifecycle(true));
    await act(async () => { useSettingsStore.getState().updateNotifications({ enabled: false }); });
    expect(applySchedules.mock.calls.at(-1)[0].enabled).toBe(false);
    await act(async () => { useSettingsStore.setState({ notifications: previous }); });
  });
  it('does not install native listeners before app initialization', () => {
    renderHook(() => useNotificationLifecycle(false));
    expect(applySchedules).not.toHaveBeenCalled();
    expect(app.addListener).not.toHaveBeenCalled();
  });
});
