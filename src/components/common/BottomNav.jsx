/**
 * Bottom Navigation 컴포넌트
 * 모바일 하단 네비게이션
 */
import { useLocation, useNavigate } from 'react-router-dom';
import { Home, Moon, CheckSquare, BarChart3, Settings } from 'lucide-react';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { Capacitor } from '@capacitor/core';

const navItems = [
  { path: '/', icon: Home, label: '홈' },
  { path: '/dream', icon: Moon, label: '꿈 기록' },
  { path: '/checkin', icon: CheckSquare, label: '체크인' },
  { path: '/report', icon: BarChart3, label: '리포트' },
  { path: '/settings', icon: Settings, label: '설정' },
];

export default function BottomNav() {
  const location = useLocation();
  const navigate = useNavigate();

  const handleNavClick = async (path) => {
    if (Capacitor.isNativePlatform()) {
      try {
        await Haptics.impact({ style: ImpactStyle.Light });
      } catch {
        // 무시
      }
    }
    navigate(path);
  };

  return (
    <nav className="bottom-nav fixed z-40" aria-label="메인 내비게이션">
      <div className="flex items-center justify-around">
        {navItems.map((item) => {
          const isActive = location.pathname === item.path;
          const Icon = item.icon;

          return (
            <button
              key={item.path}
              onClick={() => handleNavClick(item.path)}
              aria-label={item.label}
              aria-current={isActive ? 'page' : undefined}
              className={`
                nav-item flex flex-col items-center justify-center
                flex-1 gap-0.5
                ${isActive
                  ? 'nav-item-active'
                  : ''
                }
              `}
            >
              <div className="relative">
                <Icon
                  className="w-5 h-5"
                />
                {isActive && (
                  <div className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-[var(--action-primary)]" />
                )}
              </div>
              <span className="text-[0.6875rem] font-semibold">{item.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}

/**
 * Bottom Nav가 있는 레이아웃용 패딩
 */
export function BottomNavSpacer() {
  return <div className="h-20" />;
}
