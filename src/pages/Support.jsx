import { Link } from 'react-router-dom';
import { Card, PageContainer, PageHeader } from '../components/common';

export default function Support() {
  return <PageContainer className="pb-10">
    <PageHeader title="고객지원" />
    <article className="mx-auto max-w-2xl space-y-5 py-5">
      <Card padding="lg">
        <h2 className="mb-3 text-lg font-semibold">DreamSync 사용 도움말</h2>
        <p className="leading-relaxed text-[var(--text-secondary)]">현재 버전의 기록은 이 기기에 저장됩니다. 분석과 예보는 예시 결과이며 기기 간 동기화와 서버 백업은 제공하지 않습니다. 기기를 바꾸거나 앱을 삭제하기 전에 설정 → 데이터 관리 → 데이터 내보내기로 기록을 보관해 주세요.</p>
      </Card>
      <Card padding="lg">
        <h2 className="mb-3 text-lg font-semibold">내 기록 관리</h2>
        <p className="leading-relaxed text-[var(--text-secondary)]">설정 → 데이터 관리에서 기록을 내보내거나 삭제할 수 있습니다. 내보낸 파일과 다른 앱으로 공유한 이미지 사본은 사용자가 해당 위치에서 별도로 관리해 주세요.</p>
        <p className="mt-3 leading-relaxed text-[var(--text-secondary)]">프로필과 로그인 정보까지 지우려면 설정 → 데이터 관리 → 계정 삭제에서 ‘계정 삭제’를 입력해 확인하세요. 현재 계정의 기록과 기기에 저장된 프로필·설정이 삭제되고 로그인 화면으로 돌아갑니다. 삭제한 기록은 복구할 수 없습니다.</p>
      </Card>
      <Card padding="lg">
        <h2 className="mb-3 text-lg font-semibold">문제 신고와 문의</h2>
        <p className="mb-4 leading-relaxed text-[var(--text-secondary)]">공식 GitHub 문의 게시판에 기기 종류, 앱 버전, 문제가 발생한 단계만 남겨주세요. 게시글은 공개되므로 꿈 원문, 건강 기록, 비밀번호, 연락처를 넣지 마세요. 문의 작성에는 GitHub 계정이 필요합니다.</p>
        <a href="https://github.com/sterlingstarai-ai/DreamSync/issues/new" className="inline-flex min-h-11 items-center rounded-xl bg-[var(--action-primary)] px-5 text-white">공개 문의 게시판 열기</a>
      </Card>
      <p className="text-sm text-[var(--text-secondary)]">DreamSync · 개발자 hanbyeol jang</p>
      <p><Link to="/privacy" className="text-[var(--action-primary)]">개인정보 안내</Link>{' · '}<Link to="/" className="text-[var(--action-primary)]">앱으로 돌아가기</Link></p>
    </article>
  </PageContainer>;
}
