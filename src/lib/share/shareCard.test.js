import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildDreamShareCard, buildWeeklyShareCard, renderShareCard, shareImage } from './shareCard';

afterEach(() => vi.unstubAllGlobals());

describe('share cards', () => {
  it('excludes account IDs, raw dream content and free-text interpretations', () => {
    const card = buildDreamShareCard({
      userId: 'private-account', content: 'private diary',
      analysis: { interpretation: 'private diary paraphrase', symbols: [{ name: '바다' }] },
    });
    const output = renderShareCard(card);
    expect(output).toContain('바다');
    expect(output).not.toContain('private');
  });

  it('escapes user-influenced SVG text and bounds labels', () => {
    const output = renderShareCard(buildDreamShareCard({ analysis: { symbols: [{ name: '<script>&' }, { name: '가'.repeat(500) }] } }));
    expect(output).toContain('&lt;script&gt;&amp;');
    expect(output).not.toContain('<script>');
    expect(output).not.toContain('가'.repeat(11));
  });

  it('shows missing days as gaps, clamps values, and never serializes source records', () => {
    const card = buildWeeklyShareCard({ period: '이번 주', dreamCount: 3, averageCondition: 4,
      days: [{ dayName: '월', condition: null, note: 'secret' }, { dayName: '화', condition: 99 }],
    });
    expect(card.days).toEqual([{ label: '월', value: null }, { label: '화', value: 5 }]);
    expect(renderShareCard(card)).not.toContain('secret');
  });

  it('does not download or copy anything when native sharing is cancelled', async () => {
    const createUrl = vi.spyOn(URL, 'createObjectURL');
    vi.stubGlobal('navigator', {
      canShare: () => true,
      share: vi.fn().mockRejectedValue(new DOMException('Cancelled', 'AbortError')),
    });
    expect(await shareImage(new Blob(['image'], { type: 'image/png' }), 'title')).toBe('cancelled');
    expect(createUrl).not.toHaveBeenCalled();
    createUrl.mockRestore();
  });
});
