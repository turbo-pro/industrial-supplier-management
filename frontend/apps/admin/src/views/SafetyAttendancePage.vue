<script setup lang="ts">
import { reactive, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import type { components } from '@ism/api-client';
import { useSessionStore } from '../stores/session';
import PersonalTableViews from '../components/PersonalTableViews.vue';

type Attendance = components['schemas']['SafetyAttendance'];
type Person = components['schemas']['SupplierPerson'];
const session = useSessionStore();
const route = useRoute();
const loading = ref(false);
const dialog = ref(false);
const saving = ref(false);
const rows = ref<Attendance[]>([]);
const selectedAttendance = ref<Attendance | null>(null);
const attendanceDetailId = ref<string>();
const attendanceDetailLoading = ref(false);
const attendanceDetailError = ref('');
const checkingOutId = ref<string>();
let attendanceDetailRequest = 0;

function closeAttendanceDetail() {
  attendanceDetailRequest++;
  attendanceDetailId.value = undefined;
  selectedAttendance.value = null;
}

async function openAttendanceDetail(id: string) {
  const request = ++attendanceDetailRequest;
  attendanceDetailId.value = id;
  selectedAttendance.value = null;
  attendanceDetailLoading.value = true;
  attendanceDetailError.value = '';
  try {
    const { data, error } = await session.client.GET('/safety/attendance/{id}', { params: { path: { id } } });
    if (request !== attendanceDetailRequest) return;
    if (data?.data) selectedAttendance.value = data.data;
    else attendanceDetailError.value = error?.error.message ?? '出入记录读取失败，请重试';
  } catch {
    if (request === attendanceDetailRequest) attendanceDetailError.value = '出入记录读取失败，请重试';
  } finally {
    if (request === attendanceDetailRequest) attendanceDetailLoading.value = false;
  }
}

const persons = ref<Person[]>([]);
const total = ref(0);
const query = reactive({ personId: '', openOnly: false, page: 0, size: 20 });
const form = reactive({ personId: '', siteName: '' });
const credentialCheck = ref<components['schemas']['SafetyEligibility']>();
const credentialChecking = ref(false);
const credentialCheckError = ref('');
let credentialRequest = 0;
async function checkCredentials() {
  const request = ++credentialRequest;
  const personId = form.personId;
  const token = session.accessToken;
  credentialCheck.value = undefined;
  credentialCheckError.value = '';
  credentialChecking.value = !!personId && dialog.value;
  if (!credentialChecking.value) return;
  try {
    const { data, error } = await session.client.GET('/safety/persons/{personId}/eligibility', {
      params: { path: { personId } },
    });
    if (request !== credentialRequest || token !== session.accessToken) return;
    if (data?.data) credentialCheck.value = data.data;
    else credentialCheckError.value = error?.error.message ?? '凭证读取失败，请重试';
  } catch {
    if (request === credentialRequest) credentialCheckError.value = '凭证读取失败，请重试';
  } finally {
    if (request === credentialRequest) credentialChecking.value = false;
  }
}
watch(() => [dialog.value, form.personId], () => { void checkCredentials(); });
watch(() => session.accessToken, () => {
  closeAttendanceDetail();
  dialog.value = false;
  form.personId = '';
  void checkCredentials();
});

const columnDefinitions = [{ key: 'personName', label: '人员', required: true, width: 190 }, { key: 'supplierName', label: '供应商', required: false, width: 180 },
  { key: 'projectName', label: '项目', required: false, width: 180 }, { key: 'siteName', label: '现场位置', required: true, width: 160 },
  { key: 'checkInAt', label: '签到时间', required: false, width: 190 }, { key: 'checkOutAt', label: '签退时间', required: false, width: 190 },
  { key: 'status', label: '状态', required: false, width: 110 }];
const tableColumns = ref(columnDefinitions.map(c => ({ key: c.key, visible: true, width: c.width })));

const attendanceListError = ref('');
const appliedQuery = ref({ personId: '', openOnly: false });
let attendanceListRequest = 0;
function applyAttendanceFilters() {
  appliedQuery.value = { personId: query.personId.trim(), openOnly: query.openOnly };
  query.page = 0;
  void load();
}

async function load() {
  const request = ++attendanceListRequest;
  const token = session.accessToken;
  loading.value = true;
  attendanceListError.value = '';
  try {
    const { data, error } = await session.client.GET('/safety/attendance', {
      params: { query: { personId: appliedQuery.value.personId || undefined,
        openOnly: appliedQuery.value.openOnly, page: query.page, size: query.size } },
    });
    if (request !== attendanceListRequest || token !== session.accessToken) return;
    rows.value = data?.data?.items ?? [];
    total.value = data?.data?.total ?? 0;
    if (error || !data?.data) attendanceListError.value = error?.error.message ?? '出入记录读取失败，请重试';
  } catch {
    if (request !== attendanceListRequest || token !== session.accessToken) return;
    rows.value = [];
    total.value = 0;
    attendanceListError.value = '出入记录读取失败，请重试';
  } finally {
    if (request === attendanceListRequest) loading.value = false;
  }
}

async function searchPersons(keyword: string) {
  const { data } = await session.client.GET('/resources/persons', {
    params: { query: { keyword: keyword || undefined, page: 0, size: 100 } }
  });
  persons.value = data?.data?.items ?? [];
}

async function open() {
  Object.assign(form, { personId: '', siteName: '' });
  await searchPersons('');
  dialog.value = true;
}

async function checkIn() {
  if (saving.value) return;
  if (!form.personId || !form.siteName.trim()) { ElMessage.warning('请选择人员并填写现场位置'); return; }
  saving.value = true;
  try {
    const { error } = await session.client.POST('/safety/attendance/check-in', {
      body: { personId: form.personId, siteName: form.siteName.trim() }
    });
    if (error) { ElMessage.error(error.error.message); return; }
    dialog.value = false;
    ElMessage.success('签到成功');
    await load();
  } finally { saving.value = false; }
}

async function checkOut(row: Attendance) {
  if (checkingOutId.value || row.checkOutAt) return;
  checkingOutId.value = row.id;
  const token = session.accessToken;
  try {
    let note: string;
    try {
      note = (await ElMessageBox.prompt('可填写签退说明', `签退 ${row.personName}`, {
        inputValue: '', inputValidator: value => value.length <= 500 || '说明不能超过 500 字',
      })).value;
    } catch { return; }
    if (token !== session.accessToken) return;
    const { data, error } = await session.client.POST('/safety/attendance/{id}/check-out', {
      params: { path: { id: row.id } }, body: { note, version: row.version },
    });
    if (token !== session.accessToken) return;
    if (!data?.data) {
      ElMessage.error(error?.error.message ?? '签退未完成，请重新查询');
      if (attendanceDetailId.value === row.id) await openAttendanceDetail(row.id);
      return;
    }
    if (attendanceDetailId.value === row.id) selectedAttendance.value = data.data;
    ElMessage.success('签退成功');
    await load();
  } catch {
    if (token === session.accessToken) ElMessage.error('签退结果暂未确认，请重新查询');
  } finally {
    checkingOutId.value = undefined;
  }
}

watch(() => route.query.personId, id => {
  query.personId = typeof id === 'string' && /^[1-9]\d{0,18}$/.test(id) ? id : '';
  applyAttendanceFilters();
}, { immediate: true });
watch(() => route.query.attendanceId, id => {
  if (typeof id === 'string' && /^[1-9]\d{0,18}$/.test(id)) void openAttendanceDetail(id);
}, { immediate: true });
</script>

<template>
  <div class="page">
    <div class="page-heading">
      <div><h1>现场出入</h1><p>签到时实时校验人员状态、培训及特种作业凭证</p></div>
      <el-button type="primary" @click="open">人员签到</el-button>
    </div>
    <el-card shadow="never" class="filter-card">
      <el-form inline>
        <el-form-item label="人员 ID"><el-input v-model="query.personId" clearable /></el-form-item>
        <el-form-item><el-checkbox v-model="query.openOnly">仅看在场</el-checkbox></el-form-item>
        <el-button type="primary" @click="applyAttendanceFilters">查询</el-button>
        <el-button @click="query.personId='';query.openOnly=false;applyAttendanceFilters()">重置</el-button>
      </el-form>
    </el-card>
    <el-card shadow="never" class="table-card">
      <PersonalTableViews table-key="safety.attendance" :defaults="columnDefinitions" @change="tableColumns=$event"/>
      <div v-if="attendanceListError" role="alert">
        <el-alert :title="attendanceListError" type="error" :closable="false" />
        <el-button @click="load">重试查询</el-button>
      </div>
      <el-table v-else empty-text="没有符合条件的出入记录" :key="tableColumns.map(c=>c.key+':'+c.visible+':'+c.width).join('|')" v-loading="loading" :data="rows">
        <el-table-column v-for="column in tableColumns.filter(c=>c.visible)" :key="column.key" :label="columnDefinitions.find(c=>c.key===column.key)?.label" :width="column.width"><template #default="{row}"><template v-if="column.key==='personName'">{{row.personName}}<div class="subtext">{{row.personCode}}</div></template><el-tag v-else-if="column.key==='status'" :type="row.checkOutAt?'info':'success'">{{row.checkOutAt?'已签退':'在场'}}</el-tag><template v-else>{{row[column.key]??'—'}}</template></template></el-table-column>
        <el-table-column label="操作" width="130" fixed="right"><template #default="{row}">
          <el-button link type="primary" :aria-label="`查看 ${row.personName} 的出入记录`" @click="openAttendanceDetail(row.id)">详情</el-button>
          <el-button v-if="!row.checkOutAt" link type="primary" :disabled="!!checkingOutId" @click="checkOut(row)">签退</el-button>
        </template></el-table-column>
      </el-table>
      <div class="pagination"><el-pagination :current-page="query.page+1" :total="total" :page-size="query.size" layout="total, prev, pager, next" @current-change="(page: number) => {query.page=page-1;load()}" /></div>
    </el-card>
    <el-dialog v-model="dialog" title="人员签到" width="min(540px, calc(100vw - 32px))"
      :close-on-click-modal="false" :close-on-press-escape="!saving" :show-close="!saving">
      <el-form label-position="top" :disabled="saving">
        <el-form-item label="人员 *"><el-select v-model="form.personId" filterable remote :remote-method="searchPersons" style="width:100%" placeholder="搜索人员编号或姓名"><el-option v-for="p in persons" :key="p.id" :label="`${p.name} · ${p.code}`" :value="p.id" /></el-select></el-form-item>
        <p v-if="credentialChecking" role="status">正在核对培训和作业凭证…</p>
        <div v-else-if="credentialCheckError">
          <el-alert :title="credentialCheckError" type="warning" :closable="false" />
          <el-button link type="primary" @click="checkCredentials">重试凭证核对</el-button>
        </div>
        <el-alert v-else-if="credentialCheck" :type="credentialCheck.trainingValid && credentialCheck.specialWorkValid ? 'success' : 'warning'"
          title="签到前凭证核对" :closable="false">
          培训：{{ credentialCheck.trainingValid ? '有效' : '缺失或失效' }}；
          特种作业：{{ credentialCheck.specialWorkValid ? '符合要求' : '缺失或失效' }}。签到结果以提交时校验为准。
        </el-alert>
        <el-form-item label="现场位置 *"><el-input v-model="form.siteName" maxlength="200" /></el-form-item>
      </el-form>
      <template #footer><el-button :disabled="saving" @click="dialog=false">取消</el-button><el-button type="primary" :loading="saving" @click="checkIn">签到</el-button></template>
    </el-dialog>
    <el-drawer :model-value="!!attendanceDetailId" title="现场出入记录" size="min(500px, 100vw)" @close="closeAttendanceDetail">
      <p v-if="attendanceDetailLoading" role="status">正在读取出入记录…</p>
      <template v-else-if="attendanceDetailError">
        <el-alert :title="attendanceDetailError" type="error" :closable="false" />
        <el-button v-if="attendanceDetailId" @click="openAttendanceDetail(attendanceDetailId)">重试读取记录</el-button>
      </template>
      <el-descriptions v-else-if="selectedAttendance" :column="1" border>
        <el-descriptions-item label="人员">{{ selectedAttendance.personName }}（{{ selectedAttendance.personCode }}）</el-descriptions-item>
        <el-descriptions-item label="供应商">{{ selectedAttendance.supplierName }}</el-descriptions-item>
        <el-descriptions-item label="项目">{{ selectedAttendance.projectName }}</el-descriptions-item>
        <el-descriptions-item label="现场">{{ selectedAttendance.siteName }}</el-descriptions-item>
        <el-descriptions-item label="状态">{{ selectedAttendance.checkOutAt ? '已签退' : '在场' }}</el-descriptions-item>
        <el-descriptions-item label="签到时间">{{ selectedAttendance.checkInAt }}</el-descriptions-item>
        <el-descriptions-item label="签退时间">{{ selectedAttendance.checkOutAt || '未签退' }}</el-descriptions-item>
        <el-descriptions-item v-if="selectedAttendance.checkOutAt" label="签退说明">{{ selectedAttendance.checkOutNote || '—' }}</el-descriptions-item>
      </el-descriptions>
      <template v-if="selectedAttendance && !selectedAttendance.checkOutAt" #footer>
        <el-button type="primary" :loading="checkingOutId === selectedAttendance.id" @click="checkOut(selectedAttendance)">签退</el-button>
      </template>
    </el-drawer>
  </div>
</template>
