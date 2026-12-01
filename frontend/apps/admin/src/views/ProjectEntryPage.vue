<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { paths } from '@ism/api-client';
import { useSessionStore } from '../stores/session';
import ContractProjectPage from './ContractProjectPage.vue';
import SiteProjectPage from './SiteProjectPage.vue';
import OrganizationProjectOverview from '../components/OrganizationProjectOverview.vue';
type Access=paths['/projects/access-mode']['get']['responses'][200]['content']['application/json']['data'];
const session=useSessionStore(),access=ref<Access>(),error=ref(''),loading=ref(false),overview=ref(false);
const route = useRoute();
const historyOrganization = computed(() => {
  const id = route.query.organizationId;
  return route.query.view === 'organization' && typeof id === 'string' && /^[1-9][0-9]{0,18}$/.test(id)
    ? id : undefined;
});
watch(historyOrganization, id => {
  if (id && access.value?.canViewOrganizationProjects) overview.value = true;
});
let epoch=0,mounted=true;
async function load(){const generation=++epoch;access.value=undefined;error.value='';overview.value=false;loading.value=true;
 try{const r=await session.client.GET('/projects/access-mode');if(!mounted||generation!==epoch)return;if(r.error||!r.data?.data){error.value=r.error?.error.message??'项目入口未返回完整策略，请重试';return;}access.value=r.data.data;overview.value=access.value.siteContextRequired&&access.value.canViewOrganizationProjects&&(!access.value.canEnterSiteWorkspace||!!historyOrganization.value);}
 catch{if(mounted&&generation===epoch)error.value='项目入口读取失败，请重试';}finally{if(mounted&&generation===epoch)loading.value=false;}}
watch(()=>session.accessToken,()=>{void load();});onMounted(load);onBeforeUnmount(()=>{mounted=false;epoch++;});
</script>
<template>
 <section class="project-entry">
  <p v-if="loading" role="status">正在读取项目访问方式…</p><el-alert v-if="error" :title="error" type="error" :closable="false"/><el-button v-if="error" @click="load">重新读取项目入口</el-button>
  <template v-if="access">
   <ContractProjectPage v-if="!access.siteContextRequired&&access.legacyWritesAllowed"/>
   <template v-else-if="access.siteContextRequired">
    <nav class="entry-views" aria-label="项目视角"><el-button v-if="access.canEnterSiteWorkspace" :type="!overview?'primary':'default'" :aria-pressed="!overview" @click="overview=false">场站项目</el-button><el-button v-if="access.canViewOrganizationProjects" :type="overview?'primary':'default'" :aria-pressed="overview" @click="overview=true">组织项目总览（只读）</el-button></nav>
    <p v-if="overview && historyOrganization && access.canViewOrganizationProjects">
     <router-link to="/system/sites">返回场站管理</router-link>
    </p>
    <OrganizationProjectOverview v-if="overview&&access.canViewOrganizationProjects" :key="historyOrganization ?? 'overview'" :initial-organization-id="historyOrganization" :can-view-details="access.canViewOrganizationProjectDetails"/><SiteProjectPage v-else-if="access.canEnterSiteWorkspace" :can-view-organization-projects="access.canViewOrganizationProjects" @open-organization-overview="overview=true"/><el-alert v-else title="未获得场站或组织项目视角，请联系管理员授权" type="warning" :closable="false"/>
   </template><el-alert v-else title="项目入口状态不一致，请联系管理员核对" type="error" :closable="false"/>
  </template>
 </section>
</template>
<style scoped>.project-entry{min-width:0;}.entry-views{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:20px;}.entry-views .el-button{margin-left:0;}</style>
