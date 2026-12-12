<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import type { components } from '@ism/api-client';
import WorkflowInstanceTimeline from '../components/WorkflowInstanceTimeline.vue';
import WorkflowVersionHistory from '../components/WorkflowVersionHistory.vue';
import WorkflowSequenceEditor from '../components/WorkflowSequenceEditor.vue';
import { useSessionStore } from '../stores/session';

type Definition = components['schemas']['WorkflowDefinition'];
type Draft = components['schemas']['SaveWorkflowDefinition'];
type Instance = components['schemas']['WorkflowInstance'];
const session = useSessionStore();
const definitions = ref<Definition[]>([]);
const instances = ref<Instance[]>([]);
const editing = ref<Draft>();
const designing = ref(false);
const selected = ref<Definition>();
const starting = ref<Definition>();
const historyTarget = ref<Definition>();
const timelineTarget = ref<string>();
const businessId = ref('');
const loading = ref(false);
const instanceLoading = ref(false);
const busy = ref(false);
const listError = ref('');
const instanceError = ref('');
const formError = ref('');
const startError = ref('');
let generation = 0;

async function loadDefinitions() {
  const current = generation;
  loading.value = true;
  listError.value = '';
  try {
    const { data, error } = await session.client.GET('/workflows/definitions');
    if (current !== generation) return;
    if (!data?.data) listError.value = error?.error.message ?? '流程定义读取失败';
    else definitions.value = data.data;
  } catch {
    if (current === generation) listError.value = '流程定义读取失败';
  } finally {
    if (current === generation) loading.value = false;
  }
}

async function loadInstances() {
  const current = generation;
  instanceLoading.value = true;
  instanceError.value = '';
  try {
    const { data, error } = await session.client.GET('/workflows/instances/my');
    if (current !== generation) return;
    if (!data?.data) instanceError.value = error?.error.message ?? '发起记录读取失败';
    else instances.value = data.data;
  } catch {
    if (current === generation) instanceError.value = '发起记录读取失败';
  } finally {
    if (current === generation) instanceLoading.value = false;
  }
}

function openEditor(row?: Definition) {
  designing.value = false;
  selected.value = row;
  editing.value = row ? { code: row.code, name: row.name, businessType: row.businessType,
    bpmnXml: row.bpmnXml, version: row.version }
    : { code: '', name: '', businessType: '', bpmnXml: '', version: 0 };
  formError.value = '';
}

function copyPublishedXml(xml: string) {
  const row = historyTarget.value;
  if (!row) return;
  historyTarget.value = undefined;
  openEditor(row);
  if (editing.value) editing.value.bpmnXml = xml;
}

function insertStarter() {
  const draft = editing.value;
  const actorId = session.actorId;
  if (!draft || !/^[a-z][a-z0-9_]{2,63}$/.test(draft.code) || !actorId || !/^[1-9][0-9]{0,18}$/.test(actorId)) {
    formError.value = '请先填写有效的流程编码，并使用有效账号登录';
    return;
  }
  draft.bpmnXml = `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"
  xmlns:flowable="http://flowable.org/bpmn" targetNamespace="ism">
  <process id="${draft.code}" isExecutable="true">
    <startEvent id="start"/>
    <userTask id="review" name="人工审批" flowable:candidateUsers="${actorId}"/>
    <endEvent id="end"/>
    <sequenceFlow id="to_review" sourceRef="start" targetRef="review"/>
    <sequenceFlow id="to_end" sourceRef="review" targetRef="end"/>
  </process>
</definitions>`;
  formError.value = '';
}

function applySequence(xml: string) {
  if (!editing.value) return;
  editing.value.bpmnXml = xml;
  designing.value = false;
  formError.value = '';
}

async function save() {
  const draft = editing.value;
  if (busy.value || designing.value || !draft) return;
  const body = { ...draft, name: draft.name.trim(), businessType: draft.businessType.trim(), code: draft.code.trim() };
  if (!body.name || !body.bpmnXml.trim() || !/^[a-z][a-z0-9_]{2,63}$/.test(body.code)
    || !/^[A-Z][A-Z0-9_]{1,63}$/.test(body.businessType)) {
    formError.value = '请填写名称、BPMN 和有效的编码。流程编码使用小写，业务类型使用大写。';
    return;
  }
  const current = generation;
  busy.value = true;
  formError.value = '';
  try {
    const result = selected.value
      ? await session.client.PUT('/workflows/definitions/{id}', { params: { path: { id: selected.value.id } }, body })
      : await session.client.POST('/workflows/definitions', { body });
    if (current !== generation) return;
    if (!result.data?.data) {
      formError.value = result.response.status === 409 ? '编码已使用或版本已变更。请保存本地编辑内容后刷新核对。'
        : result.error?.error.message ?? '流程保存失败';
      return;
    }
    editing.value = undefined;
    ElMessage.success('流程草稿已保存');
    await loadDefinitions();
  } catch {
    if (current === generation) formError.value = '保存结果未确认，请核对流程列表';
  } finally {
    busy.value = false;
  }
}

async function publish(row: Definition) {
  if (busy.value) return;
  const current = generation;
  busy.value = true;
  try {
    try { await ElMessageBox.confirm(`发布第 ${row.currentVersion + 1} 版？已发起的流程继续使用原版次。`, '发布流程'); }
    catch { return; }
    if (current !== generation) return;
    const { data, error, response } = await session.client.POST('/workflows/definitions/{id}/publish', {
      params: { path: { id: row.id }, query: { version: row.version } },
    });
    if (current !== generation) return;
    if (!data?.data) {
      ElMessage.error(error?.error.message ?? '流程发布失败');
      if (response.status === 409) await loadDefinitions();
      return;
    }
    ElMessage.success(`第 ${data.data.currentVersion} 版已发布`);
    await loadDefinitions();
  } catch {
    if (current === generation) ElMessage.error('发布结果未确认，请核对流程列表');
  } finally {
    busy.value = false;
  }
}

function openStart(row: Definition) {
  businessId.value = '';
  startError.value = '';
  starting.value = row;
}

async function start() {
  const row = starting.value;
  const id = businessId.value.trim();
  if (!row || busy.value || !id) return;
  const current = generation;
  busy.value = true;
  startError.value = '';
  try {
    const { data, error } = await session.client.POST('/workflows/instances', { body: { definitionCode: row.code, businessId: id } });
    if (current !== generation) return;
    if (!data?.data) {
      startError.value = error?.error.message ?? '流程发起失败';
      return;
    }
    starting.value = undefined;
    ElMessage.success(`流程已发起，使用第 ${data.data.definitionVersion} 版`);
    await loadInstances();
  } catch {
    if (current === generation) {
      starting.value = undefined;
      ElMessage.warning('发起结果未确认，请先到「我的发起」核对');
      await loadInstances();
    }
  } finally {
    busy.value = false;
  }
}

function loadWorkspace() {
  generation++;
  definitions.value = [];
  instances.value = [];
  editing.value = undefined;
  historyTarget.value = undefined;
  timelineTarget.value = undefined;
  starting.value = undefined;
  if (session.accessToken) {
    void loadDefinitions();
    void loadInstances();
  }
}
watch(() => session.accessToken, loadWorkspace);
onMounted(loadWorkspace);
</script>

<template>
  <div class="page">
    <div class="page-heading">
      <h1>流程定义</h1>
      <el-button type="primary" :disabled="busy || loading || !!listError" @click="openEditor()">新建流程</el-button>
    </div>
    <el-card shadow="never">
      <template v-if="listError"><p role="alert">{{ listError }}</p><el-button @click="loadDefinitions">重试读取流程</el-button></template>
      <el-table v-else v-loading="loading" :data="definitions" empty-text="暂无流程定义">
        <el-table-column prop="name" label="流程名称" min-width="150" />
        <el-table-column prop="code" label="编码" min-width="140" />
        <el-table-column prop="businessType" label="业务类型" min-width="130" />
        <el-table-column label="发布状态" min-width="145">
          <template #default="{ row }">
            <el-tag v-if="row.currentVersion" type="success">已发布第 {{ row.currentVersion }} 版</el-tag>
            <el-tag v-if="row.status === 'DRAFT'" type="info">草稿</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="操作" min-width="260">
          <template #default="{ row }">
            <el-button link type="primary" :disabled="busy" @click="openEditor(row)">编辑草稿</el-button>
            <el-button v-if="row.status === 'DRAFT'" link type="primary" :disabled="busy" @click="publish(row)">发布</el-button>
            <el-button v-if="row.currentVersion" link type="primary" :disabled="busy" @click="historyTarget = row">版本历史</el-button>
            <el-button v-if="row.currentVersion" link type="primary" :disabled="busy" @click="openStart(row)">发起</el-button>
          </template>
        </el-table-column>
      </el-table>
    </el-card>

    <el-card shadow="never">
      <template #header><div class="section-heading"><h2>我的发起</h2><el-button :loading="instanceLoading" @click="loadInstances">刷新发起记录</el-button></div></template>
      <p v-if="instanceError" role="alert">{{ instanceError }}</p>
      <el-table v-else v-loading="instanceLoading" :data="instances" empty-text="暂无发起记录">
        <el-table-column prop="businessId" label="业务编号" min-width="130" />
        <el-table-column prop="businessType" label="业务类型" min-width="130" />
        <el-table-column prop="definitionVersion" label="流程版次" width="100" />
        <el-table-column label="状态" width="105">
          <template #default="{ row }">
            <el-tag :type="row.result === 'REJECTED' ? 'danger' : row.result === 'APPROVED' ? 'success' : 'info'">
              {{ row.result === 'REJECTED' ? '已驳回' : row.result === 'APPROVED' ? '已通过'
                : row.status === 'RUNNING' ? '审批中' : row.status === 'CANCELLED' ? '已取消' : '已结束' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="startedAt" label="发起时间" min-width="170" />
        <el-table-column prop="processInstanceId" label="流程实例 ID" min-width="150" show-overflow-tooltip />
        <el-table-column label="操作" width="90">
          <template #default="{ row }"><el-button link type="primary" @click="timelineTarget = row.id">办理历程</el-button></template>
        </el-table-column>
      </el-table>
    </el-card>

    <WorkflowInstanceTimeline v-if="timelineTarget" :key="timelineTarget" :instance-id="timelineTarget" @close="timelineTarget = undefined" @changed="loadInstances" />
    <WorkflowVersionHistory v-if="historyTarget" :definition-id="historyTarget.id" :definition-name="historyTarget.name"
      :current-version="historyTarget.currentVersion" @close="historyTarget = undefined" @copy="copyPublishedXml" />

    <el-dialog :model-value="!!editing" :title="selected ? '编辑流程草稿' : '新建流程'"
      width="min(840px, calc(100vw - 32px))" :close-on-click-modal="false" :close-on-press-escape="!busy"
      :show-close="!busy" @update:model-value="editing = undefined">
      <el-form v-if="editing" label-position="top" :disabled="busy" @submit.prevent="save">
        <el-form-item label="流程编码" required><el-input v-model="editing.code" :disabled="!!selected" maxlength="64" placeholder="如 supplier_review" /></el-form-item>
        <el-form-item label="流程名称" required><el-input v-model="editing.name" maxlength="100" /></el-form-item>
        <el-form-item label="业务类型" required><el-input v-model="editing.businessType" :disabled="!!selected?.currentVersion" maxlength="64" placeholder="如 SUPPLIER" /></el-form-item>
        <WorkflowSequenceEditor v-if="designing" :code="editing.code" :xml="editing.bpmnXml"
          @apply="applySequence" @cancel="designing = false" />
        <template v-else>
          <el-button @click="designing = true">配置顺序审批</el-button>
          <el-button v-if="!editing.bpmnXml" @click="insertStarter">载入单节点审批示例</el-button>
          <el-form-item label="BPMN XML" required>
            <el-input v-model="editing.bpmnXml" type="textarea" :rows="12" maxlength="500000" />
          </el-form-item>
        </template>
        <p v-if="formError" role="alert">{{ formError }}</p>
      </el-form>
      <template #footer>
        <el-button :disabled="busy" @click="editing = undefined">取消</el-button>
        <el-button type="primary" :loading="busy" :disabled="designing" @click="save">保存草稿</el-button>
      </template>
    </el-dialog>

    <el-dialog :model-value="!!starting" title="发起审批" width="min(520px, calc(100vw - 32px))"
      :close-on-click-modal="false" :close-on-press-escape="!busy" :show-close="!busy" @update:model-value="starting = undefined">
      <p>{{ starting?.name }} · 使用最新发布版</p>
      <el-form label-position="top" :disabled="busy" @submit.prevent="start">
        <el-form-item label="业务编号" required><el-input v-model="businessId" maxlength="128" /></el-form-item>
        <p>编号用于关联和查询流程实例。</p>
        <p v-if="startError" role="alert">{{ startError }}</p>
      </el-form>
      <template #footer>
        <el-button :disabled="busy" @click="starting = undefined">取消</el-button>
        <el-button type="primary" :disabled="!businessId.trim()" :loading="busy" @click="start">确认发起</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.section-heading { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.section-heading h2 { margin: 0; font-size: 16px; }
</style>
