import { expect } from '@playwright/test';

/** Dismiss the first-run dialog. Smoke tests also run on releases with a storage banner. */
export async function acknowledgeStorageNotice(page, { required = true } = {}) {
  const dialog = page.getByRole('dialog', { name: '기록 보관 안내' });
  const confirm = dialog.getByRole('button', { name: '확인했어요' });

  if (!required) {
    await page.addLocatorHandler(dialog, () => confirm.click(), { times: 1 });
    return;
  }

  const seen = await page.evaluate(() => localStorage.getItem('dreamsync_device-storage-notice-v1') === 'true');
  if (seen) return;
  await expect(dialog).toBeVisible();
  await confirm.click();
  await expect(dialog).toHaveCount(0);
}
