<script setup lang="ts">
import { onMounted, reactive, ref, watch } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import type { components } from '@ism/api-client';
import { useSessionStore } from '../stores/session';

type Standard = components['schemas']['QualityStandard'];
const session = useSessionStore();
const rows = ref<Standard[]>([]);
const page = ref(0);
const hasNext = ref(false);
const loading = ref(false);
const saving = ref(false);
const listError = ref('');
const formError = ref('');
const editor = ref(false);
const selected = ref<Standard>();
const detail = ref<Standard>();
const form = reactive({ code: '', name: '', category: '', requirements: '' });
let listRequest = 0;
const matchOpen = ref(false);
const matchInput = ref('');
const matchedCategory = ref('');
const matches = ref<Standard[]>([]);
const matchError = ref('');
const matchLoading = ref(false);
const matchPage = ref(0);
const matchHasNext = ref(false);
let matchRequest = 0;

function closeMatches() {
  matchRequest++;
  matchOpen.value = false;
  matchInput.value = '';
  matchedCategory.value = '';
  matchLoading.value = false;
  matchError.value = '';
  matches.value = [];
  matchPage.value = 0;
  matchHasNext.value = false;
}

async function searchMatches(category: string, target = 0) {
  const request = ++matchRequest;
  matchedCategory.value = '';
  matchError.value = '';
  matchHasNext.value = false;
  matches.value = [];
  const query = category.trim();
  if (!query) {
    matchLoading.value = false;
    matchError.value = '请输入品类名称';
    return;
  }
  matchLoading.value = true;
  try {
    const { data, error } = await session.client.GET('/quality/standards/matches', {
      params: { query: { category: query, page: target } },
    });
    if (request !== matchRequest) return;
    if (!data?.data) {
      matchError.value = error?.error.message ?? '匹配查询失败，请重试';
      return;
    }
    matchedCategory.value = query;
    matches.value = data.data.items;
    matchPage.value = target;
    matchHasNext.value = data.data.hasNext;
  } catch {
    if (request === matchRequest) matchError.value = '匹配查询失败，请重试';
  } finally {
    if (request === matchRequest) matchLoading.value = false;
  }
}


async function load(target = page.value) {
  const request = ++listRequest;
  loading.value = true;
  listError.value = '';
  try {
    const { data, error } = await session.client.GET('/quality/standards', { params: { query: { page: target } } });
    if (request !== listRequest) return;
    if (!data?.data) {
      listError.value = error?.error.message ?? '质量标准读取失败';
      return;
    }
    rows.value = data.data.items;
    hasNext.value = data.data.hasNext;
    page.value = target;
  } catch {
    if (request === listRequest) listError.value = '质量标准读取失败';
  } finally {
    if (request === listRequest) loading.value = false;
  }
}

function openEditor(row?: Standard) {
  selected.value = row;
  Object.assign(form, { code: row?.code ?? '', name: row?.name ?? '', category: row?.category ?? '',
    requirements: row?.requirements ?? '' });
  formError.value = '';
  editor.value = true;
}

async function save() {
  if (saving.value) return;
  const content = { name: form.name.trim(), category: form.category.trim(), requirements: form.requirements.trim() };
  const code = form.code.trim();
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(code) || Object.values(content).some(value => !value)) {
    formError.value = '请完整填写各项，编码仅支持字母、数字、下划线和连字符';
    return;
  }
  const token = session.accessToken;
  saving.value = true;
  formError.value = '';
  try {
    const result = selected.value
      ? await session.client.PUT('/quality/standards/{id}', {
        params: { path: { id: selected.value.id } }, body: { content, version: selected.value.version },
      })
      : await session.client.POST('/quality/standards', { body: { code, content } });
    if (token !== session.accessToken) return;
    if (!result.data?.data) {
      formError.value = result.error?.error.message ?? '草稿保存失败';
      return;
    }
    editor.value = false;
    ElMessage.success('草稿已保存');
    await load(selected.value ? page.value : 0);
  } catch {
    if (token === session.accessToken) formError.value = '保存结果未确认，请刷新台账核对';
  } finally { saving.value = false; }
}

async function changeVersion(row: Standard, operation: 'publish' | 'revise') {
  if (saving.value) return;
  const token = session.accessToken;
  saving.value = true;
  try {
    if (operation === 'publish') {
      try { await ElMessageBox.confirm('发布后该版本内容将冻结。确认发布？', '发布质量标准'); }
      catch { return; }
    }
    if (token !== session.accessToken) return;
    const params = { path: { id: row.id } };
    const result = operation === 'publish'
      ? await session.client.POST('/quality/standards/{id}/publish', { params, body: { version: row.version } })
      : await session.client.POST('/quality/standards/{id}/revisions', { params });
    if (token !== session.accessToken) return;
    if (!result.data?.data) {
      ElMessage.error(result.error?.error.message ?? '版本操作失败');
      if (result.response.status === 409) await load();
      return;
    }
    ElMessage.success(operation === 'publish' ? '标准已发布' : '下一版草稿已创建');
    await load(operation === 'publish' ? page.value : 0);
  } catch {
    if (token === session.accessToken) ElMessage.error('操作结果未确认，请刷新台账核对');
  } finally { saving.value = false; }
}

watch(() => session.accessToken, () => {
  closeMatches();
  editor.value = false;
  detail.value = undefined;
  rows.value = [];
  hasNext.value = false;
  void load(0);
});
onMounted(() => void load());
</script>

<template>
  <div class="page">
    <div class="page-heading">
      <h1>质量标准</h1>
      <div>
        <el-button @click="matchOpen = true">匹配预览</el-button>
        <el-button type="primary" :disabled="saving" @click="openEditor()">新建标准</el-button>
      </div>
    </div>
    <el-card class="table-card" shadow="never">
      <template v-if="listError">
        <p role="alert">{{ listError }}</p>
        <el-button @click="load()">重试读取</el-button>
      </template>
      <el-table v-else v-loading="loading" :data="rows" empty-text="暂无质量标准">
        <el-table-column prop="code" label="编码" min-width="130" />
        <el-table-column prop="name" label="标准名称" min-width="160" />
        <el-table-column prop="category" label="适用品类" min-width="130" />
        <el-table-column prop="edition" label="版次" width="75" />
        <el-table-column label="状态" width="100">
          <template #default="{ row }"><el-tag :type="row.publishedAt ? 'success' : 'info'">{{ row.publishedAt ? '已发布' : '草稿' }}</el-tag></template>
        </el-table-column>
        <el-table-column label="操作" min-width="215">
          <template #default="{ row }">
            <el-button link type="primary" @click="detail = row">详情</el-button>
            <el-button v-if="row.publishedAt" link type="primary" :disabled="saving" @click="changeVersion(row, 'revise')">创建下一版</el-button>
            <template v-else>
              <el-button link type="primary" :disabled="saving" @click="openEditor(row)">编辑</el-button>
              <el-button link type="primary" :disabled="saving" @click="changeVersion(row, 'publish')">发布</el-button>
            </template>
          </template>
        </el-table-column>
      </el-table>
      <div class="pagination">
        <el-button :disabled="loading || page === 0" @click="load(page - 1)">上一页</el-button>
        <span>第 {{ page + 1 }} 页</span>
        <el-button :disabled="loading || !hasNext" @click="load(page + 1)">下一页</el-button>
      </div>
    </el-card>
    <el-dialog :model-value="matchOpen" title="品类匹配预览" width="min(760px, calc(100vw - 32px))"
      @update:model-value="closeMatches">
      <el-form label-position="top" @submit.prevent="searchMatches(matchInput)">
        <el-form-item label="品类名称" required>
          <el-input v-model="matchInput" maxlength="120" />
        </el-form-item>
        <el-button type="primary" native-type="submit" :loading="matchLoading">查询匹配</el-button>
      </el-form>
      <p>每个标准编码只取最新已发布版，再按完整品类名称查找。</p>
      <p v-if="matchError" role="alert">{{ matchError }}</p>
      <template v-else-if="matchedCategory">
        <p role="status">匹配品类：{{ matchedCategory }}</p>
        <el-table :data="matches" empty-text="该品类暂无适用的已发布标准，请核对品类名称和发布状态">
          <el-table-column prop="code" label="编码" min-width="130" />
          <el-table-column prop="name" label="标准名称" min-width="140" />
          <el-table-column prop="edition" label="版次" width="75" />
          <el-table-column prop="requirements" label="检验要求" min-width="180" show-overflow-tooltip />
        </el-table>
        <div v-if="matchPage || matchHasNext" class="pagination">
          <el-button :disabled="matchPage === 0" @click="searchMatches(matchedCategory, matchPage - 1)">上一页</el-button>
          <span>第 {{ matchPage + 1 }} 页</span>
          <el-button :disabled="!matchHasNext" @click="searchMatches(matchedCategory, matchPage + 1)">下一页</el-button>
        </div>
      </template>
    </el-dialog>
    <el-dialog v-model="editor" :title="selected ? '编辑标准草稿' : '新建质量标准'" width="min(620px, calc(100vw - 32px))"
      :close-on-click-modal="false" :close-on-press-escape="!saving" :show-close="!saving">
      <p v-if="formError" role="alert">{{ formError }}</p>
      <el-form label-position="top" :disabled="saving" @submit.prevent="save">
        <el-form-item label="标准编码" required><el-input v-model="form.code" :disabled="!!selected" maxlength="64" /></el-form-item>
        <el-form-item label="标准名称" required><el-input v-model="form.name" maxlength="120" /></el-form-item>
        <el-form-item label="适用品类" required><el-input v-model="form.category" maxlength="120" /></el-form-item>
        <el-form-item label="检验要求" required><el-input v-model="form.requirements" type="textarea" :rows="5" maxlength="4000" /></el-form-item>
      </el-form>
      <template #footer>
        <el-button :disabled="saving" @click="editor = false">取消</el-button>
        <el-button type="primary" :loading="saving" @click="save">保存草稿</el-button>
      </template>
    </el-dialog>
    <el-drawer :model-value="!!detail" title="质量标准详情" size="min(560px, 100vw)" @close="detail = undefined">
      <el-descriptions v-if="detail" :column="1" border>
        <el-descriptions-item label="标准编码">{{ detail.code }}</el-descriptions-item>
        <el-descriptions-item label="标准名称">{{ detail.name }}</el-descriptions-item>
        <el-descriptions-item label="适用品类">{{ detail.category }}</el-descriptions-item>
        <el-descriptions-item label="版次">{{ detail.edition }}</el-descriptions-item>
        <el-descriptions-item label="发布时间">{{ detail.publishedAt?.replace('T', ' ') || '未发布' }}</el-descriptions-item>
        <el-descriptions-item label="检验要求"><span style="white-space: pre-wrap">{{ detail.requirements }}</span></el-descriptions-item>
      </el-descriptions>
    </el-drawer>
  </div>
</template>
