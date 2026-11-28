/**
 * 인증 상태 관리 스토어
 * 1단계: 로컬 스토리지 기반
 */
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { generateId } from '../lib/utils/id';
import { zustandStorage } from '../lib/adapters/storage';
import analytics from '../lib/adapters/analytics';
import { getAPIAdapter } from '../lib/adapters/api';
import { bootstrapRemoteAccount } from '../lib/sync/bootstrap';
import { getPlatformLabel } from '../lib/platform';
import { requestFlush } from '../lib/offline/syncQueue';
import { Network } from '@capacitor/network';

const MIN_PASSWORD_LENGTH = 6;
const PASSWORD_HASH_VERSION = 1;
let metadataSync = Promise.resolve();
let sessionRestore = null;
let sessionRestoreController = null;
const confirmedAccountDeletions = new Set();

function persistedAuthState(state) {
  return {
    user: state.user, token: state.token, isAuthenticated: state.isAuthenticated,
    pendingMetadataByUser: state.pendingMetadataByUser, signedOutLocally: state.signedOutLocally,
    pendingAccountDeletion: state.pendingAccountDeletion,
  };
}

/**
 * 기본 사용자 설정
 */
const defaultSettings = {
  notifications: true,
  reminderTime: '21:00',
  theme: 'dark',
  language: 'ko',
};

function normalizeEmail(email = '') {
  return String(email || '').trim().toLowerCase();
}

function getAuthMethod(email = '') {
  return normalizeEmail(email).startsWith('guest@') ? 'guest' : 'email';
}

function createSalt() {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
  }
  return `${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`;
}

function isRemoteAuthMode() {
  return import.meta.env.VITE_BACKEND === 'supabase';
}

function canPromoteLocalData(previousUser, nextUser) {
  if (!previousUser?.id || !nextUser?.id || previousUser.id === nextUser.id) {
    return false;
  }
  if (previousUser.authProvider === 'supabase') {
    return false;
  }
  return getAuthMethod(previousUser.email) === 'guest' && getAuthMethod(nextUser.email) !== 'guest';
}

function getRemoteBootstrapOptions(previousUser, nextUser) {
  const allowLocalPromotion = canPromoteLocalData(previousUser, nextUser);
  return {
    previousUserId: allowLocalPromotion ? previousUser.id : null,
    allowLocalPromotion,
  };
}

function getRemoteUserSettings(previousUser, nextUser, bootstrapOptions) {
  if (previousUser?.id === nextUser?.id || bootstrapOptions.allowLocalPromotion) {
    return previousUser?.settings || defaultSettings;
  }
  return null;
}

async function cleanupRemoteSession(api) {
  try {
    await api.signOut();
  } catch {
    // 로그인 확정 전 정리 실패는 로컬 상태를 오염시키지 않도록 무시
  }
}

function buildSupabaseUser(authUser, fallbackName, settings) {
  const normalizedEmail = normalizeEmail(authUser?.email || '');
  return {
    id: authUser?.id,
    email: normalizedEmail,
    name: authUser?.user_metadata?.name || fallbackName || normalizedEmail.split('@')[0],
    avatar: authUser?.user_metadata?.avatar || null,
    settings: { ...defaultSettings, ...(authUser?.user_metadata?.settings || {}), ...(settings || {}) },
    onboardingCompleted: Boolean(authUser?.user_metadata?.onboardingCompleted),
    createdAt: authUser?.created_at || new Date().toISOString(),
    authProvider: 'supabase',
  };
}

async function hashPassword(password, salt) {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    let hash = 0;
    const input = `${salt}:${password}`;
    for (let i = 0; i < input.length; i++) {
      hash = ((hash << 5) - hash) + input.charCodeAt(i);
      hash |= 0;
    }
    return `legacy_${Math.abs(hash).toString(16)}`;
  }
  const encoder = new TextEncoder();
  const data = encoder.encode(`${salt}:${password}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
}

async function createCredential(password) {
  const passwordSalt = createSalt();
  const passwordHash = await hashPassword(password, passwordSalt);
  return {
    passwordSalt,
    passwordHash,
    passwordHashVersion: PASSWORD_HASH_VERSION,
  };
}

async function verifyPassword(user, password) {
  if (!user?.passwordHash || !user?.passwordSalt || !password) return false;
  const computed = await hashPassword(password, user.passwordSalt);
  return computed === user.passwordHash;
}

/**
 * @typedef {Object} AuthState
 * @property {Object|null} user - 현재 사용자
 * @property {boolean} isAuthenticated - 인증 여부
 * @property {boolean} isLoading - 로딩 상태
 */

const useAuthStore = create(
  persist(
    (set, get) => ({
      // 상태
      user: null,
      token: null,
      isAuthenticated: false,
      isLoading: false,
      pendingMetadataByUser: {},
      signedOutLocally: false,
      pendingAccountDeletion: null,

      // 액션
      /**
       * 회원가입 (로컬)
       * @param {Object} params
       * @param {string} params.email
       * @param {string} params.password
       * @param {string} [params.name]
       */
      signUp: async ({ email, password, name }) => {
        set({ isLoading: true });

        // 시뮬레이션 딜레이
        await new Promise(resolve => setTimeout(resolve, 500));

        const normalizedEmail = normalizeEmail(email);
        if (!normalizedEmail || !password) {
          set({ isLoading: false });
          return { success: false, error: '이메일과 비밀번호를 입력해주세요.' };
        }
        if (password.length < MIN_PASSWORD_LENGTH) {
          set({ isLoading: false });
          return { success: false, error: `비밀번호는 ${MIN_PASSWORD_LENGTH}자 이상이어야 합니다.` };
        }

        if (isRemoteAuthMode()) {
          const previousUser = get().user || null;
          let api = null;
          try {
            api = getAPIAdapter();
            if (typeof api.isConfigured === 'function' && !api.isConfigured()) {
              set({ isLoading: false });
              return { success: false, error: 'Supabase 설정이 완료되지 않았습니다.' };
            }

            const data = await api.signUp(normalizedEmail, password, { name: name || normalizedEmail.split('@')[0] });
            const authUser = data?.user || data?.session?.user;
            if (!authUser?.id) {
              set({ isLoading: false });
              return { success: false, error: '회원가입에 실패했습니다.' };
            }

            if (!data?.session?.access_token) {
              set({ isLoading: false });
              return { success: true, requiresEmailConfirmation: true, email: normalizedEmail };
            }

            const remoteIdentity = {
              id: authUser.id,
              email: normalizeEmail(authUser.email || normalizedEmail),
            };
            const bootstrapOptions = getRemoteBootstrapOptions(previousUser, remoteIdentity);
            const user = buildSupabaseUser(
              authUser,
              name,
              getRemoteUserSettings(previousUser, remoteIdentity, bootstrapOptions),
            );
            Object.assign(user, get().pendingMetadataByUser[authUser.id] || {});
            const token = data?.session?.access_token || null;

            await bootstrapRemoteAccount({
              ...bootstrapOptions,
              nextUserId: user.id,
            });

            set({
              user,
              token,
              isAuthenticated: true,
              isLoading: false,
              signedOutLocally: false,
            });
            requestFlush();
            void get().syncUserMetadata(user.id);

            analytics.identify(user.id, {
              name: user.name,
              email: user.email,
              createdAt: user.createdAt,
              platform: getPlatformLabel(),
              appVersion: import.meta.env.VITE_APP_VERSION || '0.0.1',
            });
            analytics.setUserProperties({
              $name: user.name,
              $email: user.email,
              signup_date: user.createdAt,
              platform: getPlatformLabel(),
              onboarding_completed: user.onboardingCompleted,
            });
            analytics.track(analytics.events.AUTH_SIGNUP, {
              method: getAuthMethod(user.email),
            });

            return { success: true, user };
          } catch (error) {
            if (api) {
              await cleanupRemoteSession(api);
            }
            set({ isLoading: false });
            return { success: false, error: error?.message || '회원가입에 실패했습니다.' };
          }
        }

        const credential = await createCredential(password);
        const user = {
          id: generateId(),
          email: normalizedEmail,
          name: name || normalizedEmail.split('@')[0],
          avatar: null,
          settings: defaultSettings,
          onboardingCompleted: false,
          createdAt: new Date().toISOString(),
          authProvider: 'local',
          ...credential,
        };

        set({
          user,
          token: null,
          isAuthenticated: true,
          isLoading: false,
        });

        analytics.identify(user.id, {
          name: user.name,
          email: user.email,
          createdAt: user.createdAt,
          platform: getPlatformLabel(),
          appVersion: import.meta.env.VITE_APP_VERSION || '0.0.1',
        });
        analytics.setUserProperties({
          $name: user.name,
          $email: user.email,
          signup_date: user.createdAt,
          platform: getPlatformLabel(),
          onboarding_completed: false,
        });
        analytics.track(analytics.events.AUTH_SIGNUP, {
          method: getAuthMethod(user.email),
        });

        return { success: true, user };
      },

      /**
       * 로그인 (로컬)
       * @param {Object} params
       * @param {string} params.email
       * @param {string} params.password
       */
      signIn: async ({ email, password }) => {
        set({ isLoading: true });

        await new Promise(resolve => setTimeout(resolve, 500));

        const normalizedEmail = normalizeEmail(email);
        if (!normalizedEmail || !password) {
          set({ isLoading: false });
          return { success: false, error: '이메일과 비밀번호를 입력해주세요.' };
        }

        if (isRemoteAuthMode()) {
          const previousUser = get().user || null;
          let api = null;
          try {
            api = getAPIAdapter();
            if (typeof api.isConfigured === 'function' && !api.isConfigured()) {
              set({ isLoading: false });
              return { success: false, error: 'Supabase 설정이 완료되지 않았습니다.' };
            }

            const data = await api.signIn(normalizedEmail, password);
            const authUser = data?.user || data?.session?.user;
            if (!authUser?.id) {
              set({ isLoading: false });
              return { success: false, error: '로그인에 실패했습니다.' };
            }

            const remoteIdentity = {
              id: authUser.id,
              email: normalizeEmail(authUser.email || normalizedEmail),
            };
            const bootstrapOptions = getRemoteBootstrapOptions(previousUser, remoteIdentity);
            const user = buildSupabaseUser(
              authUser,
              null,
              getRemoteUserSettings(previousUser, remoteIdentity, bootstrapOptions),
            );
            Object.assign(user, get().pendingMetadataByUser[authUser.id] || {});
            const token = data?.session?.access_token || null;

            await bootstrapRemoteAccount({
              ...bootstrapOptions,
              nextUserId: user.id,
            });

            set({
              user,
              token,
              isAuthenticated: true,
              isLoading: false,
              signedOutLocally: false,
            });
            requestFlush();
            void get().syncUserMetadata(user.id);

            analytics.identify(user.id, {
              name: user.name,
              email: user.email,
              createdAt: user.createdAt,
              platform: getPlatformLabel(),
              appVersion: import.meta.env.VITE_APP_VERSION || '0.0.1',
            });
            analytics.track(analytics.events.AUTH_LOGIN, {
              method: getAuthMethod(user.email),
            });

            return { success: true, user };
          } catch (error) {
            if (api) {
              await cleanupRemoteSession(api);
            }
            set({ isLoading: false });
            return { success: false, error: error?.message || '로그인에 실패했습니다.' };
          }
        }

        // 로컬 저장된 사용자만 로그인 허용
        const currentUser = get().user;
        if (!currentUser || currentUser.email !== normalizedEmail) {
          set({ isLoading: false });
          return { success: false, error: '등록되지 않은 이메일입니다. 회원가입 후 이용해주세요.' };
        }

        // 레거시 계정(해시 없는 기존 데이터)은 최초 로그인 시 보안 업그레이드
        if (!currentUser.passwordHash || !currentUser.passwordSalt) {
          const upgraded = {
            ...currentUser,
            ...(await createCredential(password)),
          };
          set({
            user: upgraded,
            isAuthenticated: true,
            isLoading: false,
          });
          analytics.identify(upgraded.id, {
            name: upgraded.name,
            email: upgraded.email,
            createdAt: upgraded.createdAt,
            platform: getPlatformLabel(),
            appVersion: import.meta.env.VITE_APP_VERSION || '0.0.1',
          });
          analytics.track(analytics.events.AUTH_LOGIN, {
            method: getAuthMethod(upgraded.email),
          });
          return { success: true, user: upgraded };
        }

        const isValidPassword = await verifyPassword(currentUser, password);
        if (!isValidPassword) {
          set({ isLoading: false });
          return { success: false, error: '비밀번호가 올바르지 않습니다.' };
        }

        set({
          isAuthenticated: true,
          token: null,
          isLoading: false,
        });

        analytics.identify(currentUser.id, {
          name: currentUser.name,
          email: currentUser.email,
          createdAt: currentUser.createdAt,
          platform: getPlatformLabel(),
          appVersion: import.meta.env.VITE_APP_VERSION || '0.0.1',
        });
        analytics.track(analytics.events.AUTH_LOGIN, {
          method: getAuthMethod(currentUser.email),
        });

        return { success: true, user: currentUser };
      },

      /** Retry durable profile/onboarding changes only for the matching session. */
      syncUserMetadata: (userId = get().user?.id) => {
        const operation = metadataSync.catch(() => {}).then(async () => {
          const pending = get().pendingMetadataByUser[userId];
          if (!pending || !isRemoteAuthMode()) return { success: true };
          const api = getAPIAdapter();
          if (typeof api.updateUserMetadata !== 'function') return { success: false };
          try {
            await api.updateUserMetadata(pending, userId);
            if (get().user?.id !== userId) return { success: true };
            set(state => {
              const current = state.pendingMetadataByUser[userId] || {};
              const remaining = Object.fromEntries(Object.entries(current).filter(([key, value]) =>
                JSON.stringify(value) !== JSON.stringify(pending[key])
              ));
              const pendingMetadataByUser = { ...state.pendingMetadataByUser };
              if (Object.keys(remaining).length) pendingMetadataByUser[userId] = remaining;
              else delete pendingMetadataByUser[userId];
              return { pendingMetadataByUser };
            });
            return { success: true };
          } catch (error) {
            // Keep the local change durable for the next login/session restore.
            return { success: false, error: error?.message };
          }
        });
        metadataSync = operation.then(() => {});
        return operation;
      },

      /** Reconcile the persisted app login with Supabase, retaining offline access. */
      restoreSession: () => {
        if (sessionRestore) return sessionRestore;
        const controller = new AbortController();
        sessionRestoreController = controller;
        let timeoutId;
        const restoration = (async () => {
          if (!useAuthStore.persist.hasHydrated()) {
            await new Promise(resolve => {
              const unsubscribe = useAuthStore.persist.onFinishHydration(() => { unsubscribe(); resolve(); });
            });
          }
          if (!isRemoteAuthMode()) return { mode: 'local' };
          if (get().signedOutLocally) return { mode: 'signed_out' };
          if (controller.signal.aborted) return { mode: 'offline' };
          const previous = get();
          const api = getAPIAdapter();
          try {
            const network = await Network.getStatus();
            if (!network.connected || controller.signal.aborted) return { mode: 'offline' };
            const session = await api.getSession();
            if (get().signedOutLocally) return { mode: 'signed_out' };
            if (controller.signal.aborted) return { mode: 'offline' };
            if (!session?.user?.id || !session.access_token) {
              if (previous.user?.authProvider === 'supabase') {
                set({ token: null, isAuthenticated: false, isLoading: false });
              }
              return { mode: 'signed_out' };
            }
            const sameUser = previous.user?.id === session.user.id;
            const user = {
              ...buildSupabaseUser(session.user, null, sameUser ? previous.user.settings : null),
              ...(get().pendingMetadataByUser[session.user.id] || {}),
            };
            set({ user, token: session.access_token, isAuthenticated: true, isLoading: false });
            await get().syncUserMetadata(user.id);
            if (controller.signal.aborted || get().signedOutLocally) return { mode: 'cached' };
            try {
              await bootstrapRemoteAccount({ nextUserId: user.id, allowLocalPromotion: false, signal: controller.signal });
            } catch (error) {
              return { mode: 'cached', error: error?.message };
            }
            requestFlush();
            return { mode: 'restored' };
          } catch (error) {
            if (error?.status === 401 || error?.status === 403 || ['refresh_token_not_found', 'refresh_token_already_used'].includes(error?.code)) {
              set({ token: null, isAuthenticated: false, isLoading: false });
              return { mode: 'signed_out' };
            }
            return { mode: 'offline', error: error?.message };
          }
        })();
        const deadline = new Promise(resolve => {
          timeoutId = setTimeout(() => {
            controller.abort();
            resolve({ mode: 'offline', error: '세션 복원이 지연되어 저장된 기록으로 시작합니다.' });
          }, 8000);
        });
        sessionRestore = Promise.race([restoration, deadline]).finally(() => {
          clearTimeout(timeoutId);
          sessionRestore = null;
          if (sessionRestoreController === controller) sessionRestoreController = null;
        });
        return sessionRestore;
      },

      /**
       * 로그아웃
       */
      signOut: async () => {
        set({ isLoading: true, signedOutLocally: isRemoteAuthMode() });

        await new Promise(resolve => setTimeout(resolve, 300));

        if (isRemoteAuthMode()) {
          try {
            const api = getAPIAdapter();
            await api.signOut();
          } catch {
            // 세션 제거 실패는 로컬 정리로 복구
          }
        }

        set({
          isAuthenticated: false,
          isLoading: false,
          token: null,
          // user는 유지 (다음 로그인 시 복원)
        });

        analytics.track(analytics.events.AUTH_LOGOUT);
        analytics.reset();

        return { success: true };
      },

      /** Delete the account itself; record-only erasure remains a separate action. */
      deleteAccount: async () => {
        const { user, isAuthenticated, isLoading, signedOutLocally } = get();
        if (!user?.id || !isAuthenticated) return { success: false, error: '삭제할 계정에 로그인해주세요.' };
        if (isLoading) return { success: false, error: '진행 중인 작업이 끝난 후 다시 시도해주세요.' };
        const remote = user.authProvider === 'supabase';
        sessionRestoreController?.abort();
        set({ isLoading: true, signedOutLocally: true });
        try {
          if (remote && !confirmedAccountDeletions.has(user.id) && get().pendingAccountDeletion !== user.id) {
            const api = getAPIAdapter();
            if (typeof api.deleteAccount !== 'function') throw new Error('서버 계정 삭제가 설정되지 않았습니다. 고객지원에 문의해주세요.');
            const result = await api.deleteAccount(user.id);
            if (result?.success !== true) throw new Error('서버 계정 삭제를 확인하지 못했습니다. 다시 시도해주세요.');
            confirmedAccountDeletions.add(user.id);
            set({ pendingAccountDeletion: user.id });
            await zustandStorage.setItem('auth', JSON.stringify({ state: persistedAuthState(get()), version: 2 }));
          }
          if (get().user?.id !== user.id) throw new Error('로그인 계정이 변경되었습니다. 다시 확인해주세요.');
          if (remote) await getAPIAdapter().clearDeletedSession(user.id);
          const [{ purgeLocalUserData }, { default: settings }, { default: features }, { cancelOwnedNotifications }, { default: sentry }, { resetSourceDeviceId }] = await Promise.all([
            import('../lib/services/accountDataService'),
            import('./useSettingsStore'),
            import('./useFeatureFlagStore'),
            import('../lib/notifications/scheduler'),
            import('../lib/adapters/analytics/sentry'),
            import('../lib/sync/metadata'),
          ]);
          await purgeLocalUserData(user.id);
          await cancelOwnedNotifications();
          resetSourceDeviceId();
          analytics.reset();
          sentry.setUser(null);
          settings.getState().resetSettings();
          features.getState().resetFlags();
          await Promise.all([zustandStorage.removeItem('settings'), zustandStorage.removeItem('features')]);
          const pendingMetadataByUser = { ...get().pendingMetadataByUser };
          delete pendingMetadataByUser[user.id];
          const cleared = { user: null, token: null, isAuthenticated: false, pendingMetadataByUser, signedOutLocally: remote, pendingAccountDeletion: null };
          await zustandStorage.setItem('auth', JSON.stringify({ state: cleared, version: 2 }));
          set({ ...cleared, isLoading: false });
          // A remote account retains only a content-free logout fence, so a stale
          // SDK session can never restore the removed account after an app restart.
          if (!remote && Object.keys(pendingMetadataByUser).length === 0) await zustandStorage.removeItem('auth');
          confirmedAccountDeletions.delete(user.id);
          return { success: true };
        } catch (error) {
          const remoteDeleted = confirmedAccountDeletions.has(user.id) || get().pendingAccountDeletion === user.id;
          if (get().user?.id === user.id) set({ isLoading: false, signedOutLocally: remoteDeleted || signedOutLocally });
          return {
            success: false,
            remoteDeleted,
            error: remoteDeleted
              ? '서버 계정은 삭제했지만 기기 정리를 완료하지 못했습니다. 다시 삭제를 눌러 정리해주세요.'
              : error?.message || '계정 삭제를 완료하지 못했습니다. 다시 시도해주세요.',
          };
        }
      },

      /**
       * 사용자 정보 업데이트
       * @param {Object} updates
       */
      updateUser: (updates) => {
        const { user } = get();
        if (!user) return;

        const metadata = Object.fromEntries(
          ['name', 'avatar', 'settings', 'onboardingCompleted']
            .filter(key => Object.prototype.hasOwnProperty.call(updates || {}, key))
            .map(key => [key, updates[key]]),
        );
        set(state => ({
          user: { ...user, ...updates },
          pendingMetadataByUser: user.authProvider === 'supabase'
            ? { ...state.pendingMetadataByUser, [user.id]: { ...state.pendingMetadataByUser[user.id], ...metadata } }
            : state.pendingMetadataByUser,
        }));
        if (user.authProvider === 'supabase') void get().syncUserMetadata(user.id);
        if (updates?.name) {
          analytics.setUserProperty('$name', updates.name);
        }
      },

      /**
       * 사용자 설정 업데이트
       * @param {Object} settings
       */
      updateSettings: (settings) => {
        const { user } = get();
        if (!user) return;

        get().updateUser({ settings: { ...user.settings, ...settings } });
      },

      /**
       * 온보딩 완료 처리
       */
      completeOnboarding: () => {
        const { user } = get();
        if (!user) return;

        get().updateUser({ onboardingCompleted: true });
        analytics.setUserProperty('onboarding_completed', true);
      },

      /**
       * 상태 초기화 (개발용)
       */
      reset: () => {
        set({
          user: null,
          token: null,
          isAuthenticated: false,
          isLoading: false,
          pendingMetadataByUser: {},
          signedOutLocally: false,
          pendingAccountDeletion: null,
        });
      },
    }),
    {
      name: 'auth',
      version: 2,
      storage: createJSONStorage(() => zustandStorage),
      partialize: persistedAuthState,
      migrate: (persisted, version) => {
        if (version === 0) return { .../** @type {any} */ (persisted) };
        const next = /** @type {any} */ (persisted) || {};
        return {
          token: null,
          ...next,
        };
      },
    }
  )
);

export default useAuthStore;
