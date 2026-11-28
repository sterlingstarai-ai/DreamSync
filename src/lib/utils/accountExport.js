/** Only export the selected account's live records. */
export function buildAccountExport({ userId, dreams = [], checkIns = [], symbols = [], forecasts = [], sleep = [], coachPlans = {}, goals = {}, settings = {} }) {
  if (!userId) throw new Error('내보낼 사용자 정보가 없습니다.');
  const own = records => records.filter(record => record.userId === userId && !record.deletedAt);
  return {
    exportedAt: new Date().toISOString(),
    version: '1.1',
    dreams: own(dreams),
    checkIns: own(checkIns),
    symbols: own(symbols),
    forecasts: own(forecasts),
    sleep: own(sleep),
    coachPlans: own(Object.values(coachPlans[userId] || {})),
    goals: goals[userId] || {},
    settings,
  };
}
