<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import type { components } from '@ism/api-client';
import { useSessionStore } from '../stores/session';

type Organization = components['schemas']['OrganizationNode'];
type Site = Organization & { parentPath: string };
const session = useSessionStore();
const sites = ref<Site[]>([]);
const keyword = ref('');
const status = ref<Organization['status']>();
const visibleSites = computed(() => {
  const term = keyword.value.trim().toLowerCase();
  return sites.value.filter(site => (!status.value || site.status === status.value)
    && (!term || site.name.toLowerCase().includes(term) || site.code.toLowerCase().includes(term) || site.parentPath.toLowerCase().includes(term)));
});

function resetFilters() {
  keyword.value = '';
  status.value = undefined;
}
const showProjectHistory = ref(false);
const detailOpen = ref(false);
const detailId = ref<string>();
const detailSite = computed(() => sites.value.find(site => site.id === detailId.value));

function openDetail(site: Site) {
  detailId.value = site.id;
  detailOpen.value = true;
}

function historyRoute(id: string) {
  return { path: '/projects/ledger', query: { view: 'organization', organizationId: id } };
}
const loading = ref(false);
const saving = ref(false);
const error = ref('');
const notice = ref('');
const dialog = ref(false);
const needsRefresh = ref(false);
const selected = ref<Site>();
const disableParentId = ref<string>();
const disableLabel = computed(() => disableParentId.value ? '部门' : '场站');
const activeChildren = computed(() => selected.value?.children.filter(child => child.status === 'ACTIVE') ?? []);
let generation = 0;
let attemptKey = '';

const parents = ref<{ id: string; label: string }[]>([]);
const createOpen = ref(false);
const departmentParent = ref<Site>();
const creating = ref(false);
const createError = ref('');
const editTarget = ref<Site>();
const editConflict = ref(false);
const latestSite = ref<Site>();
const draft = reactive({ parentId: '', code: '', name: '', sortOrder: 0 });
let createAttempt: { fingerprint: string; key: string } | undefined;

function collectParents(nodes: Organization[], path: string[] = []): { id: string; label: string }[] {
  return nodes.flatMap(node => {
    if (node.status !== 'ACTIVE' || !['HEADQUARTERS', 'SUBSIDIARY'].includes(node.type)) return [];
    const names = [...path, node.name];
    return [{ id: node.id, label: names.join(' / ') }, ...collectParents(node.children, names)];
  });
}

function openCreate() {
  departmentParent.value = undefined;
  editTarget.value = undefined;
  Object.assign(draft, { parentId: parents.value.length === 1 ? parents.value[0].id : '', code: '', name: '', sortOrder: 0 });
  createError.value = '';
  editConflict.value = false;
  latestSite.value = undefined;
  createAttempt = undefined;
  createOpen.value = true;
}

function openEdit(site: Site, parent?: Site) {
  departmentParent.value = parent;
  if (parent) detailOpen.value = false;
  editTarget.value = site;
  Object.assign(draft, { code: site.code, name: site.name, sortOrder: site.sortOrder });
  createError.value = '';
  editConflict.value = false;
  latestSite.value = undefined;
  createAttempt = undefined;
  createOpen.value = true;
}

function openDepartmentCreate(site: Site) {
  if (site.status !== 'ACTIVE') return;
  detailOpen.value = false;
  openCreate();
  departmentParent.value = site;
  draft.parentId = site.id;
}

async function saveSite() {
  if (creating.value || editConflict.value) return;
  const target = editTarget.value;
  const parentSite = departmentParent.value;
  const body = { parentId: draft.parentId, code: draft.code.trim().toUpperCase(), name: draft.name.trim(),
    type: parentSite ? 'DEPARTMENT' as const : 'SITE' as const, sortOrder: 0 };
  if (target && (!body.name || !Number.isInteger(draft.sortOrder) || draft.sortOrder < 0 || draft.sortOrder > 2147483647)) {
    createError.value = '请输入名称和非负整数排序值。';
    return;
  }
  if (!target && (!(parentSite ? sites.value.some(site => site.id === body.parentId && site.status === 'ACTIVE') : parents.value.some(parent => parent.id === body.parentId)) || !body.name || !/^[A-Z][A-Z0-9_-]{1,63}$/.test(body.code))) {
    createError.value = parentSite ? '请填写部门名称及有效编码。' : '请选择归属组织，填写场站名称及有效编码。';
    return;
  }
  const update = target && { name: body.name, sortOrder: draft.sortOrder, version: target.version };
  const fingerprint = JSON.stringify(update ?? body);
  if (createAttempt?.fingerprint !== fingerprint) createAttempt = { fingerprint, key: crypto.randomUUID() };
  const request = generation;
  creating.value = true;
  createError.value = '';
  try {
    const header = { 'Idempotency-Key': createAttempt.key };
    const result = target && update
      ? await session.client.PUT('/organizations/{id}', { params: { path: { id: target.id }, header }, body: update })
      : await session.client.POST('/organizations', { params: { header }, body });
    if (request !== generation) return;
    if (result.error || !result.data?.data) {
      editConflict.value = !!target && result.response.status === 409;
      createError.value = editConflict.value ? '组织已被更新。请核对最新信息，当前输入已保留。'
        : result.error?.error.message ?? '未收到保存结果，请重试。';
      return;
    }
    createOpen.value = false;
    resetFilters();
    notice.value = `已${target ? '更新' : '新增'}${parentSite ? '部门' : '场站'}「${result.data.data.name}」。`;
    await load();
    if (parentSite && request + 1 === generation) {
      const refreshed = sites.value.find(site => site.id === parentSite.id);
      if (refreshed) openDetail(refreshed);
    }
  } catch {
    if (request === generation) createError.value = '未收到保存结果，请重试。';
  } finally {
    creating.value = false;
  }
}

async function reviewLatestSite() {
  const target = editTarget.value;
  if (!target || loading.value) return;
  latestSite.value = undefined;
  await load();
  if (!createOpen.value || editTarget.value?.id !== target.id) return;
  if (error.value) {
    createError.value = error.value;
    return;
  }
  const parent = departmentParent.value;
  if (parent) {
    const activeParent = sites.value.find(site => site.id === parent.id && site.status === 'ACTIVE');
    const child = activeParent?.children.find(item => item.id === target.id && item.status === 'ACTIVE');
    if (child && activeParent) latestSite.value = { ...child, parentPath: activeParent.name };
  } else {
    latestSite.value = sites.value.find(site => site.id === target.id && site.status === 'ACTIVE');
  }
  if (!latestSite.value) createError.value = '该组织已停用或不可访问，请关闭编辑。';
}

function keepSiteEdits() {
  const previous = editTarget.value;
  const latest = latestSite.value;
  if (!previous || !latest) return;
  if (draft.name.trim() === previous.name) draft.name = latest.name;
  if (draft.sortOrder === previous.sortOrder) draft.sortOrder = latest.sortOrder;
  editTarget.value = latest;
  latestSite.value = undefined;
  editConflict.value = false;
  createError.value = '';
  createAttempt = undefined;
}

function collectSites(nodes: Organization[], ancestors: string[] = []): Site[] {
  return nodes.flatMap(node => [
    ...(node.type === 'SITE' ? [{ ...node, parentPath: ancestors.join(' / ') }] : []),
    ...collectSites(node.children, [...ancestors, node.name]),
  ]);
}

async function load() {
  const request = ++generation;
  sites.value = [];
  parents.value = [];
  showProjectHistory.value = false;
  error.value = '';
  loading.value = true;
  try {
    const [result, projectAccess] = await Promise.all([
      session.client.GET('/organizations/tree'),
      session.client.GET('/projects/access-mode').catch(() => undefined),
    ]);
    if (request !== generation) return;
    if (!result.response.ok) error.value = '场站列表读取失败，请核对访问权限后重试。';
    else {
      const tree = result.data?.data ?? [];
      sites.value = collectSites(tree);
      parents.value = collectParents(tree);
      const access = projectAccess?.data?.data;
      showProjectHistory.value = !!(access?.siteContextRequired && access.canViewOrganizationProjects);
    }
  } catch {
    if (request === generation) error.value = '场站列表读取失败，请重试。';
  } finally {
    if (request === generation) loading.value = false;
  }
}

function confirm(site: Site, parent?: Site) {
  disableParentId.value = parent?.id;
  if (parent) detailOpen.value = false;
  selected.value = site;
  needsRefresh.value = false;
  attemptKey = crypto.randomUUID();
  error.value = '';
  notice.value = '';
  dialog.value = true;
}

async function disable() {
  if (!selected.value?.parentPath || saving.value || needsRefresh.value || activeChildren.value.length) return;
  const site = selected.value;
  const parentId = disableParentId.value;
  const label = disableLabel.value;
  const request = generation;
  saving.value = true;
  error.value = '';
  try {
    const result = await session.client.DELETE('/organizations/{id}', {
      params: { path: { id: site.id }, query: { version: site.version }, header: { 'Idempotency-Key': attemptKey } },
    });
    if (request !== generation) return;
    if (result.error) {
      needsRefresh.value = result.response.status === 409;
      error.value = result.error.error.message;
      return;
    }
    dialog.value = false;
    notice.value = `已停用${label}「${site.name}」。`;
    await load();
    if (parentId && request + 1 === generation) {
      const parent = sites.value.find(item => item.id === parentId);
      if (parent) openDetail(parent);
    }
  } catch {
    if (request === generation) error.value = '未收到停用结果，请重试确认。';
  } finally {
    saving.value = false;
  }
}

function refreshAfterConflict() {
  dialog.value = false;
  selected.value = undefined;
  void load();
}

watch(() => session.accessToken, () => {
  createOpen.value = false;
  detailOpen.value = false;
  detailId.value = undefined;
  dialog.value = false;
  selected.value = undefined;
  notice.value = '';
  resetFilters();
  void load();
}, { immediate: true });
</script>

<template>
  <section class="site-management">
    <h1>场站管理</h1>
    <div class="actions">
      <el-button type="primary" v-if="parents.length" :disabled="loading || saving" @click="openCreate">新增场站</el-button>
      <el-button :loading="loading" :disabled="saving" @click="load">刷新场站</el-button>
      <router-link to="/projects/ledger">打开项目台账</router-link>
    </div>
    <p v-if="notice" role="status">{{ notice }}</p>
    <el-alert v-if="error && !dialog" :title="error" type="error" :closable="false" />
    <el-form label-position="top" class="site-filters" @submit.prevent>
      <el-form-item label="场站名称、编码或归属组织">
        <el-input v-model="keyword" aria-label="场站名称、编码或归属组织" clearable maxlength="100" />
      </el-form-item>
      <el-form-item label="场站状态">
        <el-select v-model="status" aria-label="筛选场站状态" placeholder="全部状态" clearable>
          <el-option label="有效" value="ACTIVE" />
          <el-option label="已停用" value="DISABLED" />
        </el-select>
      </el-form-item>
      <el-button :disabled="!keyword && !status" @click="resetFilters">重置筛选</el-button>
    </el-form>
    <p v-if="!loading && !error && sites.length" role="status">显示 {{ visibleSites.length }} / {{ sites.length }} 个场站</p>
    <el-table :data="visibleSites" row-key="id" v-loading="loading"
      :empty-text="error ? '读取失败' : sites.length ? '没有符合条件的场站' : '暂无场站'">
      <el-table-column prop="name" label="场站名称" min-width="160" />
      <el-table-column prop="code" label="场站编码" min-width="120" />
      <el-table-column prop="parentPath" label="归属组织" min-width="180" show-overflow-tooltip>
        <template #default="{ row }">{{ row.parentPath || '根级场站' }}</template>
      </el-table-column>
      <el-table-column label="状态" width="100">
        <template #default="{ row }">
          <el-tag :type="row.status === 'ACTIVE' ? 'success' : 'info'">{{ row.status === 'ACTIVE' ? '有效' : '已停用' }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="操作" width="220">
        <template #default="{ row }">
          <el-button type="primary" link :aria-label="`查看场站 ${row.name} 的详情`" @click="openDetail(row)">详情</el-button>
          <el-button v-if="row.status === 'ACTIVE'" type="primary" link :disabled="saving"
            :aria-label="`编辑场站 ${row.name}`" @click="openEdit(row)">编辑</el-button>
          <el-button v-if="row.status === 'ACTIVE' && row.parentPath" type="danger" link :disabled="saving"
            :aria-label="`停用场站 ${row.name}`" @click="confirm(row)">停用</el-button>
          <span v-else-if="row.status === 'ACTIVE'">根级场站不可停用</span>
          <router-link v-else-if="showProjectHistory"
            :to="historyRoute(row.id)"
            :aria-label="`查看场站 ${row.name} 的历史项目`">查看历史项目</router-link>
        </template>
      </el-table-column>
    </el-table>
    <el-dialog v-model="detailOpen" append-to-body title="场站详情" width="min(560px, calc(100vw - 32px))">
      <template v-if="detailSite">
        <el-descriptions :column="1" border>
          <el-descriptions-item label="场站名称">{{ detailSite.name }}</el-descriptions-item>
          <el-descriptions-item label="场站编码">{{ detailSite.code }}</el-descriptions-item>
          <el-descriptions-item label="归属组织">{{ detailSite.parentPath || '根级场站' }}</el-descriptions-item>
          <el-descriptions-item label="状态">{{ detailSite.status === 'ACTIVE' ? '有效' : '已停用' }}</el-descriptions-item>
          <el-descriptions-item label="排序">{{ detailSite.sortOrder }}</el-descriptions-item>
        </el-descriptions>
        <h3>直属下级组织</h3>
        <p v-if="!detailSite.children.length">暂无直属下级组织。</p>
        <ul v-else aria-label="直属下级组织">
          <li v-for="child in detailSite.children" :key="child.id">
            <span>{{ child.name }}（{{ child.code }}） · {{ child.status === 'ACTIVE' ? '有效' : '已停用' }}</span>
            <el-button v-if="detailSite.status === 'ACTIVE' && child.type === 'DEPARTMENT' && child.status === 'ACTIVE'"
              type="primary" link :aria-label="`编辑部门 ${child.name}`"
              @click="openEdit({ ...child, parentPath: detailSite.name }, detailSite)">编辑</el-button>
            <el-button v-if="detailSite.status === 'ACTIVE' && child.type === 'DEPARTMENT' && child.status === 'ACTIVE'"
              type="danger" link :aria-label="`停用部门 ${child.name}`"
              @click="confirm({ ...child, parentPath: detailSite.name }, detailSite)">停用</el-button>
          </li>
        </ul>
      </template>
      <p v-else>场站信息不可用，请关闭后刷新列表。</p>
      <template #footer>
        <div class="detail-actions">
          <router-link v-if="detailSite?.status === 'DISABLED' && showProjectHistory" :to="historyRoute(detailSite.id)">
            查看历史项目
          </router-link>
          <el-button v-if="detailSite?.status === 'ACTIVE'" @click="openDepartmentCreate(detailSite)">新增下级部门</el-button>
          <el-button @click="detailOpen = false">关闭详情</el-button>
        </div>
      </template>
    </el-dialog>
    <el-dialog v-model="createOpen" append-to-body :title="departmentParent ? (editTarget ? '编辑部门' : '新增下级部门') : editTarget ? '编辑场站' : '新增场站'" width="min(480px, calc(100vw - 32px))"
      :close-on-click-modal="false" :close-on-press-escape="!creating" :show-close="!creating">
      <el-alert v-if="createError" :title="createError" type="error" :closable="false" />
      <el-form label-position="top" :disabled="creating" @submit.prevent="saveSite">
        <p v-if="departmentParent">归属场站：{{ departmentParent.name }}（{{ departmentParent.code }}）</p>
        <el-form-item v-if="!editTarget && !departmentParent" label="归属组织" required>
          <el-select v-model="draft.parentId" aria-label="新增场站归属组织" placeholder="请选择总部或子公司" filterable>
            <el-option v-for="parent in parents" :key="parent.id" :label="parent.label" :value="parent.id" />
          </el-select>
        </el-form-item>
        <el-form-item v-if="!editTarget" :label="departmentParent ? '部门编码' : '场站编码'" required>
          <el-input v-model="draft.code" :aria-label="departmentParent ? '新增部门编码' : '新增场站编码'" maxlength="64" placeholder="例如 SITE-02" />
        </el-form-item>
        <el-form-item :label="departmentParent ? '部门名称' : '场站名称'" required>
          <el-input v-model="draft.name" :aria-label="departmentParent ? (editTarget ? '编辑部门名称' : '新增部门名称') : editTarget ? '编辑场站名称' : '新增场站名称'" maxlength="200" />
        </el-form-item>
        <el-form-item v-if="editTarget" label="排序">
          <el-input-number v-model="draft.sortOrder" :aria-label="departmentParent ? '部门排序' : '场站排序'" :min="0" :max="2147483647" :precision="0" />
        </el-form-item>
        <template v-if="editConflict">
          <el-button :loading="loading" @click="reviewLatestSite">{{ departmentParent ? '查看最新部门信息' : '查看最新场站信息' }}</el-button>
          <div v-if="latestSite">
            <p>最新名称：{{ latestSite.name }} · 排序：{{ latestSite.sortOrder }}</p>
            <el-button :disabled="loading" @click="keepSiteEdits">保留我的修改</el-button>
          </div>
        </template>
        <el-button :disabled="creating" @click="createOpen = false">取消</el-button>
        <el-button type="primary" native-type="submit" :disabled="editConflict" :loading="creating">{{ departmentParent ? '保存部门' : '保存场站' }}</el-button>
      </el-form>
    </el-dialog>
    <el-dialog v-model="dialog" append-to-body :title="`确认停用${disableLabel}`" width="min(480px, calc(100vw - 32px))"
      :close-on-click-modal="false" :close-on-press-escape="!saving" :show-close="!saving">
      <p>{{ disableLabel }}编码：{{ selected?.code }} · 归属组织：{{ selected?.parentPath || '根级场站' }}</p>
      <p v-if="disableLabel === '部门'">确认停用「{{ selected?.name }}」？停用后该部门将显示为已停用。</p>
      <p v-else>停用「{{ selected?.name }}」后，该场站将从可选场站中移除。已有项目仍可按权限在组织项目总览中查看。</p>
      <template v-if="activeChildren.length">
        <el-alert :title="`存在有效下级组织，暂不能停用此${disableLabel}`" type="warning" :closable="false" />
        <ul aria-label="有效下级组织">
          <li v-for="child in activeChildren" :key="child.id">{{ child.name }}（{{ child.code }}）</li>
        </ul>
        <p>处理这些下级组织后，刷新场站列表再试。</p>
      </template>
      <el-alert v-if="error" :title="error" type="error" :closable="false" />
      <template #footer>
        <el-button :disabled="saving" @click="dialog = false; error = ''">取消</el-button>
        <el-button v-if="needsRefresh" type="primary" @click="refreshAfterConflict">刷新场站并重新确认</el-button>
        <el-button v-else type="danger" :loading="saving" :disabled="activeChildren.length > 0" @click="disable">确认停用</el-button>
      </template>
    </el-dialog>
  </section>
</template>

<style scoped>
.site-management { min-width: 0; }
.actions { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; margin-bottom: 16px; }
.site-filters { display: flex; align-items: flex-end; flex-wrap: wrap; gap: 12px; margin-bottom: 12px; }
.site-filters .el-form-item { margin: 0; width: min(100%, 220px); }
.site-filters .el-select { width: 100%; }
.detail-actions { display: flex; justify-content: flex-end; align-items: center; flex-wrap: wrap; gap: 12px; }
.el-alert { margin-bottom: 12px; }
</style>
