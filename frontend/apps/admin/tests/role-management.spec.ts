import { expect, test } from '@playwright/test';

test('tenant role page creates a role and replaces grants with the displayed version', async ({ page }) => {
  const roles = [{ id: '42', code: 'QUALITY_REVIEWER', name: '质量审核', builtIn: false, status: 'ACTIVE', version: 0 }];
  const grants = new Map<string, { permissionCodes: string[]; menuCodes: string[]; dataScopes: object[] }>([
    ['42', { permissionCodes: ['iam:role:view'], menuCodes: ['ROLE_MANAGEMENT'],
      dataScopes: [{ resourceCode: 'supplier:master', scopeType: 'NONE', organizationIds: [] }] }],
  ]);
  let savedGrant: any;
  let releaseDelayedGrants: (() => void) | undefined;
  let failSiteGrants = false;
  let concurrentRoleUpdate = false;
  const ok = (data: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, data }) });
  await page.addInitScript(() => {
    sessionStorage.setItem('ism.admin.accessToken', 'role-token');
    sessionStorage.setItem('ism.admin.actorId', '1');
  });
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    const method = route.request().method();
    if (path === '/api/organizations/tree') return route.fulfill(ok([]));
    if (path === '/api/organizations/current') return route.fulfill(ok({ id: '100', code: 'HQ', name: '总部', type: 'HEADQUARTERS' }));
    if (path === '/api/navigation/menus') return route.fulfill(ok([{ id: '1', code: 'SYSTEM', name: '系统管理', route: '/system', component: 'Layout',
      children: [{ id: '2', code: 'ROLE_MANAGEMENT', name: '角色权限', route: '/system/roles', component: 'RolePage', children: [] }] }]));
    if (path === '/api/configuration/branding') return route.fulfill(ok({ systemName: '工业供应商管理系统', logoUrl: '', faviconUrl: '', footerText: '' }));
    if (path === '/api/access/role-grant-catalog') return route.fulfill(ok({ permissionCodes: ['iam:role:view', 'iam:role:manage', 'resource:person:id:view'],
      menuCodes: ['ROLE_MANAGEMENT'], resourceCodes: ['supplier:master'], canManage: true,
      permissions: [{ code: 'iam:role:view', name: '查看角色', type: 'ACTION' }, { code: 'iam:role:manage', name: '管理角色', type: 'ACTION' }, { code: 'resource:person:id:view', name: '查看人员证件号', type: 'FIELD' }],
      menus: [{ code: 'ROLE_MANAGEMENT', name: '角色权限', parentCode: 'SYSTEM_MANAGEMENT', routePath: '/system/roles' }],
      organizations: [{ id: '100', code: 'HQ', name: '总部', type: 'HEADQUARTERS' }], }));
    if (path === '/api/access/roles' && method === 'GET') return route.fulfill(ok(roles));
    if (path === '/api/access/roles' && method === 'POST') {
      expect(route.request().headers()['idempotency-key']).toBeTruthy();
      const body = route.request().postDataJSON();
      const role = { id: '43', code: body.code, name: body.name, builtIn: false, status: 'ACTIVE', version: 0 };
      roles.push(role);
      grants.set(role.id, { permissionCodes: [], menuCodes: [], dataScopes: [] });
      return route.fulfill(ok(role));
    }
    if (path === '/api/access/roles/43' && method === 'PUT') {
      const role = roles.find(row => row.id === '43')!;
      const body = route.request().postDataJSON();
      if (concurrentRoleUpdate) {
        concurrentRoleUpdate = false;
        role.name = '其他管理员更新的名称';
        role.version++;
        return route.fulfill({ status: 409, json: { error: { message: '版本冲突' } } });
      }
      expect(body.version).toBe(role.version);
      role.name = body.name;
      role.version++;
      return route.fulfill(ok(role));
    }
    const detail = path.match(/^\/api\/access\/roles\/(\d+)\/grants$/);
    if (detail && method === 'GET') {
      if (detail[1] === '42' && roles.length > 1) {
        await new Promise<void>(resolve => { releaseDelayedGrants = resolve; });
      }
      if (detail[1] === '43' && failSiteGrants) {
        failSiteGrants = false;
        return route.fulfill({ status: 503, json: { error: { message: '服务暂不可用' } } });
      }
      return route.fulfill(ok({ role: roles.find(role => role.id === detail[1]), ...grants.get(detail[1]) }));
    }
    if (detail && method === 'PUT') {
      expect(route.request().headers()['idempotency-key']).toBeTruthy();
      savedGrant = route.request().postDataJSON();
      const role = roles.find(role => role.id === detail[1])!;
      expect(savedGrant.version).toBe(role.version);
      role.version++;
      grants.set(role.id, savedGrant);
      return route.fulfill(ok(role));
    }
    return route.fulfill({ status: 404, body: '{}' });
  });
  await page.goto('/system/roles');
  await expect(page.getByRole('heading', { name: '角色权限' })).toBeVisible();
  await expect(page.getByText('质量审核').first()).toBeVisible();
  await expect(page.getByText('当前角色缺少 iam:menu:view')).toBeVisible();
  await expect(page.locator('.role-detail .el-loading-mask')).toHaveCount(0);
  await page.locator('.role-detail .el-form-item').filter({ hasText: '操作权限' }).locator('.el-select').click();
  await expect(page.getByRole('option', { name: '查看角色（iam:role:view）' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '新建角色' }).click();
  await page.getByRole('dialog', { name: '新建租户角色' }).getByPlaceholder('例如 QUALITY_REVIEWER').fill('SITE_AUDITOR');
  await page.getByRole('dialog', { name: '新建租户角色' }).getByRole('textbox', { name: '角色名称', exact: true }).fill('场站审核');
  await page.getByRole('dialog', { name: '新建租户角色' }).getByRole('button', { name: '创建' }).click();
  await expect(page.getByText('场站审核').first()).toBeVisible();
  await page.getByRole('combobox', { name: '操作权限', exact: true }).press('ArrowDown');
  await expect(page.getByRole('option', { name: /查看人员证件号/ })).toHaveCount(0);
  await page.getByRole('option', { name: /查看角色/ }).click();
  await page.keyboard.press('Escape');
  await page.getByRole('combobox', { name: '字段权限', exact: true }).press('ArrowDown');
  await page.getByRole('option', { name: /查看人员证件号/ }).click();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '新增资源' }).click();
  const scopeRow = page.locator('.scope-row').first();
  await expect(scopeRow.getByRole('combobox', { name: '授权组织' })).toHaveCount(0);
  await scopeRow.getByRole('combobox', { name: '业务资源' }).press('ArrowDown');
  await page.getByRole('option', { name: 'supplier:master' }).click();
  await scopeRow.getByRole('combobox', { name: '范围类型' }).press('ArrowDown');
  await page.getByRole('option', { name: '指定组织', exact: true }).click();
  await scopeRow.getByRole('combobox', { name: '授权组织' }).press('ArrowDown');
  await page.getByRole('option', { name: '总部（HQ）' }).click();
  const nameField = page.getByRole('textbox', { name: '角色名称', exact: true });
  await nameField.fill('场站审核（更新）');
  await page.getByRole('button', { name: '保存名称' }).click();
  await expect(page.getByRole('button', { name: '场站审核（更新）', exact: true })).toBeVisible();
  await expect(page.getByText('总部（HQ）', { exact: true }).first()).toBeVisible();
  await nameField.fill('未保存的第二次改名');
  await page.getByRole('button', { name: '保存授权' }).click();
  await page.getByRole('button', { name: '确定' }).click();
  await expect.poll(() => savedGrant?.dataScopes?.length).toBe(1);
  expect(savedGrant).toMatchObject({ version: 1, permissionCodes: ['iam:role:view', 'resource:person:id:view'], menuCodes: [],
    dataScopes: [{ resourceCode: 'supplier:master', scopeType: 'ORGANIZATION_SET', organizationIds: ['100'] }] });
  await expect(page.getByText('场站审核').first()).toBeVisible();
  await expect(nameField).toHaveValue('未保存的第二次改名');
  const nameInput = page.getByRole('textbox', { name: '角色名称', exact: true });
  await nameInput.fill('待保存的场站审核');
  await expect(page.getByText('当前角色有未保存的修改')).toBeVisible();
  await page.getByRole('button', { name: '质量审核' }).click();
  await page.getByRole('button', { name: '继续编辑' }).click();
  await expect(page.getByRole('button', { name: '放弃修改' })).toBeHidden();
  await expect(nameInput).toHaveValue('待保存的场站审核');
  await page.getByRole('button', { name: '质量审核' }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: '放弃修改' }).click();
  await expect.poll(() => !!releaseDelayedGrants).toBe(true);
  failSiteGrants = true;
  await page.getByRole('button', { name: '场站审核（更新）', exact: true }).click();
  await expect(page.getByText('角色授权读取失败')).toBeVisible();
  await expect(page.getByRole('button', { name: '保存授权' })).toHaveCount(0);
  await page.getByRole('button', { name: '重试读取授权' }).click();
  await expect(page.getByRole('textbox', { name: '角色名称', exact: true })).toHaveValue('场站审核（更新）');
  const staleResponse = page.waitForResponse('**/api/access/roles/42/grants');
  releaseDelayedGrants!();
  await (await staleResponse).finished();
  await expect(page.getByRole('textbox', { name: '角色名称', exact: true })).toHaveValue('场站审核（更新）');
  const keyword = page.getByRole('textbox', { name: '角色名称或编码' });
  await keyword.fill(' quality_reviewer ');
  await expect(page.getByRole('button', { name: '场站审核（更新）', exact: true })).toBeVisible();
  await keyword.press('Enter');
  await expect(page.getByText('匹配 1 个角色')).toBeVisible();
  await expect(page.getByRole('button', { name: '场站审核（更新）', exact: true })).toHaveCount(0);
  await page.getByRole('combobox', { name: '角色类型' }).press('ArrowDown');
  await page.getByRole('option', { name: '内置', exact: true }).click();
  await page.getByRole('button', { name: '查询', exact: true }).click();
  await expect(page.getByText('没有匹配的角色，请调整条件或重置筛选')).toBeVisible();
  await expect(page.getByRole('textbox', { name: '角色名称', exact: true })).toHaveValue('场站审核（更新）');
  await page.getByRole('button', { name: '重置', exact: true }).click();
  await expect(page.getByText('匹配 2 个角色')).toBeVisible();
  concurrentRoleUpdate = true;
  await nameField.fill('我的名称草稿');
  await page.getByRole('button', { name: '保存名称' }).click();
  await expect(page.getByText('角色版本已变化')).toBeVisible();
  await expect(nameField).toHaveValue('我的名称草稿');
  await expect(page.getByRole('button', { name: '保存名称' })).toBeDisabled();
  await expect(page.getByRole('button', { name: '保存授权' })).toBeDisabled();
  await page.getByRole('button', { name: '读取最新版本' }).click();
  await page.getByRole('button', { name: '放弃修改' }).click();
  await expect(nameField).toHaveValue('其他管理员更新的名称');
  await expect(page.getByText('角色版本已变化')).toBeHidden();
  await nameField.fill('复核后更新');
  await page.getByRole('button', { name: '保存名称' }).click();
  await expect(page.getByRole('button', { name: '复核后更新' })).toBeVisible();
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(page.getByRole('button', { name: '查询', exact: true })).toBeInViewport();
  await expect(page.getByRole('button', { name: '重置', exact: true })).toBeInViewport();
});

test('view-only role account cannot open mutation controls', async ({ page }) => {
  const ok = (data: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, data }) });
  await page.addInitScript(() => sessionStorage.setItem('ism.admin.accessToken', 'viewer-token'));
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/access/roles') return route.fulfill(ok([
      { id: '42', code: 'AUDITOR', name: '只读审核', builtIn: false, status: 'ACTIVE', version: 1 },
    ]));
    if (path === '/api/access/role-grant-catalog') return route.fulfill(ok({
      permissionCodes: ['iam:role:view'], menuCodes: ['ROLE_MANAGEMENT'], resourceCodes: ['supplier:master'], canManage: false,
      permissions: [{ code: 'iam:role:view', name: '查看角色', type: 'ACTION' }],
      menus: [{ code: 'ROLE_MANAGEMENT', name: '角色权限', parentCode: 'SYSTEM_MANAGEMENT', routePath: '/system/roles' }],
      organizations: [{ id: '100', code: 'HQ', name: '总部', type: 'HEADQUARTERS' }],
    }));
    if (path === '/api/access/roles/42/grants') return route.fulfill(ok({
      role: { id: '42', code: 'AUDITOR', name: '只读审核', builtIn: false, status: 'ACTIVE', version: 1 },
      permissionCodes: ['iam:role:view'], menuCodes: ['ROLE_MANAGEMENT'],
      dataScopes: [{ resourceCode: 'supplier:master', scopeType: 'NONE', organizationIds: [] }],
    }));
    if (path === '/api/organizations/current') return route.fulfill(ok({ id: '100', code: 'HQ', name: '总部', type: 'HEADQUARTERS' }));
    if (path === '/api/configuration/branding') return route.fulfill(ok({ systemName: '工业供应商管理系统', logoUrl: '', faviconUrl: '', footerText: '' }));
    return route.fulfill(ok([]));
  });
  await page.goto('/system/roles');
  await expect(page.getByText('当前账号仅可查看角色授权')).toBeVisible();
  await expect(page.getByRole('button', { name: '新建角色' })).toBeDisabled();
  await page.getByRole('button', { name: '只读审核' }).click();
  await expect(page.getByText('当前角色缺少 iam:menu:view')).toBeVisible();
  await expect(page.getByRole('button', { name: '保存名称' })).toBeDisabled();
  await expect(page.getByRole('button', { name: '新增资源' })).toBeDisabled();
  await expect(page.getByRole('button', { name: '保存授权' })).toBeDisabled();
});
