<script setup lang="ts">
import { onMounted, reactive, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import type { components } from '@ism/api-client';
import { useSessionStore } from '../stores/session';
import PersonalTableViews from '../components/PersonalTableViews.vue';

import FileUploadField from '../components/FileUploadField.vue';
import FileEvidenceActions from '../components/FileEvidenceActions.vue';
import QualityDispositionPanel from '../components/QualityDispositionPanel.vue';

type Ncr = components['schemas']['QualityNcr'];
type Project = components['schemas']['ProjectSummary'];
type Event = components['schemas']['QualityNcrEvent'];
const session = useSessionStore();
const route = useRoute();
const rows = ref<Ncr[]>([]);
const projects = ref<Project[]>([]);
const events = ref<Event[]>([]);
const dispositionTarget = ref<Ncr>();
const loading = ref(false);
const saving = ref(false);
const createError = ref('');
const responsibleUsers = ref<components['schemas']['AccessUser'][]>([]);
const responsibleLoading = ref(false);
const responsibleNotice = ref('');
async function loadResponsibleUsers() {
  const token = session.accessToken;
  responsibleLoading.value = true;
  responsibleUsers.value = [];
  responsibleNotice.value = '';
  try {
    const { data } = await session.client.GET('/access/users');
    if (token !== session.accessToken) return;
    responsibleUsers.value = (data?.data ?? []).filter(user => user.status === 'ACTIVE');
    if (!data?.data) responsibleNotice.value = '用户目录暂不可用，可指派给自己';
  } catch {
    if (token === session.accessToken) responsibleNotice.value = '用户目录暂不可用，可指派给自己';
  } finally {
    if (token === session.accessToken) responsibleLoading.value = false;
  }
}

const createDialog = ref(false);
const actionDialog = ref(false);
const historyTarget = ref<Pick<Ncr, 'id' | 'ncrNo'>>();
const historyLoading = ref(false);
const historyError = ref('');
let historyRequest = 0;
const historyActions: Record<string, string> = {
  CREATE: '登记不符合项', RECTIFY: '提交纠正预防措施', VERIFY_PASS: '复验通过', VERIFY_REJECT: '复验驳回',
};
const selected = ref<Ncr | null>(null);
const reviewDetailId = ref<string>();
const reviewDetail = ref<Ncr>();
const detailError = ref('');
const detailLoading = ref(false);
const verifying = ref(false);
let detailRequest = 0;

function closeReviewDetail() {
  detailRequest++;
  reviewDetailId.value = undefined;
  reviewDetail.value = undefined;
}

async function openReviewDetail(id: string) {
  if (!responsibleUsers.value.length && !responsibleLoading.value) void loadResponsibleUsers();
  const request = ++detailRequest;
  const token = session.accessToken;
  reviewDetailId.value = id;
  reviewDetail.value = undefined;
  detailLoading.value = true;
  detailError.value = '';
  try {
    const { data, error } = await session.client.GET('/quality/nonconformances/{id}', { params: { path: { id } } });
    if (request !== detailRequest || token !== session.accessToken) return;
    reviewDetail.value = data?.data;
    if (!reviewDetail.value) detailError.value = error?.error.message ?? '详情读取失败，请重试';
  } catch {
    if (request === detailRequest && token === session.accessToken) detailError.value = '详情读取失败，请重试';
  } finally {
    if (request === detailRequest) detailLoading.value = false;
  }
}

const total = ref(0);
const filter = reactive({ overdueOnly: false, keyword: '', status: '' as '' | components['schemas']['QualityNcrStatus'], page: 0, size: 20 });
const form = reactive({ ncrNo: '', projectId: '', title: '', category: 'MATERIAL' as components['schemas']['QualityNcrCategory'],
  severity: 'MEDIUM' as components['schemas']['QualityNcrSeverity'], description: '', inspectionDate: '',
  inspectedQuantity: 1, defectiveQuantity: 1, unit: '件', evidenceFileId: '', deadline: '', responsibleUserId: '' });
const action = reactive({ rootCause: '', correction: '', preventiveAction: '', fileId: '' });
const states: Record<string, string> = { OPEN: '待整改', PENDING_REVIEW: '待复验', CLOSED: '已关闭' };
const severities = { LOW: '低', MEDIUM: '中', HIGH: '高', CRITICAL: '重大' };
const categories = { MATERIAL: '来料', PROCESS: '过程', DELIVERY: '交付', DOCUMENT: '文件', OTHER: '其他' };
const columnDefinitions = [{ key: 'ncrNo', label: '编号', required: true, width: 150 }, { key: 'title', label: '不符合项/项目/供应商', required: true, width: 230 },
  { key: 'severity', label: '等级', required: false, width: 100 }, { key: 'quantity', label: '缺陷/验收', required: false, width: 150 },
  { key: 'deadline', label: '整改期限', required: false, width: 130 }, { key: 'status', label: '状态', required: false, width: 120 }];
const tableColumns = ref(columnDefinitions.map(c => ({ key: c.key, visible: true, width: c.width })));

async function load() {
  loading.value = true;
  try {
    const { data, error } = await session.client.GET('/quality/nonconformances', {
      params: { query: { keyword: filter.keyword || undefined, status: filter.status || undefined,
        overdueOnly: filter.overdueOnly || undefined, page: filter.page, size: filter.size } }
    });
    if (error) { ElMessage.error(error.error.message); return; }
    rows.value = data?.data?.items ?? [];
    total.value = data?.data?.total ?? 0;
  } finally { loading.value = false; }
}

const projectLoading = ref(false);
const projectError = ref('');
const projectKeyword = ref('');
const selectedProject = ref<Project>();
let projectRequest = 0;

async function searchProjects(keyword = '') {
  const request = ++projectRequest;
  const token = session.accessToken;
  projectKeyword.value = keyword.trim().slice(0, 100);
  projectLoading.value = true;
  projectError.value = '';
  projects.value = [];
  try {
    const { data, error } = await session.client.GET('/projects', {
      params: { query: { keyword: projectKeyword.value || undefined, status: 'ACTIVE', page: 0, size: 100 } },
    });
    if (request !== projectRequest || token !== session.accessToken) return;
    projects.value = data?.data?.items ?? [];
    if (!data?.data) projectError.value = error?.error.message ?? '项目读取失败';
  } catch {
    if (request === projectRequest && token === session.accessToken) projectError.value = '项目读取失败';
  } finally {
    if (request === projectRequest && token === session.accessToken) projectLoading.value = false;
  }
}

function selectProject(id: string) {
  selectedProject.value = projects.value.find(project => project.id === id)
    ?? (selectedProject.value?.id === id ? selectedProject.value : undefined);
}

function openCreate() {
  selectedProject.value = undefined;
  Object.assign(form, { ncrNo: '', projectId: '', title: '', category: 'MATERIAL', severity: 'MEDIUM',
    description: '', inspectionDate: '', inspectedQuantity: 1, defectiveQuantity: 1,
    unit: '件', evidenceFileId: '', deadline: '', responsibleUserId: session.actorId ?? '' });
  createError.value = '';
  createDialog.value = true;
  void searchProjects();
  void loadResponsibleUsers();
}

async function create() {
  if (saving.value) return;
  createError.value = '';
  if (!form.ncrNo || !form.projectId || !form.title || !form.description || !form.inspectionDate
      || !form.deadline || !form.evidenceFileId || !form.responsibleUserId) {
    createError.value = '请填写全部必填项'; return;
  }
  if (!(form.inspectedQuantity > 0) || !(form.defectiveQuantity > 0) || form.defectiveQuantity > form.inspectedQuantity) {
    createError.value = '缺陷数量必须大于零且不能超过验收数量';
    return;
  }
  if (form.deadline < form.inspectionDate) {
    createError.value = '整改期限不能早于验收日期';
    return;
  }
  saving.value = true;
  try {
    const { error } = await session.client.POST('/quality/nonconformances', { body: { ...form } });
    if (error) { createError.value = error.error.message; return; }
    createDialog.value = false;
    ElMessage.success('已登记不符合项');
    await load();
  } catch {
    createError.value = '登记结果暂未确认，请按编号查询后再重试';
  } finally { saving.value = false; }
}

function openAction(row: Ncr) {
  selected.value = row;
  Object.assign(action, { rootCause: row.rootCause || '', correction: row.correction || '',
    preventiveAction: row.preventiveAction || '', fileId: row.actionFileId || '' });
  actionDialog.value = true;
}

async function submitAction() {
  if (saving.value) return;
  if (!selected.value || !action.rootCause.trim() || !action.correction.trim()
      || !action.preventiveAction.trim() || !action.fileId) { ElMessage.warning('请完整填写原因、措施和证据文件'); return; }
  saving.value = true;
  try {
    const token = session.accessToken;
    const { data, error } = await session.client.POST('/quality/nonconformances/{id}/rectification', {
      params: { path: { id: selected.value.id } }, body: { ...action, version: selected.value.version }
    });
    if (token !== session.accessToken) return;
    if (!data?.data) { ElMessage.error(error?.error.message ?? '措施提交失败，请重试'); return; }
    if (reviewDetailId.value === data.data.id) reviewDetail.value = data.data;
    actionDialog.value = false;
    ElMessage.success('纠正措施已提交复验');
    await load();
  } catch {
    ElMessage.error('提交结果暂未确认，请刷新台账核对');
  } finally { saving.value = false; }
}

async function verify(row: Ncr, decision: 'PASS' | 'REJECT') {
  if (verifying.value) return;
  const token = session.accessToken;
  verifying.value = true;
  try {
    let comment: string;
    try {
      comment = (await ElMessageBox.prompt('请输入复验结论', decision === 'PASS' ? '复验通过' : '驳回复验', {
        inputValidator: value => !!value?.trim() && value.length <= 1000 || '请填写复验结论，最多 1000 字',
      })).value;
    } catch { return; }
    if (token !== session.accessToken) return;
    const { data, error, response } = await session.client.POST('/quality/nonconformances/{id}/verification', {
      params: { path: { id: row.id } }, body: { decision, comment: comment.trim(), version: row.version },
    });
    if (token !== session.accessToken) return;
    if (response.status === 409) {
      ElMessage.warning('该记录已更新，请核对最新状态后再操作');
      await Promise.all([load(), reviewDetailId.value === row.id ? openReviewDetail(row.id) : undefined]);
      return;
    }
    if (!data?.data) { ElMessage.error(error?.error.message ?? '复验未完成，请重新核对'); return; }
    if (reviewDetailId.value === row.id) reviewDetail.value = data.data;
    ElMessage.success(decision === 'PASS' ? '复验通过，已关闭' : '已驳回，重新整改');
    await load();
  } catch {
    if (token === session.accessToken) ElMessage.error('复验结果暂未确认，请刷新后核对');
  } finally {
    verifying.value = false;
  }
}

function closeHistory() {
  historyRequest++;
  historyTarget.value = undefined;
  events.value = [];
  historyLoading.value = false;
  historyError.value = '';
}

async function showEvents(row: Pick<Ncr, 'id' | 'ncrNo'>) {
  const request = ++historyRequest;
  const token = session.accessToken;
  const isCurrent = () => request === historyRequest && token === session.accessToken;
  historyTarget.value = row;
  events.value = [];
  historyLoading.value = true;
  historyError.value = '';
  try {
    const { data, error } = await session.client.GET('/quality/nonconformances/{id}/events', {
      params: { path: { id: row.id } },
    });
    if (!isCurrent()) return;
    if (data?.data) events.value = data.data;
    else historyError.value = error?.error.message ?? '处理历程读取失败';
  } catch {
    if (isCurrent()) historyError.value = '处理历程读取失败';
  } finally {
    if (isCurrent()) historyLoading.value = false;
  }
}

watch(() => session.accessToken, () => {
  closeReviewDetail();
  createDialog.value = false;
  projectRequest++;
  projectLoading.value = false;
  projects.value = [];
  selectedProject.value = undefined;
  responsibleUsers.value = [];
  responsibleLoading.value = false;
  responsibleNotice.value = '';
  actionDialog.value = false;
  closeHistory();
  dispositionTarget.value = undefined;
  selected.value = null;
});
onMounted(() => { if(typeof route.query.keyword==='string')filter.keyword=route.query.keyword; void load(); });
</script>

<template>
  <div class="page">
    <div class="page-heading"><div><h1>质量不符合项</h1><p>验收登记、原因分析、纠正预防和复验关闭</p></div><el-button type="primary" @click="openCreate">登记不符合项</el-button></div>
    <el-card shadow="never" class="filter-card"><el-form inline>
      <el-form-item label="关键词"><el-input v-model="filter.keyword" clearable placeholder="编号、标题或供应商" /></el-form-item>
      <el-form-item label="状态"><el-select v-model="filter.status" clearable style="width:140px"><el-option v-for="(label,key) in states" :key="key" :label="label" :value="key" /></el-select></el-form-item>
      <el-form-item><el-checkbox v-model="filter.overdueOnly">仅看逾期</el-checkbox></el-form-item>
      <el-button type="primary" @click="filter.page=0;load()">查询</el-button>
    </el-form></el-card>
    <el-card shadow="never" class="table-card"><PersonalTableViews table-key="quality.ncr" :defaults="columnDefinitions" @change="tableColumns=$event"/><el-table :key="tableColumns.map(c=>c.key+':'+c.visible+':'+c.width).join('|')" v-loading="loading" :data="rows">
      <el-table-column v-for="column in tableColumns.filter(c=>c.visible)" :key="column.key" :label="columnDefinitions.find(c=>c.key===column.key)?.label" :width="column.width"><template #default="{row}"><template v-if="column.key==='title'"><strong>{{row.title}}</strong><div class="subtext">{{row.projectName}} · {{row.supplierName}}</div></template><template v-else-if="column.key==='severity'">{{severities[row.severity as keyof typeof severities]}}</template><template v-else-if="column.key==='quantity'">{{row.defectiveQuantity}} / {{row.inspectedQuantity}} {{row.unit}}</template><el-tag v-else-if="column.key==='status'" :type="row.overdue?'danger':row.status==='CLOSED'?'success':'warning'">{{states[row.status as keyof typeof states]}}{{row.overdue?' · 已逾期':''}}</el-tag><template v-else>{{row[column.key]??'—'}}</template></template></el-table-column>
      <el-table-column label="操作" width="245"><template #default="{row}"><el-button link type="primary" :aria-label="`查看不符合项 ${row.ncrNo} 的详情`" @click="openReviewDetail(row.id)">详情</el-button><el-button v-if="row.status==='OPEN'" link type="primary" @click="openAction(row)">提交措施</el-button><template v-if="row.status==='PENDING_REVIEW'"><el-button link type="success" @click="verify(row,'PASS')">通过</el-button><el-button link type="danger" @click="verify(row,'REJECT')">驳回</el-button></template><el-button link @click="showEvents(row)">历程</el-button></template></el-table-column>
    </el-table><div class="pagination"><el-pagination :current-page="filter.page+1" :total="total" :page-size="filter.size" layout="total, prev, pager, next" @current-change="(page: number) => {filter.page=page-1;load()}" /></div></el-card>
    <el-dialog v-model="createDialog" title="登记质量不符合项" width="min(760px, calc(100vw - 32px))"
      :close-on-click-modal="false" :close-on-press-escape="!saving" :show-close="!saving">
      <el-alert v-if="createError" :title="createError" type="error" :closable="false" />
      <el-form label-position="top" :disabled="saving"><el-row :gutter="16">
      <el-col :span="12"><el-form-item label="编号 *"><el-input v-model="form.ncrNo" maxlength="64" /></el-form-item></el-col><el-col :span="12"><el-form-item label="标题 *"><el-input v-model="form.title" maxlength="200" /></el-form-item></el-col>
      <el-col :span="12"><el-form-item label="所属项目" required>
        <el-select v-model="form.projectId" filterable remote :remote-method="searchProjects"
          :loading="projectLoading" placeholder="搜索项目名称或编码" style="width:100%" @change="selectProject">
          <el-option v-if="selectedProject && !projects.some(project => project.id === selectedProject?.id)"
            :label="selectedProject.name" :value="selectedProject.id" />
          <el-option v-for="project in projects" :key="project.id" :label="project.name" :value="project.id" />
        </el-select>
        <template v-if="projectError">
          <span role="alert">{{ projectError }}</span>
          <el-button link type="primary" @click="searchProjects(projectKeyword)">重试读取项目</el-button>
        </template>
        <span v-else-if="!projectLoading && !projects.length" role="status">没有匹配的进行中项目</span>
      </el-form-item></el-col>
      <el-col :span="6"><el-form-item label="类别"><el-select v-model="form.category"><el-option v-for="(label,key) in categories" :key="key" :label="label" :value="key" /></el-select></el-form-item></el-col>
      <el-col :span="6"><el-form-item label="等级"><el-select v-model="form.severity"><el-option v-for="(label,key) in severities" :key="key" :label="label" :value="key" /></el-select></el-form-item></el-col>
      <el-col :span="24"><el-form-item label="问题描述 *"><el-input v-model="form.description" type="textarea" :rows="3" maxlength="2000" /></el-form-item></el-col>
      <el-col :span="8"><el-form-item label="验收数量 *"><el-input-number v-model="form.inspectedQuantity" :min="0.001" :precision="3" /></el-form-item></el-col>
      <el-col :span="8"><el-form-item label="缺陷数量 *"><el-input-number v-model="form.defectiveQuantity" :min="0.001" :precision="3" /></el-form-item></el-col>
      <el-col :span="8"><el-form-item label="单位 *"><el-input v-model="form.unit" maxlength="32" /></el-form-item></el-col>
      <el-col :span="12"><el-form-item label="验收日期 *"><el-date-picker v-model="form.inspectionDate" placeholder="选择验收日期" value-format="YYYY-MM-DD" style="width:100%" /></el-form-item></el-col>
      <el-col :span="12"><el-form-item label="整改期限 *"><el-date-picker v-model="form.deadline" placeholder="选择整改期限" value-format="YYYY-MM-DD" style="width:100%" /></el-form-item></el-col>
      <el-col :span="12"><el-form-item label="验收证据文件" required><FileUploadField v-if="createDialog" v-model="form.evidenceFileId" /></el-form-item></el-col>
      <el-col :span="12"><el-form-item label="整改责任人" required>
        <el-select v-model="form.responsibleUserId" filterable :loading="responsibleLoading" style="width:100%">
          <el-option v-if="session.actorId" label="我自己" :value="session.actorId" />
          <el-option v-for="user in responsibleUsers.filter(user => user.id !== session.actorId)" :key="user.id"
            :label="`${user.displayName}（${user.username}）`" :value="user.id" />
        </el-select>
        <span v-if="responsibleNotice" role="status">{{ responsibleNotice }}</span>
      </el-form-item></el-col>
    </el-row></el-form><template #footer><el-button :disabled="saving" @click="createDialog=false">取消</el-button><el-button type="primary" :loading="saving" @click="create">登记</el-button></template></el-dialog>
    <el-dialog v-model="actionDialog" title="提交纠正预防措施" width="min(680px, calc(100vw - 32px))" :close-on-click-modal="false" :close-on-press-escape="!saving" :show-close="!saving"><el-form label-position="top" :disabled="saving">
      <el-alert v-if="selected?.verificationResult === 'REJECT'" title="上次复验未通过"
        :description="selected.verificationComment" type="warning" :closable="false" />
      <el-form-item label="根本原因 *"><el-input v-model="action.rootCause" type="textarea" :rows="2" maxlength="2000" /></el-form-item>
      <el-form-item label="纠正措施 *"><el-input v-model="action.correction" type="textarea" :rows="2" maxlength="2000" /></el-form-item>
      <el-form-item label="预防措施 *"><el-input v-model="action.preventiveAction" type="textarea" :rows="2" maxlength="2000" /></el-form-item>
      <el-form-item label="措施证据文件" required><FileUploadField v-if="actionDialog" v-model="action.fileId" /></el-form-item>
    </el-form><template #footer><el-button :disabled="saving" @click="actionDialog=false">取消</el-button><el-button type="primary" :loading="saving" @click="submitAction">提交复验</el-button></template></el-dialog>
    <el-drawer :model-value="!!reviewDetailId" title="质量不符合项详情" size="min(560px, 100vw)" @close="closeReviewDetail">
      <p v-if="detailLoading" role="status">正在读取详情…</p>
      <template v-else-if="detailError">
        <el-alert :title="detailError" type="error" :closable="false" />
        <el-button v-if="reviewDetailId" @click="openReviewDetail(reviewDetailId)">重试读取详情</el-button>
      </template>
      <el-descriptions v-else-if="reviewDetail" :column="1" border>
        <el-descriptions-item label="编号与标题">{{ reviewDetail.ncrNo }} · {{ reviewDetail.title }}</el-descriptions-item>
        <el-descriptions-item label="状态">{{ states[reviewDetail.status] }}</el-descriptions-item>
        <el-descriptions-item label="整改责任人">{{ responsibleUsers.find(user => user.id === reviewDetail?.responsibleUserId)?.displayName || reviewDetail.responsibleUserId }}</el-descriptions-item>
        <el-descriptions-item label="验收与缺陷数量">{{ reviewDetail.inspectedQuantity }} / {{ reviewDetail.defectiveQuantity }} {{ reviewDetail.unit }}</el-descriptions-item>
        <el-descriptions-item label="验收证据"><FileEvidenceActions :file-id="reviewDetail.evidenceFileId" /></el-descriptions-item>
        <el-descriptions-item label="根本原因">{{ reviewDetail.rootCause || '—' }}</el-descriptions-item>
        <el-descriptions-item label="纠正措施">{{ reviewDetail.correction || '—' }}</el-descriptions-item>
        <el-descriptions-item label="预防措施">{{ reviewDetail.preventiveAction || '—' }}</el-descriptions-item>
        <el-descriptions-item label="措施证据"><FileEvidenceActions :file-id="reviewDetail.actionFileId" /></el-descriptions-item>
        <el-descriptions-item label="历史记录"><el-button link type="primary" @click="showEvents(reviewDetail)">查看处理历程</el-button></el-descriptions-item>
        <el-descriptions-item label="处置"><el-button link type="primary" @click="dispositionTarget = reviewDetail">处置评审</el-button></el-descriptions-item>
        <el-descriptions-item label="复验结论">{{ reviewDetail.verificationComment || '—' }}</el-descriptions-item>
      </el-descriptions>
      <template v-if="reviewDetail && reviewDetail.status !== 'CLOSED'" #footer>
        <template v-if="reviewDetail.status === 'PENDING_REVIEW'">
        <el-button :disabled="verifying" @click="verify(reviewDetail, 'REJECT')">驳回复验</el-button>
        <el-button type="primary" :loading="verifying" @click="verify(reviewDetail, 'PASS')">复验通过</el-button>
        </template>
        <el-button v-else type="primary" @click="openAction(reviewDetail)">提交措施</el-button>
      </template>
    </el-drawer>
    <QualityDispositionPanel v-if="dispositionTarget" :key="dispositionTarget.id" :ncr="dispositionTarget" @close="dispositionTarget = undefined" />
    <el-dialog :model-value="!!historyTarget" :title="`${historyTarget?.ncrNo ?? ''} · 处理历程`"
      width="min(700px, calc(100vw - 32px))" @update:model-value="closeHistory">
      <p v-if="historyLoading" role="status">正在读取处理历程…</p>
      <template v-else-if="historyError">
        <p role="alert">{{ historyError }}</p>
        <el-button v-if="historyTarget" @click="showEvents(historyTarget)">重试读取历程</el-button>
      </template>
      <el-empty v-else-if="!events.length" description="暂无处理记录" />
      <el-timeline v-else>
        <el-timeline-item v-for="event in events" :key="event.id" :timestamp="event.createdAt">
          <strong>{{ historyActions[event.action] ?? event.action }}</strong>
          · {{ event.fromStatus ? states[event.fromStatus] ?? event.fromStatus : '新建' }} → {{ states[event.toStatus] ?? event.toStatus }}
          <p style="white-space:pre-wrap">{{ event.note }}</p>
          <small>操作人 {{ event.actorId }}</small>
          <div v-if="event.fileId"><FileEvidenceActions :file-id="event.fileId" /></div>
        </el-timeline-item>
      </el-timeline>
    </el-dialog>
  </div>
</template>
