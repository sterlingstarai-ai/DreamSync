/** Health connection and local sleep import. Native availability is reported explicitly. */
import { useState, useEffect, useCallback } from 'react';
import {
  getHealthPlatform, requestHealthPermissions, checkHealthConnection,
  syncHealthData, getTodaySleepData, getSleepData, disconnectHealth,
} from '../lib/health/healthkit';
import useFeatureFlags from './useFeatureFlags';
import useSleepStore from '../store/useSleepStore';
import useAuthStore from '../store/useAuthStore';

export function useHealthKit() {
  const { isEnabled } = useFeatureFlags();
  const userId = useAuthStore(state => state.user?.id);
  const healthKitEnabled = isEnabled('healthkit');
  const [isConnected, setIsConnected] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [platform, setPlatform] = useState(null);
  const [lastSync, setLastSync] = useState(null);
  const [todaySleep, setTodaySleep] = useState(null);
  const [error, setError] = useState(null);
  const [unavailableReason, setUnavailableReason] = useState(null);

  useEffect(() => {
    let disposed = false;
    async function init() {
      setIsLoading(true);
      setIsConnected(false);
      setTodaySleep(null);
      setLastSync(null);
      setError(null);
      setPlatform(getHealthPlatform());
      try {
        const status = await checkHealthConnection();
        if (disposed) return;
        setUnavailableReason(status.error || null);
        if (!healthKitEnabled || !userId) return;
        setIsConnected(status.connected);
        setLastSync(status.lastSync);
        if (status.connected) {
          const sleep = await getTodaySleepData();
          if (!disposed) setTodaySleep(sleep);
        }
      } catch (failure) {
        if (!disposed) setError(failure.message);
      } finally {
        if (!disposed) setIsLoading(false);
      }
    }
    init();
    return () => { disposed = true; };
  }, [healthKitEnabled, userId]);

  const importSleep = useCallback(async () => {
    const ownerId = userId;
    if (!ownerId) throw new Error('로그인이 필요합니다.');
    const result = await syncHealthData();
    if (!result.success) throw new Error(result.reason || '수면 데이터를 동기화할 수 없습니다.');
    if (useAuthStore.getState().user?.id !== ownerId) throw new Error('계정이 변경되어 동기화를 중단했습니다.');
    useSleepStore.getState().setSleepSummaries(result.summaries || [], ownerId);
    const sleep = await getTodaySleepData();
    if (useAuthStore.getState().user?.id !== ownerId) throw new Error('계정이 변경되어 동기화를 중단했습니다.');
    setLastSync(result.syncedAt?.toISOString() || null);
    setTodaySleep(sleep);
    return result;
  }, [userId]);

  const sync = useCallback(async () => {
    if (!healthKitEnabled || !isConnected) throw new Error('건강 앱에 먼저 연결해주세요.');
    setIsLoading(true);
    setError(null);
    try { return await importSleep(); }
    catch (failure) { setError(failure.message); throw failure; }
    finally { setIsLoading(false); }
  }, [healthKitEnabled, isConnected, importSleep]);

  const connect = useCallback(async () => {
    if (!healthKitEnabled) throw new Error('건강 데이터 연동이 비활성화되어 있습니다.');
    if (!userId) throw new Error('로그인이 필요합니다.');
    setIsLoading(true);
    setError(null);
    try {
      const result = await requestHealthPermissions();
      if (!result.granted) throw new Error(result.reason || '권한이 거부되었습니다.');
      // Initial import must not use sync's stale disconnected state.
      setIsConnected(true);
      await importSleep();
    } catch (failure) {
      const status = await checkHealthConnection().catch(() => ({ connected: false }));
      setIsConnected(status.connected && useAuthStore.getState().user?.id === userId);
      setError(failure.message);
      throw failure;
    } finally { setIsLoading(false); }
  }, [healthKitEnabled, userId, importSleep]);

  const disconnect = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      await disconnectHealth();
      setIsConnected(false);
      setTodaySleep(null);
      setLastSync(null);
    } catch (failure) { setError(failure.message); throw failure; }
    finally { setIsLoading(false); }
  }, []);

  const fetchSleepData = useCallback(async (startDate, endDate) => {
    if (!healthKitEnabled || !isConnected) return [];
    return getSleepData(startDate, endDate);
  }, [healthKitEnabled, isConnected]);

  return {
    isConnected, isLoading, platform, lastSync, todaySleep, error, unavailableReason, healthKitEnabled,
    connect, disconnect, sync, fetchSleepData,
    isSupported: platform !== null && platform !== 'web' && !unavailableReason,
    platformLabel: platform === 'healthkit' ? 'Apple 건강' : platform === 'health-connect' ? 'Health Connect' : null,
  };
}
export default useHealthKit;
