import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LocalNotifications } from '@capacitor/local-notifications';
import { NOTIFICATION_IDS, parseReminderTime, reminderMessage, buildNotificationPlan, applySchedules, cancelOwnedNotifications } from './scheduler';

const settings = { enabled: true, morningReminder: true, morningTime: '07:00', eveningReminder: true, eveningTime: '21:30', weeklyReport: true };
const context = { userId: 'user-a', name: '민수', streak: 7, lastActiveAt: new Date(2026, 8, 8, 9) };
beforeEach(() => {
  globalThis.__setCapacitorPlatform('ios');
  vi.clearAllMocks();
  LocalNotifications.checkPermissions.mockResolvedValue({ display: 'granted' });
  LocalNotifications.requestPermissions.mockResolvedValue({ display: 'granted' });
  LocalNotifications.schedule.mockResolvedValue(undefined);
  LocalNotifications.cancel.mockResolvedValue(undefined);
});

describe('notification plan', () => {
  it.each(['', '7:00', '24:00', '12:60', null, 'NaN:NaN'])('rejects invalid reminder time %s', time => {
    expect(parseReminderTime(time)).toBeNull();
  });
  it('personalizes messages without exposing dream or health content', () => {
    expect(reminderMessage('morning', context, 0.5).title).toContain('7일');
    expect(reminderMessage('evening', context, 0.5).title).toContain('민수');
  });
  it('schedules 3/7/14-day reminders at local evening times', () => {
    const plan = buildNotificationPlan(settings, context);
    expect(plan).toHaveLength(6);
    const returns = plan.filter(item => item.actionTypeId === 'RETURN_REMINDER');
    expect(returns.map(item => item.schedule.at.getDate())).toEqual([11, 15, 22]);
    expect(returns.every(item => item.schedule.at.getHours() === 19)).toBe(true);
    expect(returns.every(item => item.extra.userId === 'user-a')).toBe(true);
    expect(returns.some(item => item.body.includes('새로운 기능'))).toBe(false);
  });
  it('moves inactive reminders forward when the user returns', () => {
    const plan = buildNotificationPlan(settings, { ...context, lastActiveAt: new Date(2026, 8, 10, 23) });
    expect(plan.find(item => item.id === NOTIFICATION_IDS.RETURN_3).schedule.at.getDate()).toBe(13);
  });
  it('builds no plan while disabled or signed out', () => {
    expect(buildNotificationPlan({ ...settings, enabled: false }, context)).toEqual([]);
    expect(buildNotificationPlan(settings, {})).toEqual([]);
  });
});

describe('device scheduling', () => {
  it('checks permission without prompting during automatic refresh', async () => {
    await expect(applySchedules(settings, context)).resolves.toBe(true);
    expect(LocalNotifications.requestPermissions).not.toHaveBeenCalled();
    expect(LocalNotifications.schedule).toHaveBeenCalledOnce();
  });
  it('does not schedule without permission and clears prior account reminders', async () => {
    LocalNotifications.checkPermissions.mockResolvedValue({ display: 'denied' });
    await expect(applySchedules(settings, context)).resolves.toBe(false);
    expect(LocalNotifications.schedule).not.toHaveBeenCalled();
    expect(LocalNotifications.cancel).toHaveBeenCalledOnce();
    expect(LocalNotifications.requestPermissions).not.toHaveBeenCalled();
  });
  it('requests permission once for an explicit settings change', async () => {
    LocalNotifications.checkPermissions.mockResolvedValue({ display: 'prompt' });
    await applySchedules(settings, context, { requestPermission: true });
    expect(LocalNotifications.requestPermissions).toHaveBeenCalledOnce();
  });
  it('cancels only owned notification IDs when disabled', async () => {
    await applySchedules({ ...settings, enabled: false }, context);
    expect(LocalNotifications.cancel).toHaveBeenCalledWith({ notifications: Object.values(NOTIFICATION_IDS).map(id => ({ id })) });
    expect(LocalNotifications.schedule).not.toHaveBeenCalled();
  });
  it('serializes logout after any outstanding scheduling operation', async () => {
    let complete;
    LocalNotifications.schedule.mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
    const scheduled = applySchedules(settings, context);
    const cancelled = cancelOwnedNotifications();
    await vi.waitFor(() => expect(complete).toBeTypeOf('function'));
    expect(LocalNotifications.cancel).toHaveBeenCalledTimes(1);
    complete();
    await Promise.all([scheduled, cancelled]);
    expect(LocalNotifications.cancel).toHaveBeenCalledTimes(2);
    expect(LocalNotifications.cancel.mock.invocationCallOrder.at(-1)).toBeGreaterThan(LocalNotifications.schedule.mock.invocationCallOrder[0]);
  });
  it('does not call native APIs on the web', async () => {
    globalThis.__setCapacitorPlatform('web');
    await expect(applySchedules(settings, context)).resolves.toBe(false);
    await expect(cancelOwnedNotifications()).resolves.toBe(true);
    expect(LocalNotifications.checkPermissions).not.toHaveBeenCalled();
    expect(LocalNotifications.cancel).not.toHaveBeenCalled();
  });
});
