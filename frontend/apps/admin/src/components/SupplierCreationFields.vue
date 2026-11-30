<script setup lang="ts">
import { onMounted, ref } from 'vue';
import type { components, paths } from '@ism/api-client';
import { useSessionStore } from '../stores/session';

type Snapshot = paths['/suppliers/creation-fields']['get']['responses'][200]['content']['application/json']['data'];
type Supplier = components['schemas']['SaveSupplier'];
const session = useSessionStore();
const snapshot = ref<Snapshot>();
const values = ref<Record<string, string>>({});
const loading = ref(false);
const error = ref('');

async function load() {
  if (loading.value) return;
  loading.value = true;
  snapshot.value = undefined;
  error.value = '';
  try {
    const { data, error: failure } = await session.client.GET('/suppliers/creation-fields');
    if (!data?.data) error.value = failure?.error.message ?? '扩展字段读取失败';
    else snapshot.value = data.data;
  } catch {
    error.value = '扩展字段读取失败，请重试';
  } finally {
    loading.value = false;
  }
}

async function create(supplier: Supplier) {
  const current = snapshot.value;
  if (!current) throw new Error('请先加载供应商扩展字段');
  for (const field of current.fields) {
    if (field.required && !values.value[field.code]?.trim()) throw new Error(`请填写：${field.label}`);
  }
  if (!current.revisionId) return session.client.POST('/suppliers', { body: supplier });
  const result = await session.client.POST('/suppliers/with-custom-fields', {
    body: { supplier, customFields: { revisionId: current.revisionId, version: 0, values: values.value } },
  });
  if (result.response.status === 409) {
    const oldValues = { ...values.value };
    await load();
    if (snapshot.value) values.value = Object.fromEntries(snapshot.value.fields
      .filter(field => field.code in oldValues).map(field => [field.code, oldValues[field.code]]));
  }
  return result;
}

defineExpose({ create });
onMounted(load);
</script>

<template>
  <section aria-label="建档扩展字段">
    <p v-if="loading" role="status">正在读取扩展字段…</p>
    <el-alert v-if="error" :title="error" type="error" :closable="false" />
    <el-button v-if="error" :disabled="loading" @click="load">重试读取扩展字段</el-button>
    <template v-if="snapshot?.fields.length">
      <h3>扩展字段</h3>
      <el-form-item v-for="field in snapshot.fields" :key="field.code" :label="field.label" :required="field.required">
        <el-input v-model="values[field.code]" :aria-label="field.label" maxlength="500" />
      </el-form-item>
    </template>
  </section>
</template>
