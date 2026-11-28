/**
 * 알림 관련 훅
 * Capacitor Local Notifications 사용
 */
import { useState, useCallback, useEffect } from 'react';
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import logger from '../lib/utils/logger';
import analytics from '../lib/adapters/analytics';
import SentryAdapter from '../lib/adapters/analytics/sentry';
import useAuthStore from '../store/useAuthStore';
import useCheckInStore from '../store/useCheckInStore';
import { NOTIFICATION_IDS, parseReminderTime, reminderMessage, applySchedules, cancelOwnedNotifications } from '../lib/notifications/scheduler';

/**
 * 알림 훅
 * @returns {Object}
 */
export default function useNotifications() {
  const [hasPermission, setHasPermission] = useState(false);
  const [isNative, setIsNative] = useState(false);

  /**
   * 권한 확인
   */
  const checkPermission = useCallback(async () => {
    if (!Capacitor.isNativePlatform()) {
      return false;
    }

    try {
      const status = await LocalNotifications.checkPermissions();
      const granted = status.display === 'granted';
      setHasPermission(granted);
      return granted;
    } catch (error) {
      setHasPermission(false);
      logger.error('Failed to check notification permission:', error);
      SentryAdapter.setTag('notification_permission_failure', 'check');
      SentryAdapter.captureException(error, { context: 'notification_permission_check' });
      return false;
    }
  }, []);

  /**
   * 초기화
   */
  useEffect(() => {
    const init = async () => {
      const native = Capacitor.isNativePlatform();
      setIsNative(native);

      if (native) {
        await checkPermission();
      }
    };

    init();
  }, [checkPermission]);

  useEffect(() => {
    if (!isNative) return;

    let listenerHandle = null;
    let disposed = false;

    LocalNotifications.addListener('localNotificationActionPerformed', (event) => {
      const notificationType = event?.notification?.actionTypeId
        || event?.actionId
        || event?.notification?.id
        || 'unknown';
      analytics.track(analytics.events.NOTIFICATION_CLICK, {
        notification_type: String(notificationType),
      });
    })
      .then((handle) => {
        if (disposed) {
          handle.remove().catch(() => {});
          return;
        }
        listenerHandle = handle;
      })
      .catch((error) => {
        logger.error('Failed to register notification click listener:', error);
        SentryAdapter.captureException(error, { context: 'notification_click_listener' });
      });

    return () => {
      disposed = true;
      if (listenerHandle) {
        listenerHandle.remove().catch(() => {});
      }
    };
  }, [isNative]);

  /**
   * 권한 요청
   */
  const requestPermission = useCallback(async () => {
    if (!Capacitor.isNativePlatform()) {
      return false;
    }

    try {
      const status = await LocalNotifications.requestPermissions();
      const granted = status.display === 'granted';
      setHasPermission(granted);
      return granted;
    } catch (error) {
      setHasPermission(false);
      logger.error('Failed to request notification permission:', error);
      SentryAdapter.setTag('notification_permission_failure', 'request');
      SentryAdapter.captureException(error, { context: 'notification_permission_request' });
      return false;
    }
  }, []);

  /**
   * 아침 알림 설정 (꿈 기록 리마인더)
   * @param {string} time - HH:mm 형식
   */
  const scheduleMorningReminder = useCallback(async (time) => {
    const on = parseReminderTime(time);
    if (!Capacitor.isNativePlatform() || !on) return false;
    if (!hasPermission) {
      const granted = await requestPermission();
      if (!granted) return false;
    }

    try {
      const user = useAuthStore.getState().user;
      const context = { name: user?.name || '', streak: user?.id ? useCheckInStore.getState().getStreak(user.id) : 0 };

      await LocalNotifications.schedule({
        notifications: [
          {
            id: NOTIFICATION_IDS.MORNING_REMINDER,
            ...reminderMessage('morning', context),
            schedule: {
              on,
              repeats: true,
            },
            sound: 'default',
            actionTypeId: 'DREAM_REMINDER',
          },
        ],
      });

      return true;
    } catch (error) {
      logger.error('Failed to schedule morning reminder:', error);
      return false;
    }
  }, [hasPermission, requestPermission]);

  /**
   * 저녁 알림 설정 (체크인 리마인더)
   * @param {string} time - HH:mm 형식
   */
  const scheduleEveningReminder = useCallback(async (time) => {
    const on = parseReminderTime(time);
    if (!Capacitor.isNativePlatform() || !on) return false;
    if (!hasPermission) {
      const granted = await requestPermission();
      if (!granted) return false;
    }

    try {
      const user = useAuthStore.getState().user;
      const context = { name: user?.name || '', streak: user?.id ? useCheckInStore.getState().getStreak(user.id) : 0 };

      await LocalNotifications.schedule({
        notifications: [
          {
            id: NOTIFICATION_IDS.EVENING_REMINDER,
            ...reminderMessage('evening', context),
            schedule: {
              on,
              repeats: true,
            },
            sound: 'default',
            actionTypeId: 'CHECKIN_REMINDER',
          },
        ],
      });

      return true;
    } catch (error) {
      logger.error('Failed to schedule evening reminder:', error);
      return false;
    }
  }, [hasPermission, requestPermission]);

  /**
   * 주간 리포트 알림 설정 (일요일)
   */
  const scheduleWeeklyReportReminder = useCallback(async () => {
    if (!Capacitor.isNativePlatform()) return false;
    if (!hasPermission) {
      const granted = await requestPermission();
      if (!granted) return false;
    }

    try {
      await LocalNotifications.schedule({
        notifications: [
          {
            id: NOTIFICATION_IDS.WEEKLY_REPORT,
            title: '이번 주 기록을 돌아볼 시간이에요 📊',
            body: '지난 한 주의 패턴을 확인해보세요.',
            schedule: {
              on: {
                weekday: 1, // 일요일
                hour: 10,
                minute: 0,
              },
              repeats: true,
            },
            sound: 'default',
            actionTypeId: 'WEEKLY_REPORT',
          },
        ],
      });

      return true;
    } catch (error) {
      logger.error('Failed to schedule weekly report reminder:', error);
      return false;
    }
  }, [hasPermission, requestPermission]);

  /**
   * 특정 알림 취소
   * @param {number} id
   */
  const cancelNotification = useCallback(async (id) => {
    if (!Capacitor.isNativePlatform()) return true;
    try {
      await LocalNotifications.cancel({ notifications: [{ id }] });
      return true;
    } catch (error) {
      logger.error('Failed to cancel notification:', error);
      return false;
    }
  }, []);

  /**
   * 모든 알림 취소
   */
  const cancelAllNotifications = useCallback(async () => {
    try {
      await cancelOwnedNotifications();
      return true;
    } catch (error) {
      logger.error('Failed to cancel all notifications:', error);
      return false;
    }
  }, []);

  /**
   * 테스트 알림 예약
   * @param {number} [delayMinutes=1]
   */
  const scheduleTestNotification = useCallback(async (delayMinutes = 1) => {
    if (!Capacitor.isNativePlatform() || !Number.isFinite(delayMinutes) || delayMinutes <= 0) return false;

    if (!hasPermission) {
      const granted = await requestPermission();
      if (!granted) return false;
    }

    try {
      const at = new Date(Date.now() + Math.max(1, delayMinutes) * 60 * 1000);

      await LocalNotifications.schedule({
        notifications: [
          {
            id: NOTIFICATION_IDS.TEST_NOTIFICATION,
            title: 'DreamSync 테스트 알림',
            body: '알림 설정이 정상적으로 동작하고 있어요.',
            schedule: {
              at,
              allowWhileIdle: true,
            },
            sound: 'default',
            actionTypeId: 'TEST_NOTIFICATION',
          },
        ],
      });
      return true;
    } catch (error) {
      logger.error('Failed to schedule test notification:', error);
      return false;
    }
  }, [hasPermission, requestPermission]);

  /**
   * 알림 설정 일괄 적용
   * @param {Object} settings
   */
  const applyNotificationSettings = useCallback(async (settings) => {
    const auth = useAuthStore.getState();
    const user = auth.isAuthenticated ? auth.user : null;
    try {
      const applied = await applySchedules(settings, {
        userId: user?.id, name: user?.name || '',
        streak: user?.id ? useCheckInStore.getState().getStreak(user.id) : 0,
      }, { requestPermission: true });
      await checkPermission();
      return applied;
    } catch (error) {
      logger.error('Failed to apply notification settings:', error);
      return false;
    }
  }, [checkPermission]);

  return {
    // 상태
    hasPermission,
    isNative,

    // 액션
    checkPermission,
    requestPermission,
    scheduleMorningReminder,
    scheduleEveningReminder,
    scheduleWeeklyReportReminder,
    cancelNotification,
    cancelAllNotifications,
    scheduleTestNotification,
    applyNotificationSettings,

    // 상수
    NOTIFICATION_IDS,
  };
}
