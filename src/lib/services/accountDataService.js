import useDreamStore from '../../store/useDreamStore';
import useCheckInStore from '../../store/useCheckInStore';
import useForecastStore from '../../store/useForecastStore';
import useSymbolStore from '../../store/useSymbolStore';
import useCoachPlanStore from '../../store/useCoachPlanStore';
import useGoalStore from '../../store/useGoalStore';
import useSleepStore from '../../store/useSleepStore';
import storage, { zustandStorage } from '../adapters/storage';
import { discardUserChanges, replaceUserChangesWithDeletions } from '../offline/syncQueue';
import RemoteFlagsAdapter from '../adapters/flags/remote';
import { createDeletedRecord } from '../sync/deletion';

/** Erase one account's visible records and durably retain remote deletions. */
export async function deleteAllUserData(userId) {
  if (!userId) throw new Error('삭제할 사용자 정보가 없습니다.');

  useDreamStore.getState().cancelPendingAnalyses(userId);
  useForecastStore.getState().cancelPendingGenerations(userId);
  const deletions = [];
  /** @type {Array<[{ getState: () => any, setState: (partial: any) => void }, string, string, string]>} */
  const stores = [
    [useDreamStore, 'dreams', 'dreams', 'dreams'],
    [useCheckInStore, 'logs', 'daily_logs', 'checkins'],
    [useForecastStore, 'forecasts', 'forecasts', 'forecasts'],
    [useSymbolStore, 'symbols', 'personal_symbols', 'symbols'],
  ];
  const writes = [storage.remove(`milestone:${userId}`)];

  for (const [store, field, entity, storageKey] of stores) {
    const rows = store.getState()[field].map(row => {
      if (row.userId !== userId) return row;
      const deleted = createDeletedRecord(entity, row);
      deletions.push({ entity, row: deleted });
      return deleted;
    });
    store.setState({ [field]: rows });
    writes.push(storage.set(storageKey, { state: { [field]: rows }, version: 1 }));
  }

  const plansByUser = { ...useCoachPlanStore.getState().plansByUser };
  plansByUser[userId] = Object.fromEntries(
    Object.entries(plansByUser[userId] || {}).map(([date, row]) => {
      const deleted = createDeletedRecord('coach_plans', row);
      deletions.push({ entity: 'coach_plans', row: deleted });
      return [date, deleted];
    }),
  );
  useCoachPlanStore.setState({ plansByUser });
  writes.push(storage.set('coach-plans', { state: { plansByUser }, version: 1 }));

  const goalsByUser = { ...useGoalStore.getState().goalsByUser };
  delete goalsByUser[userId];
  useGoalStore.setState({ goalsByUser });
  writes.push(storage.set('weekly-goals', { state: { goalsByUser }, version: 1 }));

  // Legacy summaries did not record ownership; erase those device summaries too.
  const summaries = useSleepStore.getState().summaries
    .filter(summary => summary.userId && summary.userId !== userId);
  useSleepStore.setState({ summaries });
  writes.push(storage.set('sleep', { state: { summaries }, version: 1 }));

  writes.push(replaceUserChangesWithDeletions(userId, deletions));
  await Promise.all(writes);
  return { deletedCount: deletions.length };
}

/** Called only after server account deletion is confirmed, or for a local account. */
export async function purgeLocalUserData(userId) {
  if (!userId) throw new Error('삭제할 사용자 정보가 없습니다.');
  useDreamStore.getState().cancelPendingAnalyses(userId);
  useForecastStore.getState().cancelPendingGenerations(userId);
  /** @type {Array<[{ getState: () => any, setState: (partial: any) => void }, string, string]>} */
  const stores = [
    [useDreamStore, 'dreams', 'dreams'],
    [useCheckInStore, 'logs', 'checkins'],
    [useForecastStore, 'forecasts', 'forecasts'],
    [useSymbolStore, 'symbols', 'symbols'],
    [useSleepStore, 'summaries', 'sleep'],
  ];
  const writes = [
    discardUserChanges(userId),
    storage.remove(`milestone:${userId}`),
    RemoteFlagsAdapter.clearCache(userId),
  ];
  for (const [store, field, key] of stores) {
    const rows = store.getState()[field].filter(row => row.userId && row.userId !== userId);
    store.setState({ [field]: rows });
    writes.push(zustandStorage.setItem(key, JSON.stringify({ state: { [field]: rows }, version: 1 })));
  }
  for (const [store, field, key] of /** @type {Array<[any, string, string]>} */ ([
    [useCoachPlanStore, 'plansByUser', 'coach-plans'],
    [useGoalStore, 'goalsByUser', 'weekly-goals'],
  ])) {
    const byUser = { ...store.getState()[field] };
    delete byUser[userId];
    store.setState({ [field]: byUser });
    writes.push(zustandStorage.setItem(key, JSON.stringify({ state: { [field]: byUser }, version: 1 })));
  }
  await Promise.all(writes);
}
