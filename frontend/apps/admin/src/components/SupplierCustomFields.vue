<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { ElMessageBox } from 'element-plus';
import type { paths } from '@ism/api-client';
import { useSessionStore } from '../stores/session';

type Snapshot = paths['/suppliers/{id}/custom-fields']['get']['responses'][200]['content']['application/json']['data'];
const props = defineProps<{ supplierId: string; editable: boolean; version: number }>();
const emit = defineEmits<{ saved: [version: number, refreshDetail?: boolean] }>();
const session = useSessionStore();
const snapshot = ref<Snapshot>();
const values = ref<Record<string, string>>({});
const editing = ref(false);
const attempted = ref(false);
const fieldSection = ref<HTMLElement>();
const busy = ref(false);
const error = ref('');
const notice = ref('');
const conflict = ref(false);
const latest = ref<Snapshot>();
const changedFields = computed(() => {
  if (!latest.value || !snapshot.value) return [];
  return latest.value.fields.filter(({ code }) =>
    (values.value[code] ?? '') !== (latest.value?.values[code] ?? '')
    || (snapshot.value?.values[code] ?? '') !== (latest.value?.values[code] ?? ''));
});
let sequence = 0;

async function load() {
  const request = ++sequence;
  const id = props.supplierId;
  busy.value = true;
  snapshot.value = undefined;
  latest.value = undefined;
  conflict.value = false;
  error.value = '';
  try {
    const result = await session.client.GET('/suppliers/{id}/custom-fields', { params: { path: { id } } });
    if (request !== sequence) return;
    if (result.error || !result.data?.data) error.value = result.error?.error.message ?? '扩展字段读取失败';
    else snapshot.value = result.data.data;
  } catch {
    if (request === sequence) error.value = '扩展字段读取失败，请重试';
  } finally {
    if (request === sequence) busy.value = false;
  }
}

function edit() {
  values.value = { ...snapshot.value?.values };
  editing.value = true;
  attempted.value = false;
  notice.value = '';
  error.value = '';
}

async function reviewLatest() {
  if (busy.value) return;
  const request = ++sequence;
  busy.value = true;
  error.value = '';
  latest.value = undefined;
  try {
    const result = await session.client.GET('/suppliers/{id}/custom-fields', {
      params: { path: { id: props.supplierId } },
    });
    if (request !== sequence) return;
    if (!result.data?.data) {
      error.value = result.error?.error.message ?? '最新字段读取失败';
      return;
    }
    latest.value = result.data.data;
  } catch {
    if (request === sequence) error.value = '最新字段读取失败，请重试';
  } finally {
    if (request === sequence) busy.value = false;
  }
}

function keepEdits() {
  const previous = snapshot.value;
  const current = latest.value;
  if (!previous || !current?.canEdit || current.revisionId !== previous.revisionId) return;
  const merged = { ...current.values };
  for (const field of previous.fields) {
    if ((values.value[field.code] ?? '') !== (previous.values[field.code] ?? '')) merged[field.code] = values.value[field.code] ?? '';
  }
  values.value = merged;
  snapshot.value = current;
  latest.value = undefined;
  conflict.value = false;
  error.value = '';
  const hasPendingChanges = current.fields.some(({ code }) =>
    (merged[code] ?? '') !== (current.values[code] ?? ''));
  if (!hasPendingChanges) {
    editing.value = false;
    notice.value = '已同步最新字段值';
    emit('saved', current.version, true);
  }
}

function cancelEdit() {
  editing.value = false;
  values.value = {};
  void load();
}

async function confirmCancel() {
  if (busy.value) return;
  const current = snapshot.value;
  const changed = current?.fields.some(field =>
    (values.value[field.code] ?? '') !== (current.values[field.code] ?? ''));
  if (changed) {
    try {
      await ElMessageBox.confirm('取消后，当前未保存的扩展字段修改将丢失。', '放弃扩展字段修改？', {
        type: 'warning', confirmButtonText: '放弃修改', cancelButtonText: '继续编辑',
      });
    } catch {
      return;
    }
    if (snapshot.value !== current) return;
  }
  cancelEdit();
}

async function save() {
  const current = snapshot.value;
  if (busy.value || conflict.value || !current?.revisionId) return;
  attempted.value = true;
  const missing = current.fields.find(field => field.required && !values.value[field.code]?.trim());
  if (missing) {
    await nextTick();
    fieldSection.value?.querySelector<HTMLInputElement>(`#supplier-edit-${missing.code}`)?.focus();
    return;
  }
  const request = ++sequence;
  const id = props.supplierId;
  busy.value = true;
  error.value = '';
  try {
    const result = await session.client.PUT('/suppliers/{id}/custom-fields', {
      params: { path: { id } },
      body: { revisionId: current.revisionId, version: current.version, values: values.value },
    });
    if (request !== sequence) return;
    if (result.error || !result.data?.data) {
      conflict.value = result.response.status === 409;
      if (result.response.status === 403) {
        cancelEdit();
        return;
      }
      error.value = conflict.value ? '档案已被更新。请核对最新值，当前输入已保留。'
        : result.error?.error.message ?? '保存失败，请重试';
      return;
    }
    snapshot.value = result.data.data;
    editing.value = false;
    notice.value = '扩展字段已保存';
    emit('saved', snapshot.value.version);
  } catch {
    if (request === sequence) {
      conflict.value = true;
      error.value = '保存结果未确认，请核对最新值。';
    }
  } finally {
    if (request === sequence) busy.value = false;
  }
}

watch([() => props.supplierId, () => session.accessToken], () => {
  editing.value = false;
  notice.value = '';
  void load();
}, { immediate: true });
watch(() => props.version, version => {
  if (version !== snapshot.value?.version && !editing.value) void load();
});
</script>

<template>
  <section ref="fieldSection" class="supplier-custom-fields" aria-label="供应商扩展字段">
    <h3>扩展字段</h3>
    <p v-if="busy && !snapshot" role="status">正在读取扩展字段…</p>
    <el-alert v-if="error" :title="error" type="error" :closable="false" />
    <p v-if="notice" role="status">{{ notice }}</p>
    <el-button v-if="error && !snapshot" :disabled="busy" @click="load">重试读取</el-button>
    <template v-if="snapshot">
      <p v-if="snapshot.revisionId">字段版本：{{ snapshot.revisionId }}</p>
      <p v-if="!snapshot.fields.length">暂无已发布的扩展字段</p>
      <el-form v-else-if="editing" label-position="top" :disabled="busy" @submit.prevent="save">
        <template v-for="(field, index) in snapshot.fields" :key="field.code">
          <h4 v-if="field.group && field.group !== snapshot.fields[index - 1]?.group">{{ field.group }}</h4>
          <el-form-item :label="field.label" :required="field.required"
          :error="attempted && field.required && !values[field.code]?.trim() ? '请填写此字段' : undefined">
          <el-input :id="`supplier-edit-${field.code}`" v-model="values[field.code]" :aria-label="field.label"
          :type="field.type === 'DATE' ? 'date' : 'text'" :inputmode="field.type === 'DECIMAL' ? 'decimal' : undefined" maxlength="500" />
          </el-form-item>
        </template>
        <template v-if="conflict">
          <el-button :loading="busy" @click="reviewLatest">查看最新值</el-button>
          <section v-if="latest" class="field-conflict-review" aria-label="最新字段值">
            <h4>最新字段值</h4>
            <p v-if="!changedFields.length">当前输入与最新字段值一致。</p>
            <dl v-else>
              <template v-for="field in changedFields" :key="field.code">
                <dt>{{ field.label }}</dt>
                <dd>编辑前：{{ snapshot.values[field.code] || '未填写' }}</dd>
                <dd>当前输入：{{ values[field.code] || '未填写' }}</dd>
                <dd>最新保存：{{ latest.values[field.code] || '未填写' }}</dd>
                <dd v-if="latest.canEdit && latest.revisionId === snapshot.revisionId
                  && (values[field.code] ?? '') !== (latest.values[field.code] ?? '')
                  && (values[field.code] ?? '') !== (snapshot.values[field.code] ?? '')">
                  <el-button link type="primary" :aria-label="`采用最新值：${field.label}`"
                    @click="values[field.code] = latest.values[field.code] ?? ''">采用最新值</el-button>
                </dd>
              </template>
            </dl>
            <p v-if="latest.canEdit && latest.revisionId === snapshot.revisionId">
              保留修改后，仅将本次改过的字段带入最新版本。请核对后保存。
            </p>
            <el-button v-if="latest.canEdit && latest.revisionId === snapshot.revisionId"
              @click="keepEdits">保留我的修改</el-button>
            <p v-else>字段版本或编辑权限已变化，请取消后重新打开。</p>
          </section>
        </template>
        <el-button :disabled="busy" @click="confirmCancel">取消</el-button>
        <el-button type="primary" native-type="submit" :disabled="conflict" :loading="busy">保存扩展字段</el-button>
      </el-form>
      <template v-else>
        <dl v-if="snapshot.fields.length">
          <template v-for="(field, index) in snapshot.fields" :key="field.code">
            <div v-if="field.group && field.group !== snapshot.fields[index - 1]?.group">
              <dt>分组</dt><dd><strong>{{ field.group }}</strong></dd>
            </div>
            <dt>{{ field.label }}</dt><dd>{{ snapshot.values[field.code] || '未填写' }}</dd>
          </template>
        </dl>
        <el-button v-if="editable && snapshot.canEdit && snapshot.fields.length" @click="edit">编辑扩展字段</el-button>
      </template>
    </template>
  </section>
</template>

<style scoped>
.supplier-custom-fields { margin-block: 20px; overflow-wrap: anywhere; }
dd { margin: 4px 0 12px; }
.field-conflict-review { margin-block: 12px; padding: 12px; border: 1px solid var(--el-border-color); }
.field-conflict-review h4 { margin-top: 0; }
</style>
