import { createRouter, createWebHistory } from 'vue-router';
import SupplierMasterPage from './views/SupplierMasterPage.vue';
import SupplierBlacklistPage from './views/SupplierBlacklistPage.vue';
import SupplierAdmissionPage from './views/SupplierAdmissionPage.vue';
import SupplierQualificationPage from './views/SupplierQualificationPage.vue';
import ContractProjectPage from './views/ContractProjectPage.vue';
import SupplierResourcePage from './views/SupplierResourcePage.vue';
import SafetyIssuePage from './views/SafetyIssuePage.vue';
import SafetyCredentialPage from './views/SafetyCredentialPage.vue';
import SafetyAttendancePage from './views/SafetyAttendancePage.vue';
import QualityStandardPage from './views/QualityStandardPage.vue';
import QualityNonconformancePage from './views/QualityNonconformancePage.vue';
import PerformanceEvaluationPage from './views/PerformanceEvaluationPage.vue';
import ComingSoonPage from './views/ComingSoonPage.vue';
import TenantSettingPage from './views/TenantSettingPage.vue';
import UserManagementPage from './views/UserManagementPage.vue';
import RoleManagementPage from './views/RoleManagementPage.vue';
import InboxPage from './views/InboxPage.vue';
import ExitTaskPage from './views/ExitTaskPage.vue';
import ExitMonitorPage from './views/ExitMonitorPage.vue';
import BusinessSearchPage from './views/BusinessSearchPage.vue';
export default createRouter({history:createWebHistory(),routes:[
  {path:'/',redirect:'/suppliers/master'},
  {path:'/messages/inbox',component:InboxPage,meta:{title:'我的消息'}},
  {path:'/search',component:BusinessSearchPage,meta:{title:'业务全局搜索'}},
  {path:'/workflow/definitions',component:()=>import('./views/WorkflowDefinitionPage.vue'),meta:{title:'流程定义'}},
  {path:'/workflow/monitor',component:()=>import('./views/WorkflowMonitorPage.vue'),meta:{title:'流程监控'}},
  {path:'/workflow/tasks',component:()=>import('./views/WorkflowTaskPage.vue'),meta:{title:'我的待办'}},
  {path:'/resources/search',component:BusinessSearchPage,meta:{title:'业务全局搜索'}},
  {path:'/suppliers/exit-tasks',component:ExitTaskPage,meta:{title:'我的退出待办'}},
  {path:'/suppliers/exit-monitor',component:ExitMonitorPage,meta:{title:'退出处置监控'}},
  {path:'/suppliers/master',component:SupplierMasterPage,meta:{title:'供应商档案'}},
  {path:'/suppliers/blacklist',component:SupplierBlacklistPage,meta:{title:'供应商黑名单'}},
  {path:'/suppliers/admissions',component:SupplierAdmissionPage,meta:{title:'供应商准入'}},
  {path:'/suppliers/qualifications',component:SupplierQualificationPage,meta:{title:'资质证照'}},
  {path:'/projects/contracts',component:ContractProjectPage,meta:{title:'合同台账',tab:'contracts'}},
  {path:'/projects/ledger',component:()=>import('./views/ProjectEntryPage.vue'),meta:{title:'项目台账',tab:'projects'}},
  {path:'/resources/persons',component:SupplierResourcePage,meta:{title:'供应商人员',tab:'persons'}},
  {path:'/resources/assets',component:SupplierResourcePage,meta:{title:'车辆设备',tab:'assets'}},
  {path:'/safety/issues',component:SafetyIssuePage,meta:{title:'安全隐患整改'}},
  {path:'/safety/credentials',component:SafetyCredentialPage,meta:{title:'培训与作业凭证'}},
  {path:'/safety/attendance',component:SafetyAttendancePage,meta:{title:'现场出入'}},
  {path:'/quality/acceptances',component:()=>import('./views/QualityAcceptancePage.vue'),meta:{title:'质量验收'}},
  {path:'/quality/standards',component:QualityStandardPage,meta:{title:'质量标准'}},
  {path:'/quality/nonconformances',component:QualityNonconformancePage,meta:{title:'质量不符合项'}},
  {path:'/performance/evaluations',component:PerformanceEvaluationPage,meta:{title:'供应商绩效'}},
  {path:'/system/support-authorization',component:()=>import('./views/TenantSupportPage.vue'),meta:{title:'支持授权'}},
  {path:'/system/dictionaries',component:()=>import('./views/DictionaryPage.vue'),meta:{title:'字典管理'}},
  {path:'/system/settings',component:TenantSettingPage,meta:{title:'租户配置'}},
  {path:'/projects/site-ledger',component:()=>import('./views/SiteProjectPage.vue'),meta:{title:'场站项目工作区'}},
  {path:'/system/supplier-form',component:()=>import('./views/SupplierFormConfigurationPage.vue'),meta:{title:'字段与表单'}},
  {path:'/system/sites',component:()=>import('./views/SiteManagementPage.vue'),meta:{title:'场站管理'}},
  {path:'/system/site-preference',component:()=>import('./views/SitePreferencePage.vue'),meta:{title:'首选场站'}},
  {path:'/system/users',component:UserManagementPage,meta:{title:'用户管理'}},
  {path:'/system/roles',component:RoleManagementPage,meta:{title:'角色权限'}},
  {path:'/coming-soon',component:ComingSoonPage,meta:{title:'功能建设中'}},
  {path:'/:pathMatch(.*)*',component:ComingSoonPage,meta:{title:'功能建设中'}}
]});
