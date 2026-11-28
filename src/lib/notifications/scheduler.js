import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';

export const NOTIFICATION_IDS = {
  MORNING_REMINDER: 1, EVENING_REMINDER: 2, WEEKLY_REPORT: 3,
  RETURN_3: 103, RETURN_7: 107, RETURN_14: 114, TEST_NOTIFICATION: 9000,
};
let queue = Promise.resolve();

export function parseReminderTime(time) {
  if (typeof time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  const [hour, minute] = time.split(':').map(Number);
  return { hour, minute };
}

/** No dream content or health details are included in lock-screen notifications. */
export function reminderMessage(type, { name = '', streak = 0 } = {}, pick = Math.random()) {
  const morning = [
    ['어젯밤 꿈을 기억하시나요? 🌙', '잊기 전에 꿈을 기록해보세요.'],
    [streak > 1 ? `최근 ${streak}일 연속 기록했어요` : '오늘의 꿈을 남겨보세요', '작은 기록을 이어가며 나만의 패턴을 찾아보세요.'],
    ['새로운 꿈의 장면이 떠오르나요?', '기억나는 단어 하나부터 적어도 좋아요.'],
  ];
  const evening = [
    ['오늘 하루는 어땠나요? ✨', '30초 체크인으로 하루를 돌아보세요.'],
    [name ? `${String(name).slice(0, 30)}님, 잠시 쉬어가요` : '잠시 쉬어가요', '오늘의 기분과 컨디션을 남겨보세요.'],
    ['하루의 마지막 작은 기록', '내일 돌아볼 수 있도록 오늘의 느낌을 남겨보세요.'],
  ];
  const options = type === 'morning' ? morning : evening;
  const [title, body] = options[Math.min(2, Math.max(0, Math.floor(pick * options.length)))];
  return { title, body };
}

export function buildNotificationPlan(settings, context = {}) {
  const { userId = null, name = '', streak = 0, lastActiveAt = new Date() } = context;
  if (!settings.enabled || !userId) return [];
  const extra = { userId };
  /** @type {import('@capacitor/local-notifications').LocalNotificationSchema[]} */
  const notifications = [];
  for (const [type, enabled, time, id, actionTypeId] of [
    ['morning', settings.morningReminder, settings.morningTime, NOTIFICATION_IDS.MORNING_REMINDER, 'DREAM_REMINDER'],
    ['evening', settings.eveningReminder, settings.eveningTime, NOTIFICATION_IDS.EVENING_REMINDER, 'CHECKIN_REMINDER'],
  ]) {
    if (!enabled) continue;
    const on = parseReminderTime(time);
    if (!on) throw new Error('알림 시간을 HH:mm 형식으로 입력해주세요.');
    notifications.push({ id, ...reminderMessage(type, { name, streak }), schedule: { on, repeats: true }, sound: 'default', actionTypeId, extra });
  }
  if (settings.weeklyReport) {
    notifications.push({
      id: NOTIFICATION_IDS.WEEKLY_REPORT, title: '이번 주 기록을 돌아볼 시간이에요 📊', body: '지난 한 주의 패턴을 확인해보세요.',
      schedule: { on: { weekday: 1, hour: 10, minute: 0 }, repeats: true }, sound: 'default', actionTypeId: 'WEEKLY_REPORT', extra,
    });
  }
  // One-time reminders survive app closure and move forward on the next visit.
  /** @type {Array<[number, number, string]>} */
  const inactiveReminders = [
    [3, NOTIFICATION_IDS.RETURN_3, '며칠 쉬어가도 괜찮아요. 기억나는 꿈이 있다면 남겨보세요.'],
    [7, NOTIFICATION_IDS.RETURN_7, '지난 기록에서 나만의 패턴을 다시 살펴보세요.'],
    [14, NOTIFICATION_IDS.RETURN_14, '오늘의 작은 기록부터 가볍게 다시 시작해볼까요?'],
  ];
  for (const [days, id, body] of inactiveReminders) {
    const at = new Date(lastActiveAt);
    at.setDate(at.getDate() + days);
    at.setHours(19, 0, 0, 0);
    notifications.push({ id, title: 'DreamSync에서 나를 돌아보는 시간', body, schedule: { at, allowWhileIdle: true }, sound: 'default', actionTypeId: 'RETURN_REMINDER', extra });
  }
  return notifications;
}

function enqueue(operation) {
  const result = queue.then(operation, operation);
  queue = result.catch(() => {});
  return result;
}

export function cancelOwnedNotifications() {
  if (!Capacitor.isNativePlatform()) return Promise.resolve(true);
  return enqueue(async () => {
    await LocalNotifications.cancel({ notifications: Object.values(NOTIFICATION_IDS).map(id => ({ id })) });
    return true;
  });
}

/** Serial operations ensure a logout/disable always cancels an in-flight schedule. */
export function applySchedules(settings, context, { requestPermission = false } = {}) {
  if (!Capacitor.isNativePlatform()) return Promise.resolve(false);
  return enqueue(async () => {
    const notifications = buildNotificationPlan(settings, context);
    if (notifications.length === 0) {
      await LocalNotifications.cancel({ notifications: Object.values(NOTIFICATION_IDS).map(id => ({ id })) });
      return true;
    }
    let permission = await LocalNotifications.checkPermissions();
    if (permission.display !== 'granted' && requestPermission) permission = await LocalNotifications.requestPermissions();
    // Clear old-account schedules even when the new permission is denied.
    await LocalNotifications.cancel({ notifications: Object.values(NOTIFICATION_IDS).map(id => ({ id })) });
    if (permission.display !== 'granted') return false;
    await LocalNotifications.schedule({ notifications });
    return true;
  });
}
