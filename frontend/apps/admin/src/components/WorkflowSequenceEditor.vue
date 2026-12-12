<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { ElMessageBox } from 'element-plus';
import type { components } from '@ism/api-client';
import { useSessionStore } from '../stores/session';

type Step = { name: string; candidates: string[] };
type EditableStep = Step & { key: number };
const props = defineProps<{ code: string; xml: string }>();
const emit = defineEmits<{ apply: [xml: string]; cancel: [] }>();
const session = useSessionStore();
const directory = ref<components['schemas']['AccessUser'][]>([]);
const directoryLoading = ref(false);
const directoryError = ref(false);
const error = ref('');
const applying = ref(false);
const bpmnNs = 'http://www.omg.org/spec/BPMN/20100524/MODEL';
const flowableNs = 'http://flowable.org/bpmn';
const validId = /^[1-9][0-9]{0,18}$/;
const maxSteps = 20;
let lastKey = 0;

function sequenceXml(code: string, steps: Step[]) {
  const escapeName = (name: string) => name.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const nodes = steps.map((step, index) =>
    `    <userTask id="step_${index + 1}" name="${escapeName(step.name)}" flowable:candidateUsers="${step.candidates.join(',')}"/>`);
  const ordered = ['start', ...steps.map((_, index) => `step_${index + 1}`), 'end'];
  const links = ordered.slice(1).map((target, index) =>
    `    <sequenceFlow id="flow_${index + 1}" sourceRef="${ordered[index]}" targetRef="${target}"/>`);
  return [
    `<definitions xmlns="${bpmnNs}" xmlns:flowable="${flowableNs}" targetNamespace="ism">`,
    `  <process id="${code}" isExecutable="true">`,
    '    <startEvent id="start"/>', ...nodes, '    <endEvent id="end"/>', ...links, '  </process>', '</definitions>',
  ].join('\n');
}

function readGeneratedSequence(): Step[] {
  if (!props.xml.startsWith('<definitions xmlns="' + bpmnNs + '"')) return [];
  const doc = new DOMParser().parseFromString(props.xml, 'application/xml');
  const parsed = Array.from(doc.getElementsByTagNameNS(bpmnNs, 'userTask'), task => ({
    name: task.getAttribute('name') ?? '', candidates: (task.getAttributeNS(flowableNs, 'candidateUsers') ?? '').split(','),
  }));
  return parsed.length <= maxSteps && sequenceXml(props.code, parsed) === props.xml ? parsed : [];
}

const restored = readGeneratedSequence();
const steps = ref<EditableStep[]>(restored.map(step => ({ ...step, key: ++lastKey })));
const candidates = computed(() => {
  const options = new Map(directory.value.map(user => [user.id, {
    label: `${user.displayName}（${user.username}）`, disabled: user.manualLocked || user.status !== 'ACTIVE',
  }]));
  if (session.actorId && !options.has(session.actorId)) options.set(session.actorId, { label: '我自己', disabled: false });
  for (const step of steps.value) {
    for (const id of step.candidates) {
      if (!options.has(id)) options.set(id, { label: `账号 ${id}（未在目录中确认）`, disabled: true });
    }
  }
  return [...options].map(([id, option]) => ({ id, ...option }));
});

async function loadDirectory() {
  directoryLoading.value = true;
  directoryError.value = false;
  try {
    const { data } = await session.client.GET('/access/users');
    if (data?.data) directory.value = data.data;
    else directoryError.value = true;
  } catch {
    directoryError.value = true;
  } finally {
    directoryLoading.value = false;
  }
}

function addStep() {
  if (steps.value.length < maxSteps) steps.value.push({ key: ++lastKey, name: '', candidates: [] });
}

function move(index: number, shift: number) {
  const target = index + shift;
  if (target < 0 || target >= steps.value.length) return;
  const [step] = steps.value.splice(index, 1);
  steps.value.splice(target, 0, step);
}

async function apply() {
  if (applying.value) return;
  error.value = '';
  const code = props.code.trim();
  const normalized = steps.value.map(step => ({ name: step.name.trim(), candidates: [...new Set(step.candidates)] }));
  if (!/^[a-z][a-z0-9_]{2,63}$/.test(code)) {
    error.value = '请先填写有效的流程编码';
    return;
  }
  if (!normalized.length || normalized.some(step => !step.name || step.name.length > 80 || !step.candidates.length
    || step.candidates.some(id => !validId.test(id)))) {
    error.value = '请至少配置一个节点，并为每个节点填写名称和候选人';
    return;
  }
  if (normalized.some(step => step.candidates.some(id => directory.value.some(user =>
    user.id === id && (user.status !== 'ACTIVE' || user.manualLocked))))) {
    error.value = '请替换已停用或锁定的候选账号';
    return;
  }
  const xml = sequenceXml(code, normalized);
  if (props.xml.trim() && xml !== props.xml) {
    applying.value = true;
    try {
      await ElMessageBox.confirm('将当前 BPMN 替换为这里配置的顺序审批流程？', '应用顺序审批配置',
        { confirmButtonText: '替换编辑区', cancelButtonText: '取消' });
    } catch {
      return;
    } finally {
      applying.value = false;
    }
  }
  emit('apply', xml);
}

if (!steps.value.length) addStep();
onMounted(() => void loadDirectory());
</script>

<template>
  <section class="sequence" aria-label="顺序审批配置">
    <h3>顺序审批配置</h3>
    <p>节点从上到下依次办理。每个节点由其中一名候选人认领。</p>
    <p v-if="xml && !restored.length">现有 BPMN 可继续在源码编辑区维护。应用本配置会替换该布局。</p>
    <div v-if="directoryError" role="status">账号目录暂不可用，当前登录账号仍可选择。
      <el-button link @click="loadDirectory">重试读取账号</el-button>
    </div>
    <ol>
      <li v-for="(step, index) in steps" :key="step.key">
        <el-form-item :label="`第 ${index + 1} 步名称`" required>
          <el-input v-model="step.name" maxlength="80" />
        </el-form-item>
        <el-form-item :label="`第 ${index + 1} 步候选人`" required>
          <el-select v-model="step.candidates" multiple filterable collapse-tags :loading="directoryLoading">
            <el-option v-for="option in candidates" :key="option.id" :label="option.label"
              :value="option.id" :disabled="option.disabled" />
          </el-select>
        </el-form-item>
        <div class="actions">
          <el-button :disabled="index === 0 || applying" :aria-label="`上移第 ${index + 1} 步`" @click="move(index, -1)">上移</el-button>
          <el-button :disabled="index === steps.length - 1 || applying" :aria-label="`下移第 ${index + 1} 步`" @click="move(index, 1)">下移</el-button>
          <el-button :disabled="steps.length === 1 || applying" :aria-label="`移除第 ${index + 1} 步`" @click="steps.splice(index, 1)">移除</el-button>
        </div>
      </li>
    </ol>
    <p v-if="error" role="alert">{{ error }}</p>
    <div class="actions">
      <el-button :disabled="steps.length >= maxSteps || applying" @click="addStep">添加审批节点</el-button>
      <el-button :disabled="applying" @click="emit('cancel')">返回源码</el-button>
      <el-button type="primary" :loading="applying" @click="apply">应用到编辑区</el-button>
    </div>
  </section>
</template>

<style scoped>
.sequence { padding: 16px; border: 1px solid var(--el-border-color); border-radius: var(--el-border-radius-base); }
.sequence h3 { margin-top: 0; }
.sequence ol { padding-left: 24px; }
.sequence li { margin-bottom: 16px; }
.actions { display: flex; flex-wrap: wrap; gap: 8px; }
.actions .el-button + .el-button { margin-left: 0; }
</style>
