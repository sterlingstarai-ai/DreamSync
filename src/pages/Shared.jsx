import { Link } from 'react-router-dom';
import { Moon } from 'lucide-react';
import { PageContainer, Card } from '../components/common';

export default function Shared() {
  return <PageContainer className="flex min-h-dvh items-center py-12">
    <Card padding="lg" className="mx-auto max-w-lg text-center">
      <Moon className="mx-auto mb-6 h-12 w-12 text-[var(--action-primary)]" aria-hidden="true" />
      <p className="mb-3 text-sm font-semibold text-[var(--action-primary)]">DreamSync</p>
      <h1 className="mb-4 text-3xl font-semibold">꿈에서 시작하는 하루의 기록</h1>
      <p className="mb-6 text-[var(--text-secondary)]">꿈을 남기고, 오늘의 컨디션을 돌아보고, 나만의 패턴을 발견해보세요.</p>
      <Link to="/" className="inline-flex min-h-11 items-center rounded-xl bg-[var(--action-primary)] px-6 text-white">DreamSync 시작하기</Link>
      <p className="mt-5 text-sm"><Link to="/privacy" className="text-[var(--action-primary)]">개인정보 안내</Link></p>
    </Card>
  </PageContainer>;
}
