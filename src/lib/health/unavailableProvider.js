/** Honest unavailable state until a native bridge has been installed and validated. */
export function createUnavailableProvider(name, platform, reason) {
  return {
    name,
    async getStatus() {
      return { connected: false, platform, lastSync: null, permissions: [], error: reason };
    },
    async requestPermissions() { return { granted: false, reason }; },
    async disconnect() {},
    async getSleepSummaries() { return []; },
    async getSleepSummary() { return null; },
  };
}

export default createUnavailableProvider('web', 'web', '건강 데이터 연동은 지원되는 모바일 앱에서 사용할 수 있습니다.');
