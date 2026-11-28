import { afterEach, describe, expect, it } from 'vitest';
import { initWearableProvider, requestHealthPermissions, checkHealthConnection, syncHealthData, getTodaySleepData } from './healthkit';

afterEach(() => { globalThis.__setCapacitorPlatform('web'); initWearableProvider(); });
describe('health providers without a native bridge', () => {
  it.each(['ios', 'android', 'web'])('%s never reports a simulated connection or sleep sample', async platform => {
    globalThis.__setCapacitorPlatform(platform);
    initWearableProvider();
    expect((await requestHealthPermissions()).granted).toBe(false);
    expect((await checkHealthConnection()).connected).toBe(false);
    expect(await getTodaySleepData()).toBeNull();
    expect((await syncHealthData()).success).toBe(false);
  });
});
