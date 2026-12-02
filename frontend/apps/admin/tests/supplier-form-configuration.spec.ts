import { expect, test } from '@playwright/test';

test('saves a supplier field and previews it before publishing', async ({ page }) => {
  const draft = { version: 0, fields: [], publishedRevisionId: '121' as string | null };
  let failComparison = true;
  let failHistoryPage = true;
  let failHistoryVersion = true;
  let publishConflict = true;
  let rejectedPublishKey: string | undefined;
  await page.addInitScript(() => {
    sessionStorage.setItem('ism.admin.accessToken', 'test-token');
    sessionStorage.setItem('ism.admin.actorId', '1');
  });
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    const historyPage = new URL(route.request().url()).searchParams.get('page');
    if (path.endsWith('/history') && historyPage === '1' && failHistoryPage) {
      failHistoryPage = false;
      return route.fulfill({ status: 503, json: { error: { message: '下一页暂不可用' } } });
    }
    if (path.endsWith('/history/122') && failHistoryVersion) {
      failHistoryVersion = false;
      return route.fulfill({ status: 503, json: { error: { message: '版本详情暂不可用' } } });
    }
    if (path.endsWith('/history/121') && failComparison) {
      failComparison = false;
      return route.fulfill({ status: 503, json: { error: { message: '暂时无法读取发布版本' } } });
    }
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
      expect(route.request().postDataJSON()).toEqual({ version: draft.version });
      const key = route.request().headers()['idempotency-key'];
      expect(key).toBeTruthy();
      if (publishConflict) {
        publishConflict = false;
        rejectedPublishKey = key;
        draft.version++;
        return route.fulfill({ status: 409, json: { error: { message: '配置版本冲突' } } });
      }
      expect(key).not.toBe(rejectedPublishKey);
      draft.version++;
      draft.publishedRevisionId = '123';
    }
    if (path.endsWith('/supplier-form-configuration/restore')) {
      expect(route.request().postDataJSON()).toEqual({ version: 3, revisionId: '122' });
      draft.version = 4;
      draft.publishedRevisionId = '122';
    }
    const data = path.endsWith('/history') ? historyPage === '1' ? { revisionIds: ['122'], hasNext: false } : { revisionIds: ['123'], hasNext: true }
      : path.endsWith('/history/121') ? { id: '121', fields: [
        { code: 'ext_region', label: '旧区域', required: true },
        { code: 'ext_removed', label: '旧字段', required: false },
      ] }
      : path.endsWith('/history/123') ? { id: '123', fields: draft.fields }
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
  await expect(page.getByText('暂时无法读取发布版本')).toBeVisible();
  await expect(page.getByRole('button', { name: '确认发布' })).toBeDisabled();
  await page.getByRole('button', { name: '重试读取发布版本' }).click();
  await expect(page.getByRole('list', { name: '发布字段' }).getByRole('listitem')).toHaveText(['服务联系人（选填）', '服务区域（选填）']);
  await expect(page.getByRole('list', { name: '发布差异' }).getByRole('listitem')).toHaveText([
    '新增：服务联系人（ext_contact）',
    '调整：ext_region · 名称由「旧区域」改为「服务区域」、改为选填、位置 1 → 2',
    '移除：旧字段（ext_removed）',
  ]);
  await page.setViewportSize({ width: 375, height: 400 });
  const scrollRegion = page.getByRole('region', { name: '字段变更与顺序' });
  await expect.poll(() => scrollRegion.evaluate(element => element.scrollHeight > element.clientHeight)).toBe(true);
  await scrollRegion.focus();
  await scrollRegion.press('End');
  await expect.poll(() => scrollRegion.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
  await expect(page.getByRole('button', { name: '确认发布' })).toBeInViewport();
  await expect(page.getByRole('button', { name: '取消', exact: true })).toBeInViewport();
  await page.setViewportSize({ width: 1280, height: 720 });
  expect(draft.publishedRevisionId).toBe('121');
  await page.getByRole('button', { name: '确认发布' }).click();
  await expect(page.getByText('配置版本已变化')).toBeVisible();
  await expect(page.getByRole('button', { name: '预览并发布' })).toBeDisabled();
  expect(draft.publishedRevisionId).toBe('121');
  await page.getByRole('button', { name: '读取最新配置' }).click();
  await expect(page.getByText('配置版本已变化')).toBeHidden();
  await page.getByRole('button', { name: '预览并发布' }).click();
  await page.getByRole('button', { name: '确认发布' }).click();
  await expect(page.getByText('字段版本已发布。')).toBeVisible();
  await expect(page.getByText('当前发布版本：123')).toBeVisible();
  await page.screenshot({ path: '../../../output/supplier-custom-fields/configuration.png' });
  await page.getByRole('button', { name: '发布历史' }).click();
  await page.getByRole('button', { name: '下一页' }).click();
  await expect(page.getByText('下一页暂不可用')).toBeVisible();
  await expect(page.getByRole('button', { name: '查看版本 123' })).toBeVisible();
  await page.getByRole('button', { name: '重试读取历史' }).click();
  await page.getByRole('button', { name: '查看版本 122' }).click();
  await expect(page.getByText('版本详情暂不可用')).toBeVisible();
  await page.getByRole('button', { name: '重试读取历史' }).click();
  await expect(page.getByRole('dialog', { name: '发布历史' })).toContainText('历史字段（必填）');
  expect(draft.publishedRevisionId).toBe('123');
  await page.screenshot({ path: '../../../output/supplier-custom-fields/history.png' });
  await page.getByRole('button', { name: '预览恢复影响' }).click();
  const restorePreview = page.getByRole('dialog', { name: '预览恢复版本 122' });
  await expect(restorePreview.getByRole('list', { name: '恢复差异' }).getByRole('listitem')).toHaveText([
    '新增：历史字段（ext_old）',
    '移除：服务联系人（ext_contact）',
    '移除：服务区域（ext_region）',
  ]);
  await restorePreview.getByRole('button', { name: '取消' }).click();
  await expect(restorePreview).toBeHidden();
  expect(draft.publishedRevisionId).toBe('123');
  await page.getByRole('button', { name: '预览恢复影响' }).click();
  await page.getByRole('button', { name: '确认恢复此版本' }).click();
  await expect(page.getByText('历史版本已恢复为当前发布版本。')).toBeVisible();
  await expect(page.getByText('当前发布版本：122')).toBeVisible();
  const search = page.getByRole('button', { name: '业务搜索' });
  await page.getByRole('button', { name: '新增文本字段' }).click();
  const lastLabel = page.getByRole('textbox', { name: '显示名称 3', exact: true });
  await lastLabel.fill('未保存字段');
  await search.click();
  await page.getByRole('button', { name: '继续编辑' }).click();
  await expect(page.getByRole('button', { name: '放弃修改并离开' })).toBeHidden();
  await expect(lastLabel).toHaveValue('未保存字段');
  await expect(page).toHaveURL(/system\/supplier-form$/);
  await search.click();
  await page.getByRole('button', { name: '放弃修改并离开' }).click();
  await expect(page).toHaveURL(/\/search$/);
});
