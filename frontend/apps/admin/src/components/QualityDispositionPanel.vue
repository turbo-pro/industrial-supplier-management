<script setup lang="ts">
import { onMounted, onUnmounted, reactive, ref } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import type { components } from '@ism/api-client';
import { useSessionStore } from '../stores/session';
import FileEvidenceActions from './FileEvidenceActions.vue';
import FileUploadField from './FileUploadField.vue';

type Disposition = components['schemas']['QualityDisposition'];
type Type = components['schemas']['QualityDispositionType'];
type Decision = components['schemas']['ReviewQualityDisposition']['decision'];

const props = defineProps<{ ncr: Pick<components['schemas']['QualityNcr'], 'id' | 'ncrNo'> }>();
const emit = defineEmits<{ close: [] }>();
const session = useSessionStore();
const types: Record<Type, string> = {
  RETURN: '退货', REPLACE: '换货', REWORK: '返工', REPAIR: '返修', DOWNGRADE: '降级使用',
  CONCESSION: '让步接收', SCRAP: '报废', SERVICE: '补交服务', CLAIM: '费用索赔', RECORD: '仅记录',
};
const statuses = { PENDING: '待评审', APPROVED: '已批准', REJECTED: '已驳回' };
const rows = ref<Disposition[]>([]);
const page = ref(0);
const hasNext = ref(false);
const canPropose = ref(false);
const defectiveQuantity = ref(0);
const unit = ref('');
const loading = ref(false);
const listError = ref('');
const formError = ref('');
const editing = ref(false);
const saving = ref(false);
let live = true;
const form = reactive({ type: 'REWORK' as Type, quantity: undefined as number | undefined,
  reason: '', evidenceFileId: '', validUntil: '' });

async function load(target = page.value) {
  if (loading.value) return;
  listError.value = '';
  loading.value = true;
  try {
    const { data, error } = await session.client.GET('/quality/nonconformances/{ncrId}/dispositions', {
      params: { path: { ncrId: props.ncr.id }, query: { page: target } },
    });
    if (!live) return;
    if (!data?.data) {
      listError.value = error?.error.message || '处置方案读取失败';
      return;
    }
    rows.value = data.data.items;
    canPropose.value = data.data.canPropose;
    defectiveQuantity.value = data.data.defectiveQuantity;
    unit.value = data.data.unit;
    page.value = target;
    hasNext.value = data.data.hasNext;
  } catch {
    if (live) listError.value = '处置方案读取失败';
  } finally {
    loading.value = false;
  }
}

function openProposal() {
  Object.assign(form, { type: 'REWORK', quantity: undefined, reason: '', evidenceFileId: '', validUntil: '' });
  formError.value = '';
  editing.value = true;
}

async function propose() {
  if (saving.value) return;
  const { type, quantity, reason, evidenceFileId, validUntil } = form;
  formError.value = '';
  if (!quantity || quantity < 0.001 || quantity > defectiveQuantity.value || !reason.trim() || (type === 'CONCESSION' && !validUntil)) {
    formError.value = '请填写处置数量、理由及让步接收所需的有效期';
    return;
  }
  saving.value = true;
  try {
    const { data, error } = await session.client.POST('/quality/nonconformances/{ncrId}/dispositions', {
      params: { path: { ncrId: props.ncr.id } },
      body: { type, quantity, reason: reason.trim(), evidenceFileId: evidenceFileId || undefined, validUntil: validUntil || undefined },
    });
    if (!live) return;
    if (!data?.data) {
      formError.value = error?.error.message || '方案提交失败';
      return;
    }
    ElMessage.success('处置方案已提交评审');
    editing.value = false;
    await load(0);
  } catch {
    if (live) formError.value = '提交结果未确认，请先刷新台账核对';
  } finally {
    saving.value = false;
  }
}

async function review(row: Disposition, decision: Decision) {
  if (saving.value) return;
  saving.value = true;
  try {
    let note: string;
    try {
      const result = await ElMessageBox.prompt('请输入评审意见', decision === 'APPROVED' ? '批准处置方案' : '驳回处置方案', {
        inputValidator: (value: string) => (!!value?.trim() && value.length <= 1000) || '请填写不超过 1000 字的评审意见',
      });
      note = result.value.trim();
    } catch {
      return;
    }
    if (!live) return;
    const { data, error, response } = await session.client.POST('/quality/nonconformances/{ncrId}/dispositions/{id}/review', {
      params: { path: { ncrId: props.ncr.id, id: row.id } }, body: { decision, note },
    });
    if (!live) return;
    if (!data?.data) {
      ElMessage.error(error?.error.message || '评审失败');
      if (response.status === 409) await load();
      return;
    }
    ElMessage.success('评审结果已保存');
    await load();
  } catch {
    if (live) ElMessage.error('评审结果未确认，请刷新后核对');
  } finally {
    saving.value = false;
  }
}

onMounted(() => void load());
onUnmounted(() => { live = false; });
</script>

<template>
  <el-dialog :model-value="true" :title="`${ncr.ncrNo} · 处置评审`" width="min(780px, calc(100vw - 32px))"
    :close-on-click-modal="false" :close-on-press-escape="!saving" :show-close="!saving" @update:model-value="emit('close')">
    <p v-if="loading" role="status">正在读取处置方案…</p>
    <template v-else-if="listError"><p role="alert">{{ listError }}</p><el-button @click="load()">重试读取</el-button></template>
    <template v-else>
      <el-button v-if="canPropose && !editing" type="primary" @click="openProposal">提交处置方案</el-button>
      <el-form v-if="editing" label-position="top" :disabled="saving" @submit.prevent="propose">
        <el-form-item label="处置类型" required>
          <el-select v-model="form.type"><el-option v-for="(label, type) in types" :key="type" :label="label" :value="type" /></el-select>
        </el-form-item>
        <el-form-item :label="`处置数量（${unit}）`" required>
          <el-input-number v-model="form.quantity" :min="0.001" :max="defectiveQuantity" :precision="3" />
        </el-form-item>
        <el-form-item label="处置理由" required><el-input v-model="form.reason" type="textarea" maxlength="1000" /></el-form-item>
        <el-form-item label="有效期" :required="form.type === 'CONCESSION'">
          <el-date-picker v-model="form.validUntil" value-format="YYYY-MM-DD" placeholder="选择有效期" />
        </el-form-item>
        <el-form-item label="处置证据"><FileUploadField v-model="form.evidenceFileId" /></el-form-item>
        <p v-if="formError" role="alert">{{ formError }}</p>
        <el-button :disabled="saving" @click="editing = false">取消</el-button>
        <el-button type="primary" :loading="saving" @click="propose">送审</el-button>
      </el-form>
      <el-empty v-if="!rows.length && !editing" description="暂无处置方案" />
      <el-card v-for="row in rows" :key="row.id" shadow="never" :aria-label="`处置方案 ${types[row.type]}`">
        <template #header><strong>{{ types[row.type] }} · {{ row.quantity }} {{ unit }}</strong> <el-tag>{{ statuses[row.status] }}</el-tag></template>
        <el-descriptions :column="1" border>
          <el-descriptions-item label="处置理由">{{ row.reason }}</el-descriptions-item>
          <el-descriptions-item label="有效期">{{ row.validUntil || '—' }}</el-descriptions-item>
          <el-descriptions-item label="提交人">{{ row.proposerName || row.proposedBy }}</el-descriptions-item>
          <el-descriptions-item v-if="row.evidenceFileId" label="处置证据"><FileEvidenceActions :file-id="row.evidenceFileId" /></el-descriptions-item>
          <el-descriptions-item v-if="row.reviewedBy" label="评审人">{{ row.reviewerName || row.reviewedBy }}</el-descriptions-item>
          <el-descriptions-item v-if="row.reviewedAt" label="评审时间">{{ row.reviewedAt.replace('T', ' ') }}</el-descriptions-item>
          <el-descriptions-item v-if="row.reviewNote" label="评审意见">{{ row.reviewNote }}</el-descriptions-item>
        </el-descriptions>
        <div v-if="row.canReview">
          <el-button :disabled="saving" link type="primary" @click="review(row, 'APPROVED')">批准方案</el-button>
          <el-button :disabled="saving" link type="danger" @click="review(row, 'REJECTED')">驳回方案</el-button>
        </div>
      </el-card>
      <div v-if="page || hasNext" class="pagination">
        <el-button :disabled="page === 0 || saving" @click="load(page - 1)">上一页</el-button>
        <span>第 {{ page + 1 }} 页</span>
        <el-button :disabled="!hasNext || saving" @click="load(page + 1)">下一页</el-button>
      </div>
    </template>
  </el-dialog>
</template>
