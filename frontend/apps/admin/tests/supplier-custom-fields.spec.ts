import { expect, test } from '@playwright/test';

for (const [canEdit, conflict] of [[true, false], [false, false], [true, true]]) {
test(`supplier detail respects canEdit=${canEdit}, conflict=${conflict}`, async ({ page }) => {
  const supplier = { id: '51', organizationId: '1', code: 'SUP-51', name: '样例供应商',
    type: 'MANUFACTURER', status: 'ACTIVE', riskLevel: 'LOW', version: 0, contacts: [] };
  const fields = { revisionId: '71', version: 0, canEdit,
    fields: [{ code: 'ext_region', label: '服务区域', required: true }, { code: 'ext_note', label: '运输备注', required: false }], values: {} as Record<string, string> };
  await page.addInitScript(() => {
    sessionStorage.setItem('ism.admin.accessToken', 'test-token');
    sessionStorage.setItem('ism.admin.actorId', '1');
  });
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    let data: unknown = [];
    if (path === '/api/organizations/current') data = { id: '1', name: '总部', code: 'HQ', type: 'HEADQUARTERS' };
    if (path === '/api/suppliers') data = { items: [supplier], total: 1 };
    if (path === '/api/suppliers/51') data = supplier;
    if (path === '/api/suppliers/51/purchase-categories') data = { categoryIds: [], version: 0 };
    if (path === '/api/qualifications') data = { items: [], total: 0 };
    if (path.endsWith('/custom-fields')) {
      if (route.request().method() === 'PUT') {
        if (conflict && fields.version === 0) {
          fields.version = supplier.version = 1;
          fields.values = { ext_region: '华北', ext_note: '同事补充' };
          return route.fulfill({ status: 409, json: { success: false, error: { message: '版本冲突' } } });
        }
        const expected = conflict ? { ext_region: '华东', ext_note: '同事补充' } : { ext_region: '华东' };
        expect(route.request().postDataJSON()).toEqual({ revisionId: '71', version: conflict ? 1 : 0, values: expected });
        fields.values = expected as Record<string, string>;
        fields.version = supplier.version = conflict ? 2 : 1;
      }
      data = fields;
    }
    await route.fulfill({ json: { success: true, data } });
  });
  await page.goto('/suppliers/master?supplierId=51');
  const section = page.getByRole('region', { name: '供应商扩展字段' });
  await expect(section.getByText('字段版本：71')).toBeVisible();
  if (!canEdit) {
    await expect(section.getByText('服务区域')).toBeVisible();
    await expect(section.getByRole('button', { name: '编辑扩展字段' })).toHaveCount(0);
    return;
  }
  await section.getByRole('button', { name: '编辑扩展字段' }).click();
  const regionInput = section.getByRole('textbox', { name: '服务区域' });
  await section.getByRole('button', { name: '保存扩展字段' }).click();
  await expect(regionInput).toBeFocused();
  await expect(section.getByText('请填写此字段')).toBeVisible();
  if (!conflict) {
    await regionInput.fill('待放弃的修改');
    await section.getByRole('button', { name: '取消', exact: true }).click();
    await page.getByRole('button', { name: '继续编辑' }).click();
    await expect(page.getByRole('button', { name: '放弃修改' })).toBeHidden();
    await expect(regionInput).toHaveValue('待放弃的修改');
    await section.getByRole('button', { name: '取消', exact: true }).click();
    await page.getByRole('button', { name: '放弃修改' }).click();
    await section.getByRole('button', { name: '编辑扩展字段' }).click();
    await expect(regionInput).toBeEmpty();
  }
  await section.getByRole('textbox', { name: '服务区域' }).fill('华东');
  await section.getByRole('button', { name: '保存扩展字段' }).click();
  if (conflict) {
    await expect(section.getByRole('alert').filter({ hasText: '当前输入已保留' })).toBeVisible();
    await expect(section.getByRole('textbox', { name: '服务区域' })).toHaveValue('华东');
    await expect(section.getByRole('button', { name: '保存扩展字段' })).toBeDisabled();
    await section.getByRole('button', { name: '查看最新值' }).click();
    const comparison = section.getByRole('region', { name: '最新字段值' });
    await expect(comparison).toContainText('当前输入：华东');
    await expect(comparison).toContainText('最新保存：华北');
    await expect(comparison).toContainText('最新保存：同事补充');
    await expect(comparison.getByRole('button', { name: '采用最新值：运输备注' })).toHaveCount(0);
    await comparison.getByRole('button', { name: '采用最新值：服务区域' }).press('Enter');
    await expect(regionInput).toHaveValue('华北');
    await regionInput.fill('华东');
    await section.screenshot({ path: '../../../output/supplier-custom-fields/conflict.png' });
    await section.getByRole('button', { name: '保留我的修改' }).click();
    await expect(section.getByRole('textbox', { name: '运输备注' })).toHaveValue('同事补充');
    await section.getByRole('button', { name: '保存扩展字段' }).click();
  } else {
    await expect(section.getByRole('status')).toHaveText('扩展字段已保存');
  }
  await expect(section.getByText('华东', { exact: true })).toBeVisible();
  await section.screenshot({ path: '../../../output/supplier-custom-fields/record.png' });
});

}

test('creates the supplier and its required field from the same dialog', async ({ page }) => {
  let created = false;
  let submissionCount = 0;
  let failedReload = false;
  await page.addInitScript(() => {
    sessionStorage.setItem('ism.admin.accessToken', 'test-token');
    sessionStorage.setItem('ism.admin.actorId', '1');
  });
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    let data: unknown = [];
    if (path === '/api/organizations/current') data = { id: '1', name: '总部', code: 'HQ', type: 'HEADQUARTERS' };
    if (path === '/api/suppliers') {
      expect(route.request().method()).toBe('GET');
      data = { items: [], total: 0 };
    }
    if (path === '/api/suppliers/creation-fields') {
      if (submissionCount && !failedReload) {
        failedReload = true;
        return route.fulfill({ status: 503, json: { error: { message: '配置暂不可用' } } });
      }
      data = { revisionId: submissionCount ? '72' : '71', version: 0, values: {},
        fields: [{ code: 'ext_region', label: '服务区域', required: true }] };
    }
    if (path === '/api/suppliers/with-custom-fields') {
      if (++submissionCount === 2) {
        return route.fulfill({ status: 409, json: { error: { message: '供应商编码已存在' } } });
      }
      if (submissionCount === 1) {
        return route.fulfill({ status: 409, json: { error: { message: '配置版本冲突' } } });
      }
      expect(route.request().postDataJSON()).toMatchObject({
        supplier: { code: 'SUP-NEW', name: '新供应商', organizationId: '1' },
        customFields: { revisionId: '72', version: 0, values: { ext_region: '华南' } },
      });
      created = true;
      data = { id: '52', version: 1 };
    }
    await route.fulfill({ json: { success: true, data } });
  });
  await page.goto('/suppliers/master');
  await page.getByRole('button', { name: /新建供应商/ }).first().click();
  const dialog = page.getByRole('dialog', { name: '新建供应商档案' });
  await dialog.getByRole('textbox', { name: /供应商编码/ }).fill('SUP-NEW');
  await dialog.getByRole('textbox', { name: /供应商名称/ }).fill('新供应商');
  const region = dialog.getByRole('textbox', { name: '服务区域' });
  const save = dialog.getByRole('button', { name: /保存|创建/ });
  await save.click();
  await expect(region).toBeFocused();
  await expect(dialog.getByText('请填写此字段')).toBeVisible();
  expect(submissionCount).toBe(0);
  await region.fill('华南');
  await save.click();
  await expect(dialog.getByText('配置暂不可用')).toBeVisible();
  await dialog.getByRole('button', { name: '重试读取扩展字段' }).click();
  await expect(dialog.getByText('字段配置已重新读取，请核对后再创建供应商')).toBeVisible();
  await expect(region).toHaveValue('华南');
  await dialog.screenshot({ path: '../../../output/supplier-custom-fields/create.png' });
  await dialog.getByRole('button', { name: /保存|创建/ }).click();
  await expect(page.getByText('供应商编码已存在')).toBeVisible();
  await expect(dialog.getByText('字段配置已重新读取，请核对后再创建供应商')).toBeHidden();
  await expect(region).toHaveValue('华南');
  await save.click();
  await expect(dialog).toBeHidden();
  expect(created).toBe(true);
});
