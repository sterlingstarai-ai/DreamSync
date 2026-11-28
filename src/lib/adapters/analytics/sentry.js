/** Error reports are opt-out aware; free text and nested health data stay on device. */
import logger from '../../utils/logger';
import {
  isSensitiveTelemetryKey,
  isTelemetryAllowed,
  observeTelemetryConsent,
  sanitizeTelemetryProperties,
} from './privacy';

let Sentry = null;
let initializing = null;
let stopObserving = null;
const allowed = () => isTelemetryAllowed('crashReports');

export function sanitizeBreadcrumb(breadcrumb) {
  if (!breadcrumb || !allowed()) return null;
  // Automatic UI/console breadcrumbs can contain rendered dreams and input text.
  if (/^(console|ui\.)/.test(breadcrumb.category || '')) return null;
  return {
    ...breadcrumb,
    ...(breadcrumb.message ? { message: '[REDACTED]' } : {}),
    data: sanitizeTelemetryProperties(breadcrumb.data),
  };
}

export function sanitizeEvent(event) {
  if (!event || !allowed()) return null;
  return {
    ...event,
    // Browser request URLs/bodies and unstructured errors can contain user input.
    request: undefined,
    user: event.user?.id ? { id: event.user.id } : undefined,
    ...(event.message ? { message: '[REDACTED]' } : {}),
    ...(event.logentry ? { logentry: { message: '[REDACTED]' } } : {}),
    extra: sanitizeTelemetryProperties(event.extra),
    contexts: sanitizeTelemetryProperties(event.contexts),
    tags: sanitizeTelemetryProperties(event.tags),
    breadcrumbs: event.breadcrumbs?.map(sanitizeBreadcrumb).filter(Boolean),
    ...(event.exception ? {
      exception: {
        ...event.exception,
        values: event.exception.values?.map((exception) => ({
          ...exception,
          value: '[REDACTED]',
          mechanism: sanitizeTelemetryProperties(exception.mechanism),
          stacktrace: exception.stacktrace ? {
            ...exception.stacktrace,
            frames: exception.stacktrace.frames?.map((frame) => ({
              ...frame,
              vars: undefined,
            })),
          } : undefined,
        })),
      },
    } : {}),
  };
}

function applyConsent() {
  if (!Sentry) return;
  const client = Sentry.getClient();
  if (client) client.getOptions().enabled = allowed();
  if (!allowed()) {
    Sentry.setUser(null);
    Sentry.getCurrentScope().clear();
    Sentry.getIsolationScope().clear();
  }
}

async function initializeSDK() {
  if (!allowed() || !import.meta.env.VITE_SENTRY_DSN) return;
  if (Sentry) { applyConsent(); return; }
  if (initializing) return initializing;

  initializing = (async () => {
    try {
      const sdk = await import('@sentry/react');
      if (!allowed()) return;
      sdk.init({
        dsn: import.meta.env.VITE_SENTRY_DSN,
        environment: import.meta.env.MODE,
        release: `dreamsync@${import.meta.env.VITE_APP_VERSION || '0.0.1'}`,
        sendDefaultPii: false,
        sendClientReports: false,
        integrations: (defaults) => defaults.filter((integration) => integration.name !== 'BrowserSession'),
        enableLogs: false,
        tracesSampleRate: 0,
        replaysSessionSampleRate: 0,
        replaysOnErrorSampleRate: 0,
        beforeSend: sanitizeEvent,
        beforeSendTransaction: (event) => allowed() ? sanitizeEvent(event) : null,
        beforeBreadcrumb: sanitizeBreadcrumb,
        transport: (options) => {
          const transport = sdk.makeFetchTransport(options);
          return {
            ...transport,
            // Check again at the last send boundary, after async event processing.
            send: (envelope) => allowed() ? transport.send(envelope) : Promise.resolve({}),
          };
        },
      });
      Sentry = sdk;
      applyConsent();
    } catch {
      logger.error('[Sentry] Initialization failed');
    }
  })().finally(() => { initializing = null; });
  return initializing;
}

async function initialize() {
  if (!stopObserving) {
    stopObserving = observeTelemetryConsent('crashReports', () => {
      applyConsent();
      void initializeSDK();
    });
  }
  return initializeSDK();
}

function setUser(user) {
  if (!Sentry) return;
  Sentry.setUser(allowed() && user?.id ? { id: user.id } : null);
}

function captureException(error, context = {}) {
  if (!allowed() || !Sentry) return;
  Sentry.captureException(error, { extra: sanitizeTelemetryProperties(context) });
}

function captureMessage(message, level = 'info') {
  if (!allowed() || !Sentry) return;
  Sentry.captureMessage(message, level);
}

function addBreadcrumb(breadcrumb) {
  if (!allowed() || !Sentry) return;
  const safe = sanitizeBreadcrumb(breadcrumb);
  if (safe) Sentry.addBreadcrumb(safe);
}

function setTag(key, value) {
  if (!allowed() || !Sentry || isSensitiveTelemetryKey(key)) return;
  Sentry.setTag(key, value);
}

export const SentryAdapter = {
  name: 'sentry', initialize, setUser, captureException, captureMessage, addBreadcrumb, setTag,
};

export default SentryAdapter;
