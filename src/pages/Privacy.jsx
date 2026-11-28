import { useState } from 'react';
import { Link } from 'react-router-dom';
import { PageContainer, PageHeader, Card } from '../components/common';
import { getRuntimeConfig } from '../lib/runtimeConfig';

const copy = {
  ko: {
    title: '개인정보 안내',
    intro: 'DreamSync에서 어떤 정보를 사용하고, 어디에 저장하며, 사용자가 어떻게 관리할 수 있는지 안내합니다.',
    sections: [
      ['기록하는 정보', '직접 입력한 꿈, 체크인, 감정, 컨디션, 수면, 개인 심볼과 목표를 사용합니다. 계정 연결을 선택하면 인증 서비스가 이메일과 로그인 정보를 처리합니다. 건강 앱의 데이터는 지원되는 기기에서 별도 권한을 허용한 경우에만 가져옵니다.'],
      ['기기와 서버 저장', '현재 공개 버전은 기기 저장 모드입니다. 꿈, 체크인, 이메일을 입력해 만든 로컬 프로필과 설정은 이 브라우저 또는 기기에 저장되며, 운영자가 기록을 수집하는 서버는 연결되어 있지 않습니다. 기록은 사용자가 삭제하거나 앱·브라우저 데이터를 지울 때까지 보관됩니다. 기기를 바꾸면 복원하지 못할 수 있습니다. 운영체제의 기기 백업은 사용자 기기 설정과 해당 제공자의 정책을 따릅니다. 앱이 기기 저장소를 별도로 암호화하지는 않습니다.'],
      ['AI 분석', '기본 분석은 기기 안에서 실행하는 예시 분석입니다. 서버 AI가 설정된 경우 분석을 요청한 꿈 원문과 최근 기록 중 필요한 정보가 서버 프록시를 통해 Anthropic에 전달됩니다. API 키는 서버에만 저장합니다. 분석 결과는 자기성찰을 돕는 참고 정보입니다.'],
      ['사용 통계와 오류 보고', '설정 → 개인정보에서 사용 통계와 오류 보고를 각각 끌 수 있습니다. 서비스에 설정된 경우에만 Mixpanel과 Sentry가 사용됩니다. 꿈 원문, 건강 기록과 인증 토큰은 전송 대상에서 제외합니다.'],
      ['내보내기와 기록 삭제', '설정 → 데이터 관리에서 현재 계정의 기록을 JSON으로 내보내거나 모두 삭제할 수 있습니다. 삭제 시 동기화에 필요한 식별자와 삭제 시각은 남을 수 있습니다. 오프라인에서 요청한 서버 기록 삭제는 온라인 복귀 후 처리되며, 실패하면 동기화 복구에서 확인할 수 있습니다. 계정과 로그인 정보는 기록 삭제 대상에 포함되지 않습니다.'],
      ['계정 삭제', '설정 → 데이터 관리 → 계정 삭제에서 ‘계정 삭제’를 입력하면 현재 계정의 기록, 프로필, 로그인 정보와 기기 설정을 삭제합니다. 서버 계정이 연결된 경우 서버의 삭제가 확인된 뒤 기기 데이터를 정리합니다. 이미 내보낸 파일과 공유한 사본은 해당 위치에서 별도로 삭제해야 합니다.'],
      ['공유', '공유 이미지는 기기에서 생성합니다. 꿈 원문과 계정 정보는 넣지 않지만, 심볼과 주간 요약은 포함될 수 있으므로 미리보기를 확인해주세요. 공유 버튼을 눌러 선택한 앱으로 보낸 이후의 사본은 해당 앱에서 관리합니다.'],
      ['음성 입력', '음성 입력은 지원되는 기기에서 사용자가 직접 시작하고 권한을 허용한 경우에만 사용합니다. 음성 인식은 브라우저 또는 운영체제 제공자가 처리하며, 기기와 설정에 따라 음성이 해당 제공자의 서버로 전달될 수 있습니다. DreamSync는 음성 녹음을 별도로 저장하지 않습니다.'],
      ['웹사이트와 문의', '웹사이트는 Vercel에서 제공합니다. 웹 접속 시 호스팅 제공자가 서비스 제공과 보안을 위해 IP 주소 등 접속 정보를 처리할 수 있습니다. GitHub 문의는 공개 게시판에 게시되며 해당 제공자의 정책을 따릅니다. 꿈 원문, 건강 기록, 비밀번호나 연락처를 문의에 넣지 마세요.'],
      ['운영 및 정책 변경', '운영: DreamSync · 개발자 hanbyeol jang. 시행일: 2026년 9월 8일. 현재 버전에는 서버 계정 동기화, 외부 AI 분석, 건강 앱 데이터 수집과 외부 사용 통계 전송이 연결되어 있지 않습니다. 앞으로 이러한 기능을 제공할 때는 전송 정보·수신자·보관 정책을 먼저 안내하고 필요한 동의를 받습니다. 문의와 삭제 방법은 고객지원 페이지에서 확인할 수 있습니다.'],
    ],
    mode: '현재 실행 모드', local: '기기 저장', cloud: '계정 동기화', mock: '예시 분석', edge: '서버 AI 분석', back: '앱으로 돌아가기',
  },
  en: {
    title: 'Privacy information',
    intro: 'How DreamSync uses and stores your information, and the controls available to you.',
    sections: [
      ['Your records', 'DreamSync uses the dreams, check-ins, feelings, condition, sleep, personal symbols and goals you enter. If you connect an account, the authentication provider processes your email and sign-in information. Health data is read only on supported devices after a separate permission request.'],
      ['Device and server storage', 'The current public release uses device storage. Dreams, check-ins, local profiles created with an email address, and settings stay in this browser or device; no operator server is connected to collect these records. Records remain until you delete them or clear app/browser data. Switching devices may make them unavailable. Operating-system backups follow your device settings and the provider’s policy. The app does not separately encrypt device storage.'],
      ['AI analysis', 'The default example analysis runs locally. When server AI is configured, requested dream text and relevant recent records are sent through a server proxy to Anthropic. API keys stay on the server. Analysis is a reflection aid, not a diagnosis.'],
      ['Usage analytics and crash reports', 'You can turn usage analytics and crash reporting off separately in Settings → Privacy. Mixpanel and Sentry are used only when configured. Dream text, health records and authentication tokens are excluded from telemetry.'],
      ['Export and delete records', 'Settings → Data management lets you export the current account’s records as JSON or delete them. Identifiers and deletion timestamps may remain for synchronization. Offline server deletions are processed when connectivity returns; failed sync items can be reviewed in Sync recovery. Deleting records does not delete your account or sign-in information.'],
      ['Account deletion', 'In Settings → Data management → Delete account, type the displayed confirmation phrase to delete the current account’s records, profile, sign-in information, and device settings. If a server account is connected, device data is cleared after server deletion is confirmed. Delete exported files and shared copies separately at their destination.'],
      ['Sharing', 'Share images are generated on your device. They exclude dream text and account information, but may include symbols and weekly summaries. Review the preview before sharing. Copies sent to another app are managed by that app.'],
      ['Voice input', 'Voice input runs only when you start it on a supported device and grant permission. Your browser or operating-system provider performs speech recognition and may send audio to its servers, depending on the device and settings. DreamSync does not separately store voice recordings.'],
      ['Website and support', 'Vercel hosts the website and may process access information, including IP addresses, to deliver and secure the service. GitHub support requests are public and follow GitHub’s policy. Do not include dream text, health records, passwords, or contact details in a public request.'],
      ['Operator and policy updates', 'Operator: DreamSync · Developer hanbyeol jang. Effective September 8, 2026. This release has no connected server account sync, external AI analysis, health-app data collection, or external usage analytics. Before enabling these features, we will explain the data, recipients, and retention policy and obtain consent where required. Visit Support for questions and deletion instructions.'],
    ],
    mode: 'Current mode', local: 'Device storage', cloud: 'Account sync', mock: 'Example analysis', edge: 'Server AI analysis', back: 'Back to app',
  },
};

export default function Privacy() {
  const [language, setLanguage] = useState('ko');
  const content = copy[language];
  const config = getRuntimeConfig();
  return (
    <PageContainer className="pb-10">
      <PageHeader title={content.title} rightAction={
        <button className="min-h-11 px-3 text-[var(--action-primary)]" onClick={() => setLanguage(language === 'ko' ? 'en' : 'ko')}>
          {language === 'ko' ? 'English' : '한국어'}
        </button>
      } />
      <article lang={language} className="mx-auto max-w-2xl space-y-5">
        <p className="text-[var(--text-secondary)]">{content.intro}</p>
        <p className="text-sm text-[var(--text-secondary)]">{content.mode}: {config.api === 'supabase' ? content.cloud : content.local} · {config.ai === 'edge' ? content.edge : content.mock}</p>
        {content.sections.map(([title, body]) => <Card key={title} padding="lg">
          <h2 className="mb-2 text-lg font-semibold">{title}</h2>
          <p className="text-[var(--text-secondary)] leading-relaxed">{body}</p>
        </Card>)}
        <p className="text-sm text-[var(--text-secondary)]">
          <Link to="/support" className="text-[var(--action-primary)]">{language === 'ko' ? '고객지원 및 삭제 안내' : 'Support and deletion help'}</Link>
          {' · '}<a href="https://vercel.com/legal/privacy-policy" className="text-[var(--action-primary)]">Vercel Privacy</a>
          {' · '}<a href="https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement" className="text-[var(--action-primary)]">GitHub Privacy</a>
        </p>
        <Link to="/" className="inline-flex min-h-11 items-center text-[var(--action-primary)]">{content.back}</Link>
      </article>
    </PageContainer>
  );
}
