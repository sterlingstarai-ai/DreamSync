import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { completeEmailOnboarding } from './helpers';
import { acknowledgeStorageNotice } from './notice';

async function submitDream(page, content) {
  const input = page.getByPlaceholder('꿈에서 본 것, 느낀 감정, 등장인물 등을 자유롭게 적어주세요...');
  await input.fill(content);
  await page.getByRole('button', { name: '저장하기' }).click();
  await expect(input).toBeEmpty();
}

test('게스트가 같은 날 두 번 저장한 꿈은 검색과 JSON 내보내기에 모두 남는다 @smoke', async ({ page }) => {
  const firstDream = '하늘색 풍선이 온실의 유리문에 걸렸다.';
  const secondDream = '눈 덮인 기찻길에서 빨간 종을 울렸다.';
  const dreamQuickAction = page.getByRole('button', { name: /^꿈 기록하기 / });

  await page.clock.setFixedTime(new Date());
  await page.goto('/login');
  await acknowledgeStorageNotice(page, { required: false });
  await page.getByRole('button', { name: '게스트로 시작하기' }).click();
  await page.getByRole('button', { name: '건너뛰기' }).click();

  for (const content of [firstDream, secondDream]) {
    await page.goto('/');
    await dreamQuickAction.click();
    await submitDream(page, content);
  }

  await page.goto('/search');
  const search = page.getByPlaceholder(/^키워드 검색/);
  for (const [keyword, content] of [['온실', firstDream], ['기찻길', secondDream]]) {
    await search.fill(keyword);
    const result = page.getByRole('button').filter({ hasText: content });
    await expect.soft(result, `‘${keyword}’ 검색에서 저장한 원문 확인`).toBeVisible({ timeout: 3_000 });
  }

  await page.goto('/settings');
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: /데이터 내보내기/ }).click();
  const download = await downloadPromise;
  const data = JSON.parse(await readFile(await download.path(), 'utf8'));
  expect(data.dreams.map(dream => dream.content)).toEqual([`${firstDream}\n\n${secondDream}`]);
});

test('post-deploy core journey @smoke', async ({ page }) => {
  await completeEmailOnboarding(page, {
    prefix: 'postdeploy',
    name: '배포스모크',
    requireStorageNotice: false,
  });

  await expect(page.getByTestId('morning-brief')).toBeVisible();

  await page.getByRole('button', { name: /^꿈 기록하기 / }).click();
  await expect(page.getByText('어젯밤 어떤 꿈을 꾸셨나요?')).toBeVisible();
  await submitDream(page, '맑은 호수 위를 천천히 걷다가 새벽빛을 만나는 꿈을 꿨다. 차분했고 가벼웠다.');

  await expect(page.getByText('AI 분석 결과')).toBeVisible();

  await page.goto('/');
  await expect(page.getByTestId('morning-brief')).toBeVisible();
  await expect(page.getByText(/신뢰도/)).toBeVisible({ timeout: 15_000 });

  const suggestion = page.getByTestId('forecast-suggestion').first();
  await expect(suggestion).toBeVisible();
  await suggestion.click();

  await page.goto('/checkin');
  await expect(page.getByRole('heading', { name: '저녁 체크인' })).toBeVisible();

  await page.getByRole('radio', { name: '컨디션 좋음' }).click();
  await page.getByRole('button', { name: '다음' }).click();
  await page.getByRole('button', { name: /^감정 / }).first().click();
  await page.getByRole('button', { name: '다음' }).click();
  await page.getByRole('radio', { name: '스트레스 보통 (3/5)' }).click();
  await page.getByRole('button', { name: '다음' }).click();

  const sleepQuestion = page.getByText('어젯밤 수면은 어땠나요?');
  if (await sleepQuestion.isVisible().catch(() => false)) {
    await page.getByRole('button', { name: '다음' }).click();
  }

  await expect(page.getByText('행동 실험 회수')).toBeVisible();
  await page.getByRole('button', { name: '도움 됐어요' }).first().click();
  await page.getByRole('button', { name: /^이벤트 / }).first().click();
  await page.getByRole('button', { name: '체크인 완료' }).click();

  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('button', { name: /저녁 체크인 완료됨/ })).toBeVisible();

  // A second day meets the two-dream report threshold without onboarding samples.
  await page.clock.setFixedTime(new Date(Date.now() + 24 * 60 * 60 * 1000));
  await page.goto('/dream');
  await submitDream(page, '다음 장면에서는 숲길을 걸으며 작은 새와 이야기를 나누었다. 평온한 기분이 들었다.');
  await expect(page.getByText('감정 강도:')).toBeVisible();
  await page.goto('/report');
  await expect(page.getByText('주간 리포트')).toBeVisible();
  await expect(page.getByText('행동 실험 결과')).toBeVisible();
  await expect(page.getByText('가장 도움이 된 행동')).toBeVisible();
});
