import { describe, expect, it } from 'vitest';
import { buildAccountExport } from './accountExport';

describe('account export', () => {
  it('exports all supported records only for the current user and excludes tombstones', () => {
    const records = [{ userId: 'a', id: 'kept' }, { userId: 'b', id: 'other' }, { userId: 'a', id: 'deleted', deletedAt: 'today' }, { id: 'unowned' }];
    const output = buildAccountExport({ userId: 'a', dreams: records, checkIns: records, symbols: records, forecasts: records, sleep: records,
      coachPlans: { a: { today: records[0], yesterday: records[2] }, b: { today: records[1] } }, goals: { a: { checkInDays: 5 }, b: { checkInDays: 1 } },
    });
    for (const field of ['dreams', 'checkIns', 'symbols', 'forecasts', 'sleep', 'coachPlans']) {
      expect(output[field]).toEqual([records[0]]);
    }
    expect(output.goals).toEqual({ checkInDays: 5 });
    expect(JSON.stringify(output)).not.toMatch(/other|unowned|deleted/);
  });
  it('refuses an export without a selected account', () => {
    expect(() => buildAccountExport({ userId: null })).toThrow();
  });
});
