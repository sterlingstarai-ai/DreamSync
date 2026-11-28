/** Install once at the app root. Background reminders are scheduled while the app is active. */
import { useEffect } from 'react';
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import useAuthStore from '../store/useAuthStore';
import useSettingsStore from '../store/useSettingsStore';
import useCheckInStore from '../store/useCheckInStore';
import { applySchedules, cancelOwnedNotifications } from '../lib/notifications/scheduler';
import logger from '../lib/utils/logger';

export default function useNotificationLifecycle(ready = true) {
  useEffect(() => {
    if (!ready || !Capacitor.isNativePlatform()) return;
    let disposed = false;
    let lastActiveAt = new Date();
    let handle;
    const refresh = () => {
      if (disposed || !useAuthStore.persist.hasHydrated() || !useSettingsStore.persist.hasHydrated()) return;
      const auth = useAuthStore.getState();
      const user = auth.isAuthenticated ? auth.user : null;
      const settings = useSettingsStore.getState().notifications;
      const operation = user?.id
        ? applySchedules(settings, { userId: user.id, name: user.name, streak: useCheckInStore.getState().getStreak(user.id), lastActiveAt })
        : cancelOwnedNotifications();
      operation.catch(error => logger.error('알림 예약을 갱신하지 못했습니다.', { message: error.message }));
    };
    const active = () => { lastActiveAt = new Date(); refresh(); };
    const onVisibility = () => { if (document.visibilityState === 'visible') active(); };
    const unsubscribeAuth = useAuthStore.subscribe((state, previous) => {
      if (state.user?.id !== previous.user?.id || state.isAuthenticated !== previous.isAuthenticated) active();
    });
    const unsubscribeSettings = useSettingsStore.subscribe((state, previous) => {
      if (state.notifications !== previous.notifications) refresh();
    });
    const unsubscribeCheckIns = useCheckInStore.subscribe((state, previous) => {
      if (state.logs !== previous.logs) refresh();
    });
    const offAuthHydration = useAuthStore.persist.onFinishHydration(refresh);
    const offSettingsHydration = useSettingsStore.persist.onFinishHydration(refresh);
    document.addEventListener('visibilitychange', onVisibility);
    App.addListener('appStateChange', ({ isActive }) => { if (isActive) active(); })
      .then(listener => { if (disposed) listener.remove(); else handle = listener; })
      .catch(error => logger.error('앱 상태 알림을 등록하지 못했습니다.', { message: error.message }));
    refresh();
    return () => {
      disposed = true;
      unsubscribeAuth(); unsubscribeSettings(); unsubscribeCheckIns(); offAuthHydration(); offSettingsHydration();
      document.removeEventListener('visibilitychange', onVisibility);
      handle?.remove().catch(() => {});
      // Keep scheduled reminders after normal app closure; auth changes cancel explicitly.
    };
  }, [ready]);
}
