import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Network } from '@capacitor/network';

const mocks = vi.hoisted(() => ({
  bootstrapRemoteAccount: vi.fn(),
  api: {
    name: 'supabase',
    isConfigured: vi.fn(),
    signUp: vi.fn(),
    signIn: vi.fn(),
    signOut: vi.fn(),
    getSession: vi.fn(),
    updateUserMetadata: vi.fn(),
  },
}));

vi.mock('../lib/adapters/api', () => ({
  getAPIAdapter: () => mocks.api,
}));

vi.mock('../lib/sync/bootstrap', () => ({
  bootstrapRemoteAccount: (...args) => mocks.bootstrapRemoteAccount(...args),
}));

import useAuthStore from './useAuthStore';

function supabaseAuthData({ id, email }) {
  return {
    user: {
      id,
      email,
      created_at: '2026-03-07T08:00:00.000Z',
      user_metadata: {},
    },
    session: {
      access_token: `${id}-token`,
      user: {
        id,
        email,
        created_at: '2026-03-07T08:00:00.000Z',
        user_metadata: {},
      },
    },
  };
}

describe('useAuthStore remote auth bootstrap', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_BACKEND', 'supabase');
    useAuthStore.getState().reset();
    vi.clearAllMocks();
    mocks.api.isConfigured.mockReturnValue(true);
    mocks.api.signOut.mockResolvedValue(undefined);
    mocks.bootstrapRemoteAccount.mockResolvedValue({ mode: 'noop' });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('does not promote a previous Supabase user into the next remote login', async () => {
    useAuthStore.setState({
      user: {
        id: 'remote-a',
        email: 'a@example.com',
        authProvider: 'supabase',
        settings: { theme: 'light' },
      },
      isAuthenticated: false,
    });
    mocks.api.signIn.mockResolvedValue(supabaseAuthData({
      id: 'remote-b',
      email: 'b@example.com',
    }));

    const result = await useAuthStore.getState().signIn({
      email: 'b@example.com',
      password: 'password123',
    });

    expect(result.success).toBe(true);
    expect(mocks.bootstrapRemoteAccount).toHaveBeenCalledWith({
      previousUserId: null,
      allowLocalPromotion: false,
      nextUserId: 'remote-b',
    });
    expect(useAuthStore.getState().user.id).toBe('remote-b');
    expect(useAuthStore.getState().user.settings.theme).toBe('dark');
  });

  it('allows local guest data promotion into a real remote account', async () => {
    useAuthStore.setState({
      user: {
        id: 'guest-local',
        email: 'guest@dreamsync.app',
        authProvider: 'local',
        settings: { theme: 'light' },
      },
      isAuthenticated: false,
    });
    mocks.api.signUp.mockResolvedValue(supabaseAuthData({
      id: 'remote-real',
      email: 'real@example.com',
    }));

    const result = await useAuthStore.getState().signUp({
      email: 'real@example.com',
      password: 'password123',
      name: 'Real User',
    });

    expect(result.success).toBe(true);
    expect(mocks.bootstrapRemoteAccount).toHaveBeenCalledWith({
      previousUserId: 'guest-local',
      allowLocalPromotion: true,
      nextUserId: 'remote-real',
    });
    expect(useAuthStore.getState().user.settings.theme).toBe('light');
  });

  it('does not persist authenticated state when bootstrap fails', async () => {
    mocks.api.signIn.mockResolvedValue(supabaseAuthData({
      id: 'remote-b',
      email: 'b@example.com',
    }));
    mocks.bootstrapRemoteAccount.mockRejectedValue(new Error('bootstrap failed'));

    const result = await useAuthStore.getState().signIn({
      email: 'b@example.com',
      password: 'password123',
    });

    expect(result).toEqual({ success: false, error: 'bootstrap failed' });
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
    expect(useAuthStore.getState().user).toBeNull();
    expect(mocks.api.signOut).toHaveBeenCalled();
  });
});

describe('Supabase email confirmation', () => {
  it('keeps the guest account until email confirmation establishes a session', async () => {
    vi.stubEnv('VITE_BACKEND', 'supabase');
    vi.clearAllMocks();
    mocks.api.isConfigured.mockReturnValue(true);
    const guest = { id: 'guest-local', email: 'guest@dreamsync.app', authProvider: 'local' };
    useAuthStore.setState({ user: guest, isAuthenticated: false, token: null });
    mocks.api.signUp.mockResolvedValue({ user: { id: 'new-user', email: 'new@example.com' }, session: null });
    try {
      const result = await useAuthStore.getState().signUp({ email: 'new@example.com', password: 'password123' });
      expect(result).toEqual({ success: true, requiresEmailConfirmation: true, email: 'new@example.com' });
      expect(useAuthStore.getState().user).toEqual(guest);
      expect(useAuthStore.getState().isAuthenticated).toBe(false);
      expect(mocks.bootstrapRemoteAccount).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
    }
  });
});


describe('remote session and profile persistence', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_BACKEND', 'supabase');
    vi.clearAllMocks();
    useAuthStore.getState().reset();
    Network.getStatus.mockResolvedValue({ connected: true });
    mocks.api.isConfigured.mockReturnValue(true);
    mocks.api.updateUserMetadata.mockResolvedValue({});
    mocks.bootstrapRemoteAccount.mockResolvedValue({ mode: 'noop' });
  });
  afterEach(() => vi.unstubAllEnvs());

  it('clears app authentication when Supabase no longer has a session', async () => {
    useAuthStore.setState({ user: { id: 'a', authProvider: 'supabase' }, token: 'expired', isAuthenticated: true });
    mocks.api.getSession.mockResolvedValue(null);
    expect(await useAuthStore.getState().restoreSession()).toEqual({ mode: 'signed_out' });
    expect(useAuthStore.getState()).toMatchObject({ token: null, isAuthenticated: false });
    expect(mocks.bootstrapRemoteAccount).not.toHaveBeenCalled();
  });

  it('retains cached account access while offline', async () => {
    useAuthStore.setState({ user: { id: 'a', authProvider: 'supabase' }, token: 'cached', isAuthenticated: true });
    Network.getStatus.mockResolvedValue({ connected: false });
    expect(await useAuthStore.getState().restoreSession()).toEqual({ mode: 'offline' });
    expect(useAuthStore.getState().isAuthenticated).toBe(true);
    expect(mocks.api.getSession).not.toHaveBeenCalled();
  });

  it('restores server profile and bootstraps only the actual session account', async () => {
    useAuthStore.setState({ user: { id: 'a', authProvider: 'supabase', settings: { theme: 'light' } }, isAuthenticated: true });
    mocks.api.getSession.mockResolvedValue({
      access_token: 'fresh',
      user: { id: 'b', email: 'b@example.com', user_metadata: { name: 'B', onboardingCompleted: true, settings: { theme: 'dark' } } },
    });
    expect(await useAuthStore.getState().restoreSession()).toEqual({ mode: 'restored' });
    expect(useAuthStore.getState()).toMatchObject({ token: 'fresh', user: { id: 'b', name: 'B', onboardingCompleted: true, settings: { theme: 'dark' } } });
    expect(mocks.bootstrapRemoteAccount).toHaveBeenCalledWith(expect.objectContaining({ nextUserId: 'b', allowLocalPromotion: false }));
  });

  it('writes onboarding completion to server metadata', async () => {
    useAuthStore.setState({ user: { id: 'a', authProvider: 'supabase', onboardingCompleted: false } });
    useAuthStore.getState().completeOnboarding();
    await useAuthStore.getState().syncUserMetadata('a');
    expect(mocks.api.updateUserMetadata).toHaveBeenCalledWith({ onboardingCompleted: true }, 'a');
    expect(useAuthStore.getState().pendingMetadataByUser).toEqual({});
  });

  it('retains failed metadata writes and retries them without losing a local completion', async () => {
    useAuthStore.setState({ user: { id: 'a', authProvider: 'supabase', onboardingCompleted: false } });
    mocks.api.updateUserMetadata.mockRejectedValue(new Error('offline'));
    useAuthStore.getState().completeOnboarding();
    await useAuthStore.getState().syncUserMetadata('a');
    expect(useAuthStore.getState().pendingMetadataByUser.a).toEqual({ onboardingCompleted: true });
    mocks.api.updateUserMetadata.mockResolvedValue({});
    mocks.api.getSession.mockResolvedValue({ access_token: 'fresh', user: { id: 'a', user_metadata: { onboardingCompleted: false } } });
    await useAuthStore.getState().restoreSession();
    expect(useAuthStore.getState().user.onboardingCompleted).toBe(true);
    expect(useAuthStore.getState().pendingMetadataByUser).toEqual({});
  });

  it('does not restore a session after an offline sign-out', async () => {
    useAuthStore.setState({ user: { id: 'a', authProvider: 'supabase' }, token: 'cached', isAuthenticated: true });
    mocks.api.signOut.mockRejectedValue(new Error('offline'));
    await useAuthStore.getState().signOut();
    mocks.api.getSession.mockResolvedValue({ access_token: 'sdk-cached', user: { id: 'a' } });
    expect(await useAuthStore.getState().restoreSession()).toEqual({ mode: 'signed_out' });
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
    expect(mocks.api.getSession).not.toHaveBeenCalled();
  });

  it('returns cached access when bootstrap is unresponsive and cancels the late merge', async () => {
    vi.useFakeTimers();
    let resolvePull;
    try {
      mocks.api.getSession.mockResolvedValue({ access_token: 'fresh', user: { id: 'a' } });
      mocks.bootstrapRemoteAccount.mockReturnValue(new Promise(resolve => { resolvePull = resolve; }));
      const restoration = useAuthStore.getState().restoreSession();
      await vi.advanceTimersByTimeAsync(8000);
      expect(await restoration).toMatchObject({ mode: 'offline' });
      expect(useAuthStore.getState().isAuthenticated).toBe(true);
      expect(mocks.bootstrapRemoteAccount.mock.calls[0][0].signal.aborted).toBe(true);
      resolvePull({ mode: 'cancelled' });
    } finally {
      vi.useRealTimers();
    }
  });

});
