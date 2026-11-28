import storage from '../adapters/storage';

export const MILESTONE_MESSAGES = {
  3: '3일 연속 기록! 좋은 시작이에요',
  7: '1주일 완성! 습관이 되어가고 있어요',
  14: '2주 연속 기록! 꾸준한 시간을 쌓았어요',
  30: '한 달의 기록! 나를 돌아보는 습관이 되었어요',
  60: '60일 연속 기록! 나만의 흐름을 이어가고 있어요',
  100: '100일의 기록! 차곡차곡 쌓은 시간을 축하해요',
};
let pending = Promise.resolve();

/** Serialize read/write so strict mode and simultaneous mounts cannot celebrate twice. */
export function claimMilestone(userId, days, date) {
  const work = pending.then(async () => {
    if (!userId || !MILESTONE_MESSAGES[days] || !date) return null;
    const key = `milestone:${userId}`;
    const marker = `${date}:${days}`;
    if (await storage.get(key) === marker) return null;
    await storage.set(key, marker);
    return MILESTONE_MESSAGES[days];
  });
  pending = work.then(() => undefined, () => undefined);
  return work;
}
