/**
 * 로그인 페이지
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Check, Lock, Mail, Moon, ShieldCheck } from 'lucide-react';
import { Button, Input } from '../../components/common';
import useAuth from '../../hooks/useAuth';

export default function Login() {
  const { signIn, signUp, isLoading } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!email || !password) {
      setError('이메일과 비밀번호를 입력해주세요.');
      return;
    }

    const result = await signIn({ email, password });
    if (!result.success) {
      setError(result.error || '로그인에 실패했습니다.');
    }
  };

  return (
    <main className="auth-shell min-h-[100dvh]">
      <div className="auth-layout min-h-[100dvh]">
        <section className="auth-story" aria-labelledby="login-intro-title">
          <div className="flex items-center gap-3">
            <div className="auth-brand-mark" aria-hidden="true">
              <Moon className="w-6 h-6" />
            </div>
            <p className="text-sm font-semibold text-[var(--ink-primary)]">DreamSync</p>
          </div>

          <h1 id="login-intro-title" className="auth-display">
            <span className="block">어젯밤의 꿈을</span>
            <span className="block whitespace-nowrap">오늘의 방향으로.</span>
          </h1>
          <p className="max-w-[34rem] text-[1.0625rem] leading-7 text-[var(--ink-secondary)]">
            <span className="block">꿈과 감정, 컨디션을 함께 기록해보세요.</span>
            <span className="block">반복되는 흐름에서 오늘의 방향을 찾아드려요.</span>
          </p>

          <div className="auth-benefits" aria-label="주요 기능">
            <div className="auth-benefit">
              <span className="auth-benefit-icon" aria-hidden="true"><Check className="w-4 h-4" /></span>
              <span>30초 기록으로 시작하는 가벼운 루틴</span>
            </div>
            <div className="auth-benefit">
              <span className="auth-benefit-icon" aria-hidden="true"><Check className="w-4 h-4" /></span>
              <span>꿈과 컨디션 사이의 개인 패턴 발견</span>
            </div>
            <div className="auth-benefit">
              <span className="auth-benefit-icon" aria-hidden="true"><ShieldCheck className="w-4 h-4" /></span>
              <span>의료 조언이 아닌, 나를 이해하기 위한 참고 기록</span>
            </div>
          </div>
        </section>

        <section className="auth-panel" aria-labelledby="login-title">
          <div className="mb-7">
            <p className="page-header-eyebrow mb-2">다시 만나 반가워요</p>
            <h2 id="login-title" className="text-[1.75rem] font-bold tracking-[-0.025em]">기록 이어보기</h2>
            <p className="mt-2 text-sm">저장한 기록과 오늘의 인사이트를 이어서 확인하세요.</p>
          </div>

          <form id="login-form" onSubmit={handleSubmit} className="w-full space-y-4">
          <Input
            label="이메일"
            type="email"
            placeholder="이메일"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            leftIcon={Mail}
            autoComplete="email"
          />

          <Input
            label="비밀번호"
            type="password"
            placeholder="비밀번호"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            leftIcon={Lock}
            autoComplete="current-password"
          />

          {error && (
            <p className="rounded-xl bg-red-50 px-3 py-2.5 text-sm text-[var(--status-error)]" role="alert">{error}</p>
          )}

          <Button
            type="submit"
            fullWidth
            size="lg"
            loading={isLoading}
          >
            로그인 <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </Button>

          <div className="auth-divider my-6">또는</div>

          <Button
            type="button"
            variant="secondary"
            fullWidth
            size="lg"
            onClick={async () => {
              // 게스트 계정이 없으면 생성 후 진입
              const credentials = { email: 'guest@dreamsync.app', password: 'guest123' };
              const signedIn = await signIn(credentials);
              if (!signedIn.success) {
                await signUp({ ...credentials, name: '게스트' });
              }
            }}
          >
            게스트로 시작하기
          </Button>
          <p className="mt-6 text-center text-sm text-[var(--text-secondary)]">
            처음이신가요?{' '}
          <Link
            to="/signup"
              className="font-semibold text-[var(--action-primary)] hover:text-[var(--action-hover)]"
          >
              회원가입
          </Link>
          </p>
        </form>
        <Link to="/privacy" className="mt-4 flex min-h-11 items-center justify-center text-sm text-[var(--action-primary)]">개인정보 안내</Link>
        </section>
      </div>
    </main>
  );
}
