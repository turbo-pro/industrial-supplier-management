<script setup lang="ts">
import type { components } from '@ism/api-client';

defineProps<{
  fields: components['schemas']['SupplierFormField'][];
  title: string;
}>();
</script>

<template>
  <details class="layout-preview">
    <summary>{{ title }}</summary>
    <el-form label-position="top" aria-label="建档扩展字段预览">
      <template v-for="(field, index) in fields" :key="index">
        <h4 v-if="field.group && field.group !== fields[index - 1]?.group">{{ field.group }}</h4>
        <el-form-item :label="field.label || `字段 ${index + 1}`" :required="field.required">
          <el-input :aria-label="field.label || `字段 ${index + 1}`" :type="field.type === 'DATE' ? 'date' : 'text'"
            :inputmode="field.type === 'DECIMAL' ? 'decimal' : undefined" disabled />
        </el-form-item>
      </template>
    </el-form>
  </details>
</template>

<style scoped>
.layout-preview { margin: 16px 0; }
.layout-preview summary { cursor: pointer; margin-bottom: 12px; }
</style>
