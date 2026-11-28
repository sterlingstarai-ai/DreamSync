import { beforeEach, describe, expect, it, vi } from 'vitest';
const data = vi.hoisted(() => new Map());
vi.mock('../adapters/storage', () => ({ default: {
  get: vi.fn(async key => data.get(key)), set: vi.fn(async (key, value) => data.set(key, value)),
} }));
import { claimMilestone } from './milestones';
beforeEach(() => data.clear());

describe('streak milestones', () => {
  it('celebrates a milestone once despite concurrent effects and reloads', async () => {
    const results = await Promise.all([claimMilestone('a', 3, '2026-09-08'), claimMilestone('a', 3, '2026-09-08')]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await claimMilestone('a', 3, '2026-09-08')).toBeNull();
  });
  it('keeps accounts and new streaks independent', async () => {
    expect(await claimMilestone('a', 7, '2026-09-08')).toBeTruthy();
    expect(await claimMilestone('b', 7, '2026-09-08')).toBeTruthy();
    expect(await claimMilestone('a', 7, '2026-10-08')).toBeTruthy();
    expect(await claimMilestone('a', 8, '2026-10-09')).toBeNull();
  });
});
