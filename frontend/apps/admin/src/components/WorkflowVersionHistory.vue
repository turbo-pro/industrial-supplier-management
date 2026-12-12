<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import { ElMessageBox } from 'element-plus';
import type { components } from '@ism/api-client';
import { useSessionStore } from '../stores/session';

type Version = components['schemas']['WorkflowPublishedSummary'];
type Snapshot = components['schemas']['WorkflowPublishedSnapshot'];
const props = defineProps<{ definitionId: string; definitionName: string; currentVersion: number }>();
const emit = defineEmits<{ close: []; copy: [xml: string] }>();
const session = useSessionStore();
const rows = ref<Version[]>([]);
const page = ref(0);
const hasNext = ref(false);
const loading = ref(false);
const listError = ref('');
const snapshot = ref<Snapshot>();
const snapshotError = ref('');
const snapshotLoading = ref(false);
const selectedVersion = ref<number>();
let active = true;
let detailRequest = 0;

async function load(target = 0) {
  if (loading.value) return;
  loading.value = true;
  listError.value = '';
  page.value = target;
  try {
    const { data, error } = await session.client.GET('/workflows/definitions/{id}/versions', {
      params: { path: { id: props.definitionId }, query: { page: target } },
    });
    if (!active) return;
    if (!data?.data) listError.value = error?.error.message || '版本历史读取失败';
    else {
      rows.value = data.data.items;
      hasNext.value = data.data.hasNext;
    }
  } catch {
    if (active) listError.value = '版本历史读取失败';
  } finally {
    if (active) loading.value = false;
  }
}

async function inspect(version: number) {
  const request = ++detailRequest;
  selectedVersion.value = version;
  snapshot.value = undefined;
  snapshotError.value = '';
  snapshotLoading.value = true;
  try {
    const { data, error } = await session.client.GET('/workflows/definitions/{id}/versions/{version}', {
      params: { path: { id: props.definitionId, version } },
    });
    if (!active || request !== detailRequest) return;
    if (!data?.data) snapshotError.value = error?.error.message || '发布内容读取失败';
    else snapshot.value = data.data;
  } catch {
    if (active && request === detailRequest) snapshotError.value = '发布内容读取失败';
  } finally {
    if (active && request === detailRequest) snapshotLoading.value = false;
  }
}

async function copy() {
  const source = snapshot.value;
  if (!source) return;
  try {
    await ElMessageBox.confirm(`复制第 ${source.definitionVersion} 版的 BPMN 到草稿编辑区？保存后会更新当前草稿。`,
      '复制已发布版本', { confirmButtonText: '复制到编辑区', cancelButtonText: '取消' });
  } catch {
    return;
  }
  if (active && source === snapshot.value) emit('copy', source.bpmnXml);
}

onMounted(() => void load());
onUnmounted(() => { active = false; });
</script>

<template>
  <el-dialog :model-value="true" title="流程版本历史" width="min(820px, calc(100vw - 32px))"
    :close-on-click-modal="false" @update:model-value="emit('close')">
    <h3>{{ definitionName }}</h3>
    <div v-if="listError" role="alert">{{ listError }} <el-button @click="load(page)">重试读取版本</el-button></div>
    <el-table v-else v-loading="loading" :data="rows" empty-text="暂无已发布版本">
      <el-table-column label="版次" min-width="122">
        <template #default="{ row }">
          第 {{ row.definitionVersion }} 版 <el-tag v-if="row.definitionVersion === currentVersion" size="small">当前</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="发布人" min-width="120">
        <template #default="{ row }">{{ row.publisherName || row.publisherId }}</template>
      </el-table-column>
      <el-table-column label="发布时间" min-width="165">
        <template #default="{ row }">{{ row.publishedAt.replace('T', ' ') }}</template>
      </el-table-column>
      <el-table-column label="操作" width="105">
        <template #default="{ row }">
          <el-button link type="primary" :aria-label="`查看第 ${row.definitionVersion} 版`" @click="inspect(row.definitionVersion)">查看源码</el-button>
        </template>
      </el-table-column>
    </el-table>
    <div v-if="!listError && (page || hasNext)" class="pagination">
      <el-button :disabled="loading || page === 0" @click="load(page - 1)">上一页</el-button>
      <span>第 {{ page + 1 }} 页</span>
      <el-button :disabled="loading || !hasNext" @click="load(page + 1)">下一页</el-button>
    </div>
    <p v-if="snapshotLoading" role="status">正在读取发布内容…</p>
    <div v-else-if="snapshotError" role="alert">{{ snapshotError }}
      <el-button v-if="selectedVersion" @click="inspect(selectedVersion)">重试读取源码</el-button>
    </div>
    <section v-else-if="snapshot" class="snapshot">
      <h3>第 {{ snapshot.definitionVersion }} 版 BPMN</h3>
      <el-input :model-value="snapshot.bpmnXml" aria-label="历史 BPMN XML" type="textarea" readonly :rows="10" />
      <el-button class="copy" @click="copy">复制为草稿</el-button>
    </section>
  </el-dialog>
</template>

<style scoped>
.snapshot { margin-top: 16px; }
.copy { margin-top: 12px; }
</style>
