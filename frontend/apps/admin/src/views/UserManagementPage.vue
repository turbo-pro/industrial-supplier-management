<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import type { components } from '@ism/api-client';
import { useSessionStore } from '../stores/session';
import BatchUserRoles from '../components/BatchUserRoles.vue';

const session = useSessionStore();
const users = ref<components['schemas']['AccessUser'][]>([]);
const selectedRows = ref<components['schemas']['AccessUser'][]>([]);
const roles = ref<components['schemas']['Role'][]>([]);
type UserStatus = components['schemas']['AccessUser']['status'];
const statusLabels: Record<UserStatus, string> = { ACTIVE: '启用', SUSPENDED: '暂停', DISABLED: '停用' };
const filters = reactive({ keyword: '', status: undefined as UserStatus | undefined, roleId: undefined as string | undefined });
const userTable = ref<{ clearSelection: () => void }>();
const visibleUsers = computed(() => {
  const term = filters.keyword.trim().toLowerCase();
  return users.value.filter(user => (!term || user.username.toLowerCase().includes(term)
    || user.displayName.toLowerCase().includes(term))
    && (!filters.status || user.status === filters.status)
    && (!filters.roleId || user.roleIds.includes(filters.roleId)));
});
watch(filters, () => {
  selectedRows.value = [];
  userTable.value?.clearSelection();
}, { flush: 'sync' });

function resetFilters() {
  Object.assign(filters, { keyword: '', status: undefined, roleId: undefined });
}

const loading = ref(false);
const saving = ref(false);
const detailOpen = ref(false);
const detailId = ref<string>();
const detailUser = computed(() => users.value.find(user => user.id === detailId.value));
function openDetail(userId: string) {
  detailId.value = userId;
  detailOpen.value = true;
}
watch(() => session.accessToken, () => {
  detailOpen.value = false;
  detailId.value = undefined;
});
function displayLockUntil(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('zh-CN', { hour12: false });
}

const showCreate = ref(false);
const showRoles = ref(false);
const showReset = ref(false);
const showLock = ref(false);
const selectedUser = ref<components['schemas']['AccessUser'] | null>(null);
const resetTarget = ref<components['schemas']['AccessUser'] | null>(null);
const lockTarget = ref<components['schemas']['AccessUser'] | null>(null);
const nextLocked = ref(false);
const lockReason = ref('');
const temporaryPassword = ref('');
const editRoleIds = ref<string[]>([]);
const rolePreview = ref<components['schemas']['AccessRoleImpactPreview'] | null>(null);
const previewing = ref(false);
const previewMatches = computed(() => !!rolePreview.value && !!selectedUser.value
  && rolePreview.value.userId === selectedUser.value.id && rolePreview.value.version === selectedUser.value.version
  && rolePreview.value.proposedRoleIds.length === editRoleIds.value.length
  && editRoleIds.value.every(id => rolePreview.value?.proposedRoleIds.includes(id)));
watch(editRoleIds, () => { rolePreview.value = null; }, { deep: true });
const roleName = (id: string) => roles.value.find(role => role.id === id)?.name ?? `未知角色 (${id})`;
const scopeDescription = (grant: components['schemas']['AccessRoleScopeGrant']) =>
  `${roleName(grant.roleId)} / ${grant.resourceCode} / ${grant.scopeType}${grant.organizationIds.length ? ` / 组织 ${grant.organizationIds.join('、')}` : ''}`;
const form = reactive({ username: '', displayName: '', initialPassword: '', primaryOrganizationId: '', roleIds: [] as string[] });
const canReset = computed(() => {
  const adminRole = roles.value.find(role => role.code === 'TENANT_ADMIN' && role.status === 'ACTIVE');
  return !!adminRole && !!users.value.find(user => user.id === session.actorId)?.roleIds.includes(adminRole.id);
});
const strongPassword = (value: string) => value.length >= 12 && value.length <= 128 && /[A-Z]/.test(value)
  && /[a-z]/.test(value) && /[0-9]/.test(value) && /[^\p{L}\p{N}]/u.test(value);

async function load() {
  loading.value = true;
  try {
    const [userResult, roleResult] = await Promise.all([
      session.client.GET('/access/users'), session.client.GET('/access/roles'),
    ]);
    if (userResult.error) throw new Error('用户列表加载失败');
    users.value = userResult.data.data;
    selectedRows.value = [];
    if (roleResult.error) { roles.value = []; ElMessage.warning('角色列表无权限或加载失败，暂不能创建或编辑用户角色'); }
    else roles.value = roleResult.data.data;
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '用户列表加载失败');
  } finally {
    loading.value = false;
  }
}

async function createUser() {
  if (!/^[a-zA-Z][a-zA-Z0-9._-]{2,99}$/.test(form.username) || !form.displayName.trim() ||
      !strongPassword(form.initialPassword) || !form.primaryOrganizationId || form.roleIds.length === 0) {
    ElMessage.warning('请填写有效账号、符合复杂度要求的初始密码、主组织和角色');
    return;
  }
  saving.value = true;
  try {
    const { error } = await session.client.POST('/access/users', {
      params: { header: { 'Idempotency-Key': crypto.randomUUID() } },
      body: { username: form.username, displayName: form.displayName,
        initialPassword: form.initialPassword, primaryOrganizationId: form.primaryOrganizationId,
        roleIds: form.roleIds },
    });
    if (error) throw new Error(error.error.message);
    showCreate.value = false;
    form.username = ''; form.displayName = ''; form.initialPassword = ''; form.primaryOrganizationId = ''; form.roleIds = [];
    ElMessage.success('用户已创建，首次登录须修改密码；请通过安全渠道交付初始密码');
    await load();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '创建失败，请刷新核对结果');
  } finally {
    saving.value = false;
  }
}

async function changeStatus(user: components['schemas']['AccessUser']) {
  const status = user.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE';
  try {
    await ElMessageBox.confirm(`确认${status === 'DISABLED' ? '停用' : '恢复'}账号 ${user.username}？${status === 'DISABLED' ? '已登录会话将立即失效。' : ''}`, '账号状态变更', { type: 'warning' });
  } catch { return; }
  saving.value = true;
  try {
    const { error, response } = await session.client.PUT('/access/users/{id}/status', {
      params: { path: { id: user.id }, header: { 'Idempotency-Key': crypto.randomUUID() } },
      body: { status, version: user.version },
    });
    if (error) {
      ElMessage.error(response.status === 409 ? '账号状态或版本已变化，请刷新后重试' : error.error.message);
      await load();
      return;
    }
    ElMessage.success(status === 'DISABLED' ? '账号已停用' : '账号已恢复');
    await load();
  } catch {
    ElMessage.error('操作结果不确定，请刷新核对');
  } finally {
    saving.value = false;
  }
}

async function batchStatus(status: 'ACTIVE' | 'DISABLED') {
  const targets = selectedRows.value.filter(user => user.status !== status && user.id !== session.actorId);
  if (!targets.length || targets.length > 100) { ElMessage.warning('请勾选 1–100 个需要变更状态的账号'); return; }
  const action = status === 'DISABLED' ? '停用' : '恢复';
  try {
    await ElMessageBox.confirm(`确认批量${action} ${targets.length} 个账号？${targets.map(user => user.username).join('、')}。整批成功或整批回滚；${status === 'DISABLED' ? '停用将使旧会话失效。' : '恢复不会使已失效的旧会话重新有效。'}`, `批量${action}账号`, { type: 'warning' });
  } catch { return; }
  saving.value = true;
  try {
    const { error, response } = await session.client.PUT('/access/users/batch-status', {
      params: { header: { 'Idempotency-Key': crypto.randomUUID() } },
      body: { status, targets: targets.map(user => ({ id: user.id, version: user.version })) },
    });
    if (error) {
      ElMessage.error(response.status === 409 ? '有账号版本或状态已变化，整批未执行；请刷新后重试' : error.error.message);
      await load(); return;
    }
    ElMessage.success(`已${action} ${targets.length} 个账号`);
    await load();
  } catch { ElMessage.error('操作结果不确定，请刷新核对，避免直接重复提交'); }
  finally { saving.value = false; }
}

function openRoles(user: components['schemas']['AccessUser']) {
  selectedUser.value = user;
  editRoleIds.value = [...user.roleIds];
  rolePreview.value = null;
  showRoles.value = true;
}

async function previewRoles() {
  const user = selectedUser.value;
  rolePreview.value = null;
  if (!user || editRoleIds.value.length === 0) { ElMessage.warning('至少保留一个角色'); return; }
  previewing.value = true;
  try {
    const { data, error, response } = await session.client.GET('/access/users/{id}/role-impact', {
      params: { path: { id: user.id }, query: { roleIds: editRoleIds.value, version: user.version } },
    });
    if (error) {
      ElMessage.error(response.status === 409 ? '用户版本已变化，请刷新后重试' : error.error.message);
      if (response.status === 409) { showRoles.value = false; await load(); }
      return;
    }
    if (selectedUser.value?.id === user.id && selectedUser.value.version === user.version
        && editRoleIds.value.length === data.data.proposedRoleIds.length
        && editRoleIds.value.every(id => data.data.proposedRoleIds.includes(id))) rolePreview.value = data.data;
  } catch { ElMessage.error('获取角色影响预览失败，请稍后重试'); }
  finally { previewing.value = false; }
}

async function saveRoles() {
  const user = selectedUser.value;
  if (!user || editRoleIds.value.length === 0) { ElMessage.warning('至少保留一个角色'); return; }
  if (!previewMatches.value || !rolePreview.value?.canApply) { ElMessage.warning('请先查看可执行的角色影响预览'); return; }
  if (editRoleIds.value.some(id => roles.value.find(role => role.id === id)?.status !== 'ACTIVE')) {
    ElMessage.warning('请移除已停用或未知角色后再保存'); return;
  }
  saving.value = true;
  try {
    const { error, response } = await session.client.PUT('/access/users/{id}/roles', {
      params: { path: { id: user.id }, header: { 'Idempotency-Key': crypto.randomUUID() } },
      body: { roleIds: editRoleIds.value, version: user.version },
    });
    if (error) {
      ElMessage.error(response.status === 409 ? '角色或用户版本已变化，请刷新后重试' : error.error.message);
      await load();
      return;
    }
    showRoles.value = false;
    if (user.id === session.actorId) {
      ElMessage.warning('当前账号的角色已变化，请重新登录');
      session.logout();
    } else {
      await load();
      ElMessage.success('角色已更新，目标用户原会话已失效');
    }
  } catch {
    ElMessage.error('操作结果不确定，请刷新核对');
  } finally {
    saving.value = false;
  }
}

function openReset(user: components['schemas']['AccessUser']) {
  resetTarget.value = user;
  temporaryPassword.value = '';
  showReset.value = true;
}

async function resetPassword() {
  const user = resetTarget.value;
  if (!user || !strongPassword(temporaryPassword.value)) {
    ElMessage.warning('临时密码需 12–128 位，包含大小写字母、数字和特殊字符');
    return;
  }
  saving.value = true;
  try {
    const { error, response } = await session.client.PUT('/access/users/{id}/password-reset', {
      params: { path: { id: user.id }, header: { 'Idempotency-Key': crypto.randomUUID() } },
      body: { temporaryPassword: temporaryPassword.value, version: user.version },
    });
    if (error) {
      ElMessage.error(response.status === 409 ? '用户版本已变化或不能重置当前账号，请刷新后重试' : error.error.message);
      await load();
      return;
    }
    temporaryPassword.value = '';
    showReset.value = false;
    await load();
    ElMessage.success('密码已重置，旧会话已失效；请通过安全渠道交付临时密码');
  } catch {
    ElMessage.error('操作结果不确定，请刷新核对；不要重复发送临时密码');
  } finally {
    saving.value = false;
  }
}

function openLock(user: components['schemas']['AccessUser']) {
  lockTarget.value = user;
  nextLocked.value = !user.manualLocked && !user.automaticLockedUntil;
  lockReason.value = '';
  showLock.value = true;
}

async function changeLoginLock() {
  const user = lockTarget.value;
  if (!user || !lockReason.value.trim() || lockReason.value.trim().length > 500) {
    ElMessage.warning('请填写 1–500 字的操作原因');
    return;
  }
  saving.value = true;
  try {
    const { error, response } = await session.client.PUT('/access/users/{id}/login-lock', {
      params: { path: { id: user.id }, header: { 'Idempotency-Key': crypto.randomUUID() } },
      body: { locked: nextLocked.value, reason: lockReason.value.trim(), version: user.version },
    });
    if (error) {
      ElMessage.error(response.status === 409 ? '锁定状态或用户版本已变化，请刷新后重试' : error.error.message);
      await load();
      return;
    }
    showLock.value = false;
    lockReason.value = '';
    await load();
    ElMessage.success(nextLocked.value ? '登录已锁定，旧会话已失效' : '登录锁定已解除，账号状态未改变');
  } catch {
    ElMessage.error('操作结果不确定，请刷新核对');
  } finally {
    saving.value = false;
  }
}

onMounted(load);
</script>

<template>
  <div class="page">
    <div class="page-heading"><div><h1>用户管理</h1><p>账号状态由后端按租户、权限和版本校验；不能停用自己或最后一名有效租户管理员。</p></div><div><el-button :loading="loading" @click="load">刷新</el-button><el-button type="primary" @click="showCreate=true">新建用户</el-button></div></div>
    <el-form label-position="top" class="user-filters" @submit.prevent>
      <el-form-item label="用户名或姓名">
        <el-input v-model="filters.keyword" aria-label="筛选用户名或姓名" clearable maxlength="100" />
      </el-form-item>
      <el-form-item label="账号状态">
        <el-select v-model="filters.status" clearable aria-label="筛选账号状态" placeholder="全部状态">
          <el-option v-for="(label, value) in statusLabels" :key="value" :label="label" :value="value" />
        </el-select>
      </el-form-item>
      <el-form-item label="角色">
        <el-select v-model="filters.roleId" clearable filterable aria-label="筛选角色" placeholder="全部角色">
          <el-option v-for="role in roles" :key="role.id" :label="role.name" :value="role.id" />
        </el-select>
      </el-form-item>
      <el-button :disabled="!filters.keyword && !filters.status && !filters.roleId" @click="resetFilters">重置筛选</el-button>
    </el-form>
    <p v-if="!loading && users.length" role="status">显示 {{ visibleUsers.length }} / {{ users.length }} 个账号</p>
    <div class="batch-actions"><span>已选择 {{selectedRows.length}} 个账号（单次最多 100 个）</span><el-button :disabled="saving||!selectedRows.some(user=>user.status==='ACTIVE')" @click="batchStatus('DISABLED')">批量停用</el-button><el-button :disabled="saving||!selectedRows.some(user=>user.status==='DISABLED')" @click="batchStatus('ACTIVE')">批量恢复</el-button><BatchUserRoles :users="selectedRows" :roles="roles" :busy="saving || loading" @changed="load"/></div>
    <el-card shadow="never" v-loading="loading">
      <el-table ref="userTable" :data="visibleUsers" :empty-text="users.length ? '没有符合条件的账号' : '暂无账号'" row-key="id" @selection-change="(rows: components['schemas']['AccessUser'][]) => selectedRows=rows">
        <el-table-column type="selection" width="48" :selectable="(row: components['schemas']['AccessUser']) => row.id!==session.actorId"/>
        <el-table-column prop="username" label="用户名" min-width="180"/>
        <el-table-column prop="displayName" label="姓名" min-width="180"/>
        <el-table-column label="角色" min-width="220"><template #default="{row}">{{row.roleIds.map(roleName).join('、') || '未分配'}}</template></el-table-column>
        <el-table-column label="状态" width="120"><template #default="{row}"><el-tag :type="row.status==='ACTIVE'?'success':'info'">{{ statusLabels[row.status as UserStatus] }}</el-tag></template></el-table-column>
        <el-table-column label="登录锁" min-width="170"><template #default="{row}"><el-tag v-if="row.manualLocked" type="danger">手工锁定</el-tag><el-tag v-else-if="row.automaticLockedUntil" type="warning">临时锁定</el-tag><span v-else>未锁定</span><div v-if="row.manualLocked&&row.manualLockReason" class="muted">{{row.manualLockReason}}</div></template></el-table-column>
        <el-table-column label="首次改密" width="120"><template #default="{row}">{{row.passwordChangeRequired?'待完成':'已完成'}}</template></el-table-column>
        <el-table-column label="操作" width="420"><template #default="{row}"><el-button link type="primary" :aria-label="`查看账号 ${row.username} 的详情`" @click="openDetail(row.id)">详情</el-button><el-button link :disabled="saving||roles.length===0" @click="openRoles(row)">编辑角色</el-button><el-button link :disabled="saving||!canReset||row.id===session.actorId" @click="openReset(row)">重置密码</el-button><el-button link :disabled="saving||!canReset||row.id===session.actorId" @click="openLock(row)">{{row.manualLocked||row.automaticLockedUntil?'解锁登录':'锁定登录'}}</el-button><el-button link :type="row.status==='ACTIVE'?'danger':'primary'" :disabled="saving||row.id===session.actorId" @click="changeStatus(row)">{{row.status==='ACTIVE'?'停用':'恢复'}}</el-button></template></el-table-column>
      </el-table>
    </el-card>
    <el-dialog v-model="detailOpen" append-to-body title="账号详情" width="min(520px, calc(100vw - 32px))">
      <el-descriptions v-if="detailUser" :column="1" border>
        <el-descriptions-item label="用户名">{{ detailUser.username }}</el-descriptions-item>
        <el-descriptions-item label="姓名">{{ detailUser.displayName }}</el-descriptions-item>
        <el-descriptions-item label="账号状态">{{ statusLabels[detailUser.status] }}</el-descriptions-item>
        <el-descriptions-item label="已分配角色">{{ detailUser.roleIds.map(roleName).join('、') || '未分配' }}</el-descriptions-item>
        <el-descriptions-item label="首次改密">{{ detailUser.passwordChangeRequired ? '待完成' : '已完成' }}</el-descriptions-item>
        <el-descriptions-item label="登录锁">
          {{ detailUser.manualLocked ? '手工锁定' : detailUser.automaticLockedUntil ? '临时锁定' : '未锁定' }}
        </el-descriptions-item>
        <el-descriptions-item v-if="detailUser.manualLocked && detailUser.manualLockReason" label="手工锁定原因">
          {{ detailUser.manualLockReason }}
        </el-descriptions-item>
        <el-descriptions-item v-if="detailUser.automaticLockedUntil" label="临时锁定截止">
          {{ displayLockUntil(detailUser.automaticLockedUntil) }}
        </el-descriptions-item>
      </el-descriptions>
      <p v-else>账号信息不可用，请关闭后刷新列表。</p>
      <template #footer><el-button @click="detailOpen = false">关闭详情</el-button></template>
    </el-dialog>
    <el-dialog v-model="showCreate" title="新建租户用户" width="560px" @closed="form.initialPassword=''">
      <el-alert title="初始密码仅用于首次登录，创建后须修改；请通过安全渠道交付，不要在消息或日志中明文传播。" type="info" :closable="false"/>
      <el-form label-position="top" style="margin-top:16px">
        <el-form-item label="用户名"><el-input v-model="form.username" maxlength="100"/></el-form-item>
        <el-form-item label="姓名"><el-input v-model="form.displayName" maxlength="100"/></el-form-item>
        <el-form-item label="初始密码"><el-input v-model="form.initialPassword" type="password" show-password autocomplete="new-password" maxlength="128"/></el-form-item>
        <el-form-item label="主组织"><el-select v-model="form.primaryOrganizationId" filterable style="width:100%"><el-option v-for="org in session.organizationOptions" :key="org.id" :label="org.label" :value="org.id"/></el-select></el-form-item>
        <el-form-item label="角色"><el-select v-model="form.roleIds" multiple filterable style="width:100%"><el-option v-for="role in roles.filter(item=>item.status==='ACTIVE')" :key="role.id" :label="role.name" :value="role.id"/></el-select></el-form-item>
      </el-form>
      <template #footer><el-button @click="showCreate=false">取消</el-button><el-button type="primary" :loading="saving" :disabled="!roles.some(role=>role.status==='ACTIVE')" @click="createUser">创建</el-button></template>
    </el-dialog>
    <el-dialog v-model="showRoles" :title="`编辑 ${selectedUser?.username ?? ''} 的角色`" width="760px" @closed="rolePreview=null">
      <el-alert title="保存后该用户的旧登录会话立即失效；修改自己的角色后需重新登录。不能移除最后一名有效租户管理员的管理员角色。" type="warning" :closable="false"/>
      <el-form label-position="top" style="margin-top:16px"><el-form-item label="已分配角色"><el-select v-model="editRoleIds" multiple filterable style="width:100%"><el-option v-for="role in roles" :key="role.id" :label="`${role.name}${role.status==='ACTIVE'?'':'（已停用）'}`" :value="role.id" :disabled="role.status!=='ACTIVE'"/></el-select></el-form-item></el-form>
      <div v-if="rolePreview" class="role-impact-preview" aria-label="租户角色影响预览">
        <p>新增权限：{{rolePreview.addedPermissions.join('、')||'无'}}</p>
        <p>移除权限：{{rolePreview.removedPermissions.join('、')||'无'}}</p>
        <p>新增菜单：{{rolePreview.addedMenus.join('、')||'无'}}</p>
        <p>移除菜单：{{rolePreview.removedMenus.join('、')||'无'}}</p>
        <p>当前数据范围配置：{{rolePreview.currentScopeGrants.map(scopeDescription).join('；')||'无'}}</p>
        <p>拟定数据范围配置：{{rolePreview.proposedScopeGrants.map(scopeDescription).join('；')||'无'}}</p>
        <p class="muted">数据范围显示角色原始配置，组织 ID 不展开下级；最终可见数据仍由后端运行时按多角色合并规则判定。</p>
        <el-alert v-if="!rolePreview.canApply" :title="`当前不可保存：${rolePreview.blockers.join('、')}`" type="error" :closable="false"/>
      </div>
      <template #footer><el-button @click="showRoles=false">取消</el-button><el-button :loading="previewing" @click="previewRoles">预览影响</el-button><el-button type="primary" :loading="saving" :disabled="!previewMatches||!rolePreview?.canApply" @click="saveRoles">确认保存角色</el-button></template>
    </el-dialog>
    <el-dialog v-model="showReset" :title="`重置 ${resetTarget?.username ?? ''} 的密码`" width="560px" @closed="temporaryPassword=''">
      <el-alert title="重置后旧会话立即失效；账号下次登录须修改密码。临时密码仅通过安全渠道交付，不记录在审计或响应中。" type="warning" :closable="false"/>
      <el-form label-position="top" style="margin-top:16px"><el-form-item label="临时密码"><el-input v-model="temporaryPassword" type="password" show-password autocomplete="new-password" maxlength="128"/></el-form-item></el-form>
      <template #footer><el-button @click="showReset=false">取消</el-button><el-button type="primary" :loading="saving" @click="resetPassword">确认重置</el-button></template>
    </el-dialog>
    <el-dialog v-model="showLock" :title="`${nextLocked?'锁定':'解锁'} ${lockTarget?.username ?? ''} 的登录`" width="560px" @closed="lockReason=''">
      <el-alert :title="nextLocked?'锁定会立即撤销旧会话，但不会停用账号。':'解锁会清除手工及输错密码产生的临时锁定，但不会启用已停用账号。'" type="warning" :closable="false"/>
      <el-form label-position="top" style="margin-top:16px"><el-form-item label="操作原因"><el-input v-model="lockReason" type="textarea" :rows="3" maxlength="500" show-word-limit/></el-form-item></el-form>
      <template #footer><el-button @click="showLock=false">取消</el-button><el-button type="primary" :loading="saving" @click="changeLoginLock">确认{{nextLocked?'锁定':'解锁'}}</el-button></template>
    </el-dialog>
  </div>
</template>

<style scoped>
.el-descriptions { overflow-wrap: anywhere; }
.user-filters { display: flex; align-items: flex-end; flex-wrap: wrap; gap: 12px; }
.user-filters .el-form-item { margin: 0; width: min(100%, 210px); }
.user-filters .el-select { width: 100%; }
.batch-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin: 12px 0; }
.role-impact-preview { margin: 16px 0; padding: 16px; border: 1px solid #d3e1e4; border-radius: 8px; background: #f7fafb; }
.role-impact-preview p { margin: 8px 0; line-height: 1.5; overflow-wrap: anywhere; }
.role-impact-preview .muted { color: #697a83; font-size: 12px; }
@media(max-width:600px){.page-heading{flex-wrap:wrap;gap:12px;align-items:flex-start}.page-heading>div{min-width:0;max-width:100%}}
</style>
