/** Apple 건강 bridge is not included in this build. Never report a simulated connection. */
import { estimateSleepQuality } from './schemas';
import { createUnavailableProvider } from './unavailableProvider';

/** @param {Object} raw @param {string} date */
function transformSleepData(raw, date) {
  const totalSleepMinutes = raw.totalSleepMinutes ?? raw.duration ?? null;
  const remMinutes = raw.remMinutes ?? null;
  const deepMinutes = raw.deepMinutes ?? null;
  const hrvMs = raw.hrvMs ?? raw.hrv ?? null;

  return {
    date,
    totalSleepMinutes,
    sleepQualityScore: estimateSleepQuality({ totalSleepMinutes, remMinutes, deepMinutes, hrvMs }),
    remMinutes,
    deepMinutes,
    hrvMs,
    bedTime: raw.bedTime ?? null,
    wakeTime: raw.wakeTime ?? null,
    source: 'healthkit',
    fetchedAt: new Date().toISOString(),
  };
}


const HealthKitProvider = createUnavailableProvider(
  'healthkit', 'healthkit', '이 앱 빌드에는 Apple 건강 연동이 포함되어 있지 않습니다. 수면 정보를 직접 기록해주세요.',
);
export { transformSleepData };
export default HealthKitProvider;
