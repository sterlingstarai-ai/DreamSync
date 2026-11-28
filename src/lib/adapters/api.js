/**
 * API Adapter Interface
 * Local-first 저장 구조 위에 원격 백업/동기화를 추가한다.
 */
import logger from '../utils/logger';
import SupabaseStorageAdapter from './storage/supabase';

const LocalAPIAdapter = {
  name: 'local',
  isConfigured() {
    return true;
  },
  async processSyncBatch(batch = []) {
    return { succeeded: batch.map((item) => item.id), failed: [], processed: batch.length };
  },
  async pullBootstrapData(_userId, _options = {}) {
    return {
      dreams: [],
      daily_logs: [],
      forecasts: [],
      personal_symbols: [],
      coach_plans: [],
    };
  },
};

const SupabaseAPIAdapter = {
  name: 'supabase',
  isConfigured() {
    return SupabaseStorageAdapter.isConfigured();
  },
  async signUp(email, password, metadata = {}) {
    return await SupabaseStorageAdapter.signUp(email, password, metadata);
  },
  async signIn(email, password) {
    return await SupabaseStorageAdapter.signIn(email, password);
  },
  async signOut() {
    return await SupabaseStorageAdapter.signOut();
  },
  async getSession() {
    return await SupabaseStorageAdapter.getSession();
  },
  async updateUserMetadata(metadata, expectedUserId) {
    return await SupabaseStorageAdapter.updateUserMetadata(metadata, expectedUserId);
  },
  async deleteAccount(expectedUserId) {
    return await SupabaseStorageAdapter.deleteAccount(expectedUserId);
  },
  async clearDeletedSession(expectedUserId) {
    return await SupabaseStorageAdapter.clearDeletedSession(expectedUserId);
  },
  async processSyncBatch(batch = []) {
    // Pass the full batch through; syncPendingChanges reports per-item success so
    // the queue can drop only what actually synced and isolate poison rows.
    return await SupabaseStorageAdapter.syncPendingChanges(batch);
  },
  async pullBootstrapData(userId, options = {}) {
    return await SupabaseStorageAdapter.pullBootstrapData(userId, options);
  },
};

const adapters = {
  local: LocalAPIAdapter,
  supabase: SupabaseAPIAdapter,
};

let currentAdapter = LocalAPIAdapter;

export function setAPIAdapter(type) {
  const adapter = adapters[type];
  if (!adapter) {
    logger.warn(`Unknown API adapter: ${type}, falling back to local`);
    currentAdapter = LocalAPIAdapter;
    return;
  }
  currentAdapter = adapter;
}

export function getAPIAdapter() {
  return currentAdapter;
}

export default {
  setAPIAdapter,
  getAPIAdapter,
};
