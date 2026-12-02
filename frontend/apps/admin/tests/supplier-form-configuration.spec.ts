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
      expect(body.fields).toEqual([
        { code: 'ext_contact', label: '服务联系人', required: false },
        { code: 'ext_region', label: '服务区域', required: false },
      ]);
      draft.fields = body.fields;
      draft.version = 1;
    }
    if (path.endsWith('/supplier-form-configuration/publish')) {
      expect(route.request().postDataJSON()).toEqual({ version: 1 });
      expect(route.request().headers()['idempotency-key']).toBeTruthy();
      draft.version = 2;
      draft.publishedRevisionId = '123';
    }
    if (path.endsWith('/supplier-form-configuration/restore')) {
      expect(route.request().postDataJSON()).toEqual({ version: 2, revisionId: '122' });
      draft.version = 3;
      draft.publishedRevisionId = '122';
    }
    const data = path.endsWith('/history') ? { revisionIds: ['123', '122'], hasNext: false }
      : path.endsWith('/history/122') ? { id: '122', fields: [{ code: 'ext_old', label: '历史字段', required: true }] }
      : path.includes('/supplier-form-configuration') ? draft
      : path.endsWith('/organizations/current') ? { id: '1', code: 'HQ', name: '总部', type: 'HEADQUARTERS' } : [];
    await route.fulfill({ json: { success: true, data } });
  });
  await page.goto('/system/supplier-form');
  await page.getByRole('button', { name: '新增文本字段' }).click();
  await page.getByRole('textbox', { name: '字段编码 1' }).fill('ext_region');
  await page.getByRole('textbox', { name: '显示名称 1' }).fill('服务区域');
  await expect(page.getByRole('button', { name: '上移字段 1' })).toBeDisabled();
  await page.getByRole('button', { name: '新增文本字段' }).click();
  const secondCode = page.getByRole('textbox', { name: '字段编码 2' });
  await secondCode.fill('ext_region');
  await page.getByRole('button', { name: '保存草稿' }).click();
  const summary = page.getByRole('alert').filter({ hasText: '请修正以下字段后再保存' });
  await expect(summary).toBeFocused();
  await expect(summary).toContainText('字段编码重复');
  await expect(summary).toContainText('请输入 1–80 字的显示名称');
  await summary.getByRole('link', { name: /字段编码 2/ }).press('Enter');
  await expect(secondCode).toBeFocused();
  expect(draft.version).toBe(0);
  await page.getByRole('textbox', { name: '字段编码 2' }).fill('ext_contact');
  await page.getByRole('textbox', { name: '显示名称 2' }).fill('服务联系人');
  await expect(page.getByRole('button', { name: '下移字段 2' })).toBeDisabled();
  await page.getByRole('button', { name: '上移字段 2' }).press('Enter');
  await expect(page.getByRole('textbox', { name: '字段编码 1' })).toHaveValue('ext_contact');
  await expect(page.getByRole('button', { name: '预览并发布' })).toBeDisabled();
  await page.getByRole('button', { name: '保存草稿' }).click();
  await expect(page.getByText('草稿已保存。')).toBeVisible();
  await page.getByRole('button', { name: '预览并发布' }).click();
  await expect(page.getByRole('dialog').getByRole('listitem')).toHaveText(['服务联系人（选填）', '服务区域（选填）']);
  expect(draft.publishedRevisionId).toBeNull();
  await page.getByRole('button', { name: '确认发布' }).click();
  await expect(page.getByText('字段版本已发布。')).toBeVisible();
  await expect(page.getByText('当前发布版本：123')).toBeVisible();
  await page.screenshot({ path: '../../../output/supplier-custom-fields/configuration.png' });
  await page.getByRole('button', { name: '发布历史' }).click();
  await page.getByRole('button', { name: '查看版本 122' }).click();
  await expect(page.getByRole('dialog', { name: '发布历史' })).toContainText('历史字段（必填）');
  expect(draft.publishedRevisionId).toBe('123');
  await page.screenshot({ path: '../../../output/supplier-custom-fields/history.png' });
  await page.getByRole('button', { name: '确认恢复此版本' }).click();
  await expect(page.getByText('历史版本已恢复为当前发布版本。')).toBeVisible();
  await expect(page.getByText('当前发布版本：122')).toBeVisible();
});
