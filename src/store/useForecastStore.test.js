/**
 * useForecastStore 테스트
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import useForecastStore from './useForecastStore';
import analytics from '../lib/adapters/analytics';

// Mock createForecast
vi.mock('../lib/ai/generateForecast', () => ({
  createForecast: vi.fn().mockResolvedValue({
    success: true,
    data: {
      condition: 4,
      confidence: 70,
      summary: '좋은 하루가 될 것 같습니다.',
      risks: [],
      suggestions: ['명상하기', '산책하기'],
    },
  }),
  getConditionLabel: vi.fn((c) => ['최악', '별로', '보통', '좋음', '최고'][c - 1]),
  getConditionColor: vi.fn(() => '#3b82f6'),
}));

describe('useForecastStore', () => {
  beforeEach(() => {
    useForecastStore.getState().reset();
    vi.restoreAllMocks();
  });

  it('should start with empty state', () => {
    const state = useForecastStore.getState();
    expect(state.forecasts).toEqual([]);
    expect(state.isGenerating).toBe(false);
    expect(state.error).toBeNull();
  });

  it('should generate a forecast', async () => {
    const forecast = await useForecastStore.getState().generateForecast({
      userId: 'user-1',
      recentDreams: [],
      recentLogs: [],
    });

    expect(forecast).toBeDefined();
    expect(forecast.prediction.condition).toBe(4);
    expect(forecast.prediction.confidence).toBe(70);
    expect(forecast.userId).toBe('user-1');
    expect(forecast.experiment.plannedSuggestions).toEqual(['명상하기', '산책하기']);
    expect(forecast.experiment.completionRate).toBe(0);

    const state = useForecastStore.getState();
    expect(state.forecasts).toHaveLength(1);
    expect(state.isGenerating).toBe(false);
  });

  it('should return existing forecast for same date', async () => {
    const first = await useForecastStore.getState().generateForecast({
      userId: 'user-1',
      recentDreams: [],
      recentLogs: [],
    });

    const second = await useForecastStore.getState().generateForecast({
      userId: 'user-1',
      recentDreams: [],
      recentLogs: [],
    });

    expect(second.id).toBe(first.id);
    expect(useForecastStore.getState().forecasts).toHaveLength(1);
  });

  it('should record actual and calculate accuracy', async () => {
    const trackSpy = vi.spyOn(analytics, 'track');
    const forecast = await useForecastStore.getState().generateForecast({
      userId: 'user-1',
      recentDreams: [],
      recentLogs: [],
    });

    useForecastStore.getState().recordActual(forecast.id, { condition: 4 });

    const updated = useForecastStore.getState().getForecastById(forecast.id);
    expect(updated.actual.condition).toBe(4);
    expect(updated.actual.outcome).toBe('partial');
    expect(Array.isArray(updated.actual.reasons)).toBe(true);
    expect(updated.accuracy).toBe(100); // Same condition = 100%
    expect(trackSpy).toHaveBeenCalledWith(
      analytics.events.FORECAST_FEEDBACK,
      expect.objectContaining({ was_accurate: true }),
    );
  });

  it('should calculate accuracy with difference', async () => {
    const forecast = await useForecastStore.getState().generateForecast({
      userId: 'user-1',
      recentDreams: [],
      recentLogs: [],
    });

    // Predicted 4, actual 2 = diff of 2 = 100 - 50 = 50%
    useForecastStore.getState().recordActual(forecast.id, { condition: 2 });

    const updated = useForecastStore.getState().getForecastById(forecast.id);
    expect(updated.accuracy).toBe(50);
  });

  it('should get today forecast', async () => {
    await useForecastStore.getState().generateForecast({
      userId: 'user-1',
      recentDreams: [],
      recentLogs: [],
    });

    const today = useForecastStore.getState().getTodayForecast('user-1');
    expect(today).toBeDefined();
    expect(today.prediction.condition).toBe(4);
  });

  it('should get average accuracy', async () => {
    // Add forecasts with recorded accuracy manually
    useForecastStore.setState({
      forecasts: [
        { id: '1', userId: 'user-1', date: '2026-01-01', prediction: { condition: 4 }, actual: { condition: 4 }, accuracy: 100, createdAt: '' },
        { id: '2', userId: 'user-1', date: '2026-01-02', prediction: { condition: 3 }, actual: { condition: 4 }, accuracy: 75, createdAt: '' },
        { id: '3', userId: 'user-1', date: '2026-01-03', prediction: { condition: 3 }, actual: null, accuracy: null, createdAt: '' },
      ],
    });

    const avg = useForecastStore.getState().getAverageAccuracy('user-1');
    expect(avg).toBe(88); // (100 + 75) / 2 = 87.5 → 88
  });

  it('should delete a forecast', async () => {
    const forecast = await useForecastStore.getState().generateForecast({
      userId: 'user-1',
      recentDreams: [],
      recentLogs: [],
    });

    useForecastStore.getState().deleteForecast(forecast.id);
    expect(useForecastStore.getState().getRecentForecasts('user-1')).toHaveLength(0);
  });

  it('should not crash when recording actual for missing forecast', () => {
    useForecastStore.getState().recordActual('nonexistent', { condition: 3 });
    // Should not throw
    expect(useForecastStore.getState().getRecentForecasts('user-1')).toHaveLength(0);
  });

  it('should toggle action suggestion completion', async () => {
    const forecast = await useForecastStore.getState().generateForecast({
      userId: 'user-1',
      recentDreams: [],
      recentLogs: [],
    });

    useForecastStore.getState().toggleActionSuggestion(forecast.id, '명상하기');
    let updated = useForecastStore.getState().getForecastById(forecast.id);
    expect(updated.experiment.selectedActions).toEqual(['명상하기']);
    expect(updated.experiment.completedSuggestions).toEqual([]);
    expect(updated.experiment.completionRate).toBe(0);

    useForecastStore.getState().toggleActionSuggestion(forecast.id, '명상하기');
    updated = useForecastStore.getState().getForecastById(forecast.id);
    expect(updated.experiment.selectedActions).toEqual([]);
    expect(updated.experiment.completedSuggestions).toEqual([]);
    expect(updated.experiment.completionRate).toBe(0);
  });

  it('should review experiment actions separately from selection', async () => {
    const forecast = await useForecastStore.getState().generateForecast({
      userId: 'user-1',
      recentDreams: [],
      recentLogs: [],
    });

    useForecastStore.getState().toggleActionSuggestion(forecast.id, '명상하기');
    useForecastStore.getState().reviewExperiment(forecast.id, {
      completedActions: ['명상하기'],
      actionFeedback: { '명상하기': 'helpful' },
    });

    const updated = useForecastStore.getState().getForecastById(forecast.id);
    expect(updated.experiment.selectedActions).toEqual(['명상하기']);
    expect(updated.experiment.completedSuggestions).toEqual(['명상하기']);
    expect(updated.experiment.actionFeedback).toEqual({ '명상하기': 'helpful' });
    expect(updated.experiment.reviewedAt).toBeTruthy();
    expect(updated.experiment.completionRate).toBe(100);
  });

  it('should compute experiment summary and review stats', () => {
    // 오늘 기준 상대 날짜 사용 (30일 윈도우 내)
    const today = new Date();
    const day1 = new Date(today);
    day1.setDate(today.getDate() - 1);
    const day2 = new Date(today);
    day2.setDate(today.getDate() - 2);
    const toDateStr = (d) => d.toISOString().slice(0, 10);

    useForecastStore.setState({
      forecasts: [
        {
          id: 'f1',
          userId: 'user-1',
          date: toDateStr(day1),
          prediction: { condition: 4, suggestions: ['명상하기', '산책하기'] },
          actual: { condition: 4, outcome: 'hit', reasons: ['수면이 좋아서'] },
          accuracy: 100,
          experiment: {
            plannedSuggestions: ['명상하기', '산책하기'],
            completedSuggestions: ['명상하기', '산책하기'],
            completionRate: 100,
          },
          createdAt: day1.toISOString(),
        },
        {
          id: 'f2',
          userId: 'user-1',
          date: toDateStr(day2),
          prediction: { condition: 4, suggestions: ['명상하기', '산책하기'] },
          actual: { condition: 2, outcome: 'miss', reasons: ['수면이 부족해서'] },
          accuracy: 50,
          experiment: {
            plannedSuggestions: ['명상하기', '산책하기'],
            completedSuggestions: [],
            completionRate: 0,
          },
          createdAt: day2.toISOString(),
        },
      ],
    });

    const experimentSummary = useForecastStore.getState().getExperimentSummary('user-1', 30);
    expect(experimentSummary.sampleSize).toBe(2);
    expect(experimentSummary.highCompletionDays).toBe(1);
    expect(experimentSummary.lowCompletionDays).toBe(1);
    expect(experimentSummary.improvement).toBeGreaterThan(0);

    const reviewStats = useForecastStore.getState().getReviewStats('user-1', 30);
    expect(reviewStats.verifiedCount).toBe(2);
    expect(reviewStats.hitCount).toBe(1);
    expect(reviewStats.missCount).toBe(1);
  });

  it('should reset state', async () => {
    await useForecastStore.getState().generateForecast({
      userId: 'user-1',
      recentDreams: [],
      recentLogs: [],
    });

    useForecastStore.getState().reset();
    expect(useForecastStore.getState().forecasts).toEqual([]);
  });

  describe('history retention', () => {
    it('keeps older forecasts when adding beyond 365 records', async () => {
      // Pre-fill with 365 forecasts (all different dates to avoid dedup)
      const forecasts = Array.from({ length: 365 }, (_, i) => ({
        id: `fc-${i}`,
        userId: 'user-1',
        date: `2025-${String(Math.floor(i / 28) + 1).padStart(2, '0')}-${String((i % 28) + 1).padStart(2, '0')}`,
        prediction: { condition: 3 },
        actual: null,
        accuracy: null,
        createdAt: new Date(2025, 0, i + 1).toISOString(),
      }));
      useForecastStore.setState({ forecasts });

      // Generate a new one (for a date that doesn't exist yet)
      await useForecastStore.getState().generateForecast({
        userId: 'user-1',
        recentDreams: [],
        recentLogs: [],
      });

      expect(useForecastStore.getState().forecasts).toHaveLength(366);
    });
  });
});
