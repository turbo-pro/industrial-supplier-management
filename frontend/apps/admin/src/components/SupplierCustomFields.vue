<script setup lang="ts">
import { ref, watch } from 'vue';
import type { paths } from '@ism/api-client';
import { useSessionStore } from '../stores/session';

type Snapshot = paths['/suppliers/{id}/custom-fields']['get']['responses'][200]['content']['application/json']['data'];
const props = defineProps<{ supplierId: string; editable: boolean; version: number }>();
const emit = defineEmits<{ saved: [version: number] }>();
const session = useSessionStore();
const snapshot = ref<Snapshot>();
const values = ref<Record<string, string>>({});
const editing = ref(false);
const busy = ref(false);
const error = ref('');
const notice = ref('');
let sequence = 0;

async function load() {
  const request = ++sequence;
  const id = props.supplierId;
  busy.value = true;
  snapshot.value = undefined;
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
  notice.value = '';
  error.value = '';
}

async function save() {
  const current = snapshot.value;
  if (busy.value || !current?.revisionId) return;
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
      error.value = result.error?.error.message ?? '保存失败，请重试';
      return;
    }
    snapshot.value = result.data.data;
    editing.value = false;
    notice.value = '扩展字段已保存';
    emit('saved', snapshot.value.version);
  } catch {
    if (request === sequence) error.value = '保存结果未确认，请刷新核对';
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
  <section class="supplier-custom-fields" aria-label="供应商扩展字段">
    <h3>扩展字段</h3>
    <p v-if="busy && !snapshot" role="status">正在读取扩展字段…</p>
    <el-alert v-if="error" :title="error" type="error" :closable="false" />
    <p v-if="notice" role="status">{{ notice }}</p>
    <el-button v-if="error && !snapshot" :disabled="busy" @click="load">重试读取</el-button>
    <template v-if="snapshot">
      <p v-if="snapshot.revisionId">字段版本：{{ snapshot.revisionId }}</p>
      <p v-if="!snapshot.fields.length">暂无已发布的扩展字段</p>
      <el-form v-else-if="editing" label-position="top" :disabled="busy" @submit.prevent="save">
        <el-form-item v-for="field in snapshot.fields" :key="field.code" :label="field.label" :required="field.required">
          <el-input v-model="values[field.code]" :aria-label="field.label" maxlength="500" />
        </el-form-item>
        <el-button :disabled="busy" @click="editing = false; error = ''">取消</el-button>
        <el-button type="primary" native-type="submit" :loading="busy">保存扩展字段</el-button>
      </el-form>
      <template v-else>
        <dl v-if="snapshot.fields.length">
          <template v-for="field in snapshot.fields" :key="field.code">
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
</style>
