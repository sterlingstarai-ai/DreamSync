import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import useDreamStore from './useDreamStore';
import useCheckInStore from './useCheckInStore';
import useForecastStore from './useForecastStore';
import useSymbolStore from './useSymbolStore';
import useAuthStore from './useAuthStore';
import useSleepStore from './useSleepStore';
import { bootstrapRemoteAccount } from '../lib/sync/bootstrap';
import { createDeletedSyncMetadata } from '../lib/sync/metadata';

const mocks = vi.hoisted(() => ({ analyze: vi.fn(), pull: vi.fn(), upsert: vi.fn(), remove: vi.fn() }));
vi.mock('../lib/ai/analyzeDream', () => ({ analyzeDream: (...args) => mocks.analyze(...args) }));
vi.mock('../lib/adapters/api', () => ({ getAPIAdapter: () => ({ name: 'supabase', pullBootstrapData: mocks.pull }) }));
vi.mock('../lib/offline/syncHelpers', () => ({ queueUpsert: (...args) => mocks.upsert(...args), queueDelete: (...args) => mocks.remove(...args) }));

const oldTime = '2026-01-01T00:00:00.000Z';
const analysis = { symbols: [{ name: '바다', meaning: '휴식' }], emotions: [] };
const base = { userId: 'account-a', date: '2026-09-08', createdAt: oldTime, updatedAt: oldTime };

beforeEach(() => {
  vi.clearAllMocks();
  useDreamStore.getState().reset();
  useCheckInStore.getState().reset();
  useForecastStore.getState().reset();
  useSymbolStore.getState().reset();
  useSleepStore.getState().reset();
  useAuthStore.getState().reset();
});
afterEach(() => vi.useRealTimers());

describe('deletion integrity', () => {
  it('advances deletion time beyond the old record and preserves it when queued twice', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(oldTime));
    const deleted = createDeletedSyncMetadata({ updatedAt: oldTime });
    expect(new Date(deleted.updatedAt).getTime()).toBeGreaterThan(new Date(oldTime).getTime());
    expect(createDeletedSyncMetadata(deleted)).toEqual(deleted);
  });

  it('does not resurrect local deletions when bootstrap pulls an older remote copy', async () => {
    const dream = { ...base, id: 'dream', content: '원문', analysis };
    const log = { ...base, id: 'log', note: '비공개 메모', condition: 5, sleep: { duration: 400 } };
    const forecast = { ...base, id: 'forecast', prediction: { condition: 4 } };
    const symbol = { ...base, id: 'symbol', name: '나무', meaning: '개인 해석', dreamIds: [], count: 1 };
    useDreamStore.setState({ dreams: [dream] });
    useCheckInStore.setState({ logs: [log] });
    useForecastStore.setState({ forecasts: [forecast] });
    useSymbolStore.setState({ symbols: [symbol] });
    useDreamStore.getState().deleteDream(dream.id);
    useCheckInStore.getState().deleteCheckIn(log.id);
    useForecastStore.getState().deleteForecast(forecast.id);
    useSymbolStore.getState().deleteSymbol(symbol.id);
    mocks.pull.mockResolvedValue({ dreams: [dream], daily_logs: [log], forecasts: [forecast], personal_symbols: [symbol], coach_plans: [] });
    await bootstrapRemoteAccount({ nextUserId: base.userId });
    expect(useDreamStore.getState().getDreamById(dream.id)).toBeUndefined();
    expect(useCheckInStore.getState().getLogById(log.id)).toBeUndefined();
    expect(useForecastStore.getState().getForecastById(forecast.id)).toBeUndefined();
    expect(useSymbolStore.getState().getSymbolById(symbol.id)).toBeUndefined();
    expect(useDreamStore.getState().dreams[0].content).toBe('');
    expect(useCheckInStore.getState().logs[0].sleep).toBeNull();
    expect(mocks.remove).toHaveBeenCalledWith('dreams', expect.objectContaining({ content: '', analysis: null, deletedAt: expect.any(String) }));
  });

  it('ignores an analysis that finishes after the dream was deleted', async () => {
    let resolve;
    mocks.analyze.mockReturnValue(new Promise(done => { resolve = done; }));
    const dream = await useDreamStore.getState().addDream({ userId: base.userId, content: '원문', autoAnalyze: false });
    const pending = useDreamStore.getState().analyzeDream(dream.id);
    useDreamStore.getState().deleteDream(dream.id);
    resolve({ success: true, data: analysis });
    await pending;
    expect(useDreamStore.getState().getDreamById(dream.id)).toBeUndefined();
    expect(useSymbolStore.getState().getUserSymbols(base.userId)).toEqual([]);
    expect(useDreamStore.getState().isAnalyzing).toBe(false);
  });

  it('ignores an analysis of content replaced while the request was pending', async () => {
    let resolve;
    mocks.analyze.mockReturnValue(new Promise(done => { resolve = done; }));
    const dream = await useDreamStore.getState().addDream({ userId: base.userId, content: '원문', autoAnalyze: false });
    const pending = useDreamStore.getState().analyzeDream(dream.id);
    useDreamStore.getState().updateDreamContent(dream.id, '수정된 원문');
    resolve({ success: true, data: analysis });
    await pending;
    expect(useDreamStore.getState().getDreamById(dream.id)).toMatchObject({ content: '수정된 원문', analysis: null });
    expect(useSymbolStore.getState().getUserSymbols(base.userId)).toEqual([]);
  });

  it('queues updated shared-symbol counts when one linked dream is deleted', () => {
    useDreamStore.setState({ dreams: [{ ...base, id: 'dream', content: '꿈', analysis: null }] });
    useSymbolStore.setState({ symbols: [{ ...base, id: 'symbol', name: '바다', dreamIds: ['dream', 'other'], count: 2 }] });
    useDreamStore.getState().deleteDream('dream');
    expect(mocks.upsert).toHaveBeenCalledWith('personal_symbols', expect.objectContaining({ id: 'symbol', count: 1, dreamIds: ['other'] }));
  });

  it('uses the recorded date for historical dream lookup', async () => {
    await useDreamStore.getState().addDream({ userId: base.userId, content: '어제 꿈', date: '2026-01-01', autoAnalyze: false });
    expect(useDreamStore.getState().getDreamsByDate(base.userId, '2026-01-01')).toHaveLength(1);
    expect(useDreamStore.getState().getTodayDreams(base.userId)).toHaveLength(0);
  });

  it('isolates sleep summaries by account and keeps coverage within the selected dates', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-08T12:00:00+09:00'));
    useSleepStore.getState().setSleepSummary({ date: '2026-09-08', source: 'healthkit', totalSleepMinutes: 420 }, 'account-a');
    useSleepStore.getState().setSleepSummary({ date: '2026-09-08', source: 'manual', totalSleepMinutes: 300 }, 'account-b');
    useSleepStore.getState().setSleepSummary({ date: '2026-09-01', source: 'healthkit', totalSleepMinutes: 420 }, 'account-a');
    expect(useSleepStore.getState().getSummaryByDate('2026-09-08', 'account-a').totalSleepMinutes).toBe(420);
    expect(useSleepStore.getState().getSummaryByDate('2026-09-08', 'account-b').totalSleepMinutes).toBe(300);
    expect(useSleepStore.getState().hasWearableData('account-b')).toBe(false);
    expect(useSleepStore.getState().getCoverage(7, 'account-a')).toBe(14);
  });
});
