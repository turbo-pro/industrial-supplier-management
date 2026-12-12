<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { onBeforeRouteLeave } from 'vue-router';
import { ElMessageBox } from 'element-plus';
import type { components } from '@ism/api-client';
import { useSessionStore } from '../stores/session';

type Field = components['schemas']['SupplierFormField'];
const fieldTypeNames = { TEXT: '文本', DECIMAL: '数值', DATE: '日期' } as const;
const session = useSessionStore();
const fields = ref<Field[]>([]);
const saved = ref<Field[]>([]);
const version = ref<number>();
const revision = ref<string | null>(null);
const busy = ref(false);
const preview = ref(false);
const previewAction = ref<'publish' | 'restore'>('publish');
const publishedFields = ref<Field[]>();
const previewLoading = ref(false);
const previewError = ref('');
const previewFields = computed(() => previewAction.value === 'restore' ? historical.value?.fields ?? [] : saved.value);
const draftCoreLabels = ref<Record<string, string>>({});
const publishedCoreLabels = ref<Record<string, string>>({});
const coreLabelChanges = computed(() => {
  const before = publishedCoreLabels.value;
  const after = previewAction.value === 'restore' ? historical.value?.coreLabels ?? {} : draftCoreLabels.value;
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].sort()
    .filter(code => before[code] !== after[code])
    .map(code => `${code} · 「${before[code] ?? '系统名称'}」 → 「${after[code] ?? '系统名称'}」`);
});
const previewChanges = computed(() => {
  const previous = publishedFields.value ?? [];
  const oldByCode = new Map(previous.map((field, index) => [field.code, { field, index }]));
  const newCodes = new Set(previewFields.value.map(field => field.code));
  const changes = previewFields.value.flatMap((field, index) => {
    const old = oldByCode.get(field.code);
    if (!old) return [`新增：${field.label}（${field.code}）`];
    const changes: string[] = [];
    if (old.field.label !== field.label) changes.push(`名称由「${old.field.label}」改为「${field.label}」`);
    if ((old.field.type ?? 'TEXT') !== (field.type ?? 'TEXT')) {
      changes.push(`类型由「${fieldTypeNames[old.field.type ?? 'TEXT']}」改为「${fieldTypeNames[field.type ?? 'TEXT']}」`);
    }
    if ((old.field.group ?? '') !== (field.group ?? '')) {
      changes.push(`分组由「${old.field.group || '未分组'}」改为「${field.group || '未分组'}」`);
    }
    if (old.field.required !== field.required) changes.push(field.required ? '改为必填' : '改为选填');
    if (old.index !== index) changes.push(`位置 ${old.index + 1} → ${index + 1}`);
    return changes.length ? [`调整：${field.code} · ${changes.join('、')}`] : [];
  });
  return [...changes, ...previous.filter(field => !newCodes.has(field.code))
    .map(field => `移除：${field.label}（${field.code}）`)];
});

async function openPreview(action: 'publish' | 'restore') {
  if (busy.value || versionConflict.value || previewLoading.value || dirty.value) return;
  if (action === 'restore' && (!historical.value || historical.value.id === revision.value)) return;
  previewAction.value = action;
  preview.value = true;
  previewError.value = '';
  error.value = '';
  publishedFields.value = undefined;
  publishedCoreLabels.value = {};
  const id = revision.value;
  if (!id) {
    publishedFields.value = [];
    return;
  }
  previewLoading.value = true;
  try {
    const { data, error } = await session.client.GET('/supplier-form-configuration/history/{id}', {
      params: { path: { id } },
    });
    if (error || !data?.data) throw new Error(error?.error.message ?? '读取当前发布版本失败');
    publishedFields.value = data.data.fields;
    publishedCoreLabels.value = data.data.coreLabels ?? {};
  } catch (e) {
    previewError.value = e instanceof Error ? e.message : '读取当前发布版本失败';
  } finally {
    previewLoading.value = false;
  }
}

const error = ref('');
const versionConflict = ref(false);
const notice = ref('');
const dirty = computed(() => JSON.stringify(fields.value) !== JSON.stringify(saved.value));
const validationAttempted = ref(false);
const validationSummary = ref<HTMLElement>();
const fieldErrors = computed(() => {
  const seen = new Set<string>();
  return fields.value.flatMap((field, index) => {
    const codeError = !/^ext_[a-z][a-z0-9_]{0,59}$/.test(field.code)
      ? '编码须以 ext_ 开头，前缀后首位为小写字母，其余可用小写字母、数字或下划线。'
      : seen.has(field.code) ? '字段编码重复。' : '';
    seen.add(field.code);
    const labelError = !field.label.trim() || field.label.length > 80 ? '请输入 1–80 字的显示名称。' : '';
    return [
      { id: `supplier-field-code-${index}`, label: `字段编码 ${index + 1}`, message: codeError },
      { id: `supplier-field-label-${index}`, label: `显示名称 ${index + 1}`, message: labelError },
    ];
  });
});
const activeErrors = computed(() => validationAttempted.value ? fieldErrors.value.filter(item => item.message) : []);

async function saveDraft() {
  validationAttempted.value = true;
  if (activeErrors.value.length) {
    await nextTick();
    validationSummary.value?.focus();
    return;
  }
  await run('save');
}

const copy = (rows: Field[]) => rows.map(row => ({ ...row }));
let attempt: { payload: string; key: string } | undefined;

const historyOpen = ref(false);
const historyIds = ref<string[]>([]);
const historyPage = ref(0);
const hasNext = ref(false);
const historical = ref<{ id: string; fields: Field[]; coreLabels?: Record<string, string> }>();
const historyBusy = ref(false);
const historyError = ref('');
const retryHistory = ref<() => Promise<void>>();

const accessField = ref<Field>();
const accessOpen = ref(false);
const accessBusy = ref(false);
const accessError = ref('');
const accessVersion = ref<number>();
const accessRoles = ref<{ id: string; name: string }[]>([]);
const accessRestricted = ref(false);
const accessRoleIds = ref<string[]>([]);
let accessAttempt: { payload: string; key: string } | undefined;

async function openFieldAccess(field: Field) {
  accessField.value = { ...field };
  accessOpen.value = true;
  accessBusy.value = true;
  accessVersion.value = undefined;
  accessError.value = '';
  try {
    const { data, error } = await session.client.GET('/supplier-form-configuration/field-access');
    if (error || !data?.data) throw new Error(error?.error.message ?? '字段授权读取失败');
    const policy = data.data;
    accessRoles.value = policy.roles;
    accessRestricted.value = Object.prototype.hasOwnProperty.call(policy.restrictions, field.code);
    accessRoleIds.value = policy.restrictions[field.code] ?? [];
    accessVersion.value = policy.version;
  } catch (e) {
    accessError.value = e instanceof Error ? e.message : '字段授权读取失败';
  } finally {
    accessBusy.value = false;
  }
}

async function saveFieldAccess() {
  if (!accessField.value || accessBusy.value || accessVersion.value === undefined) return;
  const body = {
    code: accessField.value.code, version: accessVersion.value, restricted: accessRestricted.value,
    roleIds: accessRestricted.value ? [...accessRoleIds.value].sort() : [],
  };
  const payload = JSON.stringify(body);
  if (accessAttempt?.payload !== payload) accessAttempt = { payload, key: crypto.randomUUID() };
  accessBusy.value = true;
  accessError.value = '';
  try {
    const { data, error, response } = await session.client.PUT('/supplier-form-configuration/field-access', {
      params: { header: { 'Idempotency-Key': accessAttempt.key } }, body,
    });
    if (response.status === 409) {
      accessVersion.value = undefined;
      accessError.value = '配置已更新，请重新读取字段授权后核对。';
      return;
    }
    if (error || !data?.data) throw new Error(error?.error.message ?? '字段授权保存失败');
    accessAttempt = undefined;
    accessOpen.value = false;
    await run('load');
    notice.value = '字段授权已更新。';
  } catch (e) {
    accessError.value = e instanceof Error ? e.message : '字段授权保存失败';
  } finally {
    accessBusy.value = false;
  }
}

const coreOpen = ref(false);
const coreLoading = ref(false);
const coreError = ref('');
const coreFields = ref<{ code: string; label: string; behavior: string }[]>([]);

const coreSaving = ref(false);
const coreVersion = ref<number>();
const coreLabels = ref<Record<string, string>>({});
let coreAttempt: { payload: string; key: string } | undefined;

async function saveCoreLabels() {
  if (coreVersion.value === undefined || coreSaving.value || dirty.value) return;
  coreSaving.value = true;
  coreError.value = '';
  try {
    const labels = Object.fromEntries(Object.entries(coreLabels.value)
      .map(([code, label]) => [code, label.trim()]).filter(([, label]) => label));
    const body = { version: coreVersion.value, labels };
    const payload = JSON.stringify(body);
    if (coreAttempt?.payload !== payload) coreAttempt = { payload, key: crypto.randomUUID() };
    const result = await session.client.PUT('/supplier-form-configuration/core-labels', {
      params: { header: { 'Idempotency-Key': coreAttempt.key } }, body,
    });
    if (result.response.status === 409) {
      coreVersion.value = undefined;
      coreError.value = '配置版本已变化，请重新读取后核对。';
      return;
    }
    if (result.error || !result.data?.data) throw new Error(result.error?.error.message ?? '保存显示名称失败');
    coreAttempt = undefined;
    coreOpen.value = false;
    await run('load');
    notice.value = '核心字段名称草稿已保存，发布后生效。';
  } catch (e) {
    coreError.value = e instanceof Error ? e.message : '保存显示名称失败';
  } finally {
    coreSaving.value = false;
  }
}

async function openCoreFields() {
  if (coreLoading.value) return;
  coreOpen.value = true;
  coreLoading.value = true;
  coreError.value = '';
  coreFields.value = [];
  try {
    coreVersion.value = undefined;
    const [catalog, draft] = await Promise.all([
      session.client.GET('/supplier-form-configuration/core-fields'),
      session.client.GET('/supplier-form-configuration/core-labels'),
    ]);
    if (catalog.error || !catalog.data?.data) throw new Error(catalog.error?.error.message ?? '读取核心字段失败');
    if (draft.error || !draft.data?.data) throw new Error(draft.error?.error.message ?? '读取显示名称草稿失败');
    coreFields.value = catalog.data.data;
    coreLabels.value = draft.data.data.labels;
    coreVersion.value = draft.data.data.version;
  } catch (e) {
    coreError.value = e instanceof Error ? e.message : '读取核心字段失败';
  } finally {
    coreLoading.value = false;
  }
}

function moveField(index: number, direction: -1 | 1) {
  const target = index + direction;
  if (busy.value || target < 0 || target >= fields.value.length) return;
  const [field] = fields.value.splice(index, 1);
  fields.value.splice(target, 0, field);
}

async function openHistory(page = 0) {
  if (historyBusy.value || busy.value) return;
  historyOpen.value = true;
  historyBusy.value = true;
  historyError.value = '';
  retryHistory.value = undefined;
  historical.value = undefined;
  try {
    const result = await session.client.GET('/supplier-form-configuration/history', { params: { query: { page } } });
    if (result.error || !result.data?.data) throw new Error(result.error?.error.message ?? '发布历史读取失败');
    historyIds.value = result.data.data.revisionIds;
    hasNext.value = result.data.data.hasNext;
    historyPage.value = page;
  } catch (e) {
    historyError.value = e instanceof Error ? e.message : '发布历史读取失败';
    retryHistory.value = () => openHistory(page);
  } finally {
    historyBusy.value = false;
  }
}

async function inspect(id: string) {
  if (historyBusy.value || busy.value) return;
  historyBusy.value = true;
  historical.value = undefined;
  error.value = '';
  historyError.value = '';
  retryHistory.value = undefined;
  try {
    const result = await session.client.GET('/supplier-form-configuration/history/{id}', { params: { path: { id } } });
    if (result.error || !result.data?.data) throw new Error(result.error?.error.message ?? '版本读取失败');
    historical.value = result.data.data;
  } catch (e) {
    historyError.value = e instanceof Error ? e.message : '版本读取失败';
    retryHistory.value = () => inspect(id);
  } finally {
    historyBusy.value = false;
  }
}

async function reloadAfterConflict() {
  if (dirty.value) {
    try {
      await ElMessageBox.confirm('读取最新配置会替换当前未保存的草稿。', '放弃本地修改？', {
        type: 'warning', confirmButtonText: '读取最新配置', cancelButtonText: '保留草稿',
      });
    } catch {
      return;
    }
  }
  await run('load');
}

async function run(action: 'load' | 'save' | 'publish' | 'restore') {
  if (busy.value || (action !== 'load' && (versionConflict.value || version.value === undefined))) return;
  if ((action === 'publish' || action === 'restore')
    && (!preview.value || previewAction.value !== action || !publishedFields.value || dirty.value)) return;
  busy.value = true;
  error.value = '';
  notice.value = '';
  try {
    const draft = { version: version.value ?? 0, fields: fields.value };
    const restore = { version: draft.version, revisionId: historical.value?.id ?? '' };
    const body = action === 'restore' ? restore : action === 'publish' ? { version: draft.version } : draft;
    const payload = JSON.stringify([action, body]);
    if (action !== 'load' && attempt?.payload !== payload) {
      attempt = { payload, key: crypto.randomUUID() };
    }
    const params = { header: { 'Idempotency-Key': attempt?.key ?? '' } };
    const result = action === 'load' ? await session.client.GET('/supplier-form-configuration')
      : action === 'save' ? await session.client.PUT('/supplier-form-configuration/draft', { params, body: draft })
      : action === 'restore' ? await session.client.POST('/supplier-form-configuration/restore', { params, body: restore })
      : await session.client.POST('/supplier-form-configuration/publish', { params, body: { version: draft.version } });
    if (action !== 'load' && result.response.status === 409) {
      versionConflict.value = true;
      preview.value = false;
      historyOpen.value = false;
      return;
    }
    if (result.error || !result.data?.data) {
      error.value = result.error?.error.message ?? '读取配置结果失败，请重试。';
      return;
    }
    const configuration = result.data.data;
    version.value = configuration.version;
    revision.value = configuration.publishedRevisionId;
    fields.value = copy(configuration.fields);
    saved.value = copy(configuration.fields);
    draftCoreLabels.value = configuration.coreLabels ?? {};
    validationAttempted.value = false;
    versionConflict.value = false;
    preview.value = false;
    attempt = undefined;
    if (action === 'save') notice.value = '草稿已保存。';
    if (action === 'publish') notice.value = '字段版本已发布。';
    if (action === 'restore') {
      historyOpen.value = false;
      notice.value = '历史版本已恢复为当前发布版本。';
    }
  } catch {
    error.value = '请求结果未确认，请重试。';
  } finally {
    busy.value = false;
  }
}
onBeforeRouteLeave(async () => {
  // Session expiry and explicit logout must still be able to return to sign-in.
  if (!session.accessToken) return true;
  if (busy.value) return false;
  if (!dirty.value) return true;
  try {
    await ElMessageBox.confirm('离开后，当前未保存的字段修改将丢失。', '离开字段与表单？', {
      type: 'warning', confirmButtonText: '放弃修改并离开', cancelButtonText: '继续编辑',
    });
    return true;
  } catch {
    return false;
  }
});

function warnBeforeUnload(event: BeforeUnloadEvent) {
  if (!dirty.value && !busy.value) return;
  event.preventDefault();
  event.returnValue = '';
}

onMounted(() => {
  window.addEventListener('beforeunload', warnBeforeUnload);
  void run('load');
});
onBeforeUnmount(() => window.removeEventListener('beforeunload', warnBeforeUnload));
</script>

<template>
  <section class="supplier-form">
    <h1>字段与表单</h1>
    <p>供应商档案 · 当前发布版本：{{ revision ?? '尚未发布' }}</p>
    <p v-if="busy" role="status">正在处理…</p>
    <el-alert v-if="error" :title="error" type="error" :closable="false" />
    <div v-if="versionConflict" class="conflict-recovery">
      <el-alert title="配置版本已变化" description="请读取最新配置并重新核对后提交。" type="warning" :closable="false" />
      <el-button :loading="busy" @click="reloadAfterConflict">读取最新配置</el-button>
    </div>
    <p v-if="notice" role="status">{{ notice }}</p>
    <el-button v-if="version === undefined" :disabled="busy" @click="run('load')">重试读取配置</el-button>
    <template v-else>
      <p>字段编码以 ext_ 开头，使用小写字母、数字和下划线，例如 ext_region。</p>
      <div v-if="activeErrors.length" ref="validationSummary" role="alert" tabindex="-1">
        <strong>请修正以下字段后再保存</strong>
        <ul>
          <li v-for="item in activeErrors" :key="item.id">
            <a :href="`#${item.id}`" @click.prevent="() => validationSummary?.ownerDocument.getElementById(item.id)?.focus()">
              {{ item.label }}：{{ item.message }}
            </a>
          </li>
        </ul>
      </div>
      <el-form label-position="top" :disabled="busy">
        <el-card v-for="(field, index) in fields" :key="index" shadow="never" class="field-row">
          <el-form-item :label="`字段编码 ${index + 1}`"
            :error="validationAttempted ? fieldErrors[index * 2]?.message : undefined">
            <el-input :id="`supplier-field-code-${index}`" v-model="field.code" :aria-label="`字段编码 ${index + 1}`" maxlength="64" />
          </el-form-item>
          <el-form-item :label="`显示名称 ${index + 1}`"
            :error="validationAttempted ? fieldErrors[index * 2 + 1]?.message : undefined">
            <el-input :id="`supplier-field-label-${index}`" v-model="field.label" :aria-label="`显示名称 ${index + 1}`" maxlength="80" />
          </el-form-item>
          <el-form-item :label="`字段类型 ${index + 1}`">
            <el-select :model-value="field.type ?? 'TEXT'" @update:model-value="(value: Field['type']) => field.type = value">
              <el-option v-for="(name, type) in fieldTypeNames" :key="type" :label="name" :value="type" />
            </el-select>
          </el-form-item>
          <el-form-item :label="`显示分组 ${index + 1}`">
            <el-input :model-value="field.group ?? ''" maxlength="80" placeholder="选填"
              @update:model-value="(value: string) => field.group = value || undefined" />
          </el-form-item>
          <el-checkbox v-model="field.required">必填</el-checkbox>
          <div class="actions field-actions">
            <el-button :aria-label="`上移字段 ${index + 1}`" :disabled="busy || index === 0"
              @click="moveField(index, -1)">上移</el-button>
            <el-button :aria-label="`下移字段 ${index + 1}`" :disabled="busy || index === fields.length - 1"
              @click="moveField(index, 1)">下移</el-button>
            <el-button :disabled="busy || dirty || versionConflict" @click="openFieldAccess(field)">字段授权</el-button>
            <el-button link type="danger" :aria-label="`移除字段 ${index + 1}`" @click="fields.splice(index, 1)">移除字段</el-button>
          </div>
        </el-card>
      </el-form>
      <div class="actions">
        <el-button :disabled="busy" @click="openCoreFields">查看核心字段</el-button>
        <el-button :disabled="busy" @click="openHistory()">发布历史</el-button>
        <el-button :disabled="busy || fields.length >= 30" @click="fields.push({ code: '', label: '', required: false })">新增文本字段</el-button>
        <el-button :disabled="busy || versionConflict || !dirty" @click="saveDraft">保存草稿</el-button>
        <el-button type="primary" :disabled="busy || versionConflict || dirty" @click="openPreview('publish')">预览并发布</el-button>
      </div>
      <p v-if="dirty">保存修改后可以预览并发布。</p>
    </template>
    <el-dialog v-model="coreOpen" append-to-body title="供应商核心字段" width="min(760px, calc(100vw - 32px))"
      :close-on-click-modal="false" :show-close="!coreSaving" :close-on-press-escape="!coreSaving">
      <p v-if="coreLoading" role="status">正在读取核心字段…</p>
      <template v-if="coreError">
        <el-alert :title="coreError" type="error" :closable="false" />
        <el-button v-if="coreVersion === undefined" @click="openCoreFields">重试读取</el-button>
      </template>
      <el-table v-if="!coreLoading && coreFields.length" :data="coreFields" row-key="code" max-height="55vh">
        <el-table-column prop="label" label="名称" min-width="110" />
        <el-table-column prop="code" label="编码" min-width="120" />
        <el-table-column prop="behavior" label="系统规则" min-width="180" />
        <el-table-column label="显示名称草稿" min-width="160">
          <template #default="{ row }">
            <el-input v-if="row.code !== 'status' && row.code !== 'version'" v-model="coreLabels[row.code]"
              :aria-label="`显示名称：${row.label}`" :placeholder="row.label" maxlength="80"
              :disabled="coreSaving || dirty || coreVersion === undefined" />
            <span v-else>系统固定</span>
          </template>
        </el-table-column>
      </el-table>
      <template #footer>
        <el-button :disabled="coreSaving" @click="coreOpen = false">关闭</el-button>
        <el-button type="primary" :loading="coreSaving" :disabled="coreVersion === undefined || dirty"
          @click="saveCoreLabels">保存名称草稿</el-button>
      </template>
    </el-dialog>
    <el-dialog v-model="accessOpen" append-to-body :title="`字段授权 · ${accessField?.label ?? ''}`"
      width="min(520px, calc(100vw - 32px))" :close-on-click-modal="false"
      :close-on-press-escape="!accessBusy" :show-close="!accessBusy">
      <p v-if="accessBusy" role="status">正在处理授权…</p>
      <el-alert v-if="accessError" :title="accessError" type="error" :closable="false" />
      <el-button v-if="accessError && accessVersion === undefined && accessField"
        :disabled="accessBusy" @click="openFieldAccess(accessField)">重新读取授权</el-button>
      <el-form v-if="accessVersion !== undefined" label-position="top" :disabled="accessBusy">
        <el-form-item label="可见范围">
          <el-radio-group v-model="accessRestricted">
            <el-radio :value="false">有档案权限的账号</el-radio>
            <el-radio :value="true">指定角色</el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item v-if="accessRestricted" label="授权角色" required>
          <el-select v-model="accessRoleIds" multiple filterable style="width: 100%">
            <el-option v-for="role in accessRoles" :key="role.id" :label="role.name" :value="role.id" />
          </el-select>
        </el-form-item>
        <p>保存后立即生效，包含历史档案。编辑仍需档案更新权限。</p>
      </el-form>
      <template #footer>
        <el-button :disabled="accessBusy" @click="accessOpen = false">取消</el-button>
        <el-button type="primary" :loading="accessBusy"
          :disabled="accessVersion === undefined || (accessRestricted && !accessRoleIds.length)"
          @click="saveFieldAccess">保存授权</el-button>
      </template>
    </el-dialog>
    <el-dialog v-model="historyOpen" append-to-body title="发布历史" width="min(560px, calc(100vw - 32px))"
      :close-on-click-modal="false" :close-on-press-escape="!busy && !historyBusy" :show-close="!busy && !historyBusy">
      <p v-if="historyBusy" role="status">正在读取版本…</p>
      <el-alert v-if="historyError || error" :title="historyError || error" type="error" :closable="false" />
      <el-button v-if="retryHistory" :disabled="historyBusy || busy" @click="retryHistory?.()">重试读取历史</el-button>
      <p v-if="!historyBusy && !historyError && !historyIds.length">暂无已发布版本。</p>
      <ul v-else>
        <li v-for="id in historyIds" :key="id">
          <el-button link :disabled="historyBusy || busy" @click="inspect(id)">查看版本 {{ id }}</el-button>
          <span v-if="id === revision">当前发布</span>
        </li>
      </ul>
      <div class="actions">
        <el-button :disabled="historyBusy || busy || historyPage === 0" @click="openHistory(historyPage - 1)">上一页</el-button>
        <el-button :disabled="historyBusy || busy || !hasNext" @click="openHistory(historyPage + 1)">下一页</el-button>
      </div>
      <section v-if="historical" aria-label="历史版本字段">
        <h3>版本 {{ historical.id }}</h3>
        <p v-if="!historical.fields.length">此版本没有扩展字段。</p>
        <ul v-else>
          <li v-for="field in historical.fields" :key="field.code">
            {{ field.group ? field.group + ' / ' : '' }}{{ field.label }}（{{ field.required ? '必填' : '选填' }}）
            <el-button link type="primary" :disabled="busy || dirty || versionConflict"
              :aria-label="`字段授权：${field.label}`" @click="openFieldAccess(field)">字段授权</el-button>
          </li>
        </ul>
        <p>恢复后，新建供应商采用此版本。已保存档案继续使用各自版本。</p>
        <p v-if="dirty">请先保存草稿，再恢复发布版本。</p>
        <el-button type="primary" :disabled="versionConflict || dirty || historical.id === revision" @click="openPreview('restore')">预览恢复影响</el-button>
      </section>
    </el-dialog>
    <el-dialog v-model="preview" append-to-body top="16px" :title="previewAction === 'restore' ? `预览恢复版本 ${historical?.id}` : '预览供应商档案字段'" width="min(520px, calc(100vw - 32px))"
      :close-on-click-modal="false" :show-close="!busy && !previewLoading" :close-on-press-escape="!busy && !previewLoading">
      <div class="preview-scroll" role="region" aria-label="字段变更与顺序" tabindex="0">
        <h3>与当前发布版本的差异</h3>
        <p v-if="previewLoading" role="status">正在读取当前发布版本…</p>
        <div v-else-if="previewError">
          <el-alert :title="previewError" type="error" :closable="false" />
          <el-button @click="openPreview(previewAction)">重试读取发布版本</el-button>
        </div>
        <template v-else>
          <p v-if="!previewChanges.length && !coreLabelChanges.length">字段配置与当前发布版本一致。</p>
          <ul v-if="previewChanges.length" :aria-label="previewAction === 'restore' ? '恢复差异' : '发布差异'"><li v-for="change in previewChanges" :key="change">{{ change }}</li></ul>
          <template v-if="coreLabelChanges.length">
            <h3>核心字段显示名称变更</h3>
            <ul aria-label="核心字段名称差异">
              <li v-for="change in coreLabelChanges" :key="change">{{ change }}</li>
            </ul>
          </template>
        </template>
        <p v-if="previewAction === 'restore'">恢复后，新建供应商采用所选版本，已保存档案继续使用各自版本。</p>
        <h3>{{ previewAction === 'restore' ? '恢复后的字段顺序' : '发布后的字段顺序' }}</h3>
        <p v-if="!previewFields.length">此版本没有扩展字段。</p>
        <ul v-else :aria-label="previewAction === 'restore' ? '恢复字段' : '发布字段'"><li v-for="field in previewFields" :key="field.code">{{ field.group ? field.group + ' / ' : '' }}{{ field.label }}（{{ field.required ? '必填' : '选填' }}）</li></ul>
        <details v-if="!previewLoading && !previewError && previewFields.length" class="layout-preview">
          <summary>查看建档表单样式</summary>
          <el-form label-position="top" aria-label="建档扩展字段预览">
            <template v-for="(field, index) in previewFields" :key="field.code">
              <h4 v-if="field.group && field.group !== previewFields[index - 1]?.group">{{ field.group }}</h4>
              <el-form-item :label="field.label" :required="field.required">
                <el-input :aria-label="field.label" :type="field.type === 'DATE' ? 'date' : 'text'"
                  :inputmode="field.type === 'DECIMAL' ? 'decimal' : undefined" disabled />
              </el-form-item>
            </template>
          </el-form>
        </details>
        <el-alert v-if="error" :title="error" type="error" :closable="false" />
      </div>
      <template #footer>
        <el-button :disabled="busy || previewLoading" @click="preview = false">取消</el-button>
        <el-button type="primary" :loading="busy || previewLoading" :disabled="!publishedFields" @click="run(previewAction)">{{ previewAction === 'restore' ? '确认恢复此版本' : '确认发布' }}</el-button>
      </template>
    </el-dialog>
  </section>
</template>

<style scoped>
.layout-preview { margin: 16px 0; }
.layout-preview summary { cursor: pointer; margin-bottom: 12px; }
.supplier-form { min-width: 0; max-width: 860px; }
.conflict-recovery .el-button { margin-block: 8px; }
.preview-scroll {
  max-height: max(100px, calc(100dvh - 180px));
  overflow-y: auto;
  overflow-wrap: anywhere;
  padding-inline: 4px;
}
.field-row { margin-bottom: 12px; }
.field-actions { margin-top: 8px; }
.actions { display: flex; flex-wrap: wrap; gap: 8px; }
.actions :deep(.el-button) { margin-left: 0; }
</style>
