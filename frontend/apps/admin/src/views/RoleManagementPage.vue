<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import type { components } from '@ism/api-client';
import { useSessionStore } from '../stores/session';

type Role = components['schemas']['Role'];
type ScopeType = components['schemas']['DataScopeGrant']['scopeType'];
type ScopeForm = { resourceCode: string; scopeType: ScopeType; organizationIds: string[] };
const scopeLabels: Record<ScopeType, string> = {
  TENANT_ALL: '全租户',
  ORGANIZATION_SET: '指定组织',
  PROJECT_SET: '项目集合（暂无项目可配置）',
  OWNED: '本人负责',
  CREATED: '本人创建',
  NONE: '无数据权限',
};
const session = useSessionStore();
const roles = ref<Role[]>([]);
const roleKeyword = ref('');
const roleType = ref<'ALL' | 'BUILT_IN' | 'CUSTOM'>('ALL');
const activeFilter = ref({ keyword: '', type: 'ALL' });
const visibleRoles = computed(() => roles.value.filter(role => {
  const { keyword, type } = activeFilter.value;
  return (type === 'ALL' || role.builtIn === (type === 'BUILT_IN'))
    && (role.name.toLowerCase().includes(keyword) || role.code.toLowerCase().includes(keyword));
}));

function applyRoleFilter() {
  activeFilter.value = { keyword: roleKeyword.value.trim().toLowerCase(), type: roleType.value };
}

function resetRoleFilter() {
  roleKeyword.value = '';
  roleType.value = 'ALL';
  applyRoleFilter();
}
const catalog = ref<components['schemas']['RoleGrantCatalog']>();
const detail = ref<components['schemas']['RoleGrants']>();
const selectedId = ref('');
const busy = ref(false);
const loading = ref(false);
const detailLoading = ref(false);
const detailError = ref('');
const versionConflict = ref(false);
let detailRequest = 0;
const showCreate = ref(false);
const createForm = reactive({ code: '', name: '' });
const roleName = ref('');
const permissionCodes = ref<string[]>([]);
const fieldPermissionSet = computed(() => new Set(
  catalog.value?.permissions.filter(permission => permission.type === 'FIELD').map(permission => permission.code),
));
const actionOptions = computed(() => (catalog.value?.permissionCodes ?? []).filter(code => !fieldPermissionSet.value.has(code)));
const fieldOptions = computed(() => (catalog.value?.permissionCodes ?? []).filter(code => fieldPermissionSet.value.has(code)));
const actionPermissions = computed({
  get: () => permissionCodes.value.filter(code => !fieldPermissionSet.value.has(code)),
  set: (codes: string[]) => { permissionCodes.value = [...codes, ...fieldPermissions.value]; },
});
const fieldPermissions = computed({
  get: () => permissionCodes.value.filter(code => fieldPermissionSet.value.has(code)),
  set: (codes: string[]) => { permissionCodes.value = [...actionPermissions.value, ...codes]; },
});

const menuCodes = ref<string[]>([]);
const scopes = ref<ScopeForm[]>([]);
const selectedRole = computed(() => roles.value.find(role => role.id === selectedId.value));
const canManage = computed(() => catalog.value?.canManage === true);
const editable = computed(() => canManage.value && !!detail.value && detail.value.role.status === 'ACTIVE' && !detail.value.role.builtIn);
const hasUnsavedChanges = computed(() => {
  const saved = detail.value;
  if (!editable.value || !saved) return false;
  return roleName.value.trim() !== saved.role.name
    || JSON.stringify(permissionCodes.value) !== JSON.stringify(saved.permissionCodes)
    || JSON.stringify(menuCodes.value) !== JSON.stringify(saved.menuCodes)
    || JSON.stringify(scopes.value) !== JSON.stringify(saved.dataScopes.map(row => ({
      resourceCode: row.resourceCode, scopeType: row.scopeType, organizationIds: row.organizationIds,
    })));
});

async function withDiscardConfirmation(action: () => void | Promise<void>) {
  if (hasUnsavedChanges.value) {
    try {
      await ElMessageBox.confirm('继续操作会丢弃当前角色尚未保存的修改。', '放弃未保存的修改？', {
        type: 'warning', confirmButtonText: '放弃修改', cancelButtonText: '继续编辑',
      });
    } catch {
      return;
    }
  }
  await action();
}

const navigationPermissionMissing = computed(() => menuCodes.value.length > 0 && !permissionCodes.value.includes('iam:menu:view'));
const permissionLabel = (code: string) => {
  const row = catalog.value?.permissions.find(item => item.code === code);
  return row ? `${row.name}（${code}）` : code;
};
const menuLabel = (code: string) => {
  const row = catalog.value?.menus.find(item => item.code === code);
  return row ? `${row.name}（${code}）` : code;
};

function resetForm(value: components['schemas']['RoleGrants']) {
  roleName.value = value.role.name;
  permissionCodes.value = [...value.permissionCodes];
  menuCodes.value = [...value.menuCodes];
  scopes.value = value.dataScopes.map(row => ({
    resourceCode: row.resourceCode, scopeType: row.scopeType, organizationIds: [...row.organizationIds],
  }));
}

async function loadRoles(preferredId = selectedId.value) {
  loading.value = true;
  try {
    const [roleResult, catalogResult] = await Promise.all([
      session.client.GET('/access/roles'), session.client.GET('/access/role-grant-catalog'),
    ]);
    if (roleResult.error || catalogResult.error) throw new Error('角色或授权目录加载失败，请检查角色查看权限');
    roles.value = roleResult.data.data;
    catalog.value = catalogResult.data.data;
    const nextId = roles.value.find(role => role.id === preferredId)?.id ?? roles.value[0]?.id ?? '';
    await selectRole(nextId);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '角色加载失败');
  } finally { loading.value = false; }
}

async function selectRole(id: string) {
  const request = ++detailRequest;
  selectedId.value = id;
  detail.value = undefined;
  detailError.value = '';
  detailLoading.value = !!id;
  if (!id) return;
  try {
    const { data, error } = await session.client.GET('/access/roles/{id}/grants', { params: { path: { id } } });
    if (request !== detailRequest) return;
    if (error) throw new Error(error.error.message);
    detail.value = data.data;
    versionConflict.value = false;
    resetForm(data.data);
  } catch (error) {
    if (request === detailRequest) {
      detailError.value = error instanceof Error ? error.message : '角色授权加载失败';
    }
  } finally {
    if (request === detailRequest) detailLoading.value = false;
  }
}

async function createRole() {
  if (!canManage.value) return;
  createForm.code = createForm.code.trim().toUpperCase();
  createForm.name = createForm.name.trim();
  if (!/^[A-Z][A-Z0-9_]{1,63}$/.test(createForm.code) || !createForm.name || createForm.name.length > 100) {
    ElMessage.warning('角色编码须为 2–64 位大写字母、数字或下划线，名称不能超过 100 字'); return;
  }
  busy.value = true;
  try {
    const { data, error } = await session.client.POST('/access/roles', {
      params: { header: { 'Idempotency-Key': crypto.randomUUID() } }, body: { ...createForm },
    });
    if (error) throw new Error(error.error.message);
    showCreate.value = false;
    createForm.code = ''; createForm.name = '';
    await loadRoles(data.data.id);
    ElMessage.success('角色已创建，请配置权限、菜单和数据范围');
  } catch (error) { ElMessage.error(error instanceof Error ? error.message : '创建失败'); }
  finally { busy.value = false; }
}

function applySavedRole(role: Role) {
  roles.value = roles.value.map(row => row.id === role.id ? role : row);
}

async function saveName() {
  if (busy.value || versionConflict.value || !editable.value || !detail.value) return;
  const name = roleName.value.trim();
  if (!name || name.length > 100) { ElMessage.warning('请输入不超过 100 字的角色名称'); return; }
  busy.value = true;
  try {
    const { data, error, response } = await session.client.PUT('/access/roles/{id}', {
      params: { path: { id: detail.value.role.id }, header: { 'Idempotency-Key': crypto.randomUUID() } },
      body: { name, version: detail.value.role.version },
    });
    if (response.status === 409) {
      versionConflict.value = true;
      return;
    }
    if (error) throw new Error(error.error.message);
    const role = data.data;
    detail.value = { ...detail.value, role };
    applySavedRole(role);
    roleName.value = role.name;
    ElMessage.success('角色名称已更新');
  } catch (error) { ElMessage.error(error instanceof Error ? error.message : '保存失败'); }
  finally { busy.value = false; }
}

async function saveGrants() {
  if (busy.value || versionConflict.value || !editable.value || !detail.value || !catalog.value) return;
  const resourceCodes = scopes.value.map(row => row.resourceCode);
  if (scopes.value.length === 0 || resourceCodes.some(code => !code) || new Set(resourceCodes).size !== resourceCodes.length) {
    ElMessage.warning('至少配置一个数据范围，且资源不能重复'); return;
  }
  if (permissionCodes.value.some(code => !catalog.value?.permissionCodes.includes(code)) ||
      menuCodes.value.some(code => !catalog.value?.menuCodes.includes(code))) {
    ElMessage.warning('权限或菜单代码不在有效目录中，请刷新后重试'); return;
  }
  const dataScopes = scopes.value.map(row => ({
    resourceCode: row.resourceCode, scopeType: row.scopeType,
    organizationIds: row.organizationIds,
  }));
  if (dataScopes.some(row => (row.scopeType === 'ORGANIZATION_SET') !== (row.organizationIds.length > 0))) {
    ElMessage.warning('仅组织集合范围需填写组织 ID，且至少填写一个'); return;
  }
  const navigationWarning = navigationPermissionMissing.value ? '当前未授予 iam:menu:view，用户登录后侧栏菜单接口会返回 403。' : '';
  busy.value = true;
  try { await ElMessageBox.confirm(`授权将整体替换。请核对权限、菜单和每个资源的数据范围；已登录用户的有效权限可能立即变化。${navigationWarning}`, '确认替换角色授权', { type: 'warning' }); }
  catch { busy.value = false; return; }
  try {
    const { data, error, response } = await session.client.PUT('/access/roles/{id}/grants', {
      params: { path: { id: detail.value.role.id }, header: { 'Idempotency-Key': crypto.randomUUID() } },
      body: { version: detail.value.role.version, permissionCodes: permissionCodes.value,
        menuCodes: menuCodes.value, dataScopes },
    });
    if (response.status === 409) {
      versionConflict.value = true;
      return;
    }
    if (error) throw new Error(error.error.message);
    const role = data.data;
    detail.value = {
      role, permissionCodes: [...permissionCodes.value], menuCodes: [...menuCodes.value],
      dataScopes: dataScopes.map(row => ({ ...row, organizationIds: [...row.organizationIds] })),
    };
    applySavedRole(role);
    ElMessage.success('角色授权已更新');
  } catch (error) { ElMessage.error(error instanceof Error ? error.message : '授权失败'); }
  finally { busy.value = false; }
}

onMounted(() => { void loadRoles(); });
</script>

<template>
  <div class="role-page">
    <div class="page-heading"><div><h1>角色权限</h1><p>按当前租户配置角色；内置角色只读，授权变更需按版本确认。</p></div>
      <div><el-button :loading="loading" :disabled="busy || detailLoading" @click="withDiscardConfirmation(() => loadRoles())">刷新</el-button><el-button type="primary" :disabled="!canManage || busy || loading" @click="withDiscardConfirmation(() => { showCreate = true; })">新建角色</el-button></div>
    </div>
    <div class="role-layout">
      <el-card class="role-list" shadow="never"><template #header>租户角色</template>
        <el-form class="role-filters" label-position="top" @submit.prevent="applyRoleFilter">
          <el-form-item label="角色名称或编码">
            <el-input v-model="roleKeyword" clearable />
          </el-form-item>
          <el-form-item label="角色类型">
            <el-select v-model="roleType">
              <el-option label="全部" value="ALL" />
              <el-option label="内置" value="BUILT_IN" />
              <el-option label="自定义" value="CUSTOM" />
            </el-select>
          </el-form-item>
          <div class="role-filter-actions">
            <el-button type="primary" native-type="submit" :disabled="loading">查询</el-button>
            <el-button :disabled="loading" @click="resetRoleFilter">重置</el-button>
            <span v-if="catalog && !loading" role="status">匹配 {{ visibleRoles.length }} 个角色</span>
          </div>
        </el-form>
        <el-table :data="visibleRoles" v-loading="loading" row-key="id" highlight-current-row :current-row-key="selectedId">
          <template #empty>
            {{ loading ? '正在加载角色' : !catalog ? '角色列表不可用，请刷新' : roles.length ? '没有匹配的角色，请调整条件或重置筛选' : '当前租户暂无角色' }}
          </template>
          <el-table-column label="名称" min-width="140">
            <template #default="{ row }">
              <el-button link type="primary" :disabled="busy || loading" @click="withDiscardConfirmation(() => selectRole(row.id))">{{ row.name }}</el-button>
            </template>
          </el-table-column><el-table-column prop="code" label="编码" min-width="140" />
          <el-table-column label="类型" width="90"><template #default="{row}">{{row.builtIn?'内置':'自定义'}}</template></el-table-column>
        </el-table>
      </el-card>
      <el-card class="role-detail" shadow="never" v-loading="loading || detailLoading"><template #header>{{selectedRole?.name || '选择角色'}}</template>
        <template v-if="detail">
          <el-alert v-if="!canManage" type="info" :closable="false" title="当前账号仅可查看角色授权" />
          <el-alert v-if="detail.role.builtIn" type="info" :closable="false" title="内置角色不可修改授权" />
          <el-alert v-if="hasUnsavedChanges" type="warning" :closable="false" title="当前角色有未保存的修改" />
          <div v-if="versionConflict" class="role-conflict">
            <el-alert
              type="warning"
              :closable="false"
              title="角色版本已变化"
              description="当前修改仍在表单中。请读取最新版本核对后再保存。"
            />
            <el-button class="retry-detail" :disabled="loading || busy" @click="withDiscardConfirmation(() => loadRoles())">
              读取最新版本
            </el-button>
          </div>
          <el-form label-position="top" class="role-form">
            <el-form-item label="角色编码"><el-input :model-value="detail.role.code" disabled /></el-form-item>
            <el-form-item label="角色名称"><div class="inline-field"><el-input v-model="roleName" :disabled="!editable||busy" maxlength="100" /><el-button :disabled="!editable || busy || versionConflict" @click="saveName">保存名称</el-button></div></el-form-item>
            <el-form-item label="操作权限"><el-select v-model="actionPermissions" multiple filterable collapse-tags :disabled="!editable||busy" style="width:100%" placeholder="搜索操作权限"><el-option v-for="code in actionOptions" :key="code" :label="permissionLabel(code)" :value="code" /></el-select></el-form-item>
            <el-form-item v-if="fieldOptions.length || fieldPermissions.length" label="字段权限"><el-select v-model="fieldPermissions" multiple filterable collapse-tags :disabled="!editable||busy" style="width:100%" placeholder="搜索字段权限"><el-option v-for="code in fieldOptions" :key="code" :label="permissionLabel(code)" :value="code" /></el-select></el-form-item>
            <el-form-item label="可见菜单"><el-select v-model="menuCodes" multiple filterable collapse-tags :disabled="!editable||busy" style="width:100%" placeholder="搜索菜单名称或代码"><el-option v-for="code in catalog?.menuCodes || []" :key="code" :label="menuLabel(code)" :value="code" /></el-select></el-form-item>
            <el-alert v-if="navigationPermissionMissing" type="warning" :closable="false" title="当前角色缺少 iam:menu:view；即使配置了菜单代码，登录后的侧栏菜单接口仍会返回 403。" />
            <div class="section-title">数据范围 <el-button link type="primary" :disabled="!editable||busy" @click="scopes.push({resourceCode:'',scopeType:'NONE',organizationIds:[]})">新增资源</el-button></div>
            <div v-for="(scope,index) in scopes" :key="index" class="scope-row">
              <el-form-item label="业务资源">
                <el-select v-model="scope.resourceCode" filterable :disabled="!editable || busy" placeholder="请选择资源">
                  <el-option v-for="code in catalog?.resourceCodes || []" :key="code" :label="code" :value="code" />
                </el-select>
              </el-form-item>
              <el-form-item label="范围类型">
                <el-select v-model="scope.scopeType" :disabled="!editable || busy"
                  @change="(type: ScopeType) => { if (type !== 'ORGANIZATION_SET') scope.organizationIds = []; }">
                  <el-option v-for="(label, type) in scopeLabels" :key="type" :label="label" :value="type" />
                </el-select>
              </el-form-item>
              <el-form-item v-if="scope.scopeType === 'ORGANIZATION_SET'" label="授权组织" required>
                <el-select v-model="scope.organizationIds" multiple filterable collapse-tags
                  :disabled="!editable || busy" placeholder="请选择有效组织">
                  <el-option v-for="org in catalog?.organizations || []" :key="org.id" :label="`${org.name}（${org.code}）`" :value="org.id" />
                </el-select>
              </el-form-item>
              <el-button class="scope-remove" :disabled="!editable || busy" @click="scopes.splice(index, 1)">移除</el-button>
            </div>
            <p class="help">数据范围为授权原始配置；实际可见数据仍由各业务接口复核。组织集合仅可选择当前租户有效组织。</p>
            <el-button type="primary" :loading="busy" :disabled="!editable || versionConflict || scopes.length === 0" @click="saveGrants">保存授权</el-button>
          </el-form>
        </template>
        <div v-else-if="detailError" role="alert">
          <el-alert type="error" title="角色授权读取失败" :description="detailError" :closable="false" />
          <el-button class="retry-detail" @click="selectRole(selectedId)">重试读取授权</el-button>
        </div>
        <el-empty v-else-if="!detailLoading && !loading" description="请选择角色查看授权" />
      </el-card>
    </div>
    <el-dialog v-model="showCreate" title="新建租户角色" width="480px"><el-form label-position="top"><el-form-item label="角色编码"><el-input v-model="createForm.code" placeholder="例如 QUALITY_REVIEWER" /></el-form-item><el-form-item label="角色名称"><el-input v-model="createForm.name" maxlength="100" /></el-form-item></el-form><template #footer><el-button @click="showCreate=false">取消</el-button><el-button type="primary" :loading="busy" @click="createRole">创建</el-button></template></el-dialog>
  </div>
</template>

<style scoped>
.role-filters { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 0 12px; }
.role-filter-actions { grid-column: 1 / -1; display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin-bottom: 12px; }
.role-filter-actions .el-button + .el-button { margin-left: 0; }
.scope-row .el-form-item { min-width: 0; margin-bottom: 0; }
.scope-remove { align-self: end; justify-self: start; grid-column: -2 / -1; }
.role-conflict { margin-top: 12px; }
.retry-detail { margin-top: 12px; }
.role-page{padding:24px;max-width:1600px;margin:auto}.page-heading{display:flex;justify-content:space-between;gap:20px;align-items:start;margin-bottom:20px}.page-heading h1{margin:0 0 6px;font-size:24px}.page-heading p,.help{color:#657580;font-size:13px}.role-layout{display:grid;grid-template-columns:minmax(330px,40%) minmax(500px,1fr);gap:16px}.role-form{padding-top:12px}.inline-field{display:flex;width:100%;gap:8px}.inline-field .el-input{flex:1}.section-title{display:flex;align-items:center;gap:12px;font-weight:600;margin:8px 0}.scope-row{display:grid;grid-template-columns:1.2fr 1fr 1.2fr auto;gap:8px;margin-bottom:8px}@media(max-width:1000px){.role-layout{grid-template-columns:1fr}.scope-row{grid-template-columns:1fr 1fr}.page-heading{flex-wrap:wrap}}
</style>
