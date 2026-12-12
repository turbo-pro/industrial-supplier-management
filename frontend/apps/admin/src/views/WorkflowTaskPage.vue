<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import type { components } from '@ism/api-client';
import { useSessionStore } from '../stores/session';

type Task = components['schemas']['WorkflowTask'];
type Decision = components['schemas']['CompleteWorkflowTask']['decision'];
const session = useSessionStore();
const tasks = ref<Task[]>([]);
const loading = ref(false);
const busy = ref(false);
const listError = ref('');
let request = 0;

async function load() {
  const current = ++request;
  loading.value = true;
  listError.value = '';
  try {
    const { data, error } = await session.client.GET('/workflows/tasks/my');
    if (current !== request) return;
    if (!data?.data) listError.value = error?.error.message ?? '待办读取失败';
    else tasks.value = data.data;
  } catch {
    if (current === request) listError.value = '待办读取失败';
  } finally {
    if (current === request) loading.value = false;
  }
}

async function claim(task: Task) {
  if (busy.value) return;
  const token = session.accessToken;
  busy.value = true;
  try {
    const { data, error } = await session.client.POST('/workflows/tasks/{taskId}/claim', { params: { path: { taskId: task.id } } });
    if (token !== session.accessToken) return;
    if (!data?.data) ElMessage.error(error?.error.message ?? '待办认领失败');
    else ElMessage.success('待办已认领');
  } catch {
    if (token === session.accessToken) ElMessage.warning('认领结果未确认，请核对待办');
  } finally {
    if (token === session.accessToken) await load();
    busy.value = false;
  }
}

async function complete(task: Task, decision: Decision) {
  if (busy.value) return;
  const token = session.accessToken;
  busy.value = true;
  let sent = false;
  try {
    let comment: string;
    try {
      const result = await ElMessageBox.prompt(decision === 'REJECT' ? '驳回会结束此流程，请填写原因。' : '请核对业务记录，可以填写审批意见。',
        decision === 'APPROVE' ? '审批通过' : '驳回流程',
        { inputValidator: value => ((value?.length ?? 0) <= 500 && (decision === 'APPROVE' || !!value?.trim()))
          || '请填写驳回原因，意见最多 500 字' });
      comment = result.value?.trim() ?? '';
    } catch { return; }
    if (token !== session.accessToken) return;
    sent = true;
    const { error, response } = await session.client.POST('/workflows/tasks/{taskId}/complete', {
      params: { path: { taskId: task.id } }, body: { decision, comment },
    });
    if (token !== session.accessToken) return;
    if (!response.ok) ElMessage.error(error?.error.message ?? '办理失败');
    else ElMessage.success(decision === 'APPROVE' ? '已提交审批意见' : '流程已驳回');
  } catch {
    if (token === session.accessToken) ElMessage.warning('办理结果未确认，请核对待办');
  } finally {
    if (sent && token === session.accessToken) await load();
    busy.value = false;
  }
}

function loadWorkspace() {
  request++;
  tasks.value = [];
  if (session.accessToken) void load();
}
watch(() => session.accessToken, loadWorkspace);
onMounted(loadWorkspace);
</script>

<template>
  <div class="page">
    <div class="page-heading"><h1>我的审批待办</h1><el-button :disabled="busy" :loading="loading" @click="load">刷新</el-button></div>
    <el-card shadow="never">
      <template v-if="listError"><p role="alert">{{ listError }}</p><el-button @click="load">重试读取待办</el-button></template>
      <el-table v-else v-loading="loading" :data="tasks" empty-text="暂无待认领或待办理的审批">
        <el-table-column prop="name" label="节点名称" min-width="150" />
        <el-table-column label="业务编号" min-width="145">
          <template #default="{ row }">{{ row.businessId || '—' }} <span v-if="row.businessType">· {{ row.businessType }}</span></template>
        </el-table-column>
        <el-table-column prop="processInstanceId" label="流程实例 ID" min-width="150" show-overflow-tooltip />
        <el-table-column prop="createdAt" label="到达时间" min-width="165" />
        <el-table-column label="状态" width="100"><template #default="{ row }"><el-tag>{{ row.assignee ? '待办理' : '待认领' }}</el-tag></template></el-table-column>
        <el-table-column label="操作" min-width="160">
          <template #default="{ row }">
            <el-button v-if="!row.assignee" link type="primary" :disabled="busy" @click="claim(row)">认领</el-button>
            <template v-else-if="row.assignee === session.actorId">
              <el-button link type="primary" :disabled="busy" @click="complete(row, 'APPROVE')">通过</el-button>
              <el-button link type="danger" :disabled="busy" @click="complete(row, 'REJECT')">驳回</el-button>
            </template>
          </template>
        </el-table-column>
      </el-table>
    </el-card>
  </div>
</template>
