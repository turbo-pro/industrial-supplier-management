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
const revisionChanged = ref(false);
let rejectedRevision: string | undefined;
const missingField = ref('');
const fieldSection = ref<HTMLElement>();

async function load() {
  if (loading.value) return;
  loading.value = true;
  snapshot.value = undefined;
  error.value = '';
  try {
    const { data, error: failure } = await session.client.GET('/suppliers/creation-fields');
    if (!data?.data) error.value = failure?.error.message ?? '扩展字段读取失败';
    else {
      snapshot.value = data.data;
      if (rejectedRevision !== undefined) {
        revisionChanged.value = data.data.revisionId !== rejectedRevision;
        rejectedRevision = undefined;
      }
      values.value = Object.fromEntries(data.data.fields
        .filter(field => Object.prototype.hasOwnProperty.call(values.value, field.code))
        .map(field => [field.code, values.value[field.code]]));
    }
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
    if (field.required && !values.value[field.code]?.trim()) {
      missingField.value = field.code;
      // The parent re-enables the form after handling this validation error.
      window.setTimeout(() => fieldSection.value?.querySelector<HTMLInputElement>(`#creation-${field.code}`)?.focus());
      throw new Error(`请填写：${field.label}`);
    }
  }
  if (!current.revisionId) return session.client.POST('/suppliers', { body: supplier });
  const result = await session.client.POST('/suppliers/with-custom-fields', {
    body: { supplier, customFields: { revisionId: current.revisionId, version: 0, values: values.value } },
  });
  if (result.response.status === 409) {
    rejectedRevision = current.revisionId;
    await load();
  }
  return result;
}

defineExpose({ create });
onMounted(load);
</script>

<template>
  <section ref="fieldSection" aria-label="建档扩展字段">
    <p v-if="loading" role="status">正在读取扩展字段…</p>
    <el-alert v-if="error" :title="error" type="error" :closable="false" />
    <el-button v-if="error" :disabled="loading" @click="load">重试读取扩展字段</el-button>
    <el-alert v-if="revisionChanged && snapshot" title="字段配置已重新读取，请核对后再创建供应商"
      type="warning" :closable="false" />
    <template v-if="snapshot?.fields.length">
      <h3>扩展字段</h3>
      <template v-for="(field, index) in snapshot.fields" :key="field.code">
        <h4 v-if="field.group && field.group !== snapshot.fields[index - 1]?.group">{{ field.group }}</h4>
        <el-form-item :label="field.label" :required="field.required"
        :error="missingField === field.code && !values[field.code]?.trim() ? '请填写此字段' : undefined">
        <el-input :id="`creation-${field.code}`" v-model="values[field.code]" :aria-label="field.label"
          :type="field.type === 'DATE' ? 'date' : 'text'" :inputmode="field.type === 'DECIMAL' ? 'decimal' : undefined" maxlength="500" />
        </el-form-item>
      </template>
    </template>
  </section>
</template>
