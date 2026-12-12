async page => {
  const fixture = __FIXTURE__;
  const check = (condition, message) => { if (!condition) throw new Error(message); };
  await page.getByRole('textbox', { name: '租户编码', exact: true }).fill(fixture.code);
  await page.getByRole('textbox', { name: '用户名', exact: true }).fill('batch-admin');
  await page.getByLabel('密码', { exact: true }).fill('Batch#Pass123');
  const login = page.waitForResponse(r => r.url().endsWith('/api/auth/login') && r.status() === 200);
  await page.getByRole('button', { name: '登录系统', exact: true }).click();
  const token = (await (await login).json()).data.accessToken;
  await page.goto(new URL('/system/users', page.url()).href);
  const choose = async () => { for (const name of ['batch-one', 'batch-two', 'batch-same']) await page.getByRole('row').filter({ has: page.getByText(name, { exact: true }) }).locator('.el-checkbox').click(); };
  const inspect = async () => {
    await page.getByRole('button', { name: '批量调整角色', exact: true }).click();
    await page.getByRole('dialog', { name: '批量调整账号角色', exact: true }).locator('.el-select__wrapper').click();
    await page.getByRole('option', { name: '目标角色', exact: true }).click();
    await page.keyboard.press('Escape');
    const preview = page.waitForResponse(r => r.url().endsWith('/access/users/batch-role-impact') && r.status() === 200);
    await page.getByRole('button', { name: '预览整批影响', exact: true }).click(); await preview;
    await page.getByText('将变更 2 个账号，1 个保持不变。', { exact: true }).waitFor();
  };
  const confirm = async () => { await page.getByRole('button', { name: '确认整批调整', exact: true }).click(); await page.getByRole('dialog', { name: '确认批量调整角色', exact: true }).getByRole('button', { name: '确定', exact: true }).click(); };
  await choose(); await inspect();
  // A second real request advances one account after the user's preview, without changing its role.
  const changed = await page.request.put(new URL(`/api/access/users/${fixture.second}/roles`, page.url()).href, { headers: { Authorization: `Bearer ${token}`, 'Idempotency-Key': 'browser-external-change' }, data: { roleIds: [fixture.baseRole], version: 0 } });
  check(changed.status() === 200, 'external role update failed');
  const conflict = page.waitForResponse(r => r.url().endsWith('/access/users/batch-roles') && r.status() === 409);
  await confirm(); await conflict;
  await page.getByRole('alert').filter({ hasText: '请关闭后刷新列表核对并重新选择' }).waitFor();
  await page.getByRole('dialog', { name: '批量调整账号角色', exact: true }).getByRole('button', { name: '关闭', exact: true }).click();
  await page.getByRole('button', { name: '刷新', exact: true }).click();
  await page.getByText('已选择 0 个账号（单次最多 100 个）', { exact: true }).waitFor();
  await choose(); await inspect();
  let originalKey = '';
  await page.route('**/api/access/users/batch-roles', async route => {
    originalKey = route.request().headers()['idempotency-key'];
    const response = await route.fetch(); check(response.status() === 200, 'batch must commit before response loss');
    await route.abort('failed');
  }, { times: 1 });
  await confirm();
  await page.getByText('结果不确定，原请求已保留；重试将使用同一幂等键。', { exact: true }).waitFor();
  const retry = page.waitForRequest(r => r.url().endsWith('/access/users/batch-roles') && r.method() === 'PUT');
  const acknowledged = page.waitForResponse(r => r.url().endsWith('/access/users/batch-roles') && r.status() === 200);
  await page.getByRole('button', { name: '重试同一角色请求', exact: true }).click();
  check((await retry).headers()['idempotency-key'] === originalKey, 'retry must keep the original key'); await acknowledged;
  await page.getByRole('dialog', { name: '批量调整账号角色', exact: true }).waitFor({ state: 'hidden' });
  await page.getByRole('row').filter({ has: page.getByText('batch-one', { exact: true }) }).getByText('目标角色', { exact: true }).waitFor();
  await page.screenshot({ path: 'output/playwright/iam-batch-roles/desktop.png', fullPage: true });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByRole('row').filter({ has: page.getByText('batch-same', { exact: true }) }).locator('.el-checkbox').click();
  await page.getByRole('button', { name: '批量调整角色', exact: true }).click();
  await page.getByRole('dialog', { name: '批量调整账号角色', exact: true }).locator('.el-select__wrapper').click();
  await page.getByRole('option', { name: '目标角色', exact: true }).click(); await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '预览整批影响', exact: true }).click();
  await page.getByText('将变更 0 个账号，1 个保持不变。', { exact: true }).waitFor();
  check(await page.getByRole('button', { name: '确认整批调整', exact: true }).isDisabled(), 'unchanged batch must not save');
  check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'mobile page must not overflow');
  await page.screenshot({ path: 'output/playwright/iam-batch-roles/mobile.png', fullPage: true });
  await page.keyboard.press('Escape');
  await page.getByRole('dialog', { name: '批量调整账号角色', exact: true }).waitFor({ state: 'hidden' });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(new URL('/system/roles', page.url()).href);
  await page.getByRole('button', { name: '新建角色', exact: true }).click();
  const roleDialog = page.getByRole('dialog', { name: '新建租户角色' });
  await roleDialog.getByPlaceholder('例如 QUALITY_REVIEWER').fill('FIELD_REVIEWER');
  await roleDialog.getByRole('textbox', { name: '角色名称', exact: true }).fill('字段审核员');
  await roleDialog.getByRole('button', { name: '创建', exact: true }).click();
  await roleDialog.waitFor({ state: 'hidden' });
  await page.getByRole('combobox', { name: '操作权限', exact: true }).press('ArrowDown');
  await page.getByRole('option', { name: /查看角色（iam:role:view）/ }).click();
  await page.keyboard.press('Escape');
  await page.getByRole('combobox', { name: '字段权限', exact: true }).press('ArrowDown');
  await page.getByRole('option', { name: /查看人员证件号/ }).click();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '新增资源', exact: true }).click();
  await page.getByRole('combobox', { name: '业务资源', exact: true }).press('ArrowDown');
  await page.getByRole('option', { name: 'supplier:master', exact: true }).click();
  await page.getByRole('button', { name: '保存授权', exact: true }).click();
  const grantsSaved = page.waitForResponse(r => r.url().endsWith('/grants') && r.request().method() === 'PUT' && r.ok());
  await page.getByRole('dialog', { name: '确认替换角色授权', exact: true }).getByRole('button', { name: '确定', exact: true }).click();
  await grantsSaved;

  await page.goto(new URL('/resources/persons', page.url()).href);
  await page.getByRole('button', { name: '查看人员 人员详情验收 的详情', exact: true }).click();
  const personDetail = page.getByRole('dialog', { name: '人员详情', exact: true });
  await personDetail.getByText('**************1234', { exact: true }).waitFor();
  await personDetail.getByText('巡检员', { exact: true }).waitFor();
  await personDetail.getByRole('button', { name: '编辑人员资料', exact: true }).click();
  const personEditor = page.getByRole('dialog', { name: '编辑人员资料', exact: true });
  check(!(await personEditor.getByRole('textbox', { name: /证件/ }).count()), 'Profile editing must not request identity documents');
  await personEditor.getByRole('textbox', { name: '岗位', exact: true }).fill('安全巡检员');
  await personEditor.getByRole('button', { name: '保存人员资料', exact: true }).click();
  await personEditor.waitFor({ state: 'hidden' });
  await personDetail.getByText('安全巡检员', { exact: true }).waitFor();
  const stalePerson = await page.request.patch(new URL('/api/resources/persons/90002', page.url()).href, {
    headers: { Authorization: `Bearer ${token}` },
    data: { name: '不应写入的名称', version: 0 },
  });
  check(stalePerson.status() === 409, 'Stale personnel update must be rejected');
  const missing = await page.request.get(new URL('/api/resources/persons/90003', page.url()).href, {
    headers: { Authorization: `Bearer ${token}` },
  });
  check(missing.status() === 404, 'Missing personnel must return 404');
  const limitedLogin = await page.request.post(new URL('/api/auth/login', page.url()).href, {
    data: { tenantCode: fixture.code, username: 'batch-one', password: 'Batch#Pass123', deviceId: 'person-detail-browser' },
  });
  const limitedToken = (await limitedLogin.json()).data?.accessToken;
  check(!!limitedToken, 'Limited user login failed');
  const denied = await page.request.get(new URL('/api/resources/persons/90002', page.url()).href, {
    headers: { Authorization: `Bearer ${limitedToken}` },
  });
  check(denied.status() === 403, 'Personnel details must enforce the read action');

  await page.goto(new URL('/resources/assets', page.url()).href);
  const assetRow = page.getByRole('row').filter({ hasText: 'ASSET-DETAIL' });
  await assetRow.getByRole('button', { name: '查看资产 交接验收设备 的详情', exact: true }).click();
  const assetDetail = page.getByRole('dialog', { name: '车辆设备详情', exact: true });
  await assetDetail.getByText('未交接', { exact: true }).waitFor();
  await assetDetail.getByText('2027-01-31', { exact: true }).waitFor();
  await assetDetail.getByRole('button', { name: '编辑车辆设备', exact: true }).click();
  const assetEditor = page.getByRole('dialog', { name: '编辑车辆设备', exact: true });
  const model = assetEditor.getByRole('textbox', { name: '型号', exact: true });
  await model.fill('本地未提交的型号');
  const assetUrl = new URL('/api/resources/assets/90004', page.url()).href;
  const current = await page.request.get(assetUrl, { headers: { Authorization: `Bearer ${token}` } });
  const original = (await current.json()).data;
  const invalidProject = await page.request.put(assetUrl, {
    headers: { Authorization: `Bearer ${token}` },
    data: { code: original.code, name: original.name, supplierId: original.supplierId,
      type: original.type, projectId: '90999', version: original.version },
  });
  check(invalidProject.status() === 400, 'Asset binding must reject a project outside the candidate set');
  const concurrent = await page.request.put(assetUrl, {
    headers: { Authorization: `Bearer ${token}` },
    data: {
      code: original.code, name: original.name, supplierId: original.supplierId, type: original.type,
      inspectionExpiryDate: original.inspectionExpiryDate, model: '另一操作已保存的型号', version: original.version,
    },
  });
  check(concurrent.ok(), 'Concurrent asset update failed');
  const assetConflict = page.waitForResponse(r => r.url() === assetUrl && r.request().method() === 'PUT' && r.status() === 409);
  await assetEditor.getByRole('button', { name: '保存资料', exact: true }).click();
  await assetConflict;
  const readLatest = assetEditor.getByRole('button', { name: '读取最新资料', exact: true });
  await readLatest.click();
  await page.getByRole('button', { name: '保留当前输入', exact: true }).click();
  check(await model.inputValue() === '本地未提交的型号', 'Cancel must preserve the local draft');
  await readLatest.click();
  const fresh = page.waitForResponse(r => r.url() === assetUrl && r.request().method() === 'GET' && r.ok());
  await page.getByRole('button', { name: '读取并替换', exact: true }).click();
  await fresh;
  await page.waitForFunction(() => [...document.querySelectorAll('.el-dialog input')]
    .some(input => input.value === '另一操作已保存的型号'));
  await model.fill('验收型号 V2');
  const projectChoice = assetEditor.getByRole('combobox', { name: '所属项目', exact: true });
  await projectChoice.fill('ASSET-PROJECT');
  await page.getByRole('option', { name: '设备归属验收项目（ASSET-PROJECT）', exact: true }).click();
  await assetEditor.getByRole('button', { name: '保存资料', exact: true }).click();
  await page.getByText('车辆设备资料已更新', { exact: true }).waitFor();
  await assetEditor.waitFor({ state: 'hidden' });
  await page.keyboard.press('Escape');
  await assetDetail.waitFor({ state: 'hidden' });
  await assetRow.getByRole('button', { name: '交接离场', exact: true }).click();
  const receiver = page.getByRole('dialog', { name: '交接离场', exact: true });
  await receiver.getByRole('textbox').fill('验收接收组');
  await receiver.getByRole('button', { name: '确定', exact: true }).click();
  const handover = page.getByRole('dialog', { name: '确认交接', exact: true });
  await handover.getByRole('textbox').fill('设备与检验资料已交接');
  await handover.getByRole('button', { name: '确定', exact: true }).click();
  await page.getByText('交接离场已记录', { exact: true }).waitFor();
  await assetRow.getByRole('button', { name: '查看资产 交接验收设备 的详情', exact: true }).click();
  await assetDetail.getByText('验收接收组', { exact: true }).waitFor();
  await assetDetail.getByText('设备与检验资料已交接', { exact: true }).waitFor();
  await assetDetail.getByText('ASSET-PROJECT', { exact: true }).waitFor();
  check(!(await assetDetail.getByRole('button', { name: '编辑车辆设备', exact: true }).count()), 'Handed-over assets cannot be edited');
  const deniedAsset = await page.request.get(new URL('/api/resources/assets/90004', page.url()).href, {
    headers: { Authorization: `Bearer ${limitedToken}` },
  });
  check(deniedAsset.status() === 403, 'Asset details must enforce the read action');

  await page.goto(new URL('/safety/credentials', page.url()).href);
  await page.getByRole('combobox', { name: '人员', exact: true }).fill('PERSON-DETAIL');
  await page.getByRole('option', { name: '人员详情验收（PERSON-DETAIL）', exact: true }).click();
  const credentialResponse = page.waitForResponse(response => {
    const url = new URL(response.url());
    return url.pathname === '/api/safety/credentials' && url.searchParams.get('personId') === '90002' && response.ok();
  });
  await page.getByRole('button', { name: '查询', exact: true }).click();
  await credentialResponse;
  await page.getByRole('button', { name: '核对入场资格', exact: true }).click();
  await page.getByText('人员详情验收：暂不满足入场条件', { exact: true }).waitFor();
  await page.getByRole('button', { name: '登记凭证', exact: true }).click();
  const credentialForm = page.getByRole('dialog', { name: '登记人员安全凭证', exact: true });
  await credentialForm.getByRole('textbox', { name: /凭证编号/ }).fill('TRAINING-PROOF');
  await credentialForm.getByRole('textbox', { name: /课程或证书名称/ }).fill('入场安全培训');
  const effectiveDate = credentialForm.getByPlaceholder('选择生效日期', { exact: true });
  await effectiveDate.fill('2020-01-01');
  await effectiveDate.press('Tab');
  const expiryDate = credentialForm.getByPlaceholder('选择到期日期', { exact: true });
  await expiryDate.fill('2099-12-31');
  await expiryDate.press('Tab');
  const upload = page.waitForResponse(r => /\/api\/files\/uploads\/[^/]+\/complete$/.test(new URL(r.url()).pathname) && r.ok());
  await credentialForm.locator('input[type=file]').setInputFiles({
    name: 'training-proof.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\nTraining proof fixture'),
  });
  await upload;
  await credentialForm.getByText(/training-proof.pdf.*上传完成/).waitFor();
  await credentialForm.getByRole('button', { name: '登记待审核', exact: true }).click();
  await credentialForm.waitFor({ state: 'hidden' });
  const credentialRow = page.getByRole('row').filter({ hasText: 'TRAINING-PROOF' });
  const credentialDetailResponse = page.waitForResponse(r => /\/api\/safety\/credentials\/\d+$/.test(new URL(r.url()).pathname) && r.ok());
  await credentialRow.getByRole('button', { name: '查看凭证 TRAINING-PROOF 的详情', exact: true }).click();
  const detailResponse = await credentialDetailResponse;
  const credentialDetail = page.getByRole('dialog', { name: '安全凭证详情', exact: true });
  await credentialDetail.getByText('待审核', { exact: true }).waitFor();
  const download = page.waitForEvent('download');
  await credentialDetail.getByRole('button', { name: '下载', exact: true }).click();
  const evidence = await download;
  check(evidence.suggestedFilename() === 'training-proof.pdf' && !(await evidence.failure()), 'Evidence download failed');
  const deniedCredential = await page.request.get(detailResponse.url(), {
    headers: { Authorization: `Bearer ${limitedToken}` },
  });
  check(deniedCredential.status() === 403, 'Credential details must enforce read access');
  await credentialDetail.getByRole('button', { name: '审核通过', exact: true }).click();
  await page.getByRole('dialog', { name: '凭证审核', exact: true }).getByRole('button', { name: '确定', exact: true }).click();
  await credentialRow.getByText('已审核', { exact: true }).waitFor();
  await credentialDetail.getByText('已审核', { exact: true }).waitFor();
  await page.keyboard.press('Escape');
  await credentialDetail.waitFor({ state: 'hidden' });
  await page.getByText('人员详情验收：凭证满足入场条件', { exact: true }).waitFor();
  await page.getByRole('button', { name: '重置', exact: true }).click();
  await page.getByText('人员详情验收：凭证满足入场条件', { exact: true }).waitFor({ state: 'hidden' });

  await page.goto(new URL('/resources/persons', page.url()).href);
  const personRow = page.getByRole('row').filter({ hasText: 'PERSON-DETAIL' });
  await personRow.getByRole('button', { name: '启用', exact: true }).click();
  await page.getByRole('dialog', { name: '状态确认', exact: true }).getByRole('button', { name: '确定', exact: true }).click();
  await personRow.getByText('在场', { exact: true }).waitFor();
  await page.goto(new URL('/safety/attendance', page.url()).href);
  await page.getByRole('button', { name: '人员签到', exact: true }).click();
  const checkInDialog = page.getByRole('dialog', { name: '人员签到', exact: true });
  await checkInDialog.getByRole('combobox', { name: /人员/ }).fill('PERSON-DETAIL');
  await page.getByRole('option', { name: '人员详情验收 · PERSON-DETAIL', exact: true }).click();
  await checkInDialog.getByText(/培训：有效/).waitFor();
  await checkInDialog.getByRole('textbox', { name: /现场位置/ }).fill('验收作业区');
  await checkInDialog.getByRole('button', { name: '签到', exact: true }).click();
  await checkInDialog.waitFor({ state: 'hidden' });
  const attendance = page.getByRole('row').filter({ hasText: '验收作业区' });
  await attendance.getByRole('button', { name: '查看 人员详情验收 的出入记录', exact: true }).click();
  const attendanceDetail = page.getByRole('dialog', { name: '现场出入记录', exact: true });
  await attendanceDetail.getByText('在场', { exact: true }).waitFor();
  await attendanceDetail.getByRole('button', { name: '签退', exact: true }).click();
  const checkOut = page.getByRole('dialog', { name: '签退 人员详情验收', exact: true });
  await checkOut.getByRole('textbox').fill('作业结束');
  await checkOut.getByRole('button', { name: '确定', exact: true }).click();
  await attendance.getByText('已签退', { exact: true }).waitFor();
  await attendanceDetail.getByText('作业结束', { exact: true }).waitFor();
  await page.keyboard.press('Escape');
  await attendanceDetail.waitFor({ state: 'hidden' });
  await attendance.getByRole('button', { name: '查看 人员详情验收 的出入记录', exact: true }).click();
  await attendanceDetail.getByText('作业结束', { exact: true }).waitFor();

  await page.goto(new URL('/resources/persons', page.url()).href);
  await page.getByRole('button', { name: '查看人员 人员详情验收 的详情', exact: true }).click();
  const personAttendance = page.waitForResponse(r => {
    const url = new URL(r.url());
    return url.pathname === '/api/safety/attendance' && url.searchParams.get('personId') === '90002' && r.ok();
  });
  await page.getByRole('button', { name: '查看出入记录', exact: true }).click();
  await personAttendance;
  await attendance.getByText('已签退', { exact: true }).waitFor();

  await page.getByText('仅看在场', { exact: true }).click();
  await page.getByRole('button', { name: '查询', exact: true }).click();
  await page.getByText('没有符合条件的出入记录', { exact: true }).waitFor();
  await page.getByRole('button', { name: '重置', exact: true }).click();
  await attendance.getByText('已签退', { exact: true }).waitFor();

  await page.goto(new URL('/safety/issues', page.url()).href);
  const issue = page.getByRole('row').filter({ hasText: 'ISSUE-PROOF' });
  await issue.getByRole('button', { name: '提交整改', exact: true }).click();
  const rectification = page.getByRole('dialog', { name: '提交整改', exact: true });
  await rectification.getByRole('textbox', { name: /整改说明/ }).fill('已安装防护罩');
  await rectification.getByPlaceholder(/已上传文件 ID/).fill('90999');
  await rectification.getByRole('button', { name: '提交验收', exact: true }).click();
  await rectification.getByText('整改附件不存在或不可用', { exact: true }).waitFor();
  await rectification.locator('input[type=file]').setInputFiles({
    name: 'rectification-proof.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\nRectification proof'),
  });
  await rectification.getByText(/rectification-proof.pdf.*上传完成/).waitFor();
  await rectification.getByRole('button', { name: '提交验收', exact: true }).click();
  await rectification.waitFor({ state: 'hidden' });
  await issue.getByText('待验收', { exact: true }).waitFor();
  const rectificationDownload = page.waitForEvent('download');
  await issue.getByRole('button', { name: '下载', exact: true }).click();
  check((await rectificationDownload).suggestedFilename() === 'rectification-proof.pdf', 'Rectification evidence download failed');
  await issue.getByRole('button', { name: '查看隐患 ISSUE-PROOF 的详情', exact: true }).click();
  const issueDetail = page.getByRole('dialog', { name: '隐患整改详情', exact: true });
  await issueDetail.getByText('已安装防护罩', { exact: true }).waitFor();
  await issueDetail.getByRole('button', { name: '驳回整改', exact: true }).click();
  const reject = page.getByRole('dialog', { name: '驳回整改', exact: true });
  await reject.getByRole('textbox').fill('补充防护罩固定情况');
  await reject.getByRole('button', { name: '确定', exact: true }).click();
  await issueDetail.getByText('补充防护罩固定情况', { exact: true }).waitFor();
  await issueDetail.getByRole('button', { name: '提交整改', exact: true }).click();
  await rectification.getByText('补充防护罩固定情况', { exact: true }).waitFor();
  const revisedNote = rectification.getByRole('textbox', { name: /整改说明/ });
  check(await revisedNote.inputValue() === '已安装防护罩', 'Previous rectification note should be retained');
  await revisedNote.fill('已安装防护罩并复核紧固件');
  await rectification.getByRole('button', { name: '提交验收', exact: true }).click();
  await rectification.waitFor({ state: 'hidden' });
  await issueDetail.getByText('已安装防护罩并复核紧固件', { exact: true }).waitFor();
  await issueDetail.getByRole('button', { name: '验收通过', exact: true }).click();
  const verifyIssue = page.getByRole('dialog', { name: '验收通过', exact: true });
  await verifyIssue.getByRole('textbox').fill('现场复查通过');
  await verifyIssue.getByRole('button', { name: '确定', exact: true }).click();
  await issue.getByText('已关闭', { exact: true }).waitFor();
  await issueDetail.getByText('现场复查通过', { exact: true }).waitFor();
  await issueDetail.getByRole('button', { name: '查看整改历史', exact: true }).click();
  const issueHistory = issueDetail.getByRole('list', { name: '历史版本', exact: true });
  await issueHistory.getByText('验收意见：补充防护罩固定情况', { exact: true }).waitFor();
  check(await issueHistory.getByRole('listitem').count() === 4, 'Each rectification and verification must have a snapshot');

  await page.keyboard.press('Escape');
  await issueDetail.waitFor({ state: 'hidden' });
  const secondIssuePage = page.waitForResponse(r => {
    const url = new URL(r.url());
    return url.pathname === '/api/safety/issues' && url.searchParams.get('page') === '1' && r.ok();
  });
  await page.locator('.el-pagination .btn-next').click();
  await secondIssuePage;
  await page.getByRole('cell', { name: 'PAGED-1', exact: true }).waitFor();
  await page.getByRole('textbox', { name: '关键词', exact: true }).fill('ISSUE-PROOF');
  await page.getByRole('button', { name: '查询', exact: true }).click();
  await issue.getByText('已关闭', { exact: true }).waitFor();

  await page.getByRole('button', { name: '重置', exact: true }).click();
  await page.getByRole('button', { name: '登记隐患', exact: true }).click();
  const issueForm = page.getByRole('dialog', { name: '登记安全隐患', exact: true });
  await issueForm.getByRole('textbox', { name: /隐患编号/ }).fill('ISSUE-NEW-LOCATION');
  await issueForm.getByRole('textbox', { name: /隐患标题/ }).fill('巡检通道问题');
  await issueForm.getByRole('combobox', { name: /所属项目/ }).press('ArrowDown');
  await page.getByRole('option', { name: '设备归属验收项目', exact: true }).click();
  await issueForm.getByRole('textbox', { name: '现场位置', exact: true }).fill('东侧巡检通道');
  await issueForm.getByRole('combobox', { name: /整改责任人/ }).press('ArrowDown');
  await page.getByRole('option', { name: '账号一（batch-one）', exact: true }).click();
  await issueForm.getByRole('textbox', { name: /隐患描述/ }).fill('应清理通道堆放物');
  const discoveredAt = issueForm.getByPlaceholder('选择发现时间', { exact: true });
  await discoveredAt.fill('2025-01-01 09:00:00');
  await discoveredAt.press('Tab');
  const deadline = issueForm.getByPlaceholder('选择整改期限', { exact: true });
  await deadline.fill('2099-01-01');
  await deadline.press('Tab');
  await issueForm.getByRole('button', { name: '登记', exact: true }).click();
  await issueForm.waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: '查看隐患 ISSUE-NEW-LOCATION 的详情', exact: true }).click();
  await issueDetail.getByText('东侧巡检通道', { exact: true }).waitFor();
  await issueDetail.getByText('账号一', { exact: true }).waitFor();
  const invalidAssignee = await page.request.post(new URL('/api/safety/issues', page.url()).href, {
    headers: { Authorization: `Bearer ${token}` },
    data: { issueNo: 'ISSUE-INVALID-ASSIGNEE', title: '无效责任人验收', projectId: '90005', category: 'BEHAVIOR',
      severity: 'MEDIUM', description: '验收记录', discoveredAt: '2025-01-01T09:00:00',
      deadline: '2099-01-01', responsibleUserId: '90999', version: 0 },
  });
  check(invalidAssignee.status() === 400, 'Invalid assignee must be rejected');

  await page.keyboard.press('Escape');
  await issueDetail.waitFor({ state: 'hidden' });
  await page.getByRole('textbox', { name: '关键词', exact: true }).fill('ISSUE-NEW-LOCATION');
  await page.getByText('我负责的隐患', { exact: true }).click();
  const mineQuery = page.waitForResponse(r => {
    const url = new URL(r.url());
    return url.pathname === '/api/safety/issues' && url.searchParams.get('mineOnly') === 'true' && r.ok();
  });
  await page.getByRole('button', { name: '查询', exact: true }).click();
  const mine = (await (await mineQuery).json()).data;
  check(mine.total === 0 && mine.items.length === 0, 'Own issues must exclude another responsible user');
  await page.getByText('没有符合条件的隐患', { exact: true }).waitFor();
  await page.getByRole('textbox', { name: '关键词', exact: true }).fill('ISSUE-PROOF');
  await page.getByRole('button', { name: '查询', exact: true }).click();
  await issue.getByText('已关闭', { exact: true }).waitFor();

  const ownIssuesUrl = new URL('/api/safety/issues?mineOnly=true', page.url()).href;
  const ownedIssues = await page.request.get(ownIssuesUrl, { headers: { Authorization: `Bearer ${limitedToken}` } });
  check(ownedIssues.ok(), 'Responsible user could not query the authorized work list');
  const owned = (await ownedIssues.json()).data;
  check(owned.total === 1 && owned.items[0]?.issueNo === 'ISSUE-NEW-LOCATION',
    'Owned scope must return only the issue assigned to the logged-in user');
  const ownHistory = await page.request.get(new URL(`/api/safety/issues/${owned.items[0].id}/history`, page.url()).href, {
    headers: { Authorization: `Bearer ${limitedToken}` },
  });
  check(ownHistory.ok(), 'Assigned issue history should use the same scope');
  const otherHistory = await page.request.get(new URL('/api/safety/issues/90006/history', page.url()).href, {
    headers: { Authorization: `Bearer ${limitedToken}` },
  });
  check(otherHistory.status() === 404, 'Owned permission must not expose another user’s history');

  const standardNavigation = await page.request.get(new URL('/api/navigation/menus', page.url()).href, {
    headers: { Authorization: `Bearer ${token}` },
  });
  check(standardNavigation.ok() && (await standardNavigation.json()).data.some(
    menu => menu.children.some(child => child.route === '/quality/standards'),
  ), 'Quality standards must be provisioned in tenant navigation');
  const qualityNav = page.getByRole('navigation').filter({ hasText: '质量管理' });
  const standardNavItem = qualityNav.getByText('质量标准', { exact: true });
  if (!await standardNavItem.isVisible()) await qualityNav.getByText('质量管理', { exact: true }).click();
  await standardNavItem.click();
  await page.getByRole('heading', { name: '质量标准', exact: true }).waitFor();
  await page.getByText('暂无质量标准', { exact: true }).waitFor();
  await page.getByRole('button', { name: '新建标准', exact: true }).click();
  const standardForm = page.getByRole('dialog', { name: '新建质量标准', exact: true });
  await standardForm.getByRole('textbox', { name: /标准编码/ }).fill('STANDARD-E2E');
  await standardForm.getByRole('textbox', { name: /标准名称/ }).fill('来料质量标准');
  await standardForm.getByRole('textbox', { name: /适用品类/ }).fill('金属板材');
  await standardForm.getByRole('textbox', { name: /检验要求/ }).fill('首版检查外观');
  await standardForm.getByRole('button', { name: '添加检验项', exact: true }).click();
  await standardForm.getByRole('textbox', { name: /检验项 1 名称/ }).fill('板材厚度');
  await standardForm.getByRole('combobox', { name: /检验类型/ }).press('ArrowDown');
  await page.getByRole('option', { name: '数值', exact: true }).click();
  const minInspection = standardForm.getByRole('spinbutton', { name: /数值下限/ });
  const maxInspection = standardForm.getByRole('spinbutton', { name: /数值上限/ });
  await minInspection.fill('10');
  await minInspection.press('Tab');
  await maxInspection.fill('8');
  await maxInspection.press('Tab');
  await standardForm.getByRole('button', { name: '保存草稿', exact: true }).click();
  await standardForm.getByRole('alert').filter({ hasText: '请填写有效的数值上下限' }).waitFor();
  await maxInspection.fill('12');
  await maxInspection.press('Tab');
  const samples = standardForm.getByRole('spinbutton', { name: '抽样数量', exact: true });
  await samples.fill('3');
  await samples.press('Tab');
  await standardForm.getByRole('button', { name: '保存草稿', exact: true }).click();
  await standardForm.waitFor({ state: 'hidden' });
  const standards = page.getByRole('row').filter({ hasText: 'STANDARD-E2E' });
  await standards.getByRole('button', { name: '发布', exact: true }).click();
  await page.getByRole('dialog', { name: '发布质量标准' }).getByRole('button', { name: '确定', exact: true }).click();
  await standards.getByText('已发布', { exact: true }).waitFor();
  await standards.getByRole('button', { name: '创建下一版', exact: true }).click();
  const nextStandard = standards.filter({ hasText: '草稿' });
  await nextStandard.getByRole('button', { name: '编辑', exact: true }).click();
  const editStandard = page.getByRole('dialog', { name: '编辑标准草稿', exact: true });
  await editStandard.getByRole('textbox', { name: /适用品类/ }).fill('精密板材');
  await editStandard.getByRole('textbox', { name: /检验要求/ }).fill('新版增加尺寸检查');
  const copiedMax = editStandard.getByRole('spinbutton', { name: /数值上限/ });
  check(Number(await copiedMax.inputValue()) === 12, 'Revision must copy the original inspection range');
  await copiedMax.fill('15');
  await copiedMax.press('Tab');
  await editStandard.getByRole('button', { name: '保存草稿', exact: true }).click();
  await editStandard.waitFor({ state: 'hidden' });
  const firstStandard = standards.filter({ hasText: '已发布' });
  await firstStandard.getByRole('button', { name: '详情', exact: true }).click();
  await page.getByRole('dialog', { name: '质量标准详情' }).getByText('首版检查外观', { exact: true }).waitFor();
  await page.getByRole('dialog', { name: '质量标准详情' }).getByText('10 至 12', { exact: true }).waitFor();
  await page.keyboard.press('Escape');
  const standardUrl = new URL('/api/quality/standards', page.url()).href;
  const deniedStandards = await page.request.get(standardUrl, { headers: { Authorization: `Bearer ${limitedToken}` } });
  check(deniedStandards.status() === 403, 'User without standard permission must not see tenant standards');
  const standardHeaders = { Authorization: `Bearer ${token}` };
  const loadedStandards = await page.request.get(standardUrl, { headers: standardHeaders });
  const published = (await loadedStandards.json()).data.items.find(item => item.code === 'STANDARD-E2E' && item.edition === 1);
  const locked = await page.request.put(standardUrl + '/' + published.id, {
    headers: standardHeaders, data: { version: published.version, content: { name: '覆盖', category: '金属板材', requirements: '不可覆盖' } },
  });
  check(locked.status() === 409, 'Published standard must be immutable');
  const matchDialog = page.getByRole('dialog', { name: '品类匹配预览', exact: true });
  const openMatch = async () => {
    await page.getByRole('button', { name: '匹配预览', exact: true }).click();
    await matchDialog.waitFor();
  };
  const matchCategory = async category => {
    await matchDialog.getByRole('textbox', { name: /品类名称/ }).fill(category);
    await matchDialog.getByRole('button', { name: '查询匹配', exact: true }).click();
    await matchDialog.getByRole('status').filter({ hasText: '匹配品类：' + category.trim() }).waitFor();
  };
  const noMatch = matchDialog.getByText('该品类暂无适用的已发布标准，请核对品类名称和发布状态', { exact: true });
  await openMatch();
  await matchCategory(' 金属板材 ');
  await matchDialog.getByText('首版检查外观', { exact: true }).waitFor();
  await matchCategory('精密板材');
  await noMatch.waitFor();
  await page.keyboard.press('Escape');
  await matchDialog.waitFor({ state: 'hidden' });
  await nextStandard.getByRole('button', { name: '发布', exact: true }).click();
  await page.getByRole('dialog', { name: '发布质量标准' }).getByRole('button', { name: '确定', exact: true }).click();
  await nextStandard.waitFor({ state: 'hidden' });
  await openMatch();
  await matchCategory('金属板材');
  await noMatch.waitFor();
  await matchCategory('精密板材');
  await matchDialog.getByText('新版增加尺寸检查', { exact: true }).waitFor();
  await page.keyboard.press('Escape');
  await matchDialog.waitFor({ state: 'hidden' });
  const deniedMatch = await page.request.get(standardUrl + '/matches?category=' + encodeURIComponent('精密板材'), {
    headers: { Authorization: `Bearer ${limitedToken}` },
  });
  check(deniedMatch.status() === 403, 'Standard matching must enforce view permission');

  await qualityNav.getByText('质量验收', { exact: true }).click();
  await page.getByRole('heading', { name: '质量验收', exact: true }).waitFor();
  await page.getByText('暂无质量验收记录', { exact: true }).waitFor();
  const acceptanceForm = page.getByRole('dialog', { name: '登记质量验收', exact: true });
  const openAcceptance = async no => {
    await page.getByRole('button', { name: '登记验收', exact: true }).click();
    await acceptanceForm.getByRole('textbox', { name: /验收编号/ }).fill(no);
    await acceptanceForm.getByRole('combobox', { name: /所属项目/ }).fill('设备归属验收');
    await page.getByRole('option', { name: '设备归属验收项目', exact: true }).click();
    await acceptanceForm.getByRole('textbox', { name: /批次编号/ }).fill('BATCH-QA');
    await acceptanceForm.getByRole('textbox', { name: /品类名称/ }).fill('精密板材');
    await acceptanceForm.getByRole('button', { name: '匹配已发布标准', exact: true }).click();
    await acceptanceForm.getByRole('combobox', { name: /质量标准/ }).press('ArrowDown');
    await page.getByRole('option', { name: '来料质量标准 · 第 2 版', exact: true }).click();
  };
  const acceptanceDetail = page.getByRole('dialog', { name: '质量验收详情', exact: true });
  const submitAcceptance = acceptanceForm.getByRole('button', { name: '提交验收', exact: true });
  await openAcceptance('QA-PASS');
  await submitAcceptance.click();
  await acceptanceForm.getByRole('alert').filter({ hasText: '必检项缺少结果：板材厚度' }).waitFor();
  await acceptanceForm.getByRole('textbox', { name: /板材厚度/ }).fill('13.5');
  await submitAcceptance.click();
  await acceptanceDetail.getByText('通过', { exact: true }).waitFor();
  await acceptanceDetail.getByText('13.5', { exact: true }).waitFor();
  await page.keyboard.press('Escape');
  await acceptanceDetail.waitFor({ state: 'hidden' });
  await openAcceptance('QA-FAIL');
  await acceptanceForm.getByRole('textbox', { name: /板材厚度/ }).fill('17');
  await submitAcceptance.click();
  await acceptanceForm.getByRole('alert').filter({ hasText: '请补全不符合项信息' }).waitFor();
  await acceptanceForm.getByRole('textbox', { name: /问题描述/ }).fill('板材厚度超过验收上限');
  const ncrDeadline = acceptanceForm.getByPlaceholder('选择整改期限', { exact: true });
  await ncrDeadline.fill('2099-02-02');
  await ncrDeadline.press('Tab');
  await acceptanceForm.locator('input[type=file]').setInputFiles({
    name: 'acceptance-failure.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\nAcceptance failure'),
  });
  await acceptanceForm.getByText(/acceptance-failure.pdf.*上传完成/).waitFor();
  const failedAcceptanceRequest = page.waitForRequest(request => request.method() === 'POST'
    && new URL(request.url()).pathname.endsWith('/quality/acceptances'));
  await submitAcceptance.click();
  const failedAcceptanceBody = (await failedAcceptanceRequest).postDataJSON();
  await acceptanceDetail.getByText('不通过', { exact: true }).waitFor();
  await page.reload();
  await page.getByRole('row').filter({ hasText: 'QA-FAIL' }).getByRole('button', { name: '详情', exact: true }).click();
  await acceptanceDetail.getByText('10 至 15', { exact: true }).waitFor();
  await acceptanceDetail.getByText('17', { exact: true }).waitFor();
  const acceptanceUrl = new URL('/api/quality/acceptances', page.url()).href;
  const deniedAcceptance = await page.request.get(acceptanceUrl, { headers: { Authorization: `Bearer ${limitedToken}` } });
  check(deniedAcceptance.status() === 403, 'Quality acceptance must require view permission');
  const repeated = await page.request.post(acceptanceUrl, { headers: standardHeaders, data: failedAcceptanceBody });
  check(repeated.status() === 409, 'Submitting the same acceptance number must not create another NCR');
  const linkedNcr = acceptanceDetail.getByRole('link', { name: /^QA-[0-9]+$/ });
  const linkedNcrNumber = (await linkedNcr.textContent()).trim();
  await linkedNcr.click();
  const linkedRow = page.getByRole('row').filter({ hasText: linkedNcrNumber });
  await linkedRow.getByText('待整改', { exact: true }).waitFor();
  const ledgerForApproval = await page.request.get(acceptanceUrl, { headers: standardHeaders });
  const failedAcceptance = (await ledgerForApproval.json()).data.items.find(item => item.acceptanceNo === 'QA-FAIL');
  const approvalUrl = acceptanceUrl + '/' + failedAcceptance.id + '/conditional-approval';
  const approvalBody = { deviation: '厚度超限，限定使用范围', followUpAction: '余量隔离并复检', allowedQuantity: 0.5,
    deadline: '2099-02-03' };
  const selfApproval = await page.request.post(approvalUrl, { headers: standardHeaders, data: approvalBody });
  check(selfApproval.status() === 403, 'Acceptance creator must not approve their own record');
  const deniedApproval = await page.request.post(approvalUrl, { headers: { Authorization: `Bearer ${limitedToken}` }, data: approvalBody });
  check(deniedApproval.status() === 403, 'Acceptance conditional approval requires its own permission');
  const approverPage = await page.context().newPage();
  await approverPage.goto(new URL('/quality/acceptances', page.url()).href);
  await approverPage.getByRole('textbox', { name: '租户编码', exact: true }).fill(fixture.code);
  await approverPage.getByRole('textbox', { name: '用户名', exact: true }).fill('quality-approver');
  await approverPage.getByLabel('密码', { exact: true }).fill('Batch#Pass123');
  const approverLogin = approverPage.waitForResponse(response => response.url().endsWith('/api/auth/login') && response.ok());
  await approverPage.getByRole('button', { name: '登录系统', exact: true }).click();
  const approverToken = (await (await approverLogin).json()).data.accessToken;
  await approverPage.waitForURL('**/suppliers/master');
  const approverNav = approverPage.getByRole('navigation').filter({ hasText: '质量管理' });
  const approvalMenu = approverNav.getByText('质量验收', { exact: true });
  if (!await approvalMenu.isVisible()) await approverNav.getByText('质量管理', { exact: true }).click();
  await approvalMenu.click();
  const approverDetail = approverPage.getByRole('dialog', { name: '质量验收详情', exact: true });
  await approverPage.getByRole('row').filter({ hasText: 'QA-FAIL' }).getByRole('button', { name: '详情', exact: true }).click();
  await approverDetail.getByRole('button', { name: '批准有条件通过', exact: true }).click();
  const approvalDialog = approverPage.getByRole('dialog', { name: '批准有条件通过', exact: true });
  await approvalDialog.getByRole('textbox', { name: /偏差及批准理由/ }).fill(approvalBody.deviation);
  await approvalDialog.getByRole('textbox', { name: /后续动作/ }).fill(approvalBody.followUpAction);
  const approvalDate = approvalDialog.getByPlaceholder('选择批准期限', { exact: true });
  await approvalDate.fill(approvalBody.deadline);
  await approvalDate.press('Tab');
  const amount = approvalDialog.getByRole('spinbutton', { name: /批准数量/ });
  const confirmApproval = async () => {
    await approvalDialog.getByRole('button', { name: '提交批准', exact: true }).click();
    await approverPage.getByRole('dialog', { name: '确认让步批准', exact: true }).getByRole('button', { name: '确定', exact: true }).click();
  };
  await amount.fill('2');
  await amount.press('Tab');
  await confirmApproval();
  await approvalDialog.getByRole('alert').filter({ hasText: '批准数量不能超过缺陷数量' }).waitFor();
  await amount.fill('0.5');
  await amount.press('Tab');
  await confirmApproval();
  await approvalDialog.waitFor({ state: 'hidden' });
  await approverDetail.getByText('有条件通过', { exact: true }).waitFor();
  await approverDetail.getByText('质量批准员', { exact: true }).waitFor();
  await approverDetail.getByText('余量隔离并复检', { exact: true }).waitFor();
  const duplicateApproval = await approverPage.request.post(approvalUrl, {
    headers: { Authorization: `Bearer ${approverToken}` }, data: approvalBody,
  });
  check(duplicateApproval.status() === 409, 'The recorded conditional approval must not be overwritten');
  await linkedRow.getByRole('button', { name: /的详情$/ }).click();
  await page.getByRole('dialog', { name: '质量不符合项详情', exact: true })
    .getByRole('button', { name: '处置评审', exact: true }).click();
  const dispositions = page.getByRole('dialog', { name: new RegExp(linkedNcrNumber + '.*处置评审') });
  await dispositions.getByText('暂无处置方案', { exact: true }).waitFor();
  const openConcession = async (quantity, reason) => {
    await dispositions.getByRole('button', { name: '提交处置方案', exact: true }).click();
    await dispositions.getByRole('combobox', { name: /处置类型/ }).press('ArrowDown');
    await page.getByRole('option', { name: '让步接收', exact: true }).click();
    const qty = dispositions.getByRole('spinbutton', { name: /处置数量/ });
    await qty.fill(quantity);
    await qty.press('Tab');
    await dispositions.getByRole('textbox', { name: /处置理由/ }).fill(reason);
    const until = dispositions.getByPlaceholder('选择有效期', { exact: true });
    await until.fill('2099-02-02');
    await until.press('Tab');
  };
  await openConcession('0.75', '超量让步测试');
  await dispositions.getByRole('button', { name: '送审', exact: true }).click();
  await dispositions.getByRole('alert').filter({ hasText: '让步数量超过剩余批准范围' }).waitFor();
  await dispositions.getByRole('button', { name: '取消', exact: true }).click();
  for (const reason of ['首批限定用途接收', '第二批限定用途接收']) {
    await openConcession('0.4', reason);
    await dispositions.getByRole('button', { name: '送审', exact: true }).click();
    await dispositions.getByText(reason, { exact: true }).waitFor();
  }
  check(await dispositions.getByRole('button', { name: '批准方案' }).count() === 0, 'Proposer must not see approval actions');

  const lookupNcr = await page.request.get(new URL('/api/quality/nonconformances?keyword=' + linkedNcrNumber, page.url()).href, {
    headers: standardHeaders,
  });
  const linkedNcrId = (await lookupNcr.json()).data.items.find(item => item.ncrNo === linkedNcrNumber).id;
  const dispositionUrl = new URL(`/api/quality/nonconformances/${linkedNcrId}/dispositions`, page.url()).href;
  const proposedRows = await page.request.get(dispositionUrl, { headers: standardHeaders });
  const firstDisposition = (await proposedRows.json()).data.items.find(item => item.reason === '首批限定用途接收');
  const selfReview = await page.request.post(dispositionUrl + '/' + firstDisposition.id + '/review', {
    headers: standardHeaders, data: { decision: 'APPROVED', note: '尝试自批' },
  });
  check(selfReview.status() === 403, 'Proposer must not approve their own disposition');

  await approverPage.goto(new URL('/quality/nonconformances?keyword=' + linkedNcrNumber, page.url()).href);
  await approverPage.getByRole('row').filter({ hasText: linkedNcrNumber }).getByRole('button', { name: /的详情$/ }).click();
  await approverPage.getByRole('dialog', { name: '质量不符合项详情', exact: true })
    .getByRole('button', { name: '处置评审', exact: true }).click();
  const reviewerDispositions = approverPage.getByRole('dialog', { name: new RegExp(linkedNcrNumber + '.*处置评审') });
  const reviewDisposition = async (reason, approved, note) => {
    await reviewerDispositions.getByLabel('处置方案 让步接收').filter({ hasText: reason })
      .getByRole('button', { name: approved ? '批准方案' : '驳回方案', exact: true }).click();
    const prompt = approverPage.getByRole('dialog', { name: approved ? '批准处置方案' : '驳回处置方案', exact: true });
    await prompt.getByRole('textbox').fill(note);
    await prompt.getByRole('button', { name: '确定', exact: true }).click();
  };
  await reviewDisposition('首批限定用途接收', true, '限量接收，保留原整改');
  await reviewerDispositions.getByText('限量接收，保留原整改', { exact: true }).waitFor();
  await reviewDisposition('第二批限定用途接收', true, '测试剩余批准量');
  await approverPage.getByText('让步数量超过剩余批准范围', { exact: true }).waitFor();
  await reviewDisposition('第二批限定用途接收', false, '超出剩余批准量，驳回');
  await reviewerDispositions.getByText('超出剩余批准量，驳回', { exact: true }).waitFor();
  await approverPage.close();

  await page.goto(new URL('/quality/nonconformances', page.url()).href);
  await page.getByRole('button', { name: '登记不符合项', exact: true }).click();
  const ncrForm = page.getByRole('dialog', { name: '登记质量不符合项', exact: true });
  await ncrForm.getByRole('textbox', { name: /编号/ }).fill('NCR-UPLOAD');
  await ncrForm.getByRole('textbox', { name: /标题/ }).fill('质量证据联验');
  const ncrProject = ncrForm.getByRole('combobox', { name: /所属项目/ });
  await ncrProject.fill('NO-MATCHING-NCR-PROJECT');
  await ncrForm.getByText('没有匹配的进行中项目', { exact: true }).waitFor();
  await ncrProject.fill('设备归属验收');
  await page.getByRole('option', { name: '设备归属验收项目', exact: true }).click();
  await ncrForm.getByRole('textbox', { name: /问题描述/ }).fill('来料检验发现偏差');
  await ncrForm.getByRole('combobox', { name: /整改责任人/ }).press('ArrowDown');
  await page.getByRole('option', { name: '账号一（batch-one）', exact: true }).click();
  const receivedDate = ncrForm.getByPlaceholder('选择验收日期', { exact: true });
  await receivedDate.fill('2025-01-01');
  await receivedDate.press('Tab');
  const correctionDeadline = ncrForm.getByPlaceholder('选择整改期限', { exact: true });
  await correctionDeadline.fill('2025-01-02');
  await correctionDeadline.press('Tab');
  await ncrForm.locator('input[type=file]').setInputFiles({
    name: 'quality-inspection.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\nQuality inspection'),
  });
  await ncrForm.getByText(/quality-inspection.pdf.*上传完成/).waitFor();
  const defects = ncrForm.getByRole('spinbutton', { name: /缺陷数量/ });
  await defects.fill('2');
  await defects.press('Tab');
  await ncrForm.getByRole('button', { name: '登记', exact: true }).click();
  await ncrForm.getByText('缺陷数量必须大于零且不能超过验收数量', { exact: true }).waitFor();
  await defects.fill('1');
  await defects.press('Tab');
  await ncrForm.getByRole('button', { name: '登记', exact: true }).click();
  await ncrForm.waitFor({ state: 'hidden' });
  const ncr = page.getByRole('row').filter({ hasText: 'NCR-UPLOAD' });
  const overdueOnly = page.getByText('仅看逾期', { exact: true });
  await overdueOnly.click();
  const overdueResponse = page.waitForResponse(response => {
    const url = new URL(response.url());
    return url.pathname.endsWith('/quality/nonconformances') && url.searchParams.get('overdueOnly') === 'true'
      && response.ok();
  });
  await page.getByRole('button', { name: '查询', exact: true }).click();
  check((await (await overdueResponse).json()).data.items.some(item => item.ncrNo === 'NCR-UPLOAD'),
    'Overdue query should return the unfinished NCR');
  await ncr.getByText('待整改 · 已逾期', { exact: true }).waitFor();
  await overdueOnly.click();
  await page.getByRole('button', { name: '查询', exact: true }).click();
  await ncr.getByRole('button', { name: '提交措施', exact: true }).click();
  const measures = page.getByRole('dialog', { name: '提交纠正预防措施', exact: true });
  await measures.getByRole('textbox', { name: /根本原因/ }).fill('检验工装偏移');
  await measures.getByRole('textbox', { name: /纠正措施/ }).fill('重新校正工装');
  await measures.getByRole('textbox', { name: /预防措施/ }).fill('增加班前点检');
  await measures.locator('input[type=file]').setInputFiles({
    name: 'quality-measures.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\nQuality measures'),
  });
  await measures.getByText(/quality-measures.pdf.*上传完成/).waitFor();
  await measures.getByRole('button', { name: '提交复验', exact: true }).click();
  await measures.waitFor({ state: 'hidden' });
  await ncr.getByText('待复验 · 已逾期', { exact: true }).waitFor();
  await page.route('**/api/quality/nonconformances/*/events', route => route.abort('failed'), { times: 1 });
  await ncr.getByRole('button', { name: '历程', exact: true }).click();
  const events = page.getByRole('dialog', { name: /NCR-UPLOAD.*处理历程/ });
  await events.getByRole('alert').filter({ hasText: '处理历程读取失败' }).waitFor();
  await events.getByRole('button', { name: '重试读取历程', exact: true }).click();
  await events.getByText('提交纠正预防措施', { exact: true }).waitFor();
  await events.getByText(/重新校正工装/).waitFor();
  const actionDownload = page.waitForEvent('download');
  await events.locator('.el-timeline-item').filter({ hasText: '重新校正工装' }).getByRole('button', { name: '下载', exact: true }).click();
  check((await actionDownload).suggestedFilename() === 'quality-measures.pdf', 'Measure evidence download failed');
  await page.keyboard.press('Escape');
  await events.waitFor({ state: 'hidden' });
  await ncr.getByRole('button', { name: '查看不符合项 NCR-UPLOAD 的详情', exact: true }).click();
  const qualityDetail = page.getByRole('dialog', { name: '质量不符合项详情', exact: true });
  await qualityDetail.getByText('重新校正工装', { exact: true }).waitFor();
  await qualityDetail.getByText('账号一', { exact: true }).waitFor();
  check(await qualityDetail.getByRole('button', { name: '下载', exact: true }).count() === 2,
    'Review detail should show both evidence files');
  await qualityDetail.getByRole('button', { name: '驳回复验', exact: true }).click();
  const rejectedNcr = page.getByRole('dialog', { name: '驳回复验', exact: true });
  const qualityUrl = new URL('/api/quality/nonconformances?keyword=NCR-UPLOAD', page.url());
  const qualityHeaders = { Authorization: `Bearer ${token}` };
  const qualityList = await page.request.get(qualityUrl.href, { headers: qualityHeaders });
  check(qualityList.ok(), 'Concurrent verifier must be able to read the NCR');
  const currentNcr = (await qualityList.json()).data.items.find(item => item.ncrNo === 'NCR-UPLOAD');
  const externalVerification = await page.request.post(
    new URL(`/api/quality/nonconformances/${currentNcr.id}/verification`, page.url()).href,
    { headers: qualityHeaders, data: { decision: 'REJECT', comment: '请补充工装复测记录', version: currentNcr.version } },
  );
  check(externalVerification.ok(), 'Concurrent verification must save before the stale submission');
  await rejectedNcr.getByRole('textbox').fill('过期复验不得覆盖');
  const staleVerification = page.waitForResponse(response => response.url().endsWith('/verification') && response.status() === 409);
  await rejectedNcr.getByRole('button', { name: '确定', exact: true }).click();
  await staleVerification;
  await page.getByText('该记录已更新，请核对最新状态后再操作', { exact: true }).waitFor();
  await qualityDetail.getByText('请补充工装复测记录', { exact: true }).waitFor();
  await qualityDetail.getByRole('button', { name: '提交措施', exact: true }).click();
  await measures.getByText('请补充工装复测记录', { exact: true }).waitFor();
  const correction = measures.getByRole('textbox', { name: /纠正措施/ });
  check(await correction.inputValue() === '重新校正工装', 'Draft must retain original measures');
  await correction.fill('重新校正工装并复测');
  await measures.getByRole('button', { name: '提交复验', exact: true }).click();
  await measures.waitFor({ state: 'hidden' });
  await qualityDetail.getByText('重新校正工装并复测', { exact: true }).waitFor();
  await qualityDetail.getByRole('button', { name: '复验通过', exact: true }).click();
  const reinspection = page.getByRole('dialog', { name: '复验通过', exact: true });
  await reinspection.getByRole('textbox').fill('复测数据合格');
  await reinspection.getByRole('button', { name: '确定', exact: true }).click();
  await ncr.getByText('已关闭', { exact: true }).waitFor();
  await qualityDetail.getByText('复测数据合格', { exact: true }).waitFor();
  await qualityDetail.getByRole('button', { name: '查看处理历程', exact: true }).click();
  await events.getByText('请补充工装复测记录', { exact: true }).waitFor();
  await events.getByText('复测数据合格', { exact: true }).waitFor();
  await page.keyboard.press('Escape');
  await events.waitFor({ state: 'hidden' });
  await page.keyboard.press('Escape');
  await qualityDetail.waitFor({ state: 'hidden' });
  await overdueOnly.click();
  await page.getByRole('button', { name: '查询', exact: true }).click();
  await ncr.waitFor({ state: 'hidden' });

  const workflowNav = page.getByRole('navigation').filter({ hasText: '流程中心' });
  const definitionsMenu = workflowNav.getByText('流程定义', { exact: true });
  if (!await definitionsMenu.isVisible()) await workflowNav.getByText('流程中心', { exact: true }).click();
  await definitionsMenu.click();
  await page.getByRole('heading', { name: '流程定义', exact: true }).waitFor();
  await page.getByRole('button', { name: '新建流程', exact: true }).click();
  const definition = page.getByRole('dialog', { name: '新建流程', exact: true });
  await definition.getByRole('textbox', { name: /流程编码/ }).fill('supplier_review');
  await definition.getByRole('textbox', { name: /流程名称/ }).fill('供应商流程验收');
  await definition.getByRole('textbox', { name: /业务类型/ }).fill('SUPPLIER');
  await definition.getByRole('button', { name: '载入单节点审批示例', exact: true }).click();
  await definition.getByRole('button', { name: '保存草稿', exact: true }).click();
  await definition.waitFor({ state: 'hidden' });

  const flow = page.getByRole('row').filter({ hasText: '供应商流程验收' });
  const publishWorkflow = async version => {
    await flow.getByRole('button', { name: '发布', exact: true }).click();
    await page.getByRole('dialog', { name: '发布流程', exact: true }).getByRole('button', { name: '确定', exact: true }).click();
    await flow.getByText(`已发布第 ${version} 版`, { exact: true }).waitFor();
  };
  const beginWorkflow = async businessId => {
    await flow.getByRole('button', { name: '发起', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '发起审批', exact: true });
    await dialog.getByRole('textbox', { name: /业务编号/ }).fill(businessId);
    await dialog.getByRole('button', { name: '确认发起', exact: true }).click();
    await page.getByRole('row').filter({ hasText: businessId }).getByText('审批中', { exact: true }).waitFor();
  };
  await publishWorkflow(1);
  await beginWorkflow('WF-DEMO-1');
  const timeline = page.getByRole('dialog', { name: '审批办理历程', exact: true });
  await page.getByRole('row').filter({ hasText: 'WF-DEMO-1' }).getByRole('button', { name: '办理历程', exact: true }).click();
  await timeline.getByText('待认领', { exact: true }).waitFor();
  await page.keyboard.press('Escape');
  await timeline.waitFor({ state: 'hidden' });
  await flow.getByRole('button', { name: '编辑草稿', exact: true }).click();
  const editFlow = page.getByRole('dialog', { name: '编辑流程草稿', exact: true });
  await editFlow.getByRole('button', { name: '配置顺序审批', exact: true }).click();
  const sequence = editFlow.getByRole('region', { name: '顺序审批配置' });
  await sequence.getByRole('button', { name: '应用到编辑区', exact: true }).click();
  await sequence.getByRole('alert').filter({ hasText: '请至少配置一个节点' }).waitFor();
  const configureStep = async (index, label) => {
    await sequence.getByRole('textbox', { name: new RegExp(`第 ${index} 步名称`) }).fill(label);
    const picker = sequence.getByRole('combobox', { name: new RegExp(`第 ${index} 步候选人`) });
    await picker.press('ArrowDown');
    await page.getByRole('option', { name: '验收管理员（batch-admin）', exact: true, selected: false }).click();
    await picker.press('Escape');
  };
  await configureStep(1, '人工复核');
  await sequence.getByRole('button', { name: '添加审批节点', exact: true }).click();
  await configureStep(2, '材料初审');
  await sequence.getByRole('button', { name: '上移第 2 步' }).click();
  await sequence.getByRole('button', { name: '应用到编辑区', exact: true }).click();
  await page.getByRole('dialog', { name: '应用顺序审批配置', exact: true })
    .getByRole('button', { name: '替换编辑区', exact: true }).click();
  await editFlow.getByRole('button', { name: '配置顺序审批', exact: true }).click();
  check(await sequence.getByRole('textbox', { name: /第 1 步名称/ }).inputValue() === '材料初审', 'Saved order must reload in designer');
  check(await sequence.getByRole('textbox', { name: /第 2 步名称/ }).inputValue() === '人工复核', 'Second step must reload in designer');
  await sequence.getByRole('button', { name: '返回源码', exact: true }).click();
  await editFlow.getByRole('button', { name: '保存草稿', exact: true }).click();
  await editFlow.waitFor({ state: 'hidden' });
  await publishWorkflow(2);
  await beginWorkflow('WF-DEMO-2');
  await workflowNav.getByText('我的待办', { exact: true }).click();
  const actOnTask = async (businessId, title, decision, dialogName) => {
    const task = page.getByRole('row').filter({ hasText: businessId });
    await task.getByText(title, { exact: true }).waitFor();
    await task.getByRole('button', { name: '认领', exact: true }).click();
    await task.getByRole('button', { name: decision, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: dialogName, exact: true });
    await dialog.getByRole('textbox').fill('审批联验意见');
    await dialog.getByRole('button', { name: '确定', exact: true }).click();
    await task.getByText(title, { exact: true }).waitFor({ state: 'hidden' });
  };
  await actOnTask('WF-DEMO-1', '人工审批', '通过', '审批通过');
  await actOnTask('WF-DEMO-2', '材料初审', '通过', '审批通过');
  await actOnTask('WF-DEMO-2', '人工复核', '驳回', '驳回流程');
  await definitionsMenu.click();
  await page.getByRole('row').filter({ hasText: 'WF-DEMO-1' }).getByText('已通过', { exact: true }).waitFor();
  await page.getByRole('row').filter({ hasText: 'WF-DEMO-2' }).getByText('已驳回', { exact: true }).waitFor();
  const timelineRead = page.waitForResponse(response => response.url().endsWith('/timeline') && response.ok());
  await page.getByRole('row').filter({ hasText: 'WF-DEMO-2' }).getByRole('button', { name: '办理历程', exact: true }).click();
  const timelineResult = await timelineRead;
  await timeline.getByText('已驳回', { exact: true }).waitFor();
  await timeline.getByText('材料初审', { exact: true }).waitFor();
  await timeline.getByText('人工复核', { exact: true }).waitFor();
  await timeline.getByText('通过', { exact: true }).waitFor();
  await timeline.getByText('驳回', { exact: true }).waitFor();
  check(await timeline.getByText('审批联验意见', { exact: true }).count() === 2, 'Each handled node must retain its own comment');
  check(await timeline.getByText('办理人：验收管理员', { exact: true }).count() === 2, 'Each node must display the actual handler');
  const otherTimeline = await page.request.get(timelineResult.url(), { headers: { Authorization: `Bearer ${approverToken}` } });
  check(otherTimeline.status() === 404, 'A different starter in the same tenant must not read the timeline');
  await page.keyboard.press('Escape');
  await timeline.waitFor({ state: 'hidden' });
  const deniedInstances = await page.request.get(new URL('/api/workflows/instances/my', page.url()).href, {
    headers: { Authorization: `Bearer ${limitedToken}` },
  });
  check(deniedInstances.status() === 403, 'Workflow instance history must require permission');
  await page.route('**/api/workflows/definitions/*/versions?page=0', route => route.abort('failed'), { times: 1 });
  await flow.getByRole('button', { name: '版本历史', exact: true }).click();
  const workflowHistory = page.getByRole('dialog', { name: '流程版本历史', exact: true });
  await workflowHistory.getByRole('alert').filter({ hasText: '版本历史读取失败' }).waitFor();
  await workflowHistory.getByRole('button', { name: '重试读取版本', exact: true }).click();
  await workflowHistory.getByRole('row').filter({ hasText: '第 2 版' }).getByText('当前', { exact: true }).waitFor();
  await workflowHistory.getByRole('button', { name: '查看第 1 版', exact: true }).click();
  const historicalSource = workflowHistory.getByRole('textbox', { name: '历史 BPMN XML', exact: true });
  await historicalSource.waitFor();
  const source = await historicalSource.inputValue();
  check(source.includes('人工审批') && !source.includes('材料初审'), 'First release must retain its original BPMN');
  await workflowHistory.getByRole('button', { name: '复制为草稿', exact: true }).click();
  await page.getByRole('dialog', { name: '复制已发布版本', exact: true })
    .getByRole('button', { name: '复制到编辑区', exact: true }).click();
  check(await editFlow.getByRole('textbox', { name: /BPMN XML/ }).inputValue() === source, 'History copy must populate draft editor');
  await editFlow.getByRole('button', { name: '保存草稿', exact: true }).click();
  await editFlow.waitFor({ state: 'hidden' });
  await flow.getByText('已发布第 2 版', { exact: true }).waitFor();
  await flow.getByText('草稿', { exact: true }).waitFor();
  const workflows = await page.request.get(new URL('/api/workflows/definitions', page.url()).href, { headers: standardHeaders });
  const workflowId = (await workflows.json()).data.find(item => item.code === 'supplier_review').id;
  const historyUrl = new URL(`/api/workflows/definitions/${workflowId}/versions`, page.url()).href;
  const deniedVersion = await page.request.get(historyUrl + '/1', { headers: { Authorization: `Bearer ${limitedToken}` } });
  check(deniedVersion.status() === 403, 'Published version must require definition view permission');
  const missingVersion = await page.request.get(historyUrl + '/999', { headers: standardHeaders });
  check(missingVersion.status() === 404, 'Unknown version must return 404');
  await beginWorkflow('WF-WITHDRAW');
  const withdrawnRow = page.getByRole('row').filter({ hasText: 'WF-WITHDRAW' });
  const activeTimeline = page.waitForResponse(response => response.url().endsWith('/timeline') && response.ok());
  await withdrawnRow.getByRole('button', { name: '办理历程', exact: true }).click();
  const withdrawId = (await (await activeTimeline).json()).data.instance.id;
  const withdrawUrl = new URL(`/api/workflows/instances/my/${withdrawId}/withdraw`, page.url()).href;
  const reason = '业务资料有误，撤回后重新核对';
  const deniedWithdraw = await page.request.post(withdrawUrl, { headers: { Authorization: `Bearer ${approverToken}` }, data: { reason } });
  check(deniedWithdraw.status() === 404, 'Only the starter may withdraw an active instance');
  await timeline.getByRole('button', { name: '撤回流程', exact: true }).click();
  const withdrawPrompt = page.getByRole('dialog', { name: '撤回流程', exact: true });
  await withdrawPrompt.getByRole('textbox').fill(reason);
  await withdrawPrompt.getByRole('button', { name: '确认撤回', exact: true }).click();
  await timeline.getByText(reason, { exact: true }).waitFor();
  await withdrawnRow.getByText('已取消', { exact: true }).waitFor();
  const repeatedWithdraw = await page.request.post(withdrawUrl, { headers: standardHeaders, data: { reason } });
  check(repeatedWithdraw.status() === 409, 'Withdrawn instances cannot be withdrawn twice');
  const tasksAfterWithdraw = await page.request.get(new URL('/api/workflows/tasks/my', page.url()).href, { headers: standardHeaders });
  check(tasksAfterWithdraw.ok() && !(await tasksAfterWithdraw.json()).data.some(task => task.businessId === 'WF-WITHDRAW'),
    'Withdrawing a workflow must remove its active tasks');
  await page.keyboard.press('Escape');
  await timeline.waitFor({ state: 'hidden' });
  const foreignStart = await page.request.post(new URL('/api/workflows/instances', page.url()).href, {
    headers: { Authorization: `Bearer ${approverToken}` }, data: { definitionCode: 'supplier_review', businessId: 'WF-MONITOR-OTHER' },
  });
  check(foreignStart.ok(), 'A different user must be able to start the published workflow');
  const foreignId = (await foreignStart.json()).data.id;
  const monitorUrl = new URL('/api/workflows/instances/monitor', page.url()).href;
  for (const url of [monitorUrl, monitorUrl + '/' + foreignId + '/timeline']) {
    const deniedMonitor = await page.request.get(url, { headers: { Authorization: `Bearer ${approverToken}` } });
    check(deniedMonitor.status() === 403, 'Starting workflows alone must not grant monitor access');
  }
  const monitorMenu = workflowNav.getByText('流程监控', { exact: true });
  if (!await monitorMenu.isVisible()) await workflowNav.getByText('流程中心', { exact: true }).click();
  await monitorMenu.click();
  await page.getByRole('heading', { name: '流程监控', exact: true }).waitFor();
  const monitorFilters = page.getByRole('form', { name: '流程实例筛选' });
  await monitorFilters.getByRole('textbox', { name: '关键词', exact: true }).fill('WF-MONITOR');
  await monitorFilters.getByRole('combobox', { name: '状态', exact: true }).press('ArrowDown');
  await page.getByRole('option', { name: '审批中', exact: true }).click();
  await monitorFilters.getByRole('button', { name: '查询', exact: true }).click();
  const otherInstance = page.getByRole('row').filter({ hasText: 'WF-MONITOR-OTHER' });
  await otherInstance.getByText('质量批准员', { exact: true }).waitFor();
  await page.getByRole('row').filter({ hasText: 'WF-DEMO-2' }).waitFor({ state: 'hidden' });
  await otherInstance.getByRole('button', { name: '办理历程', exact: true }).click();
  await timeline.getByText('材料初审', { exact: true }).waitFor();
  await page.keyboard.press('Escape');
  await timeline.waitFor({ state: 'hidden' });
  await monitorFilters.getByRole('button', { name: '重置', exact: true }).click();
  await monitorFilters.getByRole('combobox', { name: '结果', exact: true }).press('ArrowDown');
  await page.getByRole('option', { name: '已驳回', exact: true }).click();
  await monitorFilters.getByRole('button', { name: '查询', exact: true }).click();
  await page.getByRole('row').filter({ hasText: 'WF-DEMO-2' }).getByText('已驳回', { exact: true }).waitFor();
  await otherInstance.waitFor({ state: 'hidden' });


}
