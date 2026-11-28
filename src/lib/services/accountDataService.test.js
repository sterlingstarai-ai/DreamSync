import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Network } from '@capacitor/network';
import storage from '../adapters/storage';
import { clearQueue, disposeSyncQueue, enqueue, getDeadLetterItems, initSyncQueue, flush } from '../offline/syncQueue';
import useDreamStore from '../../store/useDreamStore';
import useCheckInStore from '../../store/useCheckInStore';
import useForecastStore from '../../store/useForecastStore';
import useSymbolStore from '../../store/useSymbolStore';
import useCoachPlanStore from '../../store/useCoachPlanStore';
import useGoalStore from '../../store/useGoalStore';
import useSleepStore from '../../store/useSleepStore';
import { deleteAllUserData, purgeLocalUserData } from './accountDataService';

const mocks = vi.hoisted(() => ({ process: vi.fn(), session: vi.fn() }));
vi.mock('../adapters/api', () => ({ getAPIAdapter: () => ({
  name: 'supabase', isConfigured: () => true,
  processSyncBatch: (...args) => mocks.process(...args), getSession: () => mocks.session(),
}) }));
const row = { id: 'dream-a', userId: 'a', date: '2026-09-08', content: '비공개 꿈', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' };

beforeEach(async () => {
  vi.clearAllMocks();
  for (const store of [useDreamStore, useCheckInStore, useForecastStore, useSymbolStore, useCoachPlanStore, useGoalStore, useSleepStore]) store.getState().reset();
  await disposeSyncQueue();
  await clearQueue();
  Network.getStatus.mockResolvedValue({ connected: false });
  mocks.session.mockResolvedValue({ user: { id: 'a' } });
  mocks.process.mockImplementation(async batch => ({ succeeded: batch.map(item => item.id), failed: [] }));
});

describe('account data erasure', () => {
  it('erases one account and replaces queued/rejected content with durable deletions', async () => {
    const other = { ...row, id: 'dream-b', userId: 'b', content: '다른 계정의 꿈' };
    await storage.set('sync_queue_dead', [{ id: 'dead-a', entity: 'dreams', recordId: 'orphan-a', payload: { ...row, id: 'orphan-a', content: '비공개 실패 항목' } }]);
    await initSyncQueue();
    useDreamStore.setState({ dreams: [row, other] });
    useCoachPlanStore.setState({ plansByUser: { a: { [row.date]: { ...row, id: `a:${row.date}`, tasks: [{ title: '개인 계획' }] } }, b: { keep: { id: 'keep' } } } });
    useGoalStore.setState({ goalsByUser: { a: { dreamCount: 4 }, b: { dreamCount: 6 } } });
    useSleepStore.setState({ summaries: [{ userId: 'a', date: row.date }, { userId: 'b', date: row.date }, { date: '2026-09-01' }] });
    await storage.set('milestone:a', 'saved');
    await enqueue({ entity: 'dreams', op: 'upsert', payload: row, recordId: row.id });
    await enqueue({ entity: 'dreams', op: 'upsert', payload: other, recordId: other.id });
    await deleteAllUserData('a');

    expect(useDreamStore.getState().getDreamsByUser('a')).toEqual([]);
    expect(useDreamStore.getState().getDreamsByUser('b')).toEqual([other]);
    expect(useGoalStore.getState().goalsByUser).toEqual({ b: { dreamCount: 6 } });
    expect(useCoachPlanStore.getState().getPlan('a', row.date)).toBeNull();
    expect(useSleepStore.getState().summaries).toEqual([{ userId: 'b', date: row.date }]);
    expect(await storage.get('milestone:a')).toBeNull();
    expect(getDeadLetterItems()).toEqual([]);
    const queued = await storage.get('sync_queue');
    expect(queued.filter(item => item.payload.userId === 'a')).toHaveLength(3);
    expect(queued.filter(item => item.payload.userId === 'a').every(item => item.op === 'delete')).toBe(true);
    expect(JSON.stringify(queued)).not.toContain('비공개');
    expect(JSON.stringify(queued)).not.toContain('개인 계획');
    expect(queued.find(item => item.payload.userId === 'b').payload).toEqual(other);
    expect(mocks.process).not.toHaveBeenCalled();
  });

  it('purges deleted-account tombstones and both queues while preserving another account', async () => {
    const other = { ...row, id: 'dream-b', userId: 'b', content: '보존할 다른 계정' };
    await storage.set('sync_queue_dead', [
      { id: 'dead-a', entity: 'dreams', recordId: row.id, payload: row },
      { id: 'dead-b', entity: 'dreams', recordId: other.id, payload: other },
    ]);
    await initSyncQueue();
    useDreamStore.setState({ dreams: [row, { ...row, id: 'old-a', deletedAt: row.updatedAt }, other] });
    useCoachPlanStore.setState({ plansByUser: { a: { [row.date]: { ...row, tasks: ['개인 계획'] } }, b: { keep: { id: 'keep' } } } });
    useGoalStore.setState({ goalsByUser: { a: { dreamCount: 4 }, b: { dreamCount: 6 } } });
    useSleepStore.setState({ summaries: [{ userId: 'a', date: row.date }, { userId: 'b', date: row.date }] });
    await enqueue({ entity: 'dreams', op: 'upsert', payload: row, recordId: row.id });
    await enqueue({ entity: 'dreams', op: 'upsert', payload: other, recordId: other.id });
    await purgeLocalUserData('a');
    expect(useDreamStore.getState().dreams).toEqual([other]);
    expect((await storage.get('dreams')).state.dreams).toEqual([other]);
    expect(useCoachPlanStore.getState().plansByUser).toEqual({ b: { keep: { id: 'keep' } } });
    expect(useGoalStore.getState().goalsByUser).toEqual({ b: { dreamCount: 6 } });
    expect(useSleepStore.getState().summaries).toEqual([{ userId: 'b', date: row.date }]);
    expect((await storage.get('sync_queue')).map(item => item.payload.userId)).toEqual(['b']);
    expect(getDeadLetterItems().map(item => item.payload.userId)).toEqual(['b']);
    await enqueue({ entity: 'dreams', op: 'upsert', payload: row, recordId: row.id });
    expect((await storage.get('sync_queue')).map(item => item.payload.userId)).toEqual(['b']);
  });

  it('does not attempt a manual sync while offline', async () => {
    await initSyncQueue();
    await enqueue({ entity: 'dreams', op: 'upsert', recordId: row.id, payload: row });
    await flush();
    expect(mocks.process).not.toHaveBeenCalled();
    expect((await storage.get('sync_queue'))[0].retries).toBe(0);
  });

  it('parks writes owned by another account without spending their retry budget', async () => {
    await initSyncQueue();
    await enqueue({ entity: 'dreams', op: 'upsert', recordId: row.id, payload: row });
    await enqueue({ entity: 'dreams', op: 'upsert', recordId: 'dream-b', payload: { ...row, id: 'dream-b', userId: 'b' } });
    await disposeSyncQueue();
    Network.getStatus.mockResolvedValue({ connected: true });
    await initSyncQueue();
    expect(mocks.process).toHaveBeenCalledTimes(1);
    expect(mocks.process.mock.calls[0][0].every(item => item.payload.userId === 'a')).toBe(true);
    const pending = await storage.get('sync_queue');
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({ retries: 0, payload: { userId: 'b' } });
  });

  it('acknowledges durable deletion without waiting for a slow remote upload', async () => {
    Network.getStatus.mockResolvedValue({ connected: true });
    await initSyncQueue();
    useDreamStore.setState({ dreams: [row] });
    let release;
    mocks.process.mockImplementationOnce(batch => new Promise(resolve => {
      release = () => resolve({ succeeded: batch.map(item => item.id), failed: [] });
    }));
    const upload = enqueue({ entity: 'dreams', op: 'upsert', payload: row, recordId: row.id });
    await new Promise(resolve => setTimeout(resolve, 0));
    await deleteAllUserData('a');
    expect(useDreamStore.getState().getDreamsByUser('a')).toEqual([]);
    expect((await storage.get('sync_queue'))[0]).toMatchObject({ op: 'delete', payload: { content: '' } });
    release();
    await upload;
  });

});
