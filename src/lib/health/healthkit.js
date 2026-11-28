/**
 * Wearable Provider Registry
 *
 * 플랫폼별 provider를 자동 선택하고, 기존 API와 호환되는 facade 제공.
 *
 * Provider 구조:
 * - Native providers: 설치된 브리지가 없으면 명시적으로 연결 불가
 * - MockProvider: setWearableProvider로 테스트에서만 명시적으로 주입
 *
 * 선택 로직:
 * - 네이티브 플랫폼별 provider, 웹은 지원 불가 provider
 */

import { Capacitor } from '@capacitor/core';
import logger from '../utils/logger';
import UnavailableWebProvider from './unavailableProvider';
import { getTodayString, getDaysAgo, toDateString } from '../utils/date';
import { WearableSleepSummarySchema } from './schemas';
import HealthKitProvider from './healthkitProvider';
import HealthConnectProvider from './healthConnectProvider';

/** @type {import('./IWearableProvider').IWearableProvider} */
let activeProvider = null;

/**
 * 플랫폼 확인
 * @returns {'healthkit' | 'health-connect' | 'web'}
 */
export function getHealthPlatform() {
  const platform = Capacitor.getPlatform();
  if (platform === 'ios') return 'healthkit';
  if (platform === 'android') return 'health-connect';
  return 'web';
}

/**
 * 현재 플랫폼에 맞는 provider 선택
 *
 * @returns {import('./IWearableProvider').IWearableProvider}
 */
export function getWearableProvider() {
  return activeProvider || initWearableProvider();
}

/**
 * Provider 초기화 (앱 부팅 시 1회 호출)
 */
export function initWearableProvider() {
  const platform = getHealthPlatform();

  if (platform === 'healthkit') {
    activeProvider = HealthKitProvider;
    logger.log('[Wearable] HealthKit provider 선택');
  } else if (platform === 'health-connect') {
    activeProvider = HealthConnectProvider;
    logger.log('[Wearable] Health Connect provider 선택');
  } else {
    activeProvider = UnavailableWebProvider;
    logger.log('[Wearable] 웹 건강 연동 미지원');
  }

  return activeProvider;
}

/**
 * Provider를 수동으로 설정 (테스트용)
 * @param {import('./IWearableProvider').IWearableProvider} provider
 */
export function setWearableProvider(provider) {
  activeProvider = provider;
}

// ─── 기존 API 호환 facade ───────────────────────────────────

/**
 * 건강 데이터 권한 요청
 * @returns {Promise<{ granted: boolean, reason?: string, platform?: string }>}
 */
export async function requestHealthPermissions() {
  const result = await getWearableProvider().requestPermissions();
  return { ...result, platform: getHealthPlatform() };
}

/**
 * 수면 데이터 조회 (WearableSleepSummary[] 반환)
 * @param {Date|string} startDate
 * @param {Date|string} endDate
 * @returns {Promise<import('./schemas').WearableSleepSummary[]>}
 */
export async function getSleepData(startDate, endDate) {
  const start = typeof startDate === 'string' ? startDate : toDateString(startDate);
  const end = typeof endDate === 'string' ? endDate : toDateString(endDate);
  return getWearableProvider().getSleepSummaries(start, end);
}

/**
 * 오늘의 수면 데이터 조회
 * @returns {Promise<import('./schemas').WearableSleepSummary | null>}
 */
export async function getTodaySleepData() {
  const today = getTodayString();
  return getWearableProvider().getSleepSummary(today);
}

/**
 * 건강 연동 상태 확인
 * @returns {Promise<import('./schemas').WearableStatus>}
 */
export async function checkHealthConnection() {
  return getWearableProvider().getStatus();
}

export async function disconnectHealth() {
  await getWearableProvider().disconnect();
}

/**
 * 건강 데이터 동기화 (최근 7일)
 * @returns {Promise<{ success: boolean, syncedAt?: Date, recordCount?: number, reason?: string, summaries?: import('./schemas').WearableSleepSummary[] }>}
 */
export async function syncHealthData() {
  const platform = getHealthPlatform();
  if (platform === 'web') {
    return { success: false, reason: 'web-not-supported' };
  }

  const status = await checkHealthConnection();
  if (!status.connected) return { success: false, reason: status.error || '건강 앱에 먼저 연결해주세요.' };
  const endDate = getTodayString();
  const startStr = getDaysAgo(6);

  const sleepData = await getWearableProvider().getSleepSummaries(startStr, endDate);

  return {
    success: true,
    syncedAt: new Date(),
    recordCount: sleepData.length,
    summaries: sleepData.map(summary => WearableSleepSummarySchema.parse(summary)),
  };
}

export default {
  getHealthPlatform,
  getWearableProvider,
  initWearableProvider,
  setWearableProvider,
  requestHealthPermissions,
  getSleepData,
  getTodaySleepData,
  checkHealthConnection,
  disconnectHealth,
  syncHealthData,
};
