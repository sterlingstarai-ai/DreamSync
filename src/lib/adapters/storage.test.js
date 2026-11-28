import { beforeEach, describe, expect, it, vi } from 'vitest';

describe('storage adapter selection', () => {
  beforeEach(() => {
    vi.resetModules();
    localStorage.clear();
    globalThis.__setCapacitorPlatform('web');
  });

  it('web 환경에서는 localStorage adapter를 사용한다', async () => {
    const { default: storage } = await import('./storage');

    await storage.set('auth', { token: 'web-token' });

    expect(localStorage.getItem('dreamsync_auth')).toBe(JSON.stringify({ token: 'web-token' }));
    expect(globalThis.__capacitorPreferencesMock.set).not.toHaveBeenCalled();
  });

  it('native 환경에서는 Capacitor Preferences adapter를 사용한다', async () => {
    globalThis.__setCapacitorPlatform('ios');
    const { default: storage } = await import('./storage');

    await storage.set('auth', { token: 'native-token' });

    expect(globalThis.__capacitorPreferencesMock.set).toHaveBeenCalledWith({
      key: 'dreamsync_auth',
      value: JSON.stringify({ token: 'native-token' }),
    });
  });

  it('zustandStorage는 native persisted payload를 그대로 복원한다', async () => {
    globalThis.__setCapacitorPlatform('android');
    globalThis.__capacitorPreferencesMock.get.mockResolvedValueOnce({
      value: JSON.stringify({ state: { token: 'native-session' } }),
    });
    const { zustandStorage } = await import('./storage');

    const restored = await zustandStorage.getItem('auth');

    expect(restored).toBe(JSON.stringify({ state: { token: 'native-session' } }));
    expect(globalThis.__capacitorPreferencesMock.get).toHaveBeenCalledWith({
      key: 'dreamsync_auth',
    });
  });
});

describe('storage failure and deletion boundaries', () => {
  it('propagates browser quota failures instead of claiming that a write succeeded', async () => {
    vi.resetModules();
    globalThis.__setCapacitorPlatform('web');
    const { default: storage } = await import('./storage');
    const failure = new Error('quota exceeded');
    localStorage.setItem.mockImplementationOnce(() => { throw failure; });
    await expect(storage.set('dreams', { content: 'record' })).rejects.toBe(failure);
  });

  it('does not retry a failed native persistence write as an encoded string', async () => {
    vi.resetModules();
    globalThis.__setCapacitorPlatform('ios');
    const preferences = globalThis.__capacitorPreferencesMock;
    preferences.set.mockClear();
    preferences.set.mockRejectedValueOnce(new Error('write failed'));
    const { zustandStorage } = await import('./storage');
    await expect(zustandStorage.setItem('dreams', JSON.stringify({ state: { dreams: [] }, version: 1 }))).rejects.toThrow('write failed');
    expect(preferences.set).toHaveBeenCalledTimes(1);
  });

  it('waits for an earlier native write before erasing the persisted account', async () => {
    vi.resetModules();
    globalThis.__setCapacitorPlatform('ios');
    const preferences = globalThis.__capacitorPreferencesMock;
    let release;
    preferences.set.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    preferences.remove.mockClear();
    const { zustandStorage } = await import('./storage');
    const write = zustandStorage.setItem('auth', JSON.stringify({ state: { user: { email: 'private@example.test' } } }));
    const erase = zustandStorage.removeItem('auth');
    expect(preferences.remove).not.toHaveBeenCalled();
    release();
    await Promise.all([write, erase]);
    expect(preferences.remove).toHaveBeenCalledWith({ key: 'dreamsync_auth' });
  });

  it('clears only DreamSync preferences on native devices', async () => {
    vi.resetModules();
    globalThis.__setCapacitorPlatform('android');
    const preferences = globalThis.__capacitorPreferencesMock;
    preferences.keys.mockResolvedValueOnce({ keys: ['dreamsync_dreams', 'another_plugin_setting'] });
    const { default: storage } = await import('./storage');
    await storage.clear();
    expect(preferences.remove).toHaveBeenCalledWith({ key: 'dreamsync_dreams' });
    expect(preferences.remove).not.toHaveBeenCalledWith({ key: 'another_plugin_setting' });
    expect(preferences.clear).not.toHaveBeenCalled();
  });
});
