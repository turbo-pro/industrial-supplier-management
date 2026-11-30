import { expect, test } from '@playwright/test';

test('场站停用 requires confirmation and refreshes the row', async ({ page }) => {
  let disabled = false;
  await page.addInitScript(() => {
    sessionStorage.setItem('ism.admin.accessToken', 'test-token');
    sessionStorage.setItem('ism.admin.actorId', '1');
  });
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    let data: unknown = [];
    if (url.pathname === '/api/organizations/current') {
      data = { id: '1', name: '总部', code: 'HQ', type: 'HEADQUARTERS' };
    }
    if (url.pathname === '/api/configuration/branding') {
      data = { systemName: '工业供应商管理系统', logoUrl: '', faviconUrl: '', footerText: '' };
    }
    if (url.pathname === '/api/organizations/tree') {
      data = [{ id: '11', code: 'A', name: '一号场站', type: 'SITE', status: disabled ? 'DISABLED' : 'ACTIVE', version: 3, children: [] }];
    }
    if (url.pathname === '/api/organizations/11') {
      expect(route.request().method()).toBe('DELETE');
      expect(url.searchParams.get('version')).toBe('3');
      expect(route.request().headers()['idempotency-key']).toBeTruthy();
      disabled = true;
      data = null;
    }
    await route.fulfill({ json: { success: true, data } });
  });
  await page.goto('/system/sites');
  await page.getByRole('button', { name: '停用场站 一号场站' }).click();
  await page.getByRole('button', { name: '取消', exact: true }).click();
  expect(disabled).toBe(false);
  await page.getByRole('button', { name: '停用场站 一号场站' }).click();
  await page.getByRole('button', { name: '确认停用', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: '已停用场站' })).toBeVisible();
  await expect(page.getByRole('cell', { name: '已停用' })).toBeVisible();
  await expect(page.getByRole('button', { name: '停用场站 一号场站' })).toHaveCount(0);
  await page.screenshot({ path: '../../../output/site-management/page.png' });
});
