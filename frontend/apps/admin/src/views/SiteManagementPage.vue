<script setup lang="ts">
import { computed, ref, watch } from 'vue';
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
const loading = ref(false);
const saving = ref(false);
const error = ref('');
const notice = ref('');
const dialog = ref(false);
const needsRefresh = ref(false);
const selected = ref<Site>();
const activeChildren = computed(() => selected.value?.children.filter(child => child.status === 'ACTIVE') ?? []);
let generation = 0;
let attemptKey = '';

function collectSites(nodes: Organization[], ancestors: string[] = []): Site[] {
  return nodes.flatMap(node => [
    ...(node.type === 'SITE' ? [{ ...node, parentPath: ancestors.join(' / ') }] : []),
    ...collectSites(node.children, [...ancestors, node.name]),
  ]);
}

async function load() {
  const request = ++generation;
  sites.value = [];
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
      sites.value = collectSites(result.data?.data ?? []);
      const access = projectAccess?.data?.data;
      showProjectHistory.value = !!(access?.siteContextRequired && access.canViewOrganizationProjects);
    }
  } catch {
    if (request === generation) error.value = '场站列表读取失败，请重试。';
  } finally {
    if (request === generation) loading.value = false;
  }
}

function confirm(site: Site) {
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
    notice.value = `已停用场站「${site.name}」。`;
    await load();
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
      <el-table-column label="操作" width="150">
        <template #default="{ row }">
          <el-button v-if="row.status === 'ACTIVE' && row.parentPath" type="danger" link :disabled="saving"
            :aria-label="`停用场站 ${row.name}`" @click="confirm(row)">停用</el-button>
          <span v-else-if="row.status === 'ACTIVE'">根级场站不可停用</span>
          <router-link v-else-if="showProjectHistory"
            :to="{ path: '/projects/ledger', query: { view: 'organization', organizationId: row.id } }"
            :aria-label="`查看场站 ${row.name} 的历史项目`">查看历史项目</router-link>
        </template>
      </el-table-column>
    </el-table>
    <el-dialog v-model="dialog" append-to-body title="确认停用场站" width="min(480px, calc(100vw - 32px))"
      :close-on-click-modal="false" :close-on-press-escape="!saving" :show-close="!saving">
      <p>场站编码：{{ selected?.code }} · 归属组织：{{ selected?.parentPath || '根级场站' }}</p>
      <p>停用「{{ selected?.name }}」后，该场站将从可选场站中移除。已有项目仍可按权限在组织项目总览中查看。</p>
      <template v-if="activeChildren.length">
        <el-alert title="存在有效下级组织，暂不能停用此场站" type="warning" :closable="false" />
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
.el-alert { margin-bottom: 12px; }
</style>
