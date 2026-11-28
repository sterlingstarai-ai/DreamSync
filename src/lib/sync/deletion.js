import { createDeletedSyncMetadata } from './metadata';

/** Retain conflict keys, but erase the content of a deleted record. */
export function createDeletedRecord(entity, record) {
  const deleted = {
    id: record.id,
    userId: record.userId,
    date: record.date,
    createdAt: record.createdAt,
    ...createDeletedSyncMetadata(record),
  };
  switch (entity) {
    case 'dreams':
      return { ...deleted, content: '', analysis: null, voiceUrl: null };
    case 'daily_logs':
      return { ...deleted, condition: 3, stressLevel: 3, emotions: [], events: [], note: null, sleep: null };
    case 'forecasts':
      return { ...deleted, prediction: {}, actual: null, accuracy: null, experiment: {} };
    case 'personal_symbols':
      // name participates in the database's unique key and must remain stable.
      return { ...deleted, name: record.name, meaning: '', notes: null, category: null, count: 0, dreamIds: [] };
    case 'coach_plans':
      return { ...deleted, tasks: [], completionRate: 0 };
    default:
      throw new Error(`삭제할 수 없는 동기화 항목: ${entity}`);
  }
}
