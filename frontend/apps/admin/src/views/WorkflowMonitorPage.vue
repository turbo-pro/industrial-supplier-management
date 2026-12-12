<script setup lang="ts">
import { onMounted, reactive, ref, watch } from 'vue';
import type { components } from '@ism/api-client';
import WorkflowInstanceTimeline from '../components/WorkflowInstanceTimeline.vue';
import { useSessionStore } from '../stores/session';

type MonitorRow = components['schemas']['WorkflowMonitorRow'];
type Filter = { keyword: string; status?: MonitorRow['status']; result?: NonNullable<MonitorRow['result']> };
const session = useSessionStore();
const statuses = { RUNNING: '审批中', COMPLETED: '已结束', CANCELLED: '已取消' };
const results = { APPROVED: '已通过', REJECTED: '已驳回', CANCELLED: '已取消' };
const form = reactive<Filter>({ keyword: '' });
const applied = ref<Filter>({ keyword: '' });
const page = ref(0);
const hasNext = ref(false);
const loading = ref(false);
const error = ref('');
const rows = ref<MonitorRow[]>([]);
const timelineTarget = ref<string>();
let request = 0;

async function load(target = page.value) {
  const current = ++request;
  page.value = target;
  rows.value = [];
  hasNext.value = false;
  loading.value = true;
  error.value = '';
  try {
    const { data, error: failure } = await session.client.GET('/workflows/instances/monitor', {
      params: { query: { keyword: applied.value.keyword || undefined, status: applied.value.status || undefined,
        result: applied.value.result || undefined, page: target } },
    });
    if (current !== request) return;
    if (!data?.data) error.value = failure?.error.message ?? '流程监控读取失败';
    else {
      rows.value = data.data.items;
      hasNext.value = data.data.hasNext;
    }
  } catch {
    if (current === request) error.value = '流程监控读取失败';
  } finally {
    if (current === request) loading.value = false;
  }
}

function search() {
  applied.value = { ...form, keyword: form.keyword.trim() };
  void load(0);
}

function reset() {
  Object.assign(form, { keyword: '', status: undefined, result: undefined });
  search();
}

function loadWorkspace() {
  request++;
  timelineTarget.value = undefined;
  rows.value = [];
  if (session.accessToken) reset();
}
watch(() => session.accessToken, loadWorkspace);
onMounted(loadWorkspace);
</script>

<template>
  <div class="page">
    <div class="page-heading"><h1>流程监控</h1><el-button :loading="loading" @click="load()">刷新结果</el-button></div>
    <el-card shadow="never">
      <el-form inline @submit.prevent="search" aria-label="流程实例筛选" class="monitor-filters">
        <el-form-item label="关键词"><el-input v-model="form.keyword" maxlength="128" clearable placeholder="业务编号或流程名称" /></el-form-item>
        <el-form-item label="状态">
          <el-select v-model="form.status" clearable>
            <el-option v-for="(label, key) in statuses" :key="key" :label="label" :value="key" />
          </el-select>
        </el-form-item>
        <el-form-item label="结果">
          <el-select v-model="form.result" clearable>
            <el-option v-for="(label, key) in results" :key="key" :label="label" :value="key" />
          </el-select>
        </el-form-item>
        <el-button type="primary" native-type="submit">查询</el-button>
        <el-button @click="reset">重置</el-button>
      </el-form>
      <div v-if="error" role="alert">{{ error }} <el-button @click="load()">重试读取实例</el-button></div>
      <el-table v-else v-loading="loading" :data="rows" empty-text="没有符合条件的流程实例">
        <el-table-column prop="businessId" label="业务编号" min-width="142" />
        <el-table-column prop="businessType" label="业务类型" min-width="123" />
        <el-table-column prop="definitionName" label="流程名称" min-width="155" />
        <el-table-column prop="definitionVersion" label="版次" width="70" />
        <el-table-column label="发起人" min-width="120">
          <template #default="{ row }">{{ row.starterName || row.starterId }}</template>
        </el-table-column>
        <el-table-column label="状态" width="105">
          <template #default="{ row }">{{ statuses[row.status as MonitorRow['status']] }}</template>
        </el-table-column>
        <el-table-column label="结果" width="105">
          <template #default="{ row }">
            <el-tag v-if="row.result" :type="row.result === 'REJECTED' ? 'danger' : row.result === 'APPROVED' ? 'success' : 'info'">
              {{ results[row.result as NonNullable<MonitorRow['result']>] }}
            </el-tag>
            <span v-else>—</span>
          </template>
        </el-table-column>
        <el-table-column prop="startedAt" label="发起时间" min-width="179" />
        <el-table-column label="操作" width="92">
          <template #default="{ row }"><el-button link type="primary" @click="timelineTarget = row.id">办理历程</el-button></template>
        </el-table-column>
      </el-table>
      <div v-if="!error && (page || hasNext)" class="pagination">
        <el-button :disabled="page === 0 || loading" @click="load(page - 1)">上一页</el-button>
        <span>第 {{ page + 1 }} 页</span>
        <el-button :disabled="!hasNext || loading" @click="load(page + 1)">下一页</el-button>
      </div>
    </el-card>
    <WorkflowInstanceTimeline v-if="timelineTarget" :key="timelineTarget" :instance-id="timelineTarget" monitor
      @close="timelineTarget = undefined" />
  </div>
</template>

<style scoped>
.monitor-filters :deep(.el-select) { width: 130px; }
</style>
