import { expect, test } from '@playwright/test';

test('场站停用 requires confirmation and refreshes the row', async ({ page }) => {
  let created = false;
  const newSite = { id: '13', code: 'SITE-02', name: '二号场站', type: 'SITE', status: 'ACTIVE', version: 0, sortOrder: 0, children: [] as { id: string; status: string; name: string; version: number; sortOrder: number }[] };
  let disabled = false;
  let version = 3;
  let previousKey: string | undefined;
  let hasActiveChild = true;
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
      data = [{ id: '1', code: 'HQ', name: '总部', type: 'HEADQUARTERS', status: 'ACTIVE', version: 0,
        children: [{ id: '11', code: 'A', name: '一号场站', type: 'SITE',
          status: disabled ? 'DISABLED' : 'ACTIVE', version, children: hasActiveChild ? [{
            id: '12', code: 'SHOP', name: '装配车间', type: 'DEPARTMENT', status: 'ACTIVE', version: 0, children: [],
          }] : [] }, ...(created ? [newSite] : [])] }];
    }
    if (url.pathname === '/api/projects/access-mode') {
      data = { siteContextRequired: true, legacyWritesAllowed: false, canEnterSiteWorkspace: true,
        canViewOrganizationProjects: true, canViewOrganizationProjectDetails: false };
    }
    if (url.pathname === '/api/projects') {
      expect(url.searchParams.get('organizationId')).toBe('11');
      data = { items: [], total: 0, page: 0, size: 20 };
    }
    if (url.pathname === '/api/organizations' && route.request().method() === 'POST') {
      const body = route.request().postDataJSON();
      if (body.type === 'DEPARTMENT') {
        expect(body).toEqual({ parentId: '13', name: '质检部门', code: 'QC', type: 'DEPARTMENT', sortOrder: 0 });
        expect(route.request().headers()['idempotency-key']).toBeTruthy();
        const department = { ...body, id: '14', status: 'ACTIVE', version: 0, children: [] };
        newSite.children.push(department);
        return route.fulfill({ json: { success: true, data: department } });
      }
      expect(route.request().postDataJSON()).toEqual({ parentId: '1', name: '二号场站', code: 'SITE-02', type: 'SITE', sortOrder: 0 });
      expect(route.request().headers()['idempotency-key']).toBeTruthy();
      created = true;
      data = newSite;
    }
    if (url.pathname === '/api/organizations/13' && route.request().method() === 'PUT') {
      if (newSite.version === 0) {
        expect(route.request().postDataJSON()).toEqual({ name: '二号场站新名称', sortOrder: 0, version: 0 });
        newSite.version = 1;
        newSite.sortOrder = 5;
        return route.fulfill({ status: 409, json: { success: false, error: { message: '旧版本' } } });
      }
      expect(route.request().postDataJSON()).toEqual({ name: '二号场站新名称', sortOrder: 5, version: 1 });
      expect(route.request().headers()['idempotency-key']).toBeTruthy();
      newSite.name = '二号场站新名称';
      newSite.version = 2;
      data = newSite;
    }
    if (url.pathname === '/api/organizations/14' && route.request().method() === 'PUT') {
      expect(route.request().postDataJSON()).toEqual({ name: '质量检验部', sortOrder: 2, version: 0 });
      Object.assign(newSite.children[0], { name: '质量检验部', sortOrder: 2, version: 1 });
      data = newSite.children[0];
    }
    if (url.pathname === '/api/organizations/14' && route.request().method() === 'DELETE') {
      expect(url.searchParams.get('version')).toBe('1');
      expect(route.request().headers()['idempotency-key']).toBeTruthy();
      newSite.children[0].status = 'DISABLED';
      data = null;
    }
    if (url.pathname === '/api/organizations/11') {
      expect(route.request().method()).toBe('DELETE');
      expect(url.searchParams.get('version')).toBe(String(version));
      const key = route.request().headers()['idempotency-key'];
      expect(key).toBeTruthy();
      if (version === 3) {
        previousKey = key;
        version = 4;
        return route.fulfill({ status: 409, json: { success: false, error: { message: '该场站已被更新' } } });
      }
      expect(key).not.toBe(previousKey);
      disabled = true;
      data = null;
    }
    await route.fulfill({ json: { success: true, data } });
  });
  await page.goto('/system/sites');
  await page.getByRole('button', { name: '查看场站 一号场站 的详情' }).click();
  const details = page.getByRole('dialog', { name: '场站详情', exact: true });
  await expect(details.getByRole('list', { name: '直属下级组织' })).toContainText('装配车间（SHOP） · 有效');
  await expect(details).toContainText('总部');
  await page.screenshot({ path: '../../../output/site-management/details.png' });
  await details.getByRole('button', { name: '关闭详情' }).click();
  await page.getByRole('button', { name: '停用场站 一号场站' }).click();
  await expect(page.getByRole('dialog', { name: '确认停用场站' })).toContainText('场站编码：A · 归属组织：总部');
  await expect(page.getByRole('list', { name: '有效下级组织' })).toContainText('装配车间（SHOP）');
  await expect(page.getByRole('button', { name: '确认停用', exact: true })).toBeDisabled();
  await page.screenshot({ path: '../../../output/site-management/disable-blocked.png' });
  await page.getByRole('button', { name: '取消', exact: true }).click();
  hasActiveChild = false;
  const refreshed = page.waitForResponse(response => new URL(response.url()).pathname === '/api/organizations/tree');
  await page.getByRole('button', { name: '刷新场站', exact: true }).click();
  await refreshed;
  expect(disabled).toBe(false);
  await page.getByRole('button', { name: '停用场站 一号场站' }).click();
  await page.getByRole('button', { name: '确认停用', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: '该场站已被更新' })).toBeVisible();
  await expect(page.getByRole('button', { name: '确认停用', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: '刷新场站并重新确认' }).click();
  await page.getByRole('button', { name: '停用场站 一号场站' }).click();
  await page.getByRole('button', { name: '确认停用', exact: true }).click();

  await expect(page.getByRole('status').filter({ hasText: '已停用场站' })).toBeVisible();
  await expect(page.getByRole('cell', { name: '已停用' })).toBeVisible();
  await expect(page.getByRole('button', { name: '停用场站 一号场站' })).toHaveCount(0);
  await page.screenshot({ path: '../../../output/site-management/page.png' });
  await page.getByRole('textbox', { name: '场站名称、编码或归属组织' }).fill('不存在');
  await expect(page.getByText('没有符合条件的场站')).toBeVisible();
  await page.getByRole('textbox', { name: '场站名称、编码或归属组织' }).fill('总部');
  await page.getByRole('combobox', { name: '筛选场站状态' }).press('ArrowDown');
  await page.getByRole('option', { name: '已停用', exact: true }).click();
  await expect(page.getByRole('cell', { name: '一号场站', exact: true })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: '显示 1 / 1 个场站' })).toBeVisible();
  await page.screenshot({ path: '../../../output/site-management/filter.png' });
  await page.getByRole('button', { name: '重置筛选' }).click();
  await expect(page.getByRole('textbox', { name: '场站名称、编码或归属组织' })).toHaveValue('');
  await page.getByRole('button', { name: '查看场站 一号场站 的详情' }).click();
  await expect(details).toContainText('已停用');
  await details.getByRole('link', { name: '查看历史项目', exact: true }).click();
  await expect(page.getByRole('heading', { name: '组织项目总览', exact: true })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: '当前筛选' })).toContainText('一号场站');
  await expect(page.getByText('没有符合条件的项目')).toBeVisible();
  await page.screenshot({ path: '../../../output/project-organization/history-entry.png' });
  await page.getByRole('link', { name: '返回场站管理', exact: true }).click();
  await expect(page.getByRole('heading', { name: '场站管理', exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: '已停用' })).toBeVisible();
  await page.getByRole('button', { name: '新增场站', exact: true }).click();
  await page.getByRole('button', { name: '保存场站', exact: true }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('填写场站名称及有效编码');
  expect(created).toBe(false);
  await page.getByRole('textbox', { name: '新增场站编码' }).fill('site-02');
  await page.getByRole('textbox', { name: '新增场站名称' }).fill('二号场站');
  await page.screenshot({ path: '../../../output/site-management/create.png' });
  await page.getByRole('button', { name: '保存场站', exact: true }).click();
  await expect(page.getByRole('row').filter({ hasText: 'SITE-02' })).toContainText('二号场站');
  await page.getByRole('button', { name: '编辑场站 二号场站', exact: true }).click();
  const edit = page.getByRole('dialog', { name: '编辑场站', exact: true });
  await expect(edit.getByRole('textbox', { name: '编辑场站名称' })).toHaveValue('二号场站');
  await edit.getByRole('textbox', { name: '编辑场站名称' }).fill('二号场站新名称');
  await edit.getByRole('button', { name: '保存场站', exact: true }).click();
  await expect(edit.getByRole('alert')).toContainText('当前输入已保留');
  await edit.getByRole('button', { name: '查看最新场站信息' }).click();
  await expect(edit.getByText('最新名称：二号场站 · 排序：5')).toBeVisible();
  await edit.getByRole('button', { name: '保留我的修改' }).click();
  await expect(edit.getByRole('textbox', { name: '编辑场站名称' })).toHaveValue('二号场站新名称');
  await expect(edit.getByRole('spinbutton', { name: '场站排序' })).toHaveValue('5');
  await edit.screenshot({ path: '../../../output/site-management/edit.png' });
  await edit.getByRole('button', { name: '保存场站', exact: true }).click();
  await expect(page.getByRole('row').filter({ hasText: 'SITE-02' })).toContainText('二号场站新名称');
  await page.getByRole('button', { name: '查看场站 二号场站新名称 的详情', exact: true }).click();
  await details.getByRole('button', { name: '新增下级部门' }).click();
  const departmentForm = page.getByRole('dialog', { name: '新增下级部门', exact: true });
  await expect(departmentForm).toContainText('归属场站：二号场站新名称（SITE-02）');
  await departmentForm.getByRole('textbox', { name: '新增部门编码' }).fill('QC');
  await departmentForm.getByRole('textbox', { name: '新增部门名称' }).fill('质检部门');
  await departmentForm.getByRole('button', { name: '保存部门' }).click();
  await expect(details.getByRole('list', { name: '直属下级组织' })).toContainText('质检部门（QC） · 有效');
  await details.screenshot({ path: '../../../output/site-management/department.png' });
  await details.getByRole('button', { name: '编辑部门 质检部门' }).click();
  const editDepartment = page.getByRole('dialog', { name: '编辑部门' });
  await editDepartment.getByRole('textbox', { name: '编辑部门名称' }).fill('质量检验部');
  await editDepartment.getByRole('spinbutton', { name: '部门排序' }).fill('2');
  await editDepartment.screenshot({ path: '../../../output/site-management/department-edit.png' });
  await editDepartment.getByRole('button', { name: '保存部门' }).click();
  await expect(details.getByRole('list', { name: '直属下级组织' })).toContainText('质量检验部（QC） · 有效');
  await details.getByRole('button', { name: '停用部门 质量检验部' }).click();
  const disableDepartment = page.getByRole('dialog', { name: '确认停用部门' });
  await expect(disableDepartment).toContainText('部门编码：QC · 归属组织：二号场站新名称');
  await disableDepartment.getByRole('button', { name: '确认停用', exact: true }).click();
  await expect(details.getByRole('list', { name: '直属下级组织' })).toContainText('质量检验部（QC） · 已停用');
  await expect(details.getByRole('button', { name: '停用部门 质量检验部' })).toHaveCount(0);
  await details.screenshot({ path: '../../../output/site-management/department-disabled.png' });
});
