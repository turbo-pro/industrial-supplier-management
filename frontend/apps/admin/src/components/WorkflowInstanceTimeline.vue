<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import type { components } from '@ism/api-client';
import { useSessionStore } from '../stores/session';

type Timeline = components['schemas']['WorkflowInstanceTimelineResponse']['data'];
const props = defineProps<{ instanceId: string; monitor?: boolean }>();
const emit = defineEmits<{ close: []; changed: [] }>();
const session = useSessionStore();
const view = ref<Timeline>();
const loading = ref(false);
const withdrawing = ref(false);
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

async function withdraw() {
  if (props.monitor || withdrawing.value || view.value?.instance.status !== 'RUNNING') return;
  withdrawing.value = true;
  try {
    let reason: string;
    try {
      const result = await ElMessageBox.prompt('撤回会取消未办理节点。请填写撤回原因。', '撤回流程', {
        type: 'warning', confirmButtonText: '确认撤回',
        inputValidator: value => (!!value?.trim() && value.length <= 500) || '请填写 1–500 字的撤回原因',
      });
      reason = result.value.trim();
    } catch {
      return;
    }
    if (!active) return;
    const { data, error: failure } = await session.client.POST('/workflows/instances/my/{id}/withdraw', {
      params: { path: { id: props.instanceId } }, body: { reason },
    });
    if (!active) return;
    if (data?.data) ElMessage.success('流程已撤回');
    else ElMessage.error(failure?.error.message ?? '撤回未完成，请核对最新状态');
    emit('changed');
    await load();
  } catch {
    if (active) {
      ElMessage.warning('撤回结果未确认，正在重新读取流程状态');
      emit('changed');
      await load();
    }
  } finally {
    withdrawing.value = false;
  }
}

onMounted(() => void load());
onUnmounted(() => { active = false; });
</script>

<template>
  <el-drawer :model-value="true" title="审批办理历程" size="min(680px, 100vw)"
    :close-on-click-modal="!withdrawing" :close-on-press-escape="!withdrawing" :show-close="!withdrawing" @close="emit('close')">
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
        <el-descriptions-item v-if="view.withdrawalReason" label="撤回原因">
          <span class="comment">{{ view.withdrawalReason }}</span>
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
    <template #footer>
      <el-button :disabled="loading || withdrawing" @click="load">刷新历程</el-button>
      <el-button v-if="!monitor && view?.instance.status === 'RUNNING'" type="danger"
        :loading="withdrawing" :disabled="loading || !!error" @click="withdraw">撤回流程</el-button>
    </template>
  </el-drawer>
</template>

<style scoped>
.workflow-timeline { margin-top: 20px; }
.node-status { margin-left: 8px; }
.comment { white-space: pre-wrap; overflow-wrap: anywhere; }
</style>
