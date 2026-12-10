async page => {
  const fixture = __FIXTURE__;
  const base = new URL(page.url()).origin;
  await page.getByLabel('租户编码').fill(fixture.code);
  await page.getByLabel('用户名', { exact: true }).fill('pref-admin');
  await page.getByLabel('密码', { exact: true }).fill('Site#Initial123');
  await page.getByRole('button', { name: '登录系统', exact: true }).click();
  await page.getByRole('heading', { name: '供应商档案', exact: true }).waitFor();
  await page.goto(base + '/system/supplier-form');
  await page.getByRole('button', { name: '新增文本字段' }).click();
  await page.getByRole('textbox', { name: '字段编码 1' }).fill('ext_region');
  await page.getByRole('textbox', { name: '显示名称 1' }).fill('服务区域');
  await page.getByText('必填', { exact: true }).click();
  await page.getByRole('button', { name: '保存草稿' }).click();
  await page.getByText('草稿已保存。').waitFor();
  await page.getByRole('button', { name: '预览并发布' }).click();
  await page.getByRole('dialog').getByText('服务区域（必填）').waitFor();
  await page.getByRole('button', { name: '确认发布' }).click();
  await page.getByText('字段版本已发布。').waitFor();
  await page.goto(base + '/suppliers/master');
  await page.getByRole('button', { name: /新建供应商/ }).first().click();
  const dialog = page.getByRole('dialog', { name: '新建供应商档案' });
  await dialog.getByRole('textbox', { name: /供应商编码/ }).fill('FORM-BROWSER');
  await dialog.getByRole('textbox', { name: /供应商名称/ }).fill('浏览器供应商');
  await dialog.getByRole('textbox', { name: '服务区域' }).fill('华东');
  await dialog.getByRole('button', { name: /保存|创建/ }).click();
  await dialog.waitFor({ state: 'hidden' });
  const row = page.getByRole('row').filter({ hasText: 'FORM-BROWSER' });
  await row.getByRole('button', { name: '详情', exact: true }).click();
  const fields = page.getByRole('region', { name: '供应商扩展字段' });
  await fields.getByText('华东', { exact: true }).waitFor();
  await fields.screenshot({ path: 'output/playwright/supplier-form/published-value.png' });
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
    await readOnlyFields.getByText('华东', { exact: true }).waitFor();
    if (await readOnlyFields.getByRole('button', { name: '编辑扩展字段' }).count()) {
      throw new Error('Read-only role received a field editing control');
    }
  } finally {
    await readerContext.close();
  }
}
