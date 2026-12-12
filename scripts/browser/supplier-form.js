async page => {
  const fixture = __FIXTURE__;
  const base = new URL(page.url()).origin;
  await page.getByLabel('租户编码').fill(fixture.code);
  await page.getByLabel('用户名', { exact: true }).fill('pref-admin');
  await page.getByLabel('密码', { exact: true }).fill('Site#Initial123');
  await page.getByRole('button', { name: '登录系统', exact: true }).click();
  await page.getByRole('heading', { name: '供应商档案', exact: true }).waitFor();
  await page.goto(base + '/system/supplier-form');
  await page.getByRole('button', { name: '查看核心字段' }).click();
  const coreFields = page.getByRole('dialog', { name: '供应商核心字段' });
  await coreFields.getByRole('row').filter({ hasText: 'organizationId' })
    .getByText('必填，受租户和组织权限约束', { exact: true }).waitFor();
  await coreFields.getByRole('button', { name: '关闭', exact: true }).click();
  await page.getByRole('button', { name: '新增文本字段' }).click();
  await page.getByRole('textbox', { name: '字段编码 1' }).fill('ext_region');
  await page.getByRole('textbox', { name: '显示名称 1' }).fill('服务区域');
  await page.getByRole('textbox', { name: '显示分组 1' }).fill('服务信息');
  await page.getByText('必填', { exact: true }).click();
  await page.getByRole('button', { name: '新增文本字段' }).click();
  await page.getByRole('textbox', { name: '字段编码 2' }).fill('ext_review_date');
  await page.getByRole('textbox', { name: '显示名称 2' }).fill('复核日期');
  await page.getByRole('combobox', { name: '字段类型 2' }).press('ArrowDown');
  await page.getByRole('option', { name: '日期', exact: true }).click();
  await page.getByText('预览未保存布局', { exact: true }).click();
  const draftLayout = page.getByRole('form', { name: '建档扩展字段预览' });
  await draftLayout.getByRole('heading', { name: '服务信息', exact: true }).waitFor();
  await page.getByRole('textbox', { name: '显示名称 1' }).fill('服务区域草稿');
  await draftLayout.getByLabel('服务区域草稿', { exact: true }).waitFor();
  await page.getByRole('textbox', { name: '显示名称 1' }).fill('服务区域');
  await page.getByRole('button', { name: '保存草稿' }).click();
  await page.getByText('草稿已保存。').waitFor();
  await page.getByRole('button', { name: '预览并发布' }).click();
  await page.getByRole('dialog').getByText('服务区域（必填）').waitFor();
  await page.getByText('查看建档表单样式', { exact: true }).click();
  const layoutPreview = page.getByRole('form', { name: '建档扩展字段预览' });
  await layoutPreview.getByRole('heading', { name: '服务信息', exact: true }).waitFor();
  if (!(await layoutPreview.getByLabel('服务区域', { exact: true }).isDisabled())) {
    throw new Error('Publishing preview must be read-only');
  }
  if ((await layoutPreview.getByLabel('复核日期', { exact: true }).getAttribute('type')) !== 'date') {
    throw new Error('Publishing preview must display the configured date control');
  }
  await page.getByRole('button', { name: '确认发布' }).click();
  await page.getByText('字段版本已发布。').waitFor();
  const firstRevisionLabel = page.getByText(/当前发布版本：\d+/);
  const firstRevision = (await firstRevisionLabel.textContent()).match(/\d+$/)?.[0];
  if (!firstRevision) throw new Error('First published field revision is missing');
  await page.goto(base + '/suppliers/master');
  await page.getByRole('button', { name: /新建供应商/ }).first().click();
  const dialog = page.getByRole('dialog', { name: '新建供应商档案' });
  await dialog.getByRole('textbox', { name: /供应商编码/ }).fill('FORM-BROWSER');
  await dialog.getByRole('textbox', { name: /供应商名称/ }).fill('浏览器供应商');
  await dialog.getByRole('heading', { name: '服务信息', exact: true }).waitFor();
  await dialog.getByRole('textbox', { name: '服务区域' }).fill('华东');
  await dialog.getByLabel('复核日期', { exact: true }).fill('2026-12-09');
  await dialog.getByRole('button', { name: /保存|创建/ }).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: /新建供应商/ }).first().click();
  await dialog.getByRole('textbox', { name: /供应商编码/ }).fill('FORM-BROWSER');
  await dialog.getByRole('textbox', { name: /供应商名称/ }).fill('重复编码测试');
  const duplicateRegion = dialog.getByRole('textbox', { name: '服务区域' });
  await duplicateRegion.fill('华南');
  const duplicateResponse = page.waitForResponse(response =>
    response.url().endsWith('/api/suppliers/with-custom-fields') && response.request().method() === 'POST');
  await dialog.getByRole('button', { name: /保存|创建/ }).click();
  if ((await duplicateResponse).status() !== 409) throw new Error('Expected a duplicate supplier conflict');
  await page.getByText('供应商编码或统一社会信用代码已存在', { exact: true }).waitFor();
  if (await duplicateRegion.inputValue() !== '华南') throw new Error('Duplicate conflict lost the draft value');
  if (await dialog.getByText('字段配置已重新读取，请核对后再创建供应商').count()) {
    throw new Error('Duplicate conflict was reported as a field revision change');
  }
  await dialog.getByRole('button', { name: '取消', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: /新建供应商/ }).first().click();
  await dialog.getByRole('textbox', { name: /供应商编码/ }).fill('FORM-STALE');
  await dialog.getByRole('textbox', { name: /供应商名称/ }).fill('待重新核对的供应商');
  await dialog.getByRole('textbox', { name: '服务区域' }).fill('华南');
  const [publisher] = await Promise.all([
    page.waitForEvent('popup'),
    page.evaluate(() => window.open('/system/supplier-form', '_blank')),
  ]);
  try {
    await publisher.getByRole('textbox', { name: '显示名称 1' }).fill('服务覆盖区域');
    await publisher.getByRole('textbox', { name: '显示分组 1' }).fill('覆盖信息');
    await publisher.getByRole('button', { name: '保存草稿' }).click();
    await publisher.getByText('草稿已保存。').waitFor();
    await publisher.getByRole('button', { name: '预览并发布' }).click();
    await publisher.getByRole('button', { name: '确认发布' }).click();
    await publisher.getByText('字段版本已发布。').waitFor();
  } finally {
    await publisher.close();
  }
  const staleResponse = page.waitForResponse(response =>
    response.url().endsWith('/api/suppliers/with-custom-fields') && response.request().method() === 'POST');
  await dialog.getByRole('button', { name: /保存|创建/ }).click();
  if ((await staleResponse).status() !== 409) throw new Error('Expected a stale field revision conflict');
  await dialog.getByText('字段配置已重新读取，请核对后再创建供应商').waitFor();
  await dialog.getByRole('heading', { name: '覆盖信息', exact: true }).waitFor();
  if (await dialog.getByRole('textbox', { name: '服务覆盖区域' }).inputValue() !== '华南') {
    throw new Error('Publishing a renamed field lost the stable-code draft value');
  }
  await dialog.getByRole('button', { name: /保存|创建/ }).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.getByRole('row').filter({ hasText: 'FORM-STALE' }).waitFor();
  const row = page.getByRole('row').filter({ hasText: 'FORM-BROWSER' });
  await row.getByRole('button', { name: '详情', exact: true }).click();
  const fields = page.getByRole('region', { name: '供应商扩展字段' });
  await fields.getByText('华东', { exact: true }).waitFor();
  await fields.getByText('服务区域', { exact: true }).waitFor();
  await fields.getByText('服务信息', { exact: true }).waitFor();
  await fields.screenshot({ path: 'output/playwright/supplier-form/published-value.png' });
  await fields.getByRole('button', { name: '编辑扩展字段' }).click();
  const editedRegion = fields.getByRole('textbox', { name: '服务区域' });
  await editedRegion.fill('华西');
  await fields.getByLabel('复核日期', { exact: true }).waitFor();
  const [editor] = await Promise.all([
    page.waitForEvent('popup'),
    page.evaluate(() => window.open('/suppliers/master', '_blank')),
  ]);
  try {
    await editor.getByRole('row').filter({ hasText: 'FORM-BROWSER' })
      .getByRole('button', { name: '详情', exact: true }).click();
    const editorFields = editor.getByRole('region', { name: '供应商扩展字段' });
    await editorFields.getByRole('button', { name: '编辑扩展字段' }).click();
    await editorFields.getByRole('textbox', { name: '服务区域' }).fill('华北');
    await editorFields.getByRole('button', { name: '保存扩展字段' }).click();
    await editorFields.getByText('扩展字段已保存', { exact: true }).waitFor();
  } finally {
    await editor.close();
  }
  await fields.getByRole('button', { name: '保存扩展字段' }).click();
  await fields.getByRole('button', { name: '查看最新值' }).click();
  await fields.getByRole('button', { name: '采用最新值：服务区域' }).click();
  if (await editedRegion.inputValue() !== '华北') throw new Error('Field did not adopt the committed value');
  await fields.getByRole('button', { name: '保留我的修改' }).click();
  await fields.getByRole('button', { name: '编辑扩展字段' }).waitFor();
  await fields.getByText('华北', { exact: true }).waitFor();
  const readerContext = await page.context().browser().newContext();
  try {
    const reader = await readerContext.newPage();
    await reader.goto(base);
    await reader.getByLabel('租户编码').fill(fixture.code);
    await reader.getByLabel('用户名', { exact: true }).fill('pref-reader');
    await reader.getByLabel('密码', { exact: true }).fill('Site#Initial123');
    await reader.getByRole('button', { name: '登录系统', exact: true }).click();
    await reader.getByRole('heading', { name: '供应商档案', exact: true }).waitFor();
    await reader.getByRole('row').filter({ hasText: 'FORM-BROWSER' })
      .getByRole('button', { name: '详情', exact: true }).click();
    const readOnlyFields = reader.getByRole('region', { name: '供应商扩展字段' });
    await readOnlyFields.getByText('华北', { exact: true }).waitFor();
    if (await readOnlyFields.getByRole('button', { name: '编辑扩展字段' }).count()) {
      throw new Error('Read-only role received a field editing control');
    }
    await page.goto(base + '/system/supplier-form');
    await page.getByRole('button', { name: '发布历史' }).click();
    await page.getByRole('button', { name: `查看版本 ${firstRevision}`, exact: true }).click();
    await page.getByRole('button', { name: '字段授权：服务区域', exact: true }).click();
    const access = page.getByRole('dialog', { name: /字段授权/ });
    await access.getByText('指定角色', { exact: true }).click();
    await access.getByRole('combobox', { name: '授权角色' }).press('ArrowDown');
    await page.getByRole('option', { name: '租户管理员', exact: true }).click();
    await access.getByRole('button', { name: '保存授权' }).click();
    await access.waitFor({ state: 'hidden' });
    await reader.reload();
    await reader.getByRole('row').filter({ hasText: 'FORM-BROWSER' })
      .getByRole('button', { name: '详情', exact: true }).click();
    await readOnlyFields.getByText('复核日期', { exact: true }).waitFor();
    if (await readOnlyFields.getByText('华北', { exact: true }).count()
        || await readOnlyFields.getByText('服务区域', { exact: true }).count()) {
      throw new Error('Restricted field remained visible to the reader');
    }
  } finally {
    await readerContext.close();
  }
  await page.goto(base + '/system/supplier-form');
  await page.getByRole('button', { name: '发布历史' }).click();
  await page.getByRole('button', { name: `查看版本 ${firstRevision}`, exact: true }).click();
  await page.getByRole('button', { name: '预览恢复影响' }).click();
  const restore = page.getByRole('dialog', { name: `预览恢复版本 ${firstRevision}` });
  await restore.getByRole('list', { name: '恢复差异' })
    .getByText(/服务覆盖区域.*服务区域/).waitFor();
  await restore.getByRole('button', { name: '确认恢复此版本' }).click();
  await page.getByText(`当前发布版本：${firstRevision}`).waitFor();
  await page.goto(base + '/suppliers/master');
  await page.getByRole('button', { name: /新建供应商/ }).first().click();
  await dialog.getByRole('textbox', { name: '服务区域', exact: true }).waitFor();
  await dialog.getByRole('button', { name: '取消', exact: true }).click();
  await page.goto(base + '/system/supplier-form');
  await page.getByRole('button', { name: '查看核心字段' }).click();
  await coreFields.getByRole('textbox', { name: '显示名称：供应商名称' }).fill('合作单位名称');
  await coreFields.getByRole('textbox', { name: '显示名称：供应商类型' }).fill('合作类别');
  await coreFields.getByRole('textbox', { name: '显示名称：风险等级' }).fill('合作风险');
  await coreFields.getByRole('button', { name: '保存名称草稿' }).click();
  await page.getByText('核心字段名称草稿已保存，发布后生效。', { exact: true }).waitFor();
  await page.goto(base + '/suppliers/master');
  await page.getByRole('button', { name: /新建供应商/ }).first().click();
  await dialog.getByRole('textbox', { name: /供应商名称/ }).waitFor();
  await dialog.getByRole('button', { name: '取消', exact: true }).click();

  await page.goto(base + '/system/supplier-form');
  await page.getByRole('button', { name: '预览并发布' }).click();
  await page.getByRole('list', { name: '核心字段名称差异' })
    .getByText('name · 「系统名称」 → 「合作单位名称」', { exact: true }).waitFor();
  await page.getByRole('button', { name: '确认发布' }).click();
  await page.getByText('字段版本已发布。', { exact: true }).waitFor();
  await page.goto(base + '/suppliers/master');
  await page.getByRole('button', { name: /新建供应商/ }).first().click();
  await dialog.getByRole('textbox', { name: /合作单位名称/ }).waitFor();
  await dialog.getByRole('button', { name: '取消', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.getByRole('columnheader', { name: '合作单位名称', exact: true }).waitFor();
  await page.getByRole('combobox', { name: '合作类别', exact: true }).waitFor();
  await page.getByRole('combobox', { name: '合作风险', exact: true }).waitFor();
  const keyword = page.getByPlaceholder('合作单位名称、编码、信用代码', { exact: true });
  await keyword.fill('浏览器供应商');
  const searchResponse = page.waitForResponse(response => {
    const url = new URL(response.url());
    return url.pathname.endsWith('/api/suppliers') && url.searchParams.get('keyword') === '浏览器供应商';
  });
  await page.getByRole('button', { name: '查询', exact: true }).click();
  if (!(await searchResponse).ok()) throw new Error('Supplier search failed after publishing the field label');
  await row.waitFor();
  const columnSettings = page.getByRole('button', { name: '列设置', exact: true });
  if (await columnSettings.count()) await columnSettings.click();
  await page.getByRole('button', { name: '配置列', exact: true }).click();
  const columnDialog = page.getByRole('dialog', { name: '表格列方案' });
  await columnDialog.getByText('合作单位名称', { exact: true }).waitFor();
  await columnDialog.getByRole('button', { name: '取消', exact: true }).click();
  await columnDialog.waitFor({ state: 'hidden' });
  await row.getByRole('button', { name: '详情', exact: true }).click();
  await page.getByText('合作单位名称', { exact: true }).filter({ visible: true }).waitFor();
  await page.getByRole('button', { name: '编辑档案', exact: true }).click();
  await page.getByRole('textbox', { name: /合作单位名称/ }).waitFor();
  await page.goto(base + '/system/supplier-form');
  await page.getByRole('button', { name: '发布历史' }).click();
  await page.getByRole('button', { name: `查看版本 ${firstRevision}`, exact: true }).click();
  await page.getByRole('button', { name: '预览恢复影响' }).click();
  await restore.getByRole('list', { name: '核心字段名称差异' })
    .getByText('name · 「合作单位名称」 → 「系统名称」', { exact: true }).waitFor();
  await restore.getByRole('button', { name: '取消', exact: true }).click();
}
