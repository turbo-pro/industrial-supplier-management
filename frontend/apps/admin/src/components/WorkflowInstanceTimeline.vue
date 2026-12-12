<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import type { components } from '@ism/api-client';
import { useSessionStore } from '../stores/session';

type Timeline = components['schemas']['WorkflowInstanceTimelineResponse']['data'];
const props = defineProps<{ instanceId: string; monitor?: boolean }>();
const emit = defineEmits<{ close: [] }>();
const session = useSessionStore();
const view = ref<Timeline>();
const loading = ref(false);
const error = ref('');
const statuses = { WAITING: '待认领', ASSIGNED: '待办理', ENDED: '已结束', CANCELLED: '已取消' };
let active = true;

async function load() {
  if (loading.value) return;
  loading.value = true;
  error.value = '';
  try {
    const options = { params: { path: { id: props.instanceId } } };
    const { data, error: failure } = props.monitor
      ? await session.client.GET('/workflows/instances/monitor/{id}/timeline', options)
      : await session.client.GET('/workflows/instances/my/{id}/timeline', options);
    if (!active) return;
    if (!data?.data) error.value = failure?.error.message ?? '办理历程读取失败';
    else view.value = data.data;
  } catch {
    if (active) error.value = '办理历程读取失败';
  } finally {
    if (active) loading.value = false;
  }
}

onMounted(() => void load());
onUnmounted(() => { active = false; });
</script>

<template>
  <el-drawer :model-value="true" title="审批办理历程" size="min(680px, 100vw)" @close="emit('close')">
    <p v-if="loading" role="status">正在读取办理历程…</p>
    <div v-else-if="error" role="alert">
      <p>{{ error }}</p><el-button @click="load">重试读取历程</el-button>
    </div>
    <template v-else-if="view">
      <el-descriptions :column="1" border>
        <el-descriptions-item label="业务编号">{{ view.instance.businessId }}</el-descriptions-item>
        <el-descriptions-item label="流程版次">第 {{ view.instance.definitionVersion }} 版</el-descriptions-item>
        <el-descriptions-item label="流程结果">
          {{ view.instance.result === 'REJECTED' ? '已驳回' : view.instance.result === 'APPROVED' ? '已通过'
            : view.instance.status === 'RUNNING' ? '审批中' : view.instance.status === 'CANCELLED' ? '已取消' : '已结束' }}
        </el-descriptions-item>
      </el-descriptions>
      <p v-if="view.truncated" role="status">仅显示最近 200 个节点。</p>
      <el-empty v-if="!view.nodes.length" description="暂无可查的人工审批节点" />
      <el-timeline v-else class="workflow-timeline">
        <el-timeline-item v-for="node in view.nodes" :key="node.id" :timestamp="node.startedAt.replace('T', ' ')">
          <strong>{{ node.name || '人工审批' }}</strong>
          <el-tag class="node-status" :type="node.decision === 'REJECT' ? 'danger' : node.decision === 'APPROVE' ? 'success' : 'info'">
            {{ node.decision === 'REJECT' ? '驳回' : node.decision === 'APPROVE' ? '通过' : statuses[node.status] }}
          </el-tag>
          <p v-if="node.assignee">办理人：{{ node.assigneeName || node.assignee }}</p>
          <p v-if="node.finishedAt">结束时间：{{ node.finishedAt.replace('T', ' ') }}</p>
          <p v-if="node.comment" class="comment">{{ node.comment }}</p>
        </el-timeline-item>
      </el-timeline>
    </template>
    <template #footer><el-button :disabled="loading" @click="load">刷新历程</el-button></template>
  </el-drawer>
</template>

<style scoped>
.workflow-timeline { margin-top: 20px; }
.node-status { margin-left: 8px; }
.comment { white-space: pre-wrap; overflow-wrap: anywhere; }
</style>
