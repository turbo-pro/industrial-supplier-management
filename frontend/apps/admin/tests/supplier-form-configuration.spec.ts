import { expect, test } from '@playwright/test';

test('saves a supplier field and previews it before publishing', async ({ page }) => {
  const draft = { version: 0, fields: [], publishedRevisionId: null as string | null };
  await page.addInitScript(() => {
    sessionStorage.setItem('ism.admin.accessToken', 'test-token');
    sessionStorage.setItem('ism.admin.actorId', '1');
  });
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/supplier-form-configuration/draft')) {
      const body = route.request().postDataJSON();
      expect(body.version).toBe(0);
      expect(body.fields).toEqual([{ code: 'ext_region', label: '服务区域', required: false }]);
      draft.fields = body.fields;
      draft.version = 1;
    }
    if (path.endsWith('/supplier-form-configuration/publish')) {
      expect(route.request().postDataJSON()).toEqual({ version: 1 });
      expect(route.request().headers()['idempotency-key']).toBeTruthy();
      draft.version = 2;
      draft.publishedRevisionId = '123';
    }
    const data = path.includes('/supplier-form-configuration') ? draft
      : path.endsWith('/organizations/current') ? { id: '1', code: 'HQ', name: '总部', type: 'HEADQUARTERS' } : [];
    await route.fulfill({ json: { success: true, data } });
  });
  await page.goto('/system/supplier-form');
  await page.getByRole('button', { name: '新增文本字段' }).click();
  await page.getByRole('textbox', { name: '字段编码 1' }).fill('ext_region');
  await page.getByRole('textbox', { name: '显示名称 1' }).fill('服务区域');
  await expect(page.getByRole('button', { name: '预览并发布' })).toBeDisabled();
  await page.getByRole('button', { name: '保存草稿' }).click();
  await expect(page.getByText('草稿已保存。')).toBeVisible();
  await page.getByRole('button', { name: '预览并发布' }).click();
  await expect(page.getByRole('dialog')).toContainText('服务区域（选填）');
  expect(draft.publishedRevisionId).toBeNull();
  await page.getByRole('button', { name: '确认发布' }).click();
  await expect(page.getByText('字段版本已发布。')).toBeVisible();
  await expect(page.getByText('当前发布版本：123')).toBeVisible();
  await page.screenshot({ path: '../../../output/supplier-custom-fields/configuration.png' });
});
