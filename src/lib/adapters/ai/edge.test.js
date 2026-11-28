/**
 * Edge AI Adapter 계약 테스트
 * fetch mock으로 Edge Function 응답 검증
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { DreamAnalysisSchema, ForecastPredictionSchema } from '../../ai/schemas';
import storage from '../storage';

vi.mock('../analytics/sentry', () => ({ default: { setTag: vi.fn(), captureException: vi.fn() } }));

// ─── Mock 설정 ──────────────────────────────────────

// mock AI 모듈을 먼저 mock (지연 제거)
vi.mock('../../ai/mock', () => ({
  generateMockDreamAnalysis: vi.fn().mockResolvedValue({
    symbols: [{ name: '물', meaning: '감정의 흐름을 상징합니다.', frequency: 1 }],
    emotions: [{ name: '평온한', intensity: 6 }],
    themes: ['자아 탐색', '내면의 성장'],
    intensity: 5,
    interpretation: '이 꿈은 내면의 감정 흐름을 탐색하려는 무의식의 신호입니다. 최근 경험과 연결해 생각해보세요.',
    actionSuggestion: '명상으로 마음을 정리해보세요.',
  }),
  generateMockForecast: vi.fn().mockResolvedValue({
    condition: 3,
    confidence: 55,
    summary: '평범한 하루가 될 것 같습니다. 무리하지 않고 꾸준히 진행하세요.',
    risks: [],
    suggestions: ['가벼운 스트레칭으로 몸을 깨워보세요.'],
  }),
  generateMockPatternInsights: vi.fn().mockResolvedValue({
    patterns: [],
    correlations: [],
    weekSummary: '데이터가 부족합니다.',
  }),
}));

// import.meta.env mock
vi.stubEnv('VITE_EDGE_FUNCTION_URL', 'https://test.supabase.co/functions/v1/ai-proxy');

// storage adapter mock (getAuthToken용)
vi.mock('../storage', () => ({
  default: {
    get: vi.fn(async () => ({ state: { token: 'test-token' } })),
    set: vi.fn(async () => {}),
    remove: vi.fn(async () => {}),
    clear: vi.fn(async () => {}),
  },
}));

// ─── 유효한 스텁 응답 ──────────────────────────────

const VALID_ANALYSIS = {
  symbols: [{ name: '물', meaning: '감정의 흐름을 상징합니다.', frequency: 1 }],
  emotions: [{ name: '평온한', intensity: 6 }],
  themes: ['자아 탐색', '내면의 성장'],
  intensity: 5,
  interpretation: '이 꿈은 내면의 감정 흐름을 탐색하려는 무의식의 신호입니다. 최근 경험과 연결해 생각해보세요.',
  actionSuggestion: '명상으로 마음을 정리해보세요.',
};

const VALID_FORECAST = {
  condition: 3,
  confidence: 55,
  summary: '평범한 하루가 될 것 같습니다. 무리하지 않고 꾸준히 진행하세요.',
  risks: [],
  suggestions: ['가벼운 스트레칭으로 몸을 깨워보세요.'],
};

// ─── 테스트 ─────────────────────────────────────────

describe('EdgeAIAdapter', () => {
  let EdgeAIAdapter;
  let resetFallbackCount;

  beforeEach(async () => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    storage.get.mockResolvedValue({ state: { token: 'test-token' } });
    // 매 테스트마다 모듈 새로 로드 (fallbackCount 리셋)
    const mod = await import('./edge.js');
    EdgeAIAdapter = mod.EdgeAIAdapter;
    resetFallbackCount = mod.resetFallbackCount;
    resetFallbackCount();
  });

  it('analyzeDream: 정상 응답 → DreamAnalysisSchema 통과', async () => {
    globalThis.fetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ success: true, data: VALID_ANALYSIS, meta: { requestId: 'r1', latencyMs: 100 } }),
    });

    const result = await EdgeAIAdapter.analyzeDream('바다에서 수영하는 꿈');

    expect(result).toBeDefined();
    const validation = DreamAnalysisSchema.safeParse(result);
    expect(validation.success).toBe(true);
    expect(storage.get).toHaveBeenCalledWith('auth');
  });

  it('analyzeDream: fetch 실패 → mock fallback 동작', async () => {
    globalThis.fetch = vi.fn().mockRejectedValueOnce(new Error('Network error'));

    const result = await EdgeAIAdapter.analyzeDream('테스트 꿈 내용입니다');

    // mock fallback이 동작해서 결과가 반환되어야 함
    expect(result).toBeDefined();
    expect(result.symbols).toBeDefined();
    expect(result.emotions).toBeDefined();
    const validation = DreamAnalysisSchema.safeParse(result);
    expect(validation.success).toBe(true);
  });

  it('analyzeDream: 429 → AI_RATE_LIMIT 에러 (fallback 안 함)', async () => {
    globalThis.fetch = vi.fn().mockResolvedValueOnce({
      ok: false,
      status: 429,
      json: () => Promise.resolve({ error: { code: 'AI_RATE_LIMIT', message: 'Too many requests' } }),
    });

    await expect(EdgeAIAdapter.analyzeDream('꿈 내용'))
      .rejects.toThrow('요청 한도를 초과했습니다');
  });

  it('analyzeDream: 토큰 없음 → AUTH_REQUIRED 에러 (fallback 안 함)', async () => {
    storage.get.mockResolvedValue(null);
    globalThis.fetch = vi.fn();

    await expect(EdgeAIAdapter.analyzeDream('충분히 긴 꿈 내용입니다.'))
      .rejects.toThrow('로그인이 필요합니다');
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it('fallback 횟수 초과 → AI_UNAVAILABLE 에러', async () => {
    // fallback 5번 소진
    globalThis.fetch = vi.fn().mockRejectedValue(new Error('Network error'));

    for (let i = 0; i < 5; i++) {
      // 각 호출에서 fallback으로 mock 결과 반환
      await EdgeAIAdapter.analyzeDream('꿈 내용');
    }

    // 6번째 호출 → AI_UNAVAILABLE
    await expect(EdgeAIAdapter.analyzeDream('꿈 내용'))
      .rejects.toThrow('AI 서비스를 일시적으로 사용할 수 없습니다');
  });

  it('generateForecast: 정상 계약 테스트', async () => {
    globalThis.fetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ success: true, data: VALID_FORECAST, meta: { requestId: 'r2', latencyMs: 80 } }),
    });

    const result = await EdgeAIAdapter.generateForecast({
      recentDreams: [],
      recentCheckIns: [{ condition: 3, stressLevel: 2 }],
    });

    expect(result).toBeDefined();
    const validation = ForecastPredictionSchema.safeParse(result);
    expect(validation.success).toBe(true);
  });

  it('forwards recentLogs from the AI service to the forecast payload', async () => {
    globalThis.fetch = vi.fn().mockResolvedValueOnce({
      ok: true, status: 200, json: async () => ({ success: true, data: VALID_FORECAST }),
    });
    const logs = [{ condition: 2, stressLevel: 4 }];
    await EdgeAIAdapter.generateForecast({ recentLogs: logs });
    expect(JSON.parse(globalThis.fetch.mock.calls[0][1].body).payload.recentCheckIns).toEqual(logs);
  });

  it('does not hide configured server failures with a mock result', async () => {
    globalThis.fetch = vi.fn().mockResolvedValueOnce({
      ok: false, status: 503, json: async () => ({ error: { code: 'AI_UNAVAILABLE', message: 'AI 서비스가 아직 설정되지 않았습니다.' } }),
    });
    await expect(EdgeAIAdapter.analyzeDream('충분히 긴 꿈 기록입니다.')).rejects.toThrow('아직 설정되지 않았습니다');
  });
});
