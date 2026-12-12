<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import type { components } from '@ism/api-client';
import FileEvidenceActions from '../components/FileEvidenceActions.vue';
import FileUploadField from '../components/FileUploadField.vue';
import { useSessionStore } from '../stores/session';

type Acceptance = components['schemas']['QualityAcceptance'];
type FailureDetails = components['schemas']['QualityAcceptanceFailure'];
type Item = components['schemas']['QualityInspectionItem'];
type Project = components['schemas']['ProjectSummary'];
type Standard = components['schemas']['QualityStandard'];

const session = useSessionStore();
const rows = ref<Acceptance[]>([]);
const loading = ref(false);
const listError = ref('');
const page = ref(0);
const hasNext = ref(false);
let listRequest = 0;
const detail = ref<Acceptance>();
const verdicts = { PASS: '通过', FAIL: '不通过', CONDITIONAL_PASS: '有条件通过' };
const approvalTarget = ref<Acceptance>();
const approvalError = ref('');
const approving = ref(false);
const approval = reactive({ deviation: '', followUpAction: '', allowedQuantity: undefined as number | undefined, deadline: '' });

function openApproval(record: Acceptance) {
  Object.assign(approval, { deviation: '', followUpAction: '', allowedQuantity: undefined, deadline: '' });
  approvalError.value = '';
  approvalTarget.value = record;
}

async function approveConditional() {
  const target = approvalTarget.value;
  if (!target || approving.value) return;
  approvalError.value = '';
  const deviation = approval.deviation.trim();
  const followUpAction = approval.followUpAction.trim();
  const allowedQuantity = approval.allowedQuantity;
  if (!deviation || !followUpAction || !allowedQuantity || !approval.deadline) {
    approvalError.value = '请填写偏差、批准数量、期限和后续动作';
    return;
  }
  const token = session.accessToken;
  approving.value = true;
  try {
    try {
      await ElMessageBox.confirm('确定批准本单在所填数量和期限内有条件通过？原检验判定和整改记录仍可追溯。', '确认让步批准');
    } catch {
      return;
    }
    if (token !== session.accessToken) return;
    const { data, error, response } = await session.client.POST('/quality/acceptances/{id}/conditional-approval', {
      params: { path: { id: target.id } },
      body: { deviation, followUpAction, allowedQuantity, deadline: approval.deadline },
    });
    if (token !== session.accessToken) return;
    if (!data?.data) {
      approvalError.value = error?.error.message || '有条件通过审批失败';
      if (response.status === 409) await load();
      return;
    }
    approvalTarget.value = undefined;
    detail.value = data.data;
    ElMessage.success('已批准有条件通过');
    await load();
  } catch {
    if (token === session.accessToken) approvalError.value = '批准结果未确认，请刷新台账核对';
  } finally {
    approving.value = false;
  }
}

const editor = ref(false);
const saving = ref(false);
const formError = ref('');
const form = reactive({ acceptanceNo: '', projectId: '', category: '', standardVersionId: '', batchNo: '',
  inspectedQuantity: 1 as number | undefined });
const projects = ref<Project[]>([]);
const selectedProject = ref<Project>();
let projectRequest = 0;
const projectLoading = ref(false);
const projectError = ref('');
const standards = ref<Standard[]>([]);
let standardRequest = 0;
const standardLoading = ref(false);
const standardError = ref('');
const matchedCategory = ref('');
const matchPage = ref(0);
const matchHasNext = ref(false);
const chosenStandard = computed(() => standards.value.find(item => item.id === form.standardVersionId));
const readings = ref<{ value: string; passed?: boolean }[]>([]);
const requireFailure = ref(false);
type FailureDraft = Omit<FailureDetails, 'defectiveQuantity'> & { defectiveQuantity: number | undefined };
const defaultFailure = (): FailureDraft => ({
  description: '', defectiveQuantity: 1, unit: '件', evidenceFileId: '', deadline: '',
  category: 'DELIVERY', severity: 'MEDIUM',
});
const failure = reactive(defaultFailure());
const categories = { MATERIAL: '来料', PROCESS: '过程', DELIVERY: '交付', DOCUMENT: '文件', OTHER: '其他' };
const severities = { LOW: '低', MEDIUM: '中', HIGH: '高', CRITICAL: '重大' };

const showFailure = computed(() => requireFailure.value || (chosenStandard.value?.inspectionItems ?? []).some((item, index) => {
  const reading = readings.value[index];
  if (!reading?.value.trim()) return false;
  if (item.type !== 'NUMBER') return reading.passed === false;
  const value = Number(reading.value);
  return item.minValue != null && item.maxValue != null && (value < item.minValue || value > item.maxValue);
}));

function evidenceItem(item: Item) {
  return item.type === 'ATTACHMENT' || item.type === 'THIRD_PARTY_REPORT';
}

async function load(target = page.value) {
  const request = ++listRequest;
  listError.value = '';
  loading.value = true;
  try {
    const { data, error } = await session.client.GET('/quality/acceptances', { params: { query: { page: target } } });
    if (request !== listRequest) return;
    if (!data?.data) {
      listError.value = error?.error.message || '验收台账读取失败';
      return;
    }
    rows.value = data.data.items;
    hasNext.value = data.data.hasNext;
    page.value = target;
  } catch {
    if (request === listRequest) listError.value = '验收台账读取失败';
  } finally {
    if (request === listRequest) loading.value = false;
  }
}

async function searchProjects(keyword = '') {
  const request = ++projectRequest;
  projectLoading.value = true;
  projectError.value = '';
  projects.value = [];
  try {
    const { data, error } = await session.client.GET('/projects', {
      params: { query: { keyword: keyword.trim().slice(0, 100) || undefined, status: 'ACTIVE', size: 100 } },
    });
    if (request !== projectRequest) return;
    projects.value = data?.data?.items ?? [];
    if (!data?.data) projectError.value = error?.error.message || '项目读取失败';
  } catch {
    if (request === projectRequest) projectError.value = '项目读取失败';
  } finally {
    if (request === projectRequest) projectLoading.value = false;
  }
}

function selectProject(id: string) {
  selectedProject.value = projects.value.find(project => project.id === id)
    ?? (selectedProject.value?.id === id ? selectedProject.value : undefined);
}

function clearMatches() {
  standardRequest++;
  standardLoading.value = false;
  standardError.value = '';
  standards.value = [];
  matchedCategory.value = '';
  form.standardVersionId = '';
  readings.value = [];
}

async function matchStandards(target = 0) {
  clearMatches();
  const category = form.category.trim();
  if (!category) {
    standardError.value = '请输入品类名称';
    return;
  }
  const request = ++standardRequest;
  standardLoading.value = true;
  try {
    const { data, error } = await session.client.GET('/quality/standards/matches', {
      params: { query: { category, page: target } },
    });
    if (request !== standardRequest) return;
    if (!data?.data) {
      standardError.value = error?.error.message || '标准匹配失败';
      return;
    }
    standards.value = data.data.items;
    matchedCategory.value = category;
    matchPage.value = target;
    matchHasNext.value = data.data.hasNext;
  } catch {
    if (request === standardRequest) standardError.value = '标准匹配失败';
  } finally {
    if (request === standardRequest) standardLoading.value = false;
  }
}

function openEditor() {
  Object.assign(failure, defaultFailure());
  requireFailure.value = false;
  Object.assign(form, { acceptanceNo: '', projectId: '', category: '', standardVersionId: '', batchNo: '', inspectedQuantity: 1 });
  selectedProject.value = undefined;
  formError.value = '';
  clearMatches();
  editor.value = true;
  void searchProjects();
}

function readStandard() {
  requireFailure.value = false;
  readings.value = (chosenStandard.value?.inspectionItems ?? []).map(() => ({ value: '' }));
}

async function submit() {
  if (saving.value) return;
  formError.value = '';
  const acceptanceNo = form.acceptanceNo.trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9_-]{1,63}$/.test(acceptanceNo) || !form.projectId || !form.standardVersionId
    || !form.inspectedQuantity || form.inspectedQuantity < 0.001) {
    formError.value = '请核对验收编号、项目、质量标准及验收数量';
    return;
  }
  let failureDetails: FailureDetails | undefined;
  if (showFailure.value) {
    const description = failure.description.trim();
    const unit = failure.unit.trim();
    const defectiveQuantity = failure.defectiveQuantity;
    if (!description || !unit || !defectiveQuantity || defectiveQuantity < 0.001
      || defectiveQuantity > form.inspectedQuantity || !failure.deadline || !failure.evidenceFileId) {
      formError.value = '请补全不符合项信息，并确认缺陷数量不超过验收数量';
      return;
    }
    failureDetails = { ...failure, description, unit, defectiveQuantity };
  }
  const token = session.accessToken;
  const body = { acceptanceNo, projectId: form.projectId, standardVersionId: form.standardVersionId,
    batchNo: form.batchNo.trim() || undefined, inspectedQuantity: form.inspectedQuantity, failure: failureDetails,
    readings: readings.value.flatMap(({ value, passed }, itemIndex) => value.trim()
      ? [{ itemIndex, value: value.trim(), passed }] : []),
  };
  saving.value = true;
  try {
    const { data, error } = await session.client.POST('/quality/acceptances', { body });
    if (token !== session.accessToken) return;
    if (!data?.data) {
      formError.value = error?.error.message || '验收登记失败';
      if (!failureDetails && formError.value === '不通过的验收须补充不符合项信息') requireFailure.value = true;
      return;
    }
    editor.value = false;
    detail.value = data.data;
    ElMessage.success('验收结果已保存');
    await load(0);
  } catch {
    if (token === session.accessToken) formError.value = '提交结果未确认，请关闭表单并刷新台账核对编号';
  } finally {
    saving.value = false;
  }
}

watch(() => session.accessToken, () => {
  editor.value = false;
  detail.value = undefined;
  approvalTarget.value = undefined;
  rows.value = [];
  projectRequest++;
  projects.value = [];
  selectedProject.value = undefined;
  clearMatches();
  void load(0);
});
onMounted(() => void load());
</script>

<template>
  <div class="page">
    <div class="page-heading"><h1>质量验收</h1><el-button type="primary" @click="openEditor">登记验收</el-button></div>
    <el-card class="table-card" shadow="never">
      <template v-if="listError">
        <p role="alert">{{ listError }}</p>
        <el-button @click="load()">重试读取</el-button>
      </template>
      <el-table v-else v-loading="loading" :data="rows" empty-text="暂无质量验收记录">
        <el-table-column prop="acceptanceNo" label="验收编号" min-width="140" />
        <el-table-column prop="projectName" label="项目" min-width="150" />
        <el-table-column prop="supplierName" label="供应商" min-width="150" />
        <el-table-column label="标准" min-width="150">
          <template #default="{ row }">{{ row.standardCode }} · 第 {{ row.standardEdition }} 版</template>
        </el-table-column>
        <el-table-column label="结果" width="100">
          <template #default="{ row }"><el-tag :type="row.result === 'PASS' ? 'success' : row.result === 'CONDITIONAL_PASS' ? 'warning' : 'danger'">{{ verdicts[row.result as Acceptance['result']] }}</el-tag></template>
        </el-table-column>
        <el-table-column label="操作" width="85">
          <template #default="{ row }"><el-button link type="primary" @click="detail = row">详情</el-button></template>
        </el-table-column>
      </el-table>
      <div class="pagination">
        <el-button :disabled="loading || page === 0" @click="load(page - 1)">上一页</el-button>
        <span>第 {{ page + 1 }} 页</span>
        <el-button :disabled="loading || !hasNext" @click="load(page + 1)">下一页</el-button>
      </div>
    </el-card>

    <el-dialog v-model="editor" title="登记质量验收" width="min(720px, calc(100vw - 32px))"
      :close-on-click-modal="false" :close-on-press-escape="!saving" :show-close="!saving">
      <el-form label-position="top" :disabled="saving" @submit.prevent="submit">
        <el-form-item label="验收编号" required><el-input v-model="form.acceptanceNo" maxlength="64" /></el-form-item>
        <el-form-item label="所属项目" required>
          <el-select v-model="form.projectId" filterable remote :remote-method="searchProjects" :loading="projectLoading"
            placeholder="搜索进行中的项目" @change="selectProject">
            <el-option v-if="selectedProject && !projects.some(project => project.id === selectedProject?.id)"
              :label="selectedProject.name" :value="selectedProject.id" />
            <el-option v-for="project in projects" :key="project.id" :label="project.name" :value="project.id" />
          </el-select>
          <span v-if="projectError" role="alert">{{ projectError }}</span>
        </el-form-item>
        <el-form-item label="批次编号"><el-input v-model="form.batchNo" maxlength="120" /></el-form-item>
        <el-form-item label="验收数量" required><el-input-number v-model="form.inspectedQuantity" :min="0.001" :precision="3" /></el-form-item>
        <el-form-item label="品类名称" required>
          <el-input v-model="form.category" maxlength="120" @input="clearMatches" />
          <el-button :loading="standardLoading" @click="matchStandards()">匹配已发布标准</el-button>
          <span v-if="standardError" role="alert">{{ standardError }}</span>
          <span v-else-if="matchedCategory && !standards.length" role="status">该品类暂无适用标准</span>
        </el-form-item>
        <el-form-item v-if="standards.length" label="质量标准" required>
          <el-select v-model="form.standardVersionId" @change="readStandard">
            <el-option v-for="standard in standards" :key="standard.id"
              :label="`${standard.name} · 第 ${standard.edition} 版`" :value="standard.id"
              :disabled="!standard.inspectionItems?.length" />
          </el-select>
          <span v-if="standards.every(standard => !standard.inspectionItems?.length)" role="status">匹配标准均未配置检验项</span>
          <template v-if="matchPage || matchHasNext">
            <el-button :disabled="matchPage === 0" @click="matchStandards(matchPage - 1)">上一页</el-button>
            <el-button :disabled="!matchHasNext" @click="matchStandards(matchPage + 1)">下一页</el-button>
          </template>
        </el-form-item>
        <section v-if="chosenStandard" :key="chosenStandard.id" aria-label="检验结果录入">
          <h3>检验结果</h3>
          <el-card v-for="(item, index) in chosenStandard.inspectionItems" :key="item.name" shadow="never">
            <template v-if="readings[index]">
              <p v-if="item.sampleSize">抽样数量 {{ item.sampleSize }}</p>
              <el-form-item :label="item.name" :required="item.required">
                <FileUploadField v-if="evidenceItem(item)" v-model="readings[index].value" />
                <el-select v-else-if="item.type === 'ENUM'" v-model="readings[index].value" clearable>
                  <el-option v-for="option in item.options" :key="option" :label="option" :value="option" />
                </el-select>
                <el-input v-else v-model="readings[index].value" :inputmode="item.type === 'NUMBER' ? 'decimal' : 'text'"
                  :maxlength="item.type === 'NUMBER' ? 20 : 2000" />
                <span v-if="item.type === 'NUMBER'">合格区间 {{ item.minValue }} 至 {{ item.maxValue }}</span>
              </el-form-item>
              <el-form-item v-if="item.type !== 'NUMBER' && readings[index].value" :label="`${item.name}判定`" required>
                <el-radio-group v-model="readings[index].passed">
                  <el-radio :value="true">合格</el-radio><el-radio :value="false">不合格</el-radio>
                </el-radio-group>
              </el-form-item>
            </template>
          </el-card>
        </section>
        <section v-if="showFailure" aria-label="不符合项信息">
          <h3>不符合项信息</h3>
          <p>验收不通过时自动登记，整改责任人默认为当前登记人。</p>
          <el-form-item label="问题描述" required><el-input v-model="failure.description" type="textarea" maxlength="1000" /></el-form-item>
          <el-form-item label="缺陷数量" required><el-input-number v-model="failure.defectiveQuantity" :min="0.001" :precision="3" /></el-form-item>
          <el-form-item label="数量单位" required><el-input v-model="failure.unit" maxlength="32" /></el-form-item>
          <el-form-item label="问题类别" required>
            <el-select v-model="failure.category"><el-option v-for="(label, category) in categories" :key="category" :label="label" :value="category" /></el-select>
          </el-form-item>
          <el-form-item label="问题等级" required>
            <el-select v-model="failure.severity"><el-option v-for="(label, severity) in severities" :key="severity" :label="label" :value="severity" /></el-select>
          </el-form-item>
          <el-form-item label="整改期限" required>
            <el-date-picker v-model="failure.deadline" value-format="YYYY-MM-DD" placeholder="选择整改期限" />
          </el-form-item>
          <el-form-item label="不符合项证据" required>
            <FileUploadField v-if="editor" v-model="failure.evidenceFileId" />
          </el-form-item>
        </section>
        <p v-if="formError" role="alert">{{ formError }}</p>
      </el-form>
      <template #footer>
        <el-button :disabled="saving" @click="editor = false">取消</el-button>
        <el-button type="primary" :loading="saving" @click="submit">提交验收</el-button>
      </template>
    </el-dialog>

    <el-drawer :model-value="!!detail" title="质量验收详情" size="min(630px, 100vw)" @close="detail = undefined">
      <template v-if="detail">
        <el-descriptions :column="1" border>
          <el-descriptions-item label="验收编号">{{ detail.acceptanceNo }}</el-descriptions-item>
          <el-descriptions-item label="项目及供应商">{{ detail.projectName }} · {{ detail.supplierName }}</el-descriptions-item>
          <el-descriptions-item label="标准版本">{{ detail.standardName }}（{{ detail.standardCode }} · 第 {{ detail.standardEdition }} 版）</el-descriptions-item>
          <el-descriptions-item label="批次">{{ detail.batchNo || '—' }}</el-descriptions-item>
          <el-descriptions-item label="验收数量">{{ detail.inspectedQuantity }}</el-descriptions-item>
          <el-descriptions-item label="结果">{{ verdicts[detail.result] }}</el-descriptions-item>
          <el-descriptions-item v-if="detail.ncrNo" label="关联不符合项">
            <router-link :to="{ path: '/quality/nonconformances', query: { keyword: detail.ncrNo } }">{{ detail.ncrNo }}</router-link>
          </el-descriptions-item>
        </el-descriptions>
        <section v-if="detail.conditionalApproval" aria-label="有条件通过记录">
          <h3>有条件通过记录</h3>
          <el-descriptions :column="1" border>
            <el-descriptions-item label="偏差及批准理由">{{ detail.conditionalApproval.deviation }}</el-descriptions-item>
            <el-descriptions-item label="批准数量">{{ detail.conditionalApproval.allowedQuantity }}</el-descriptions-item>
            <el-descriptions-item label="批准期限">{{ detail.conditionalApproval.deadline }}</el-descriptions-item>
            <el-descriptions-item label="后续动作">{{ detail.conditionalApproval.followUpAction }}</el-descriptions-item>
            <el-descriptions-item label="批准人">{{ detail.conditionalApproval.approverName || detail.conditionalApproval.approverId }}</el-descriptions-item>
            <el-descriptions-item label="批准时间">{{ detail.conditionalApproval.approvedAt.replace('T', ' ') }}</el-descriptions-item>
          </el-descriptions>
        </section>
        <h3>检验结果</h3>
        <el-descriptions v-for="finding in detail.findings" :key="finding.item.name" :column="1" border>
          <el-descriptions-item label="检验项">{{ finding.item.name }}</el-descriptions-item>
          <el-descriptions-item v-if="finding.item.type === 'NUMBER'" label="当时合格区间">{{ finding.item.minValue }} 至 {{ finding.item.maxValue }}</el-descriptions-item>
          <el-descriptions-item label="实测结果">
            <FileEvidenceActions v-if="finding.value && evidenceItem(finding.item)" :file-id="finding.value" />
            <span v-else>{{ finding.value ?? '未检' }}</span>
          </el-descriptions-item>
          <el-descriptions-item label="判定">{{ finding.passed == null ? '未检' : finding.passed ? '合格' : '不合格' }}</el-descriptions-item>
        </el-descriptions>
      </template>
      <template v-if="detail?.canApproveConditional" #footer>
        <el-button type="warning" @click="openApproval(detail)">批准有条件通过</el-button>
      </template>
    </el-drawer>

    <el-dialog :model-value="!!approvalTarget" title="批准有条件通过" width="min(640px, calc(100vw - 32px))"
      :close-on-click-modal="false" :close-on-press-escape="!approving" :show-close="!approving" @update:model-value="approvalTarget = undefined">
      <el-form label-position="top" :disabled="approving" @submit.prevent="approveConditional">
        <el-form-item label="偏差及批准理由" required><el-input v-model="approval.deviation" type="textarea" maxlength="1000" /></el-form-item>
        <el-form-item label="批准数量" required><el-input-number v-model="approval.allowedQuantity" :min="0.001" :precision="3" /></el-form-item>
        <el-form-item label="批准期限" required><el-date-picker v-model="approval.deadline" placeholder="选择批准期限" value-format="YYYY-MM-DD" /></el-form-item>
        <el-form-item label="后续动作" required><el-input v-model="approval.followUpAction" type="textarea" maxlength="1000" /></el-form-item>
        <p v-if="approvalError" role="alert">{{ approvalError }}</p>
      </el-form>
      <template #footer>
        <el-button :disabled="approving" @click="approvalTarget = undefined">取消</el-button>
        <el-button type="warning" :loading="approving" @click="approveConditional">提交批准</el-button>
      </template>
    </el-dialog>
  </div>
</template>
