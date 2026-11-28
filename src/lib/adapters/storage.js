/**
 * Storage Adapter Interface
 * 로컬 스토리지 추상화 - localStorage 대신 Capacitor Preferences 사용
 *
 * 어댑터 패턴으로 구현체 분리:
 * - LocalStorageAdapter: 개발/웹 환경
 * - PreferencesAdapter: 네이티브 환경 (Capacitor Preferences)
 * - SupabaseAdapter: 서버 연동 시 (Phase 2+)
 */
import { Preferences } from '@capacitor/preferences';
import logger from '../utils/logger';
import { Capacitor } from '@capacitor/core';

/**
 * Storage Adapter 인터페이스
 * @typedef {Object} StorageAdapter
 * @property {function(string, any): Promise<void>} set
 * @property {function(string): Promise<any>} get
 * @property {function(string): Promise<void>} remove
 * @property {function(): Promise<void>} clear
 */

/**
 * Capacitor Preferences Adapter (네이티브 환경)
 * iOS: UserDefaults / Android: SharedPreferences
 * Preferences 자체는 암호화를 제공하지 않는다.
 */
const PreferencesAdapter = {
  async set(key, value) {
    await Preferences.set({
      key: `dreamsync_${key}`,
      value: JSON.stringify(value),
    });
  },

  async get(key) {
    const { value } = await Preferences.get({ key: `dreamsync_${key}` });
    if (value === null) return null;
    try {
      return JSON.parse(value);
    } catch {
      return value;
    }
  },

  async remove(key) {
    await Preferences.remove({ key: `dreamsync_${key}` });
  },

  async clear() {
    const { keys } = await Preferences.keys();
    await Promise.all(keys.filter(key => key.startsWith('dreamsync_'))
      .map(key => Preferences.remove({ key })));
  },

  async keys() {
    const { keys } = await Preferences.keys();
    return keys.filter(k => k.startsWith('dreamsync_'))
      .map(k => k.replace('dreamsync_', ''));
  },
};

/**
 * LocalStorage Adapter (웹 환경 / 개발용)
 */
const LocalStorageAdapter = {
  async set(key, value) {
    try {
      localStorage.setItem(`dreamsync_${key}`, JSON.stringify(value));
    } catch (e) {
      logger.error('LocalStorage set error:', e);
      throw e;
    }
  },

  async get(key) {
    try {
      const value = localStorage.getItem(`dreamsync_${key}`);
      if (value === null) return null;
      return JSON.parse(value);
    } catch {
      return null;
    }
  },

  async remove(key) {
    localStorage.removeItem(`dreamsync_${key}`);
  },

  async clear() {
    const keys = Object.keys(localStorage)
      .filter(k => k.startsWith('dreamsync_'));
    keys.forEach(k => localStorage.removeItem(k));
  },

  async keys() {
    return Object.keys(localStorage)
      .filter(k => k.startsWith('dreamsync_'))
      .map(k => k.replace('dreamsync_', ''));
  },
};

/**
 * 현재 환경에 맞는 Storage Adapter 선택
 */
function getStorageAdapter() {
  if (Capacitor.isNativePlatform()) {
    return PreferencesAdapter;
  }
  return LocalStorageAdapter;
}

/**
 * Storage 서비스 (싱글톤)
 */
const adapter = getStorageAdapter();
const storage = {
  ...adapter,
  set: (key, value) => orderedWrite(key, () => adapter.set(key, value)),
  remove: (key) => orderedWrite(key, () => adapter.remove(key)),
};

export default storage;

// Native writes are asynchronous. A later erase must wait for earlier snapshots,
// otherwise a delayed Preferences.set can recreate a deleted account profile.
const pendingWrites = new Map();
function orderedWrite(name, operation) {
  const previous = pendingWrites.get(name);
  const result = previous ? previous.catch(() => {}).then(operation) : operation();
  pendingWrites.set(name, result);
  void result.catch(() => {}).finally(() => {
    if (pendingWrites.get(name) === result) pendingWrites.delete(name);
  });
  return result;
}

/**
 * Zustand persist용 custom storage
 */
export const zustandStorage = {
  getItem: async (name) => {
    const value = await storage.get(name);
    return value ? JSON.stringify(value) : null;
  },
  setItem: async (name, value) => {
    let parsed;
    try {
      parsed = JSON.parse(value);
    } catch {
      parsed = value;
    }
    await storage.set(name, parsed);
  },
  removeItem: async (name) => {
    await storage.remove(name);
  },
};
