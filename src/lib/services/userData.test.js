import { beforeEach, expect, it, vi } from 'vitest';
import useAuthStore from '../../store/useAuthStore';
import useDreamStore from '../../store/useDreamStore';
import useCheckInStore from '../../store/useCheckInStore';
import useForecastStore from '../../store/useForecastStore';
import useSymbolStore from '../../store/useSymbolStore';
import { exportAllData, generateWeeklyReport } from './reportService';
import { exportDreams } from './dreamService';
import { getTodayString } from '../utils/date';

vi.mock('../adapters', () => ({ getAIAdapter: () => ({ generatePatternInsights: vi.fn().mockResolvedValue(null) }) }));
beforeEach(() => {
  useAuthStore.setState({ user: { id: 'a' }, isAuthenticated: true });
  useCheckInStore.getState().reset();
  useForecastStore.getState().reset();
  useSymbolStore.getState().reset();
  useDreamStore.setState({ dreams: [
    { id: 'visible', userId: 'a', date: getTodayString(), content: '내 꿈' },
    { id: 'removed', userId: 'a', date: getTodayString(), deletedAt: new Date().toISOString() },
    { id: 'private-b', userId: 'b', date: getTodayString(), content: '다른 계정' },
  ] });
});

it('exports only active records of the current account even when userId is omitted', async () => {
  expect(exportDreams().dreams.map(row => row.id)).toEqual(['visible']);
  expect((await exportAllData()).data.dreams.map(row => row.id)).toEqual(['visible']);
  useAuthStore.setState({ user: null });
  expect(exportDreams().dreams).toEqual([]);
});

it('excludes deleted and other-account records from the weekly report', async () => {
  const report = await generateWeeklyReport();
  expect(report.charts.dream.reduce((total, day) => total + day.value, 0)).toBe(1);
});
