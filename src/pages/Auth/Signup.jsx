/**
 * 회원가입 페이지
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Check, Lock, Mail, Moon, User } from 'lucide-react';
import { Button, Input } from '../../components/common';
import useAuth from '../../hooks/useAuth';

export default function Signup() {
  const { signUp, isLoading } = useAuth();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [confirmationEmail, setConfirmationEmail] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    // 유효성 검사
    if (!email || !password) {
      setError('이메일과 비밀번호를 입력해주세요.');
      return;
    }

    if (password.length < 6) {
      setError('비밀번호는 6자 이상이어야 합니다.');
      return;
    }

    if (password !== confirmPassword) {
      setError('비밀번호가 일치하지 않습니다.');
      return;
    }

    const result = await signUp({ email, password, name });
    if (!result.success) {
      setError(result.error || '회원가입에 실패했습니다.');
    } else if (result.requiresEmailConfirmation) {
      setConfirmationEmail(result.email || email);
      setPassword('');
      setConfirmPassword('');
    }
  };

  return (
    <main className="auth-shell min-h-[100dvh]">
      <div className="auth-layout min-h-[100dvh]">
        <section className="auth-story" aria-labelledby="signup-intro-title">
          <div className="flex items-center gap-3">
            <div className="auth-brand-mark" aria-hidden="true">
              <Moon className="w-6 h-6" />
            </div>
            <p className="text-sm font-semibold text-[var(--ink-primary)]">DreamSync</p>
          </div>

          <h1 id="signup-intro-title" className="auth-display">
            <span className="block">나를 이해하는</span>
            <span className="block whitespace-nowrap">기록의 시작.</span>
          </h1>
          <p className="max-w-[34rem] text-[1.0625rem] leading-7 text-[var(--ink-secondary)]">
            매일 완벽하게 쓰지 않아도 괜찮아요. 짧은 기록이 쌓이면 나만의 수면과 감정 흐름이 보이기 시작합니다.
          </p>
          <div className="auth-benefits" aria-label="시작 안내">
            <div className="auth-benefit">
              <span className="auth-benefit-icon" aria-hidden="true"><Check className="w-4 h-4" /></span>
              <span>첫 기록은 1분 안에 완료</span>
            </div>
            <div className="auth-benefit">
              <span className="auth-benefit-icon" aria-hidden="true"><Check className="w-4 h-4" /></span>
              <span>기록은 언제든 직접 관리</span>
            </div>
          </div>
        </section>

        <section className="auth-panel" aria-labelledby="signup-title">
          <Link
            to="/login"
            className="mb-6 inline-flex min-h-11 items-center gap-2 rounded-xl px-2 text-sm font-semibold text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text-primary)]"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            로그인으로
          </Link>

          <div className="mb-7">
            <p className="page-header-eyebrow mb-2">가볍게 시작해보세요</p>
            <h2 id="signup-title" className="text-[1.75rem] font-bold tracking-[-0.025em]">회원가입</h2>
            <p className="mt-2 text-sm">기록을 안전하게 이어볼 기본 정보를 입력해주세요.</p>
          </div>

          {confirmationEmail && <div role="status" className="mb-5 rounded-xl bg-blue-50 p-4 text-sm text-[var(--action-contrast)]">
            <p className="font-semibold">이메일을 확인해주세요</p>
            <p className="mt-2 break-words">{confirmationEmail}로 보낸 인증 링크를 연 뒤 로그인해주세요. 메일이 보이지 않으면 스팸함도 확인해주세요.</p>
            <Link to="/login" className="mt-2 inline-flex min-h-11 items-center font-semibold">로그인하기</Link>
          </div>}
          <form id="signup-form" onSubmit={handleSubmit} className="w-full space-y-4">
          <Input
            label="이름 (선택)"
            type="text"
            placeholder="이름 (선택)"
            value={name}
            onChange={(e) => setName(e.target.value)}
            leftIcon={User}
            autoComplete="name"
          />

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
            placeholder="비밀번호 (6자 이상)"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            leftIcon={Lock}
            autoComplete="new-password"
          />

          <Input
            label="비밀번호 확인"
            type="password"
            placeholder="비밀번호 확인"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            leftIcon={Lock}
            autoComplete="new-password"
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
            가입하기 <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </Button>

          <p className="mt-5 text-center text-xs text-[var(--text-muted)]">
          가입하면 DreamSync의{' '}
            <span className="font-medium text-[var(--text-secondary)]">서비스 이용약관</span>과{' '}
            <span className="font-medium text-[var(--text-secondary)]">개인정보 처리방침</span>에
          동의하는 것으로 간주됩니다.
          </p>

          <p className="mt-6 text-center text-sm text-[var(--text-secondary)]">
          이미 계정이 있으신가요?{' '}
          <Link
            to="/login"
              className="font-semibold text-[var(--action-primary)] hover:text-[var(--action-hover)]"
          >
            로그인
          </Link>
          </p>
        </form>
        <Link to="/privacy" className="mt-4 flex min-h-11 items-center justify-center text-sm text-[var(--action-primary)]">개인정보 안내</Link>
        </section>
      </div>
    </main>
  );
}
