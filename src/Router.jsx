/**
 * 앱 라우터 설정
 */
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { WifiOff } from 'lucide-react';
import useAuthStore from './store/useAuthStore';
import useNetworkStatus from './hooks/useNetworkStatus';
import useSyncStatusStore from './store/useSyncStatusStore';
import useFeatureFlagStore from './store/useFeatureFlagStore';
import { getRuntimeConfig } from './lib/runtimeConfig';
import { PageLoading } from './components/common/Loading';

// Lazy-loaded 페이지 컴포넌트
const Dashboard = lazy(() => import('./pages/Dashboard'));
const DreamCapture = lazy(() => import('./pages/DreamCapture'));
const CheckIn = lazy(() => import('./pages/CheckIn'));
const WeeklyReport = lazy(() => import('./pages/WeeklyReport'));
const SymbolDictionary = lazy(() => import('./pages/SymbolDictionary'));
const TimelineSearch = lazy(() => import('./pages/TimelineSearch'));
const Settings = lazy(() => import('./pages/Settings'));
const Onboarding = lazy(() => import('./pages/Onboarding'));
const Login = lazy(() => import('./pages/Auth/Login'));
const Signup = lazy(() => import('./pages/Auth/Signup'));
const Privacy = lazy(() => import('./pages/Privacy'));
const Shared = lazy(() => import('./pages/Shared'));
const Support = lazy(() => import('./pages/Support'));

/**
 * 인증 필요 라우트 래퍼
 */
function ProtectedRoute({ children }) {
  const { isAuthenticated, user } = useAuthStore();

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  // 온보딩 미완료 시 온보딩 페이지로
  if (user && !user.onboardingCompleted) {
    return <Navigate to="/onboarding" replace />;
  }

  return children;
}

/**
 * 비인증 사용자 전용 라우트
 */
function PublicRoute({ children }) {
  const { isAuthenticated, user } = useAuthStore();

  if (isAuthenticated) {
    // 온보딩 미완료 시 온보딩으로
    if (user && !user.onboardingCompleted) {
      return <Navigate to="/onboarding" replace />;
    }
    return <Navigate to="/" replace />;
  }

  return children;
}

/**
 * 온보딩 라우트 (인증 필요, 온보딩 완료 시 대시보드로)
 */
function OnboardingRoute({ children }) {
  const { isAuthenticated, user } = useAuthStore();

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  if (user?.onboardingCompleted) {
    return <Navigate to="/" replace />;
  }

  return children;
}

/**
 * 오프라인 표시 배너
 */
function OfflineBanner({ isOffline }) {
  if (!isOffline) return null;

  return (
    <div role="status" className="bg-amber-600 text-white text-center py-1.5 px-3 text-xs font-medium flex items-center justify-center gap-1.5">
      <WifiOff className="w-3.5 h-3.5" aria-hidden="true" />
      오프라인 모드 - 데이터는 자동 저장됩니다
    </div>
  );
}

function SyncBanner() {
  const { status, pendingCount, lastError, isOnline } = useSyncStatusStore();

  if (!isOnline || status === 'idle') return null;

  if (status === 'syncing') {
    return (
      <div role="status" className="bg-sky-700 text-white text-center py-1.5 px-3 text-xs font-medium">
        동기화 중 {pendingCount > 0 ? `· ${pendingCount}건 대기` : ''}
      </div>
    );
  }

  if (status === 'error') {
    return (
      <div role="alert" className="bg-red-700 text-white text-center py-1.5 px-3 text-xs font-medium break-words">
        동기화 오류{lastError ? ` · ${lastError}` : ''}
      </div>
    );
  }

  return null;
}

function ScrollToTopOnRouteChange() {
  const { pathname, search } = useLocation();

  useEffect(() => {
    if (!('scrollRestoration' in window.history)) return undefined;

    const previous = window.history.scrollRestoration;
    window.history.scrollRestoration = 'manual';

    return () => {
      window.history.scrollRestoration = previous;
    };
  }, []);

  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname, search]);

  return null;
}

export default function Router() {
  const { isOffline } = useNetworkStatus();
  const syncStatus = useSyncStatusStore(state => state.status);
  const syncOnline = useSyncStatusStore(state => state.isOnline);
  const edgeAIEnabled = useFeatureFlagStore(state => state.flags.edgeAI);
  const config = getRuntimeConfig();
  const localStorageOnly = config.api === 'local';
  const exampleAnalysis = config.ai === 'mock' && !edgeAIEnabled;
  const modeNotice = [
    localStorageOnly && '기록은 이 기기에만 저장됩니다',
    exampleAnalysis && '분석은 예시 결과입니다',
  ].filter(Boolean).join(' · ');
  const bannerRef = useRef(null);
  const [bannerHeight, setBannerHeight] = useState(0);
  const hasBanner = Boolean(modeNotice) || isOffline || (syncOnline && ['syncing', 'error'].includes(syncStatus));
  useLayoutEffect(() => {
    const banner = bannerRef.current;
    if (!banner) return undefined;
    const measure = () => setBannerHeight(banner.getBoundingClientRect().height);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(banner);
    return () => observer.disconnect();
  }, [hasBanner]);
  const bannerOffset = hasBanner ? `${bannerHeight}px` : '0px';
  /** @type {any} CSS 커스텀 프로퍼티는 React.CSSProperties 타입에 없다 */
  const shellStyle = { '--app-banner-offset': bannerOffset, paddingTop: bannerOffset };

  return (
    <BrowserRouter>
      <ScrollToTopOnRouteChange />
      {hasBanner && <div ref={bannerRef} className="fixed inset-x-0 top-0 z-50 pt-[env(safe-area-inset-top)] bg-[var(--surface-canvas)]">
        {modeNotice && <div className="px-3 py-1.5 text-center text-xs leading-relaxed text-[var(--text-secondary)] border-b border-[var(--border-default)]">
          {modeNotice}
        </div>}
        {isOffline ? <OfflineBanner isOffline /> : <SyncBanner />}
      </div>}
      <a className="skip-link" href="#main-content">본문으로 바로가기</a>
      <div
        id="main-content"
        tabIndex={-1}
        style={shellStyle}
      >
        <Suspense fallback={<PageLoading message="페이지 로딩 중..." />}>
          <Routes>
          <Route path="/privacy" element={<Privacy />} />
          <Route path="/support" element={<Support />} />
          <Route path="/shared" element={<Shared />} />
          {/* 공개 라우트 */}
          <Route
            path="/login"
            element={
              <PublicRoute>
                <Login />
              </PublicRoute>
            }
          />
          <Route
            path="/signup"
            element={
              <PublicRoute>
                <Signup />
              </PublicRoute>
            }
          />

          {/* 온보딩 */}
          <Route
            path="/onboarding"
            element={
              <OnboardingRoute>
                <Onboarding />
              </OnboardingRoute>
            }
          />

          {/* 보호된 라우트 */}
          <Route
            path="/"
            element={
              <ProtectedRoute>
                <Dashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path="/dream"
            element={
              <ProtectedRoute>
                <DreamCapture />
              </ProtectedRoute>
            }
          />
          <Route
            path="/checkin"
            element={
              <ProtectedRoute>
                <CheckIn />
              </ProtectedRoute>
            }
          />
          <Route
            path="/report"
            element={
              <ProtectedRoute>
                <WeeklyReport />
              </ProtectedRoute>
            }
          />
          <Route
            path="/symbols"
            element={
              <ProtectedRoute>
                <SymbolDictionary />
              </ProtectedRoute>
            }
          />
          <Route
            path="/search"
            element={
              <ProtectedRoute>
                <TimelineSearch />
              </ProtectedRoute>
            }
          />
          <Route
            path="/settings"
            element={
              <ProtectedRoute>
                <Settings />
              </ProtectedRoute>
            }
          />

          {/* 404 - 대시보드로 리다이렉트 */}
          <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </div>
    </BrowserRouter>
  );
}
