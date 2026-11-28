import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  mixpanel: {
    init: vi.fn(), opt_in_tracking: vi.fn(), opt_out_tracking: vi.fn(), reset: vi.fn(),
    identify: vi.fn(), track: vi.fn(), people: { set: vi.fn(), increment: vi.fn() },
  },
  sentry: {
    init: vi.fn(), getClient: vi.fn(), getCurrentScope: vi.fn(), getIsolationScope: vi.fn(),
    setUser: vi.fn(), captureException: vi.fn(), captureMessage: vi.fn(),
    addBreadcrumb: vi.fn(), setTag: vi.fn(), makeFetchTransport: vi.fn(),
  },
}));

vi.mock('mixpanel-browser', () => ({ default: mocks.mixpanel }));
vi.mock('@sentry/react', () => mocks.sentry);

let settings;
let clientOptions;
let clearScope;
let send;

beforeEach(async () => {
  vi.resetModules();
  vi.clearAllMocks();
  vi.stubEnv('VITE_MIXPANEL_TOKEN', 'test-project-token');
  vi.stubEnv('VITE_SENTRY_DSN', 'https://public@example.invalid/1');
  settings = (await import('../../../store/useSettingsStore')).default;
  await settings.persist.rehydrate();
  settings.setState({ privacy: { analytics: true, crashReports: true } });
  clientOptions = { enabled: true };
  clearScope = vi.fn();
  send = vi.fn().mockResolvedValue({});
  mocks.sentry.getClient.mockReturnValue({ getOptions: () => clientOptions });
  mocks.sentry.getCurrentScope.mockReturnValue({ clear: clearScope });
  mocks.sentry.getIsolationScope.mockReturnValue({ clear: clearScope });
  mocks.sentry.makeFetchTransport.mockReturnValue({ send, flush: vi.fn() });
});

afterEach(() => vi.unstubAllEnvs());

describe('telemetry consent', () => {
  it('does not initialize either SDK before persisted opt-outs finish hydrating', async () => {
    let finishRead;
    settings.persist.setOptions({
      storage: {
        getItem: () => new Promise((resolve) => { finishRead = resolve; }),
        setItem: vi.fn(), removeItem: vi.fn(),
      },
    });
    const hydration = settings.persist.rehydrate();
    const { default: mixpanel } = await import('./mixpanel');
    const { default: sentry } = await import('./sentry');
    await Promise.all([mixpanel.initialize(), sentry.initialize()]);
    mixpanel.track('blocked');
    sentry.captureException(new Error('blocked'));
    expect(mocks.mixpanel.init).not.toHaveBeenCalled();
    expect(mocks.sentry.init).not.toHaveBeenCalled();

    finishRead({ state: { privacy: { analytics: false, crashReports: false } }, version: 1 });
    await hydration;
    expect(mocks.mixpanel.init).not.toHaveBeenCalled();
    expect(mocks.sentry.init).not.toHaveBeenCalled();
    expect(mocks.mixpanel.track).not.toHaveBeenCalled();
    expect(mocks.sentry.captureException).not.toHaveBeenCalled();
  });

  it('enables each SDK independently after opt-in and blocks calls immediately after opt-out', async () => {
    settings.getState().updatePrivacy({ analytics: false, crashReports: false });
    const { default: mixpanel } = await import('./mixpanel');
    const { default: sentry } = await import('./sentry');
    await Promise.all([mixpanel.initialize(), sentry.initialize()]);
    settings.getState().updatePrivacy({ analytics: true });
    await vi.waitFor(() => expect(mocks.mixpanel.init).toHaveBeenCalledTimes(1));
    expect(mocks.sentry.init).not.toHaveBeenCalled();
    mixpanel.track('allowed');
    expect(mocks.mixpanel.track).toHaveBeenCalledTimes(1);

    settings.getState().updatePrivacy({ crashReports: true });
    await vi.waitFor(() => expect(mocks.sentry.init).toHaveBeenCalledTimes(1));
    sentry.captureMessage('allowed');
    expect(mocks.sentry.captureMessage).toHaveBeenCalledTimes(1);

    settings.getState().updatePrivacy({ analytics: false, crashReports: false });
    mixpanel.track('blocked');
    mixpanel.identify('blocked');
    mixpanel.setUserProperty('platform', 'blocked');
    mixpanel.incrementUserProperty('launches');
    sentry.captureException(new Error('blocked'));
    sentry.captureMessage('blocked');
    sentry.addBreadcrumb({ category: 'auth' });
    sentry.setTag('platform', 'blocked');
    expect(mocks.mixpanel.track).toHaveBeenCalledTimes(1);
    expect(mocks.mixpanel.identify).not.toHaveBeenCalled();
    expect(mocks.mixpanel.people.set).not.toHaveBeenCalled();
    expect(mocks.mixpanel.people.increment).not.toHaveBeenCalled();
    expect(mocks.mixpanel.opt_out_tracking).toHaveBeenLastCalledWith({ clear_persistence: true, delete_user: false });
    expect(mocks.sentry.captureMessage).toHaveBeenCalledTimes(1);
    expect(mocks.sentry.captureException).not.toHaveBeenCalled();
    expect(mocks.sentry.addBreadcrumb).not.toHaveBeenCalled();
    expect(mocks.sentry.setTag).not.toHaveBeenCalled();
    expect(clientOptions.enabled).toBe(false);
    expect(clearScope).toHaveBeenCalled();

    settings.getState().updatePrivacy({ analytics: true, crashReports: true });
    mixpanel.track('resumed');
    sentry.captureMessage('resumed');
    expect(mocks.mixpanel.track).toHaveBeenCalledTimes(2);
    expect(mocks.sentry.captureMessage).toHaveBeenCalledTimes(2);
    expect(clientOptions.enabled).toBe(true);
    expect(mocks.mixpanel.init).toHaveBeenCalledTimes(1);
    expect(mocks.sentry.init).toHaveBeenCalledTimes(1);
  });

  it('checks consent again after asynchronous SDK loading', async () => {
    const { default: mixpanel } = await import('./mixpanel');
    const { default: sentry } = await import('./sentry');
    const loading = Promise.all([mixpanel.initialize(), sentry.initialize()]);
    settings.getState().updatePrivacy({ analytics: false, crashReports: false });
    await loading;
    expect(mocks.mixpanel.init).not.toHaveBeenCalled();
    expect(mocks.sentry.init).not.toHaveBeenCalled();
  });

  it('drops already-processing Sentry envelopes and Mixpanel events after opt-out', async () => {
    const { default: mixpanel } = await import('./mixpanel');
    const { default: sentry } = await import('./sentry');
    await Promise.all([mixpanel.initialize(), sentry.initialize()]);
    const sentryConfig = mocks.sentry.init.mock.calls[0][0];
    expect(sentryConfig.integrations([{ name: 'BrowserSession' }, { name: 'GlobalHandlers' }]))
      .toEqual([{ name: 'GlobalHandlers' }]);
    expect(sentryConfig.tracesSampleRate).toBe(0);
    expect(sentryConfig.replaysOnErrorSampleRate).toBe(0);
    const transport = sentryConfig.transport({});
    const mixpanelConfig = mocks.mixpanel.init.mock.calls[0][1];
    settings.getState().updatePrivacy({ analytics: false, crashReports: false });
    expect(sentryConfig.beforeSend({ message: 'private' })).toBeNull();
    expect(sentryConfig.beforeBreadcrumb({ category: 'auth' })).toBeNull();
    expect(mixpanelConfig.hooks.before_send_events({ properties: {} })).toBeNull();
    await transport.send([{ event_id: 'pending' }, []]);
    expect(send).not.toHaveBeenCalled();
  });

  it('deactivates Mixpanel when the application switches to the local adapter', async () => {
    const { analytics, setAnalyticsAdapter } = await import('../analytics');
    setAnalyticsAdapter('mixpanel');
    await vi.waitFor(() => expect(mocks.mixpanel.init).toHaveBeenCalledTimes(1));
    setAnalyticsAdapter('mock');
    analytics.track('local_event');
    expect(mocks.mixpanel.opt_out_tracking).toHaveBeenCalled();
    expect(mocks.mixpanel.track).not.toHaveBeenCalled();
  });
});

describe('sensitive payload filtering', () => {
  it('redacts nested arrays, mixed-case keys, raw health metrics and cyclic structures without mutating input', async () => {
    const { sanitizeTelemetryProperties } = await import('./privacy');
    const payload = { nested: [{ Dream_Content: 'private dream', hrvMs: 48, deepMinutes: 90, safe: 'ok' }] };
    payload.self = payload;
    const safe = sanitizeTelemetryProperties(payload);
    expect(safe.nested).toEqual([{ Dream_Content: '[REDACTED]', hrvMs: '[REDACTED]', deepMinutes: '[REDACTED]', safe: 'ok' }]);
    expect(safe.self).toBe('[Circular]');
    expect(payload.nested[0].Dream_Content).toBe('private dream');
  });

  it('filters every Mixpanel property API and excludes name/email identity traits', async () => {
    const { default: mixpanel } = await import('./mixpanel');
    await mixpanel.initialize();
    mixpanel.identify('user-123', { name: 'Private Name', email: 'private@example.com', platform: 'web' });
    expect(mocks.mixpanel.people.set).toHaveBeenLastCalledWith({ platform: 'web' });
    mixpanel.track('event', { nested: [{ content: 'secret', healthData: { hrvMs: 48 }, safe: 1 }] });
    expect(mocks.mixpanel.track.mock.calls[0][1].nested).toEqual([{ content: '[REDACTED]', healthData: '[REDACTED]', safe: 1 }]);
    mixpanel.setUserProperty('profile', { records: [{ note: 'private', safe: true }] });
    expect(mocks.mixpanel.people.set).toHaveBeenLastCalledWith({ profile: { records: [{ note: '[REDACTED]', safe: true }] } });
    mixpanel.incrementUserProperty('healthScore');
    expect(mocks.mixpanel.people.increment).not.toHaveBeenCalled();
    const config = mocks.mixpanel.init.mock.calls[0][1];
    const event = config.hooks.before_send_events({ properties: { token: 'routing-token', nested: { content: 'private' } } });
    expect(event.properties).toEqual({ token: 'routing-token', nested: { content: '[REDACTED]' } });
    expect(config.track_pageview).toBe(false);
    expect(config.autocapture).toBe(false);
    expect(config.disable_persistence).toBe(true);
  });

  it('redacts Sentry nested context, exception text, browser requests and automatic UI breadcrumbs', async () => {
    const { default: sentry, sanitizeEvent } = await import('./sentry');
    await sentry.initialize();
    const original = {
      user: { id: 'user-123', email: 'private@example.com' },
      request: { url: 'https://example.com?dream=private' },
      message: 'private dream',
      extra: { records: [{ content: 'private', status: 'failed' }] },
      contexts: { operation: { entries: [{ hrvMs: 48, sleepData: {} }], id: 'save' } },
      exception: { values: [{ type: 'Error', value: 'private', stacktrace: { frames: [{ function: 'save', vars: { input: 'private' } }] } }] },
      breadcrumbs: [{ category: 'ui.click', message: 'private' }, { category: 'auth', data: { nested: [{ email: 'private@example.com' }] } }],
    };
    const safe = sanitizeEvent(original);
    expect(safe.user).toEqual({ id: 'user-123' });
    expect(safe.request).toBeUndefined();
    expect(safe.message).toBe('[REDACTED]');
    expect(safe.extra.records[0]).toEqual({ content: '[REDACTED]', status: 'failed' });
    expect(safe.contexts.operation.entries[0]).toEqual({ hrvMs: '[REDACTED]', sleepData: '[REDACTED]' });
    expect(safe.exception.values[0].value).toBe('[REDACTED]');
    expect(safe.exception.values[0].stacktrace.frames[0]).toEqual({ function: 'save', vars: undefined });
    expect(safe.breadcrumbs).toHaveLength(1);
    expect(safe.breadcrumbs[0].data.nested[0].email).toBe('[REDACTED]');
    expect(original.extra.records[0].content).toBe('private');
  });
});
