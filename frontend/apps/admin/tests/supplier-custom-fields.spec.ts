import { expect, test } from '@playwright/test';

test('edits published fields in supplier detail', async ({ page }) => {
  const supplier = { id: '51', organizationId: '1', code: 'SUP-51', name: '样例供应商',
    type: 'MANUFACTURER', status: 'ACTIVE', riskLevel: 'LOW', version: 0, contacts: [] };
  const fields = { revisionId: '71', version: 0,
    fields: [{ code: 'ext_region', label: '服务区域', required: true }], values: {} as Record<string, string> };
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
        expect(route.request().postDataJSON()).toEqual({ revisionId: '71', version: 0, values: { ext_region: '华东' } });
        fields.values = { ext_region: '华东' };
        fields.version = supplier.version = 1;
      }
      data = fields;
    }
    await route.fulfill({ json: { success: true, data } });
  });
  await page.goto('/suppliers/master?supplierId=51');
  const section = page.getByRole('region', { name: '供应商扩展字段' });
  await section.getByRole('button', { name: '编辑扩展字段' }).click();
  await section.getByRole('textbox', { name: '服务区域' }).fill('华东');
  await section.getByRole('button', { name: '保存扩展字段' }).click();
  await expect(section.getByRole('status')).toHaveText('扩展字段已保存');
  await expect(section.getByText('华东', { exact: true })).toBeVisible();
  await section.screenshot({ path: '../../../output/supplier-custom-fields/record.png' });
});
