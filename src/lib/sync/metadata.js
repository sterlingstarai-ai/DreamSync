import { generateId } from '../utils/id';

const SOURCE_DEVICE_KEY = 'dreamsync_source_device_id';

let cachedSourceDeviceId = null;

export function resetSourceDeviceId() {
  cachedSourceDeviceId = null;
  if (typeof window !== 'undefined') window.localStorage.removeItem(SOURCE_DEVICE_KEY);
}

export function getSourceDeviceId() {
  if (cachedSourceDeviceId) {
    return cachedSourceDeviceId;
  }

  if (typeof window === 'undefined') {
    cachedSourceDeviceId = 'dreamsync-server';
    return cachedSourceDeviceId;
  }

  try {
    const stored = window.localStorage.getItem(SOURCE_DEVICE_KEY);
    if (stored) {
      cachedSourceDeviceId = stored;
      return cachedSourceDeviceId;
    }

    cachedSourceDeviceId = `device_${generateId()}`;
    window.localStorage.setItem(SOURCE_DEVICE_KEY, cachedSourceDeviceId);
    return cachedSourceDeviceId;
  } catch {
    cachedSourceDeviceId = `device_${generateId()}`;
    return cachedSourceDeviceId;
  }
}

export function createSyncMetadata(overrides = {}) {
  const now = new Date().toISOString();
  return {
    sourceDeviceId: overrides.sourceDeviceId || getSourceDeviceId(),
    updatedAt: overrides.updatedAt || now,
    deletedAt: overrides.deletedAt || null,
  };
}

export function createDeletedSyncMetadata(overrides = {}) {
  // A deletion is a new write. Reusing the record's previous updatedAt lets
  // an older remote copy win during bootstrap and defeats the LWW fence.
  const previousTime = new Date(overrides.updatedAt || 0).getTime();
  const deletedAt = overrides.deletedAt || new Date(
    Math.max(Date.now(), Number.isFinite(previousTime) ? previousTime + 1 : 0),
  ).toISOString();
  return {
    sourceDeviceId: overrides.sourceDeviceId || getSourceDeviceId(),
    updatedAt: deletedAt,
    deletedAt,
  };
}

export function createUpdatedSyncMetadata(previous = {}) {
  const previousTime = new Date(previous.updatedAt || 0).getTime();
  return createSyncMetadata({
    updatedAt: new Date(Math.max(Date.now(), Number.isFinite(previousTime) ? previousTime + 1 : 0)).toISOString(),
  });
}
