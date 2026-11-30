<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { components } from '@ism/api-client';
import { useSessionStore } from '../stores/session';

type Field = components['schemas']['SupplierFormField'];
const session = useSessionStore();
const fields = ref<Field[]>([]);
const saved = ref<Field[]>([]);
const version = ref<number>();
const revision = ref<string | null>(null);
const busy = ref(false);
const preview = ref(false);
const error = ref('');
const notice = ref('');
const dirty = computed(() => JSON.stringify(fields.value) !== JSON.stringify(saved.value));
const copy = (rows: Field[]) => rows.map(row => ({ ...row }));
let attempt: { payload: string; key: string } | undefined;

async function run(action: 'load' | 'save' | 'publish') {
  if (busy.value || (action !== 'load' && version.value === undefined)) return;
  busy.value = true;
  error.value = '';
  notice.value = '';
  try {
    const draft = { version: version.value ?? 0, fields: fields.value };
    const body = action === 'publish' ? { version: draft.version } : draft;
    const payload = JSON.stringify([action, body]);
    if (action !== 'load' && attempt?.payload !== payload) {
      attempt = { payload, key: crypto.randomUUID() };
    }
    const params = { header: { 'Idempotency-Key': attempt?.key ?? '' } };
    const result = action === 'load' ? await session.client.GET('/supplier-form-configuration')
      : action === 'save' ? await session.client.PUT('/supplier-form-configuration/draft', { params, body: draft })
      : await session.client.POST('/supplier-form-configuration/publish', { params, body: { version: draft.version } });
    if (result.error || !result.data?.data) {
      error.value = result.error?.error.message ?? '读取配置结果失败，请重试。';
      return;
    }
    const configuration = result.data.data;
    version.value = configuration.version;
    revision.value = configuration.publishedRevisionId;
    fields.value = copy(configuration.fields);
    saved.value = copy(configuration.fields);
    preview.value = false;
    attempt = undefined;
    if (action === 'save') notice.value = '草稿已保存。';
    if (action === 'publish') notice.value = '字段版本已发布。';
  } catch {
    error.value = '请求结果未确认，请重试。';
  } finally {
    busy.value = false;
  }
}
onMounted(() => run('load'));
</script>

<template>
  <section class="supplier-form">
    <h1>字段与表单</h1>
    <p>供应商档案 · 当前发布版本：{{ revision ?? '尚未发布' }}</p>
    <p v-if="busy" role="status">正在处理…</p>
    <el-alert v-if="error" :title="error" type="error" :closable="false" />
    <p v-if="notice" role="status">{{ notice }}</p>
    <el-button v-if="version === undefined" :disabled="busy" @click="run('load')">重试读取配置</el-button>
    <template v-else>
      <p>字段编码以 ext_ 开头，使用小写字母、数字和下划线，例如 ext_region。</p>
      <el-form label-position="top" :disabled="busy">
        <el-card v-for="(field, index) in fields" :key="index" shadow="never" class="field-row">
          <el-form-item :label="`字段编码 ${index + 1}`">
            <el-input v-model="field.code" :aria-label="`字段编码 ${index + 1}`" maxlength="64" />
          </el-form-item>
          <el-form-item :label="`显示名称 ${index + 1}`">
            <el-input v-model="field.label" :aria-label="`显示名称 ${index + 1}`" maxlength="80" />
          </el-form-item>
          <el-checkbox v-model="field.required">必填</el-checkbox>
          <el-button link type="danger" :aria-label="`移除字段 ${index + 1}`" @click="fields.splice(index, 1)">移除字段</el-button>
        </el-card>
      </el-form>
      <div class="actions">
        <el-button :disabled="busy || fields.length >= 30" @click="fields.push({ code: '', label: '', required: false })">新增文本字段</el-button>
        <el-button :disabled="busy || !dirty" @click="run('save')">保存草稿</el-button>
        <el-button type="primary" :disabled="busy || dirty" @click="preview = true">预览并发布</el-button>
      </div>
      <p v-if="dirty">保存修改后可以预览并发布。</p>
    </template>
    <el-dialog v-model="preview" append-to-body title="预览供应商档案字段" width="min(520px, calc(100vw - 32px))"
      :close-on-click-modal="false" :show-close="!busy" :close-on-press-escape="!busy">
      <p v-if="!saved.length">此版本没有扩展字段。</p>
      <ul v-else><li v-for="field in saved" :key="field.code">{{ field.label }}（{{ field.required ? '必填' : '选填' }}）</li></ul>
      <el-alert v-if="error" :title="error" type="error" :closable="false" />
      <template #footer>
        <el-button :disabled="busy" @click="preview = false">取消</el-button>
        <el-button type="primary" :loading="busy" @click="run('publish')">确认发布</el-button>
      </template>
    </el-dialog>
  </section>
</template>

<style scoped>
.supplier-form { min-width: 0; max-width: 860px; }
.field-row { margin-bottom: 12px; }
.actions { display: flex; flex-wrap: wrap; gap: 8px; }
.actions :deep(.el-button) { margin-left: 0; }
</style>
