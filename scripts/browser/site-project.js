async page => {
 const fixture=__FIXTURE__,base=new URL(page.url()).origin;
 await page.getByLabel('租户编码').fill(fixture.code);await page.getByLabel('用户名',{exact:true}).fill('pref-admin');await page.getByLabel('密码',{exact:true}).fill('Site#Initial123');
 const login=page.waitForResponse(r=>r.url().endsWith('/api/auth/login')&&r.status()===200);await page.getByRole('button',{name:'登录系统',exact:true}).click();await login;
 await page.goto(base+'/projects/site-ledger');const area=page.locator('.site-project-page');
 await area.locator('.site-choice .el-select__wrapper').click();await page.getByRole('option',{name:'第一工厂（MAIN_SITE）',exact:true}).click();
 const issued=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/site-context'&&r.status()===200);await page.getByRole('button',{name:'进入场站',exact:true}).click();const token=(await(await issued).json()).data.contextToken;
 await area.getByText('当前场站没有符合条件的项目',{exact:true}).waitFor();await page.getByRole('button',{name:'新建场站项目',exact:true}).click();
 await page.getByRole('textbox',{name:'项目编码',exact:true}).fill('BROWSER-SITE');await page.getByRole('textbox',{name:'项目名称',exact:true}).fill('浏览器检修');
 const form=page.getByRole('dialog');await form.locator('.el-select__wrapper').first().click();await page.getByRole('option',{name:'场站供应商（SITE-SUP）',exact:true}).click();
 await page.getByLabel('计划开始',{exact:true}).fill('2026-10-01');await page.getByLabel('计划结束',{exact:true}).fill('2026-12-01');
 await page.getByRole('button',{name:'保存项目',exact:true}).click();await area.getByText('BROWSER-SITE',{exact:true}).waitFor();
 await area.getByRole('button',{name:'详情',exact:true}).click();await area.getByRole('button',{name:'编辑项目',exact:true}).click();await page.getByRole('textbox',{name:'项目名称',exact:true}).fill('浏览器检修更新');await page.getByRole('button',{name:'保存项目',exact:true}).click();
 await area.getByText('浏览器检修更新',{exact:true}).waitFor();await area.getByRole('button',{name:'详情',exact:true}).click();await area.getByRole('button',{name:'开工',exact:true}).click();await page.getByRole('button',{name:'确定',exact:true}).click();await area.locator('.project-detail').getByText('进行中',{exact:true}).waitFor();
 const boundaries=await page.evaluate(async(token)=>{const bearer=sessionStorage.getItem('ism.admin.accessToken');const without=await fetch('/api/site-projects',{headers:{Authorization:`Bearer ${bearer}`}});const legacy=await fetch('/api/projects',{headers:{Authorization:`Bearer ${bearer}`,'X-Site-Context':token}});return without.status===400&&legacy.status===422&&![...Object.values(sessionStorage),...Object.values(localStorage)].includes(token);},token);if(!boundaries)throw new Error('Project workspace context boundary failed');
 await page.screenshot({path:'output/playwright/site-project/desktop.png',fullPage:true});
 for(const width of [375,768,1024,1440]){await page.setViewportSize({width,height:900});if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1))throw new Error('Project workspace overflow at '+width);}
 await page.setViewportSize({width:375,height:812});await page.screenshot({path:'output/playwright/site-project/mobile.png',fullPage:true});
 await area.locator('.site-choice .el-select__wrapper').click();await page.getByRole('option',{name:'第二工厂（SECOND-SITE）',exact:true}).click();await page.getByRole('button',{name:'进入场站',exact:true}).click();await area.getByText('SECOND-HISTORY',{exact:true}).waitFor();if(await area.getByText('浏览器检修更新',{exact:true}).count())throw new Error('Previous site project remained visible');
 await page.screenshot({path:'output/playwright/site-project/second-site.png',fullPage:true});
 await page.reload();
 await page.getByRole('button', { name: '进入最近场站 第二工厂', exact: true }).click();
 await area.getByText('SECOND-HISTORY', { exact: true }).waitFor();
 await page.setViewportSize({width:1280,height:900});
 const management=await page.context().newPage();
 await management.goto(base+'/system/sites');
 await management.evaluate(values=>{for(const [key,value] of Object.entries(values))sessionStorage.setItem(key,value);},await page.evaluate(()=>Object.fromEntries(Object.entries(sessionStorage).filter(([key])=>key.startsWith('ism.admin.')))));
 await management.reload();
 await management.goto(base+'/projects/site-ledger');
 await management.locator('.site-choice .el-select__wrapper').click();
 await management.getByRole('option', { name: '第一工厂（MAIN_SITE）', exact: true }).click();
 await management.getByRole('button', { name: '进入场站', exact: true }).click();
 await management.getByRole('button', { name: '设为个人首选', exact: true }).click();
 await management.getByText('个人首选场站已保存', { exact: true }).waitFor();
 await management.reload();
 await management.getByText('当前场站：第一工厂（MAIN_SITE） · 个人首选', { exact: true }).waitFor();
 await management.getByRole('button', { name: '取消个人首选', exact: true }).click();
 await management.getByText('已取消个人首选场站', { exact: true }).waitFor();
 await management.getByText('当前场站：第一工厂（MAIN_SITE）', { exact: true }).waitFor();
 await management.getByText('BROWSER-SITE', { exact: true }).waitFor();
 await management.reload();
 await management.getByRole('button', { name: '进入最近场站 第一工厂', exact: true }).waitFor();
 if (await management.getByText('当前场站：第一工厂（MAIN_SITE）', { exact: true }).count()) {
   throw new Error('Cleared preference still triggers automatic entry');
 }
 await management.getByRole('button', { name: '进入最近场站 第一工厂', exact: true }).click();
 await management.getByText('BROWSER-SITE', { exact: true }).waitFor();
 await management.getByRole('button', { name: '进入场站', exact: true }).waitFor();
 await management.goto(base+'/system/sites');
 await management.getByRole('button',{name:'停用场站 第二工厂',exact:true}).click();
 await management.getByRole('button',{name:'确认停用',exact:true}).click();
 await management.getByRole('row').filter({hasText:'第二工厂'}).getByText('已停用',{exact:true}).waitFor();
 await management.screenshot({path:'output/playwright/site-project/site-disabled.png',fullPage:true});
 await page.getByRole('button',{name:'查询项目',exact:true}).click();
 await area.getByRole('button',{name:'刷新可用场站',exact:true}).waitFor();
 if (await area.getByRole('button', { name: '进入最近场站 第二工厂', exact: true }).count()) {
   throw new Error('Disabled site remained available as a recent shortcut');
 }
 await area.locator('.site-choice .el-select__wrapper').click();
 await page.getByRole('option',{name:'第一工厂（MAIN_SITE）',exact:true}).waitFor();
 await management.goto(base+'/projects/site-ledger');
 const singleSite = management.locator('.site-project-page');
 await singleSite.getByText('当前场站：第一工厂（MAIN_SITE）', { exact: true }).waitFor();
 await singleSite.getByText('BROWSER-SITE', { exact: true }).waitFor();
 if (await singleSite.getByRole('button', { name: '进入场站', exact: true }).count()) {
   throw new Error('Single-site workspace should not display a site switcher');
 }
 await management.goto(base+'/system/sites');
 if(await page.getByRole('option',{name:'第二工厂（SECOND-SITE）',exact:true}).count())throw new Error('Disabled site remained available');
 const historyResponse=management.waitForResponse(response=>{
   const url=new URL(response.url());
   return url.pathname==='/api/projects' && url.searchParams.get('organizationId')===fixture.second && response.ok();
 });
 await management.getByRole('link',{name:'查看场站 第二工厂 的历史项目',exact:true}).click();
 const history=(await (await historyResponse).json()).data;
 if(history.total!==1 || history.items[0]?.projectCode!=='SECOND-HISTORY')throw new Error('Disabled site history filter returned unexpected rows');
 await management.getByRole('heading',{name:'组织项目总览',exact:true}).waitFor();
 await management.getByRole('cell',{name:'SECOND-HISTORY',exact:true}).waitFor();
 await management.screenshot({path:'output/playwright/site-project/disabled-site-history.png',fullPage:true});
 await management.getByRole('link',{name:'返回场站管理',exact:true}).click();
 await management.getByRole('heading',{name:'场站管理',exact:true}).waitFor();
 await management.getByRole('button',{name:'新增场站',exact:true}).click();
 const creation=management.getByRole('dialog',{name:'新增场站',exact:true});
 await creation.getByRole('textbox',{name:'新增场站编码'}).fill('BROWSER-SITE-NEW');
 await creation.getByRole('textbox',{name:'新增场站名称'}).fill('浏览器新场站');
 await creation.getByRole('button',{name:'保存场站',exact:true}).click();
 await management.getByRole('cell',{name:'BROWSER-SITE-NEW',exact:true}).waitFor();
 await management.screenshot({path:'output/playwright/site-project/site-created.png',fullPage:true});
 await management.getByRole('button',{name:'编辑场站 浏览器新场站',exact:true}).click();
 const editSite=management.getByRole('dialog',{name:'编辑场站',exact:true});
 await editSite.getByRole('textbox',{name:'编辑场站名称'}).fill('浏览器场站更新');
 await editSite.getByRole('spinbutton',{name:'场站排序'}).fill('5');
 await editSite.getByRole('button',{name:'保存场站',exact:true}).click();
 await management.getByRole('row').filter({hasText:'BROWSER-SITE-NEW'}).getByText('浏览器场站更新',{exact:true}).waitFor();
 await management.screenshot({path:'output/playwright/site-project/site-edited.png',fullPage:true});
 await management.getByRole('button',{name:'查看场站 浏览器场站更新 的详情',exact:true}).click();
 const siteDetails=management.getByRole('dialog',{name:'场站详情',exact:true});
 await siteDetails.getByRole('button',{name:'新增下级部门',exact:true}).click();
 const department=management.getByRole('dialog',{name:'新增下级部门',exact:true});
 await department.getByRole('textbox',{name:'新增部门编码'}).fill('BROWSER-QC');
 await department.getByRole('textbox',{name:'新增部门名称'}).fill('浏览器质检部门');
 await department.getByRole('button',{name:'保存部门',exact:true}).click();
 await siteDetails.getByText('浏览器质检部门（BROWSER-QC） · 有效',{exact:true}).waitFor();
 await siteDetails.getByRole('button',{name:'编辑部门 浏览器质检部门',exact:true}).click();
 const editDepartment=management.getByRole('dialog',{name:'编辑部门',exact:true});
 await editDepartment.getByRole('textbox',{name:'编辑部门名称'}).fill('浏览器质检部门更新');
 await editDepartment.getByRole('spinbutton',{name:'部门排序'}).fill('2');
 await editDepartment.getByRole('button',{name:'保存部门',exact:true}).click();
 await siteDetails.getByText('浏览器质检部门更新（BROWSER-QC） · 有效',{exact:true}).waitFor();
 await siteDetails.getByRole('button',{name:'停用部门 浏览器质检部门更新',exact:true}).click();
 await management.getByRole('dialog',{name:'确认停用部门',exact:true}).getByRole('button',{name:'确认停用',exact:true}).click();
 await siteDetails.getByText('浏览器质检部门更新（BROWSER-QC） · 已停用',{exact:true}).waitFor();
 await siteDetails.screenshot({path:'output/playwright/site-project/department-disabled.png'});
 await management.close();

}
