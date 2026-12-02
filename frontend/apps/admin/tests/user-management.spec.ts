import { expect, test } from '@playwright/test';

const response = (data: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, data }) });

test('tenant user page creates and disables a member with versioned request', async ({ page }) => {
  let members = [
    { id: '1', username: 'admin', displayName: '管理员', status: 'ACTIVE', passwordChangeRequired: false, manualLocked: false, manualLockReason: null, automaticLockedUntil: null, version: 0, roleIds: ['10'] },
    { id: '2', username: 'member', displayName: '成员', status: 'ACTIVE', passwordChangeRequired: false, manualLocked: false, manualLockReason: null, automaticLockedUntil: null, version: 0, roleIds: ['11'] },
  ];
  let createdBody: Record<string, unknown> | undefined;
  await page.route('**/api/auth/login', route => route.fulfill(response({ accessToken: 'user-token', refreshToken: 'refresh', expiresIn: 900,
    user: { id: '1', tenantId: '10', username: 'admin', displayName: '管理员', passwordChangeRequired: false, passwordChangeRecommended: false } })));
  await page.route('**/api/organizations/tree', route => route.fulfill(response([{ id: '100', code: 'HQ', name: '总部', type: 'HEADQUARTERS', status: 'ACTIVE', children: [] }])));
  await page.route('**/api/organizations/current', route => route.fulfill(response({ id: '100', code: 'HQ', name: '总部', type: 'HEADQUARTERS' })));
  await page.route('**/api/navigation/menus', route => route.fulfill(response([])));
  await page.route('**/api/configuration/branding', route => route.fulfill(response({ systemName: '', logoUrl: '', faviconUrl: '', footerText: '' })));
  await page.route('**/api/access/roles', route => route.fulfill(response([
    { id: '10', code: 'TENANT_ADMIN', name: '租户管理员', builtIn: true, status: 'ACTIVE', version: 0 },
    { id: '11', code: 'MEMBER', name: '普通成员', builtIn: false, status: 'ACTIVE', version: 0 },
  ])));
  await page.route('**/api/access/users', async route => {
    if (route.request().method() === 'POST') {
      const body = route.request().postDataJSON();
      createdBody = body;
      expect(route.request().headers()['idempotency-key']).toBeTruthy();
      members.push({ id: '3', username: 'newmember', displayName: '新成员', status: 'ACTIVE', passwordChangeRequired: true, manualLocked: false, manualLockReason: null, automaticLockedUntil: null, version: 0, roleIds: ['11'] });
      await route.fulfill(response(members[2]));
    } else await route.fulfill(response(members));
  });
  await page.route('**/api/access/users/2/status', async route => {
    expect(route.request().postDataJSON()).toEqual({ status: 'DISABLED', version: 0 });
    expect(route.request().headers()['idempotency-key']).toBeTruthy();
    members = members.map(member => member.id === '2' ? { ...member, status: 'DISABLED', version: 1 } : member);
    await route.fulfill(response(members[1]));
  });
  await page.route('**/api/access/users/2/roles', async route => {
    expect(route.request().postDataJSON()).toEqual({ roleIds: ['11', '10'], version: 1 });
    expect(route.request().headers()['idempotency-key']).toBeTruthy();
    members = members.map(member => member.id === '2' ? { ...member, roleIds: ['11', '10'], version: 2 } : member);
    await route.fulfill(response(members[1]));
  });
  await page.route('**/api/access/users/2/role-impact?**', async route => {
    const url = new URL(route.request().url());
    expect(url.searchParams.get('version')).toBe('1');
    await route.fulfill(response({ userId: '2', username: 'member', version: 1,
      currentRoleIds: ['11'], proposedRoleIds: ['11', '10'],
      addedPermissions: ['iam:user:manage'], removedPermissions: [],
      addedMenus: ['USER_MANAGEMENT'], removedMenus: [],
      currentScopeGrants: [{ roleId: '11', resourceCode: 'supplier:master', scopeType: 'OWNED', organizationIds: [] }],
      proposedScopeGrants: [{ roleId: '10', resourceCode: 'supplier:master', scopeType: 'TENANT_ALL', organizationIds: [] }],
      canApply: true, blockers: [] }));
  });
  await page.route('**/api/access/users/2/password-reset', async route => {
    expect(route.request().postDataJSON()).toEqual({ temporaryPassword: 'Temporary#Pass123', version: 2 });
    expect(route.request().headers()['idempotency-key']).toBeTruthy();
    members = members.map(member => member.id === '2' ? { ...member, passwordChangeRequired: true, version: 3 } : member);
    await route.fulfill(response(members[1]));
  });
  let lockRequests = 0;
  let batchRequests = 0;
  await page.route('**/api/access/users/batch-status', async route => {
    expect(route.request().headers()['idempotency-key']).toBeTruthy();
    const body = route.request().postDataJSON();
    if (batchRequests++ === 0) {
      expect(body).toEqual({ status: 'ACTIVE', targets: [{ id: '2', version: 5 }] });
      members = members.map(member => member.id === '2' ? { ...member, status: 'ACTIVE', version: 6 } : member);
      await route.fulfill(response([members.find(member => member.id === '2')]));
    } else {
      expect(body).toEqual({ status: 'DISABLED', targets: [{ id: '2', version: 6 }, { id: '3', version: 0 }] });
      members = members.map(member => member.id === '2' || member.id === '3' ? { ...member, status: 'DISABLED', version: member.version + 1 } : member);
      await route.fulfill(response(members.filter(member => member.id === '2' || member.id === '3')));
    }
  });
  await page.route('**/api/access/users/2/login-lock', async route => {
    const body = route.request().postDataJSON();
    expect(route.request().headers()['idempotency-key']).toBeTruthy();
    if (lockRequests++ === 0) {
      expect(body).toEqual({ locked: true, reason: '安全调查', version: 3 });
      members = members.map(member => member.id === '2' ? { ...member, manualLocked: true, manualLockReason: '安全调查', version: 4 } : member);
    } else {
      expect(body).toEqual({ locked: false, reason: '调查结束', version: 4 });
      members = members.map(member => member.id === '2' ? { ...member, manualLocked: false, manualLockReason: null, version: 5 } : member);
    }
    await route.fulfill(response(members[1]));
  });
  await page.goto('/');
  await page.getByRole('button', { name: '登录系统' }).click();
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('ism.admin.accessToken'))).toBe('user-token');
  await page.goto('/system/users');
  await page.getByRole('button', { name: '查看账号 member 的详情', exact: true }).click();
  const accountDetail = page.getByRole('dialog', { name: '账号详情' });
  await expect(accountDetail).toContainText('普通成员');
  await expect(accountDetail).toContainText('未锁定');
  await expect(accountDetail).toContainText('已完成');
  await accountDetail.screenshot({ path: '../../../output/user-management/detail.png' });
  await accountDetail.getByRole('button', { name: '关闭详情' }).click();

  const member = page.getByRole('row').filter({ hasText: 'member' }).first();
  await member.locator('.el-checkbox').click();
  await expect(page.getByText('已选择 1 个账号', { exact: false })).toBeVisible();
  await page.getByRole('textbox', { name: '筛选用户名或姓名' }).fill('ADMIN');
  await expect(member).toHaveCount(0);
  await expect(page.getByText('已选择 0 个账号', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: '批量停用', exact: true })).toBeDisabled();
  await page.getByRole('combobox', { name: '筛选角色' }).press('ArrowDown');
  await page.getByRole('option', { name: '普通成员', exact: true }).click();
  await expect(page.getByText('没有符合条件的账号')).toBeVisible();
  await page.getByRole('textbox', { name: '筛选用户名或姓名' }).fill('成员');
  await expect(member).toBeVisible();
  await page.screenshot({ path: '../../../output/user-management/filters.png' });
  await page.getByRole('button', { name: '重置筛选' }).click();
  await expect(page.getByRole('row').filter({ hasText: 'admin' })).toBeVisible();

  await expect(page.getByText('用户管理', { exact: true }).first()).toBeVisible();
  const adminRow = page.getByRole('row').filter({ hasText: 'admin' });
  await expect(adminRow.getByRole('button', { name: '停用' })).toBeDisabled();
  await page.getByRole('row').filter({ hasText: 'member' }).getByRole('button', { name: '停用' }).click();
  await page.getByRole('button', { name: '确定' }).click();
  await expect(page.getByRole('row').filter({ hasText: 'member' }).getByRole('button', { name: '恢复' })).toBeVisible();
  await page.getByRole('row').filter({ hasText: 'member' }).getByRole('button', { name: '编辑角色' }).click();
  await page.getByRole('dialog').locator('.el-select').click();
  await page.getByRole('option', { name: '租户管理员' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog').getByRole('button', { name: '确认保存角色' })).toBeDisabled();
  await page.getByRole('dialog').getByRole('button', { name: '预览影响' }).click();
  await expect(page.getByRole('dialog')).toContainText('iam:user:manage');
  await expect(page.getByRole('dialog')).toContainText('TENANT_ALL');
  await page.getByRole('dialog').getByRole('button', { name: '确认保存角色' }).click();
  await expect(page.getByRole('row').filter({ hasText: 'member' })).toContainText('租户管理员');
  await expect(adminRow.getByRole('button', { name: '重置密码' })).toBeDisabled();
  await page.getByRole('row').filter({ hasText: 'member' }).getByRole('button', { name: '重置密码' }).click();
  await page.getByRole('dialog').getByRole('textbox', { name: '临时密码' }).fill('Temporary#Pass123');
  await page.getByRole('dialog').getByRole('button', { name: '确认重置' }).click();
  await expect(page.getByRole('row').filter({ hasText: 'member' })).toContainText('待完成');
  await expect(adminRow.getByRole('button', { name: '锁定登录' })).toBeDisabled();
  await page.getByRole('row').filter({ hasText: 'member' }).getByRole('button', { name: '锁定登录' }).click();
  await page.getByRole('dialog').getByRole('textbox', { name: '操作原因' }).fill('安全调查');
  await page.getByRole('dialog').getByRole('button', { name: '确认锁定' }).click();
  await expect(page.getByRole('row').filter({ hasText: 'member' })).toContainText('手工锁定');
  await page.getByRole('row').filter({ hasText: 'member' }).getByRole('button', { name: '解锁登录' }).click();
  await page.getByRole('dialog').getByRole('textbox', { name: '操作原因' }).fill('调查结束');
  await page.getByRole('dialog').getByRole('button', { name: '确认解锁' }).click();
  await expect(page.getByRole('row').filter({ hasText: 'member' })).toContainText('停用');
  await expect(page.getByRole('row').filter({ hasText: 'member' })).toContainText('未锁定');
  await page.getByRole('button', { name: '新建用户' }).click();
  await page.getByRole('textbox', { name: '用户名', exact: true }).fill('newmember');
  await page.getByRole('textbox', { name: '姓名', exact: true }).fill('新成员');
  await page.getByRole('textbox', { name: '初始密码' }).fill('Initial#Pass123');
  await page.getByRole('combobox', { name: '主组织' }).click();
  await page.getByText('总部', { exact: true }).last().click();
  await page.getByRole('dialog').locator('.el-form-item').filter({ hasText: '角色' }).locator('.el-select').click();
  await page.getByText('普通成员', { exact: true }).last().click();
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').getByRole('button', { name: '创建' }).click();
  await expect.poll(() => createdBody).toMatchObject({ username: 'newmember', primaryOrganizationId: '100', roleIds: ['11'] });
  await expect(page.getByRole('row').filter({ hasText: 'newmember' })).toBeVisible();
  await page.getByRole('row').filter({ hasText: 'member' }).first().locator('.el-checkbox').click();
  await page.getByRole('button', { name: '批量恢复' }).click();
  await page.getByRole('button', { name: '确定' }).click();
  await expect(page.getByRole('row').filter({ hasText: 'member' }).first()).toContainText('启用');
  await page.getByRole('row').filter({ hasText: 'member' }).first().locator('.el-checkbox').click();
  await page.getByRole('row').filter({ hasText: 'newmember' }).locator('.el-checkbox').click();
  await page.getByRole('button', { name: '批量停用' }).click();
  await page.getByRole('button', { name: '确定' }).click();
  await expect.poll(() => batchRequests).toBe(2);
  await expect(page.getByRole('row').filter({ hasText: 'newmember' })).toContainText('停用');
});
