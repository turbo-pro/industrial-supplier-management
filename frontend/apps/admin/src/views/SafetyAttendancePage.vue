<script setup lang="ts">
import { onMounted, reactive, ref, watch } from 'vue';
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
  dialog.value = false;
  form.personId = '';
  void checkCredentials();
});

const columnDefinitions = [{ key: 'personName', label: '人员', required: true, width: 190 }, { key: 'supplierName', label: '供应商', required: false, width: 180 },
  { key: 'projectName', label: '项目', required: false, width: 180 }, { key: 'siteName', label: '现场位置', required: true, width: 160 },
  { key: 'checkInAt', label: '签到时间', required: false, width: 190 }, { key: 'checkOutAt', label: '签退时间', required: false, width: 190 },
  { key: 'status', label: '状态', required: false, width: 110 }];
const tableColumns = ref(columnDefinitions.map(c => ({ key: c.key, visible: true, width: c.width })));

async function load() {
  loading.value = true;
  try {
    const { data, error } = await session.client.GET('/safety/attendance', {
      params: { query: { personId: query.personId || undefined, openOnly: query.openOnly,
        page: query.page, size: query.size } }
    });
    if (error) { ElMessage.error(error.error.message); return; }
    rows.value = data?.data?.items ?? [];
    total.value = data?.data?.total ?? 0;
  } finally { loading.value = false; }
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
  let note = '';
  try {
    note = (await ElMessageBox.prompt('可填写签退说明', `签退 ${row.personName}`,
      { inputValue: '', inputValidator: value => value.length <= 500 || '说明不能超过 500 字' })).value;
  } catch { return; }
  const { error } = await session.client.POST('/safety/attendance/{id}/check-out', {
    params: { path: { id: row.id } }, body: { note, version: row.version }
  });
  if (error) { ElMessage.error(error.error.message); return; }
  ElMessage.success('签退成功');
  await load();
}

onMounted(async () => {
  await load();
  const attendanceId=route.query.attendanceId;
  if(typeof attendanceId!=='string'||!/^[1-9]\d*$/.test(attendanceId))return;
  const {data,error}=await session.client.GET('/safety/attendance/{id}',{params:{path:{id:attendanceId}}});
  if(error||!data?.data){ElMessage.error(error?.error.message??'出入记录不存在或无权查看');return;}
  selectedAttendance.value=data.data;
});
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
        <el-button type="primary" @click="query.page=0;load()">查询</el-button>
      </el-form>
    </el-card>
    <el-card shadow="never" class="table-card">
      <PersonalTableViews table-key="safety.attendance" :defaults="columnDefinitions" @change="tableColumns=$event"/>
      <el-table :key="tableColumns.map(c=>c.key+':'+c.visible+':'+c.width).join('|')" v-loading="loading" :data="rows">
        <el-table-column v-for="column in tableColumns.filter(c=>c.visible)" :key="column.key" :label="columnDefinitions.find(c=>c.key===column.key)?.label" :width="column.width"><template #default="{row}"><template v-if="column.key==='personName'">{{row.personName}}<div class="subtext">{{row.personCode}}</div></template><el-tag v-else-if="column.key==='status'" :type="row.checkOutAt?'info':'success'">{{row.checkOutAt?'已签退':'在场'}}</el-tag><template v-else>{{row[column.key]??'—'}}</template></template></el-table-column>
        <el-table-column label="操作" width="100" fixed="right"><template #default="{row}"><el-button v-if="!row.checkOutAt" link type="primary" @click="checkOut(row)">签退</el-button></template></el-table-column>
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
    <el-drawer :model-value="!!selectedAttendance" title="现场出入记录" size="480px" @close="selectedAttendance=null">
      <template v-if="selectedAttendance">
        <p>人员：{{selectedAttendance.personName}}（{{selectedAttendance.personCode}}）</p>
        <p>供应商：{{selectedAttendance.supplierName}} · 项目：{{selectedAttendance.projectName}}</p>
        <p>现场：{{selectedAttendance.siteName}}</p>
        <p>签到：{{selectedAttendance.checkInAt}} · 签退：{{selectedAttendance.checkOutAt??'未签退'}}</p>
        <p v-if="selectedAttendance.checkOutNote">签退说明：{{selectedAttendance.checkOutNote}}</p>
      </template>
    </el-drawer>
  </div>
</template>
