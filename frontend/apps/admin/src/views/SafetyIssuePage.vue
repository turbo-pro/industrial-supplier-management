<script setup lang="ts">
import {onMounted,reactive,ref,watch}from'vue';import{useRoute}from'vue-router';import{ElMessage,ElMessageBox}from'element-plus';import{Plus,Refresh,Search}from'@element-plus/icons-vue';import type{components}from'@ism/api-client';import{useSessionStore}from'../stores/session';import PersonalTableViews from '../components/PersonalTableViews.vue';import FileUploadField from '../components/FileUploadField.vue';
import FileEvidenceActions from '../components/FileEvidenceActions.vue';
type Issue=components['schemas']['SafetyIssue'];type Project=components['schemas']['ProjectSummary'];const route=useRoute(),session=useSessionStore(),loading=ref(false),dialog=ref(false),issues=ref<Issue[]>([]),projects=ref<Project[]>([]),total=ref(0);const q=reactive({keyword:'',status:'',mineOnly:false,page:0,size:20});const form=reactive({issueNo:'',title:'',projectId:'',category:'BEHAVIOR' as components['schemas']['SafetyIssueCategory'],severity:'MEDIUM' as components['schemas']['SafetyIssueSeverity'],description:'',location:'',discoveredAt:'',deadline:'',responsibleUserId:''});const statuses={OPEN:'待整改',PENDING_REVIEW:'待验收',CLOSED:'已关闭'},severities={LOW:'低',MEDIUM:'中',HIGH:'高',CRITICAL:'重大'};
const columnDefinitions=[{key:'issueNo',label:'隐患编号',required:true,width:150},{key:'title',label:'隐患/项目/供应商',required:true,width:260},{key:'severity',label:'等级',required:false,width:100},{key:'deadline',label:'整改期限',required:false,width:130},{key:'status',label:'状态',required:false,width:120}];
const tableColumns=ref(columnDefinitions.map(c=>({key:c.key,visible:true,width:c.width})));
const listError = ref('');
const appliedFilter = ref({ keyword: '', mineOnly: false, status: undefined as components['schemas']['SafetyIssueStatus'] | undefined });
let listRequest = 0;
function applyFilters() {
  appliedFilter.value = { keyword: q.keyword.trim(), mineOnly: q.mineOnly, status: (q.status || undefined) as typeof appliedFilter.value.status };
  q.page = 0;
  void load();
}
async function load() {
  const request = ++listRequest;
  const token = session.accessToken;
  loading.value = true;
  listError.value = '';
  try {
    const { data } = await session.client.GET('/safety/issues', {
      params: { query: { ...appliedFilter.value, page: q.page, size: q.size } },
    });
    if (request !== listRequest || token !== session.accessToken) return;
    issues.value = data?.data?.items ?? [];
    total.value = data?.data?.total ?? 0;
    if (!data?.data) listError.value = '隐患台账读取失败';
  } catch {
    if (request !== listRequest || token !== session.accessToken) return;
    issues.value = [];
    total.value = 0;
    listError.value = '隐患台账读取失败';
  } finally {
    if (request === listRequest) loading.value = false;
  }
}
const creatingIssue = ref(false);
const loadingProjects = ref(false);
const projectError = ref('');
const createError = ref('');
const responsibleUsers = ref<components['schemas']['AccessUser'][]>([]);
const responsibleLoading = ref(false);
const responsibleError = ref('');
async function loadResponsibleUsers() {
  const token = session.accessToken;
  responsibleLoading.value = true;
  responsibleError.value = '';
  responsibleUsers.value = [];
  try {
    const { data } = await session.client.GET('/access/users');
    if (token !== session.accessToken) return;
    responsibleUsers.value = (data?.data ?? []).filter(user => user.status === 'ACTIVE');
    if (!data?.data) responsibleError.value = '人员目录暂不可用，仍可指派给自己';
  } catch {
    if (token === session.accessToken) responsibleError.value = '人员目录暂不可用，仍可指派给自己';
  } finally {
    responsibleLoading.value = false;
  }
}


async function loadProjects() {
  const token = session.accessToken;
  loadingProjects.value = true;
  projectError.value = '';
  try {
    const { data } = await session.client.GET('/projects', { params: { query: { status: 'ACTIVE', page: 0, size: 100 } } });
    if (token !== session.accessToken) return;
    projects.value = data?.data?.items ?? [];
    if (!data?.data) projectError.value = '项目读取失败，请重试';
  } catch {
    if (token === session.accessToken) projectError.value = '项目读取失败，请重试';
  } finally {
    loadingProjects.value = false;
  }
}
function open() {
  Object.assign(form, { issueNo: '', title: '', projectId: '', category: 'BEHAVIOR', severity: 'MEDIUM',
    description: '', location: '', discoveredAt: '', deadline: '', responsibleUserId: session.actorId ?? '' });
  projects.value = [];
  createError.value = '';
  dialog.value = true;
  void loadProjects();
  void loadResponsibleUsers();
}
async function save() {
  if (creatingIssue.value) return;
  if (!form.issueNo.trim() || !form.title.trim() || !form.projectId || !form.description.trim()
      || !form.discoveredAt || !form.deadline) {
    createError.value = '请完整填写必填项';
    return;
  }
  if (form.deadline < form.discoveredAt.slice(0, 10)) {
    createError.value = '整改期限不能早于发现日期';
    return;
  }
  const token = session.accessToken;
  createError.value = '';
  creatingIssue.value = true;
  try {
    const { data, error } = await session.client.POST('/safety/issues', {
      body: { ...form, issueNo: form.issueNo.trim(), title: form.title.trim(),
        description: form.description.trim(), location: form.location.trim() || undefined, version: 0 },
    });
    if (token !== session.accessToken) return;
    if (!data?.data) {
      createError.value = error?.error.message ?? '登记失败，请重试';
      return;
    }
    dialog.value = false;
    ElMessage.success('隐患已登记');
    await load();
  } catch {
    if (token === session.accessToken) createError.value = '登记结果暂未确认，请按隐患编号查询后再操作';
  } finally {
    creatingIssue.value = false;
  }
}
const rectificationIssue = ref<Issue>();
const rectificationOpen = ref(false);
const rectificationBusy = ref(false);
const rectificationError = ref('');
const rectification = reactive({ note: '', fileId: '' });
function rectify(row: Issue) {
  rectificationIssue.value = row;
  Object.assign(rectification, { note: row.rectificationNote ?? '', fileId: row.rectificationFileId ?? '' });
  rectificationError.value = '';
  rectificationOpen.value = true;
}
async function submitRectification() {
  const issue = rectificationIssue.value;
  if (!issue || rectificationBusy.value) return;
  if (!rectification.note.trim() || !/^[1-9]\d{0,18}$/.test(rectification.fileId.trim())) {
    rectificationError.value = '请填写整改说明并上传或填写有效附件';
    return;
  }
  const token = session.accessToken;
  rectificationBusy.value = true;
  rectificationError.value = '';
  try {
    const { data, error } = await session.client.POST('/safety/issues/{id}/rectification', {
      params: { path: { id: issue.id } },
      body: { note: rectification.note.trim(), fileId: rectification.fileId.trim(), version: issue.version },
    });
    if (token !== session.accessToken) return;
    if (!data?.data) {
      rectificationError.value = error?.error.message ?? '提交失败，请核对后重试';
      return;
    }
    if (issueDetail.value?.id === issue.id) {
      issueDetail.value = data.data;
      if (history.value) await loadIssueHistory();
    }
    rectificationOpen.value = false;
    ElMessage.success('整改已提交，等待验收');
    await load();
  } catch {
    rectificationError.value = '提交结果暂未确认，请刷新台账核对';
  } finally {
    rectificationBusy.value = false;
  }
}
const issueDetail = ref<Issue>();
const verifying = ref(false);
type IssueHistory = NonNullable<import('@ism/api-client').operations['listSafetyIssueHistory']['responses'][200]['content']['application/json']['data']>;
const history = ref<IssueHistory>();
const historyError = ref('');
const historyBusy = ref(false);
const moreHistory = ref(false);
async function loadIssueHistory(before?: number) {
  const id = issueDetail.value?.id;
  if (!id || historyBusy.value) return;
  historyBusy.value = true;
  historyError.value = '';
  const token = session.accessToken;
  try {
    const { data, error } = await session.client.GET('/safety/issues/{id}/history', {
      params: { path: { id }, query: { before } },
    });
    if (issueDetail.value?.id !== id || token !== session.accessToken) return;
    if (!data?.data) {
      historyError.value = error?.error.message ?? '历史读取失败，请重试';
      return;
    }
    history.value = before ? [...(history.value ?? []), ...data.data] : data.data;
    moreHistory.value = data.data.length === 20;
  } catch {
    if (issueDetail.value?.id === id && token === session.accessToken) historyError.value = '历史读取失败，请重试';
  } finally {
    historyBusy.value = false;
  }
}
watch(() => issueDetail.value?.id, () => { history.value = undefined; historyError.value = ''; moreHistory.value = false; });

watch(() => session.accessToken, () => {
  issueDetail.value = undefined;
  dialog.value = false;
  projects.value = [];
  responsibleUsers.value = [];
  rectificationOpen.value = false;
  rectificationIssue.value = undefined;
});

async function verify(row: Issue, decision: 'PASS' | 'REJECT') {
  if (verifying.value) return;
  const token = session.accessToken;
  verifying.value = true;
  try {
    let comment: string;
    try {
      comment = (await ElMessageBox.prompt('请输入验收意见', decision === 'PASS' ? '验收通过' : '驳回整改',
        { inputValidator: value => typeof value === 'string' && value.trim().length > 0 && value.length <= 1000
          || '请填写验收意见，最多 1000 字' })).value;
    } catch { return; }
    if (token !== session.accessToken) return;
    const { data, error } = await session.client.POST('/safety/issues/{id}/verification', {
      params: { path: { id: row.id } }, body: { decision, comment: comment.trim(), version: row.version },
    });
    if (token !== session.accessToken) return;
    if (!data?.data) {
      ElMessage.error(error?.error.message ?? '验收未完成，请刷新后核对');
      return;
    }
    if (issueDetail.value?.id === row.id) {
      issueDetail.value = data.data;
      if (history.value) await loadIssueHistory();
    }
    ElMessage.success('验收结果已保存');
    await load();
  } catch {
    if (token === session.accessToken) ElMessage.error('验收结果暂未确认，请刷新台账核对');
  } finally {
    verifying.value = false;
  }
}
onMounted(()=>{if(typeof route.query.keyword==='string')q.keyword=route.query.keyword;applyFilters();});
</script>
<template><div class="page"><div class="page-heading"><div><h1>安全隐患整改</h1><p>登记、整改、复查和关闭工业现场安全隐患</p></div><el-button type="primary" :icon="Plus" @click="open">登记隐患</el-button></div><el-card shadow="never" class="filter-card"><el-form inline><el-form-item label="关键词"><el-input v-model="q.keyword" :prefix-icon="Search" clearable/></el-form-item><el-form-item label="状态"><el-select v-model="q.status" clearable style="width:150px"><el-option v-for="(value,key) in statuses" :key="key" :label="value" :value="key"/></el-select></el-form-item><el-form-item><el-checkbox v-model="q.mineOnly">我负责的隐患</el-checkbox></el-form-item><el-button type="primary" @click="applyFilters">查询</el-button><el-button :icon="Refresh" @click="q.keyword='';q.status='';q.mineOnly=false;applyFilters()">重置</el-button></el-form></el-card>
<el-card shadow="never" class="table-card"><PersonalTableViews table-key="safety.issue" :defaults="columnDefinitions" @change="tableColumns=$event"/><div v-if="listError" role="alert"><el-alert :title="listError" type="error" :closable="false" />
  <el-button @click="load">重试查询</el-button></div>
<el-table v-else empty-text="没有符合条件的隐患" :key="tableColumns.map(c=>c.key+':'+c.visible+':'+c.width).join('|')" v-loading="loading" :data="issues"><el-table-column v-for="column in tableColumns.filter(c=>c.visible)" :key="column.key" :label="columnDefinitions.find(c=>c.key===column.key)?.label" :width="column.width"><template #default="{row}"><template v-if="column.key==='title'"><strong>{{row.title}}</strong><div class="subtext">{{row.projectName}} · {{row.supplierName}}</div></template><template v-else-if="column.key==='severity'">{{severities[row.severity as keyof typeof severities]}}</template><el-tag v-else-if="column.key==='status'" :type="row.overdue?'danger':''">{{row.overdue?'已逾期':statuses[row.status as keyof typeof statuses]}}</el-tag><template v-else>{{row[column.key]??'—'}}</template></template></el-table-column><el-table-column label="整改证据" min-width="245"><template #default="{row}">
  <FileEvidenceActions :file-id="row.rectificationFileId" />
</template></el-table-column><el-table-column label="操作" width="210" fixed="right"><template #default="{row}"><el-button link type="primary" :aria-label="`查看隐患 ${row.issueNo} 的详情`" @click="issueDetail = row">详情</el-button><el-button v-if="row.status==='OPEN'" link type="primary" @click="rectify(row)">提交整改</el-button><template v-if="row.status==='PENDING_REVIEW'"><el-button link type="success" @click="verify(row,'PASS')">通过</el-button><el-button link type="danger" @click="verify(row,'REJECT')">驳回</el-button></template></template></el-table-column></el-table></el-card>
<el-drawer :model-value="!!issueDetail" title="隐患整改详情" size="min(520px, 100vw)" @close="issueDetail = undefined">
  <el-descriptions v-if="issueDetail" :column="1" border>
    <el-descriptions-item label="隐患">{{ issueDetail.issueNo }} · {{ issueDetail.title }}</el-descriptions-item>
    <el-descriptions-item label="项目">{{ issueDetail.projectName }}</el-descriptions-item>
    <el-descriptions-item label="整改责任人">{{ responsibleUsers.find(user => user.id === issueDetail?.responsibleUserId)?.displayName || issueDetail.responsibleUserId }}</el-descriptions-item>
    <el-descriptions-item label="现场位置">{{ issueDetail.location || '—' }}</el-descriptions-item>
    <el-descriptions-item label="状态">{{ statuses[issueDetail.status] }}</el-descriptions-item>
    <el-descriptions-item label="隐患描述">{{ issueDetail.description }}</el-descriptions-item>
    <el-descriptions-item label="整改说明">{{ issueDetail.rectificationNote || '—' }}</el-descriptions-item>
    <el-descriptions-item label="整改证据"><FileEvidenceActions :file-id="issueDetail.rectificationFileId" /></el-descriptions-item>
    <el-descriptions-item label="验收意见">{{ issueDetail.verificationComment || '—' }}</el-descriptions-item>
    <el-descriptions-item label="验收时间">{{ issueDetail.verifiedAt?.replace('T', ' ').slice(0, 19) || '—' }}</el-descriptions-item>
  </el-descriptions>
  <section v-if="issueDetail" aria-label="整改历史">
    <el-button :loading="historyBusy" @click="loadIssueHistory()">查看整改历史</el-button>
    <el-alert v-if="historyError" :title="historyError" type="error" :closable="false" />
    <p v-if="history?.length === 0">暂无可查的历史记录。</p>
    <ol v-else-if="history" aria-label="历史版本">
      <li v-for="entry in history" :key="entry.version">
        <strong>版本 {{ entry.version }} · {{ statuses[entry.status] }}</strong>
        <p>{{ entry.recordedAt.replace('T', ' ').slice(0, 19) }}</p>
        <p v-if="entry.rectificationNote">整改说明：{{ entry.rectificationNote }}</p>
        <p v-if="entry.verificationComment">验收意见：{{ entry.verificationComment }}</p>
        <FileEvidenceActions v-if="entry.rectificationFileId" :file-id="entry.rectificationFileId" />
      </li>
    </ol>
    <el-button v-if="moreHistory" :loading="historyBusy" @click="loadIssueHistory(history?.at(-1)?.version)">加载更早记录</el-button>
  </section>
  <template #footer v-if="issueDetail && issueDetail.status !== 'CLOSED'">
    <template v-if="issueDetail.status === 'PENDING_REVIEW'">
    <el-button :disabled="verifying" @click="verify(issueDetail, 'REJECT')">驳回整改</el-button>
    <el-button type="primary" :loading="verifying" @click="verify(issueDetail, 'PASS')">验收通过</el-button>
    </template>
    <el-button v-else type="primary" @click="rectify(issueDetail)">提交整改</el-button>
  </template>
</el-drawer>
<el-dialog v-model="rectificationOpen" title="提交整改" width="min(560px, calc(100vw - 32px))"
  :close-on-click-modal="false" :close-on-press-escape="!rectificationBusy" :show-close="!rectificationBusy">
  <p>{{ rectificationIssue?.issueNo }} · {{ rectificationIssue?.title }}</p>
  <el-alert v-if="rectificationIssue?.verificationResult === 'REJECT'"
    title="上次验收未通过" :description="rectificationIssue.verificationComment" type="warning" :closable="false" />
  <el-alert v-if="rectificationError" :title="rectificationError" type="error" :closable="false" />
  <el-form label-position="top" :disabled="rectificationBusy">
    <el-form-item label="整改说明" required><el-input v-model="rectification.note" type="textarea" maxlength="2000" /></el-form-item>
    <el-form-item label="整改附件" required><FileUploadField v-if="rectificationOpen" v-model="rectification.fileId" /></el-form-item>
  </el-form>
  <template #footer>
    <el-button :disabled="rectificationBusy" @click="rectificationOpen = false">取消</el-button>
    <el-button type="primary" :loading="rectificationBusy" @click="submitRectification">提交验收</el-button>
  </template>
</el-dialog>
<el-dialog v-model="dialog" title="登记安全隐患" width="min(720px, calc(100vw - 32px))"
  :close-on-click-modal="false" :close-on-press-escape="!creatingIssue" :show-close="!creatingIssue">
  <el-alert v-if="createError" :title="createError" type="error" :closable="false" />
  <el-form label-position="top" :disabled="creatingIssue"><el-row :gutter="18"><el-col :span="12"><el-form-item label="隐患编号 *"><el-input v-model="form.issueNo"/></el-form-item></el-col><el-col :span="12"><el-form-item label="隐患标题 *"><el-input v-model="form.title"/></el-form-item></el-col><el-col :span="12"><el-form-item label="所属项目 *"><el-select v-model="form.projectId" filterable :loading="loadingProjects" style="width:100%"><el-option v-for="p in projects" :key="p.id" :label="p.name" :value="p.id"/></el-select></el-form-item></el-col><el-col :span="6"><el-form-item label="类别"><el-select v-model="form.category"><el-option label="人员行为" value="BEHAVIOR"/><el-option label="设备设施" value="EQUIPMENT"/><el-option label="环境" value="ENVIRONMENT"/><el-option label="管理" value="MANAGEMENT"/></el-select></el-form-item></el-col><el-col :span="6"><el-form-item label="等级"><el-select v-model="form.severity"><el-option v-for="(value,key) in severities" :key="key" :label="value" :value="key"/></el-select></el-form-item></el-col><el-col :span="24"><el-form-item label="整改责任人" required>
  <el-select v-model="form.responsibleUserId" filterable :loading="responsibleLoading" style="width:100%">
    <el-option v-if="session.actorId" label="我自己" :value="session.actorId" />
    <el-option v-for="user in responsibleUsers.filter(user => user.id !== session.actorId)"
      :key="user.id" :label="`${user.displayName}（${user.username}）`" :value="user.id" />
  </el-select>
  <span v-if="responsibleError" role="status">{{ responsibleError }}</span>
</el-form-item><el-form-item label="现场位置"><el-input v-model="form.location" maxlength="300" /></el-form-item><el-form-item label="隐患描述 *"><el-input v-model="form.description" type="textarea" :rows="3"/></el-form-item></el-col><el-col :span="12"><el-form-item label="发现时间 *"><el-date-picker v-model="form.discoveredAt" placeholder="选择发现时间" type="datetime" value-format="YYYY-MM-DDTHH:mm:ss"/></el-form-item></el-col><el-col :span="12"><el-form-item label="整改期限 *"><el-date-picker v-model="form.deadline" placeholder="选择整改期限" value-format="YYYY-MM-DD"/></el-form-item></el-col></el-row></el-form><p v-if="projectError" role="alert">{{ projectError }} <el-button link type="primary" @click="loadProjects">重试读取项目</el-button></p>
  <p v-else-if="!loadingProjects && !projects.length">当前没有可登记隐患的进行中项目。</p>
  <template #footer><el-button :disabled="creatingIssue" @click="dialog=false">取消</el-button><el-button type="primary" :loading="creatingIssue" @click="save">登记</el-button></template></el-dialog><el-pagination class="pagination" layout="total, prev, pager, next" :total="total" :page-size="q.size"
  :current-page="q.page + 1" :disabled="loading" @current-change="(page: number) => { q.page = page - 1; void load(); }" /></div></template>
