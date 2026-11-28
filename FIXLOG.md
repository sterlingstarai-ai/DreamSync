# DreamSync Fix Log

> 최종 검증 과정에서 수행된 모든 수정 기록

---

## 2026-11-28 — Supabase 함수와 보류했던 회귀 테스트 반영

- `edgeProxy.test.js`와 `edgeServices.test.js`가 호출하는 AI 프록시, 요청 한도, 감사 로그 함수와 DB 마이그레이션을 함께 반영했다.
- 두 파일의 33개 테스트는 외부 HTTP 응답을 모의해 함수의 인증, 요청 한도, AI 오류 처리와 감사 메타데이터를 검증한다. 세 함수의 Deno 타입 검사와 기존 Deno 테스트 9개도 통과했다.
- 임시 PostgreSQL 16에 마이그레이션을 적용했다. 같은 사용자의 동시 요청 15건 중 10건이 허용됐고, 서비스 역할의 감사 로그 저장 및 클라이언트 역할의 권한 제한을 확인했다.

## 2026-11-28 — 공개 웹과 GitHub main 동기화

- Vercel 생산 배포의 파일 해시를 기준으로 웹 소스, 공개 자산과 빌드 설정을 동기화했다. 같은 날 꿈을 저장한 뒤 검색과 JSON 내보내기를 확인하는 테스트와 전체 여정 테스트를 함께 반영했다.
- 이전 배포 업로드에 포함된 `edgeProxy.test.js`, `edgeServices.test.js`는 별도로 작업 중인 Supabase 함수 구현을 요구한다. 두 테스트와 그 서버 구현은 이번 웹 동기화 범위에서 제외했다.
- 배포 후 자동 스모크 테스트는 공개 웹에서 Chromium과 WebKit으로 실행한다. 개발자 모드가 필요한 UX 검증은 개발 서버의 E2E 테스트에 포함한다.

## 2026-11-28 — 공개 웹 전체 여정 테스트 복구

- 공개 웹은 첫 방문에 기기 저장 안내를 상단 배너로 표시한다. 전체 여정 테스트가 로컬 빌드의 `기록 보관 안내` 팝업을 필수로 기다려 회원가입에 진입하지 못했다.
- 배포 후 스모크 테스트는 팝업이 표시되는 경우 확인 버튼을 누른다. 로컬 첫 방문 테스트는 팝업 표시와 닫힘을 계속 검사한다.
- 공개 URL의 Chromium·WebKit과 로컬 Chromium에서 전체 여정 및 같은 날 저장·검색·JSON 내보내기 회귀 테스트가 각각 통과했다.

## 2026-11-28 — 공개 웹의 같은 날 꿈 저장 수정

- 공개 웹에서 같은 날 두 번 저장하면 두 번째 문장이 첫 번째 문장을 덮어쓰는 현상을 재현했다. 첫 번째 문장의 키워드 검색과 JSON 내보내기 모두에서 원문이 누락됐다.
- 공개 배포본을 기준으로 꿈 저장 화면의 변경만 반영했다. 같은 날 다시 저장하면 새 원문을 기존 일일 기록에 이어 붙이며, 입력창 위에 이 동작을 안내한다.
- 공개 URL에서 새 게스트로 저장을 두 번 수행한 뒤, Chromium과 WebKit에서 두 키워드의 검색 결과와 내보낸 JSON의 두 원문을 모두 확인했다. 배포 전에 가상 문장을 저장한 Chromium 세션에서도 앱이 업데이트된 뒤 새 문장을 저장해 두 원문이 남는 것을 확인했다. 배포 후에도 같은 흐름을 검사하도록 브라우저 회귀 테스트를 추가했다.
- 기존 전체 여정 테스트는 별도의 첫 방문 안내 팝업을 기다리는 단계에서 배포 전후 빌드 모두 실패했다. 검증 범위는 게스트 공개 웹이며 이미 덮어쓴 원문은 복구하지 못했다.

## Fix 1: RUNBOOK.md — VITE_ANTHROPIC_API_KEY 제거 [P0]

**무엇**: Staging/Production 환경변수에서 `VITE_ANTHROPIC_API_KEY` 제거
**왜**: `VITE_` 접두사는 Vite가 클라이언트 번들에 포함시킴. API 키가 브라우저에 노출되는 보안 결함.
**변경**: `RUNBOOK.md` lines 128, 140 — Supabase Secrets 가이드로 교체
**검증**: `npm run verify` PASS (170 tests)

## Fix 2: RUNBOOK.md — VITE_AI=claude → edge [P0]

**무엇**: AI 어댑터 값 `claude` → `edge`로 교체
**왜**: AI 어댑터 레지스트리는 `mock | edge`만 지원. `claude`는 존재하지 않아 silent fallback to mock 발생.
**변경**: `RUNBOOK.md` lines 72, 123, 135
**검증**: `npm run verify` PASS

## Fix 3: schemas.js — dead `parse()` export 삭제 [P1]

**무엇**: `src/lib/ai/schemas.js`에서 `parse()` 함수 삭제 (lines 86-94)
**왜**: 코드베이스에서 0회 import. `safeParse()`만 사용됨. `parse()`는 예외 처리 없이 throw하므로 실수로 import 시 런타임 크래시 유발.
**변경**: `src/lib/ai/schemas.js` — `parse()` 함수 및 JSDoc 삭제
**검증**: `npm run verify` PASS (기존 테스트 모두 통과, import 영향 없음)

## Fix 4: RUNBOOK.md — reportService 참조 교체 [P1]

**무엇**: 데이터 복구 가이드에서 `reportService.exportAllData()` → 실제 store 접근 코드로 교체
**왜**: `src/lib/services/` 전체가 미사용. RUNBOOK 가이드 실행 시 import 실패.
**변경**: `RUNBOOK.md` lines 174-178 — 4개 store에서 직접 데이터 추출하는 코드로 교체
**검증**: `npm run verify` PASS

## Fix 5: RUNBOOK.md — AI 폴백 설명 업데이트 [P1]

**무엇**: 긴급대응 > AI 서비스 장애 섹션 업데이트
**왜**: "Claude 실패 시" → Edge Function 아키텍처 반영. 폴백 로직 설명 추가.
**변경**: `RUNBOOK.md` — Edge Function fallback (최대 5회), 429 rate limit 설명
**검증**: `npm run verify` PASS

## Fix 6: 시나리오 통합 테스트 추가 [검증]

**무엇**: `src/test/integration/scenarios.test.js` 생성 (10 tests)
**왜**: 핵심 시나리오 검증 — AI 파싱 실패, feature flags off, 오프라인 전체 플로우
**변경**: 신규 파일 1개, 테스트 10개 추가
**검증**: `npm run verify` PASS (160 → 170 tests)

## Fix 7: .gitignore — .env 누락 [P0]

**무엇**: `.gitignore`에 `.env`, `.env.local`, `.env.*.local` 패턴 추가
**왜**: .env 파일이 git에 추적되어 실수로 API 키/시크릿이 커밋될 수 있음.
**변경**: `.gitignore` — 환경변수 패턴 3줄 추가
**검증**: `git check-ignore .env` → 정상 무시됨

## Fix 8: edge.js — localStorage 직접 접근 제거 [P0]

**무엇**: `getAuthToken()`이 `localStorage.getItem()` 직접 호출 → `storage` adapter 사용으로 전환
**왜**: 프로젝트 원칙 "localStorage 사용 금지" 위반. 네이티브에서 토큰 접근 불가.
**변경**: `src/lib/adapters/ai/edge.js` — `import storage from '../storage'`, `getAuthToken()` async 전환
**검증**: `npm run verify` PASS (170 tests)

## Fix 9: dead code 삭제 [P1]

**무엇**: `src/lib/storage.js` + `src/store/useAppStore.js` 삭제
**왜**: 두 파일 모두 import 0회. storage.js는 adapter 패턴으로 대체됨. useAppStore는 초기 스캐폴딩 잔재.
**변경**: 2개 파일 삭제 (~56줄)
**검증**: `npm run verify` PASS

## Fix 10: DreamAnalysisSchema — reflectionQuestions 누락 [P2]

**무엇**: `DreamAnalysisSchema`에 `reflectionQuestions: z.array(z.string()).optional()` 추가
**왜**: mock AI가 `reflectionQuestions`를 생성하지만 Zod 스키마에 없어 `safeParse()` 시 자동 strip됨. 사용자에게 유용한 질문 데이터 유실.
**변경**: `src/lib/ai/schemas.js` — DreamAnalysisSchema에 optional 필드 1개 추가
**검증**: `npm run verify` PASS (170 tests)

## Fix 11: Sentry/Mixpanel/audit-log — 민감 필드 목록 불일치 [P1]

**무엇**: Sentry `sensitivePatterns`에 `/interpret/i, /meaning/i, /\bnote\b/i, /\btext\b/i` 추가. Mixpanel `sensitiveFields`에 `meaning, note` 추가. audit-log `SENSITIVE_FIELDS`에 `dream, healthData, sleepData, hrvData` 추가.
**왜**: mask.js의 SENSITIVE_KEYS 13개와 Sentry/Mixpanel/audit-log의 민감 필드 목록이 불일치. `interpretation`, `meaning`, `note`, `text` 등이 Sentry에서 REDACTED 처리되지 않음.
**변경**: `src/lib/adapters/analytics/sentry.js`, `src/lib/adapters/analytics/mixpanel.js`, `supabase/functions/audit-log/index.ts`
**검증**: `npm run verify` PASS (170 tests)

---

## 이전 세션 수정 요약 (production hardening)

| 수정 | 파일 | 테스트 |
|------|------|--------|
| Edge Function 스켈레톤 (8 files) | supabase/functions/*, src/lib/adapters/ai/edge.js | 6 tests |
| Remote flags: localStorage → Preferences | src/lib/adapters/flags/remote.js | 6 tests |
| 데이터 삭제: storage.clear() 추가 | src/pages/Settings.jsx | — |
| Pre-commit 시크릿 스캔 | scripts/check-secrets.sh | — |
| PII 유출 방지 테스트 | src/test/integration/piiSanitization.test.js | 9 tests |
| 마이그레이션 테스트 | src/test/integration/migration.test.js | 10 tests |
| 크로스스토어 플로우 테스트 | src/test/integration/dreamFlow.test.js | 5 tests |
| 동기화 큐 테스트 | src/test/integration/syncQueue.test.js | 4 tests |
