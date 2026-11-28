/** Mixpanel adapter. Telemetry follows hydrated privacy settings at every boundary. */
import logger from '../../utils/logger';
import {
  isSensitiveTelemetryKey,
  isTelemetryAllowed,
  observeTelemetryConsent,
  sanitizeTelemetryProperties,
} from './privacy';

let mixpanel = null;
let initializing = null;
let stopObserving = null;
let active = false;
let optedIn = false;

const allowed = () => active && isTelemetryAllowed('analytics');

function applyConsent() {
  if (!mixpanel) return;
  if (allowed() && !optedIn) {
    // Settings are the consent source. Do not emit an automatic $opt_in event.
    mixpanel.opt_in_tracking({ track: () => {}, enable_persistence: false });
    optedIn = true;
  } else if (!allowed()) {
    // delete_user=false prevents a network request while turning collection off.
    mixpanel.opt_out_tracking({ clear_persistence: true, delete_user: false });
    mixpanel.reset();
    optedIn = false;
  }
}

async function initializeSDK() {
  if (!allowed() || !import.meta.env.VITE_MIXPANEL_TOKEN) return;
  if (mixpanel) { applyConsent(); return; }
  if (initializing) return initializing;

  initializing = (async () => {
    try {
      const sdk = await import('mixpanel-browser');
      // Consent may have changed while the SDK chunk was loading.
      if (!allowed()) return;
      const instance = sdk.default;
      instance.init(import.meta.env.VITE_MIXPANEL_TOKEN, {
        debug: false,
        track_pageview: false,
        autocapture: false,
        record_sessions_percent: 0,
        ip: false,
        disable_persistence: true,
        batch_requests: false,
        opt_out_tracking_by_default: true,
        opt_out_persistence_by_default: true,
        save_referrer: false,
        store_google: false,
        stop_utm_persistence: true,
        skip_first_touch_marketing: true,
        track_marketing: false,
        property_blacklist: ['$current_url', '$referrer', '$initial_referrer'],
        hooks: {
          before_send_events: (event) => {
            if (!allowed()) return null;
            // The SDK's project token is routing metadata, not an app property.
            const { token, ...properties } = event.properties;
            return { ...event, properties: { ...sanitizeTelemetryProperties(properties), token } };
          },
        },
      });
      mixpanel = instance;
      applyConsent();
    } catch {
      logger.error('[Mixpanel] Initialization failed');
    }
  })().finally(() => { initializing = null; });
  return initializing;
}

async function initialize() {
  active = true;
  if (!stopObserving) {
    stopObserving = observeTelemetryConsent('analytics', () => {
      applyConsent();
      void initializeSDK();
    });
  }
  return initializeSDK();
}

function deactivate() {
  active = false;
  applyConsent();
}

function identify(userId, traits = {}) {
  if (!allowed() || !mixpanel) return;
  mixpanel.identify(userId);
  const safeTraits = Object.fromEntries(Object.entries({
    platform: traits.platform,
    app_version: traits.appVersion,
    created_at: traits.createdAt,
  }).filter(([, value]) => value !== undefined));
  if (Object.keys(safeTraits).length) mixpanel.people.set(safeTraits);
}

function track(eventName, properties = {}) {
  if (!allowed() || !mixpanel) return;
  mixpanel.track(eventName, {
    ...sanitizeTelemetryProperties(properties),
    timestamp: new Date().toISOString(),
  });
}

function setUserProperty(key, value) {
  if (!allowed() || !mixpanel || isSensitiveTelemetryKey(key)) return;
  mixpanel.people.set({ [key]: sanitizeTelemetryProperties(value) });
}

function incrementUserProperty(key, amount = 1) {
  if (!allowed() || !mixpanel || isSensitiveTelemetryKey(key) || !Number.isFinite(amount)) return;
  mixpanel.people.increment(key, amount);
}

function reset() {
  if (mixpanel) mixpanel.reset();
}

export const MixpanelAnalyticsAdapter = {
  name: 'mixpanel',
  initialize,
  deactivate,
  identify,
  track,
  trackPageView: (page) => track('Page View', { page }),
  setUserProperty,
  incrementUserProperty,
  reset,
};

export default MixpanelAnalyticsAdapter;
