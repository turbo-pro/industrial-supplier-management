<script setup lang="ts">
import { ref, watch } from 'vue';
import type { components } from '@ism/api-client';
import { useSessionStore } from '../stores/session';

type Organization = components['schemas']['OrganizationNode'];
const session = useSessionStore();
const sites = ref<Organization[]>([]);
const showProjectHistory = ref(false);
const loading = ref(false);
const saving = ref(false);
const error = ref('');
const notice = ref('');
const dialog = ref(false);
const selected = ref<Organization>();
let generation = 0;
let attemptKey = '';

function collectSites(nodes: Organization[]): Organization[] {
  return nodes.flatMap(node => [
    ...(node.type === 'SITE' ? [node] : []),
    ...collectSites(node.children),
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

function confirm(site: Organization) {
  selected.value = site;
  attemptKey = crypto.randomUUID();
  error.value = '';
  notice.value = '';
  dialog.value = true;
}

async function disable() {
  if (!selected.value || saving.value) return;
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

watch(() => session.accessToken, () => {
  dialog.value = false;
  selected.value = undefined;
  notice.value = '';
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
    <el-table :data="sites" row-key="id" v-loading="loading" :empty-text="error ? '读取失败' : '暂无场站'">
      <el-table-column prop="name" label="场站名称" min-width="160" />
      <el-table-column prop="code" label="场站编码" min-width="120" />
      <el-table-column label="状态" width="100">
        <template #default="{ row }">
          <el-tag :type="row.status === 'ACTIVE' ? 'success' : 'info'">{{ row.status === 'ACTIVE' ? '有效' : '已停用' }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="操作" width="150">
        <template #default="{ row }">
          <el-button v-if="row.status === 'ACTIVE'" type="danger" link :disabled="saving"
            :aria-label="`停用场站 ${row.name}`" @click="confirm(row)">停用</el-button>
          <router-link v-else-if="showProjectHistory"
            :to="{ path: '/projects/ledger', query: { view: 'organization', organizationId: row.id } }"
            :aria-label="`查看场站 ${row.name} 的历史项目`">查看历史项目</router-link>
        </template>
      </el-table-column>
    </el-table>
    <el-dialog v-model="dialog" append-to-body title="确认停用场站" width="min(480px, calc(100vw - 32px))"
      :close-on-click-modal="false" :close-on-press-escape="!saving" :show-close="!saving">
      <p>停用「{{ selected?.name }}」后，该场站将从可选场站中移除。已有项目仍可按权限在组织项目总览中查看。</p>
      <el-alert v-if="error" :title="error" type="error" :closable="false" />
      <template #footer>
        <el-button :disabled="saving" @click="dialog = false; error = ''">取消</el-button>
        <el-button type="danger" :loading="saving" @click="disable">确认停用</el-button>
      </template>
    </el-dialog>
  </section>
</template>

<style scoped>
.site-management { min-width: 0; }
.actions { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; margin-bottom: 16px; }
.el-alert { margin-bottom: 12px; }
</style>
