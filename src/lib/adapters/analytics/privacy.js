import useSettingsStore from '../../../store/useSettingsStore';

/** Persisted opt-outs must be loaded before any telemetry is permitted. */
export function isTelemetryAllowed(category) {
  return useSettingsStore.persist.hasHydrated()
    && useSettingsStore.getState().privacy?.[category] === true;
}

/** Observe both hydration and immediate settings changes, without polling. */
export function observeTelemetryConsent(category, onChange) {
  let previous;
  const update = () => {
    const allowed = isTelemetryAllowed(category);
    if (allowed !== previous) {
      previous = allowed;
      onChange(allowed);
    }
  };
  const unsubscribe = useSettingsStore.subscribe(update);
  const stopHydrating = useSettingsStore.persist.onHydrate(update);
  const stopHydrated = useSettingsStore.persist.onFinishHydration(update);
  update();
  return () => {
    unsubscribe();
    stopHydrating();
    stopHydrated();
  };
}

export function isSensitiveTelemetryKey(key) {
  const normalized = String(key).toLowerCase().replace(/[^a-z0-9]/g, '');
  return /dream|content|emotion|feeling|personal|interpret|meaning|note|health|sleep|hrv|remminutes|deepminutes|heartrate|respiratory|spo2|stress|condition|mood|energy|fatigue|medication|password|token|secret|authorization|cookie|email|username/.test(normalized)
    || ['name', 'text', 'message', 'query', 'url', 'referrer', 'href'].includes(normalized);
}

/** Return a safe copy, including arrays, mixed-case fields and cyclic input. */
export function sanitizeTelemetryProperties(value, seen = new WeakSet(), depth = 0) {
  if (value === null || typeof value !== 'object') return value;
  if (seen.has(value)) return '[Circular]';
  if (depth >= 8) return '[Truncated]';
  seen.add(value);
  const safe = Array.isArray(value)
    ? value.map((entry) => sanitizeTelemetryProperties(entry, seen, depth + 1))
    : Object.fromEntries(Object.entries(value).map(([key, entry]) => [
      key,
      isSensitiveTelemetryKey(key)
        ? '[REDACTED]'
        : sanitizeTelemetryProperties(entry, seen, depth + 1),
    ]));
  seen.delete(value);
  return safe;
}
