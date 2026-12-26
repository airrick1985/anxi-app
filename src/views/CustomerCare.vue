<!-- 簽約客戶管理：選建案 → 總覽／訊息／通知／待辦／紀錄 -->
<template>
  <CareProject v-if="projectId" :key="projectId" :project-id="projectId" :projects="projects" @switch="switchProject" />
  <div v-else class="mac-page cc-pick">
    <header class="cc-pick-head"><h1>簽約客戶管理</h1></header>
    <div v-if="error" class="cc-pick-body">
      <div class="mac-callout mac-callout--error"><v-icon size="18">mdi-alert-circle-outline</v-icon>{{ error }}</div>
      <button type="button" class="mac-btn cc-pick-retry" @click="load">重試</button>
    </div>
    <div v-else-if="!projects" class="mac-list-loading"><v-progress-circular indeterminate size="28" width="3" color="#0071e3" /></div>
    <div v-else-if="!projects.length" class="mac-list-empty">沒有可以使用的建案</div>
    <div v-else class="cc-pick-body">
      <button v-for="p in projects" :key="p.id" type="button" class="cc-pick-item" @click="switchProject(p.id)">
        <span>{{ p.name }}</span>
        <span v-if="p.lineReady" class="mac-tag mac-tag--green">官方 LINE</span>
        <v-icon size="20" color="#c7c7cc">mdi-chevron-right</v-icon>
      </button>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import CareProject from '@/components/customerCare/CareProject.vue';
import { careCall, careErrorText } from '@/components/customerCare/careApi';

const route = useRoute();
const router = useRouter();
const projectId = computed(() => String(route.params.projectId || ''));
const projects = ref(null);
const error = ref('');

const switchProject = (id, replace = false) => router[replace === true ? 'replace' : 'push']({ name: 'CustomerCare', params: { projectId: id } });

async function load() {
  error.value = '';
  try {
    projects.value = (await careCall('projects')).projects;
    if (!projectId.value && projects.value.length === 1) switchProject(projects.value[0].id, true);
  } catch (e) { error.value = careErrorText(e); }
}
onMounted(load);
</script>

<style scoped>
.cc-pick { min-height: 100vh; min-height: 100dvh; background: #f5f5f7; }
.cc-pick-head { padding: 14px 16px 14px 60px; }
.cc-pick-head h1 { margin: 0; font-size: 22px; line-height: 32px; letter-spacing: -0.01em; }
.cc-pick-body { max-width: 640px; margin: 0 auto; padding: 8px 16px 32px; }
.cc-pick-retry { margin-top: 12px; }
.cc-pick-item { display: flex; align-items: center; gap: 10px; width: 100%; min-height: 56px; padding: 10px 14px; border: 0; background: #fff; font: inherit; font-size: 16px; font-weight: 600; text-align: left; cursor: pointer; }
.cc-pick-item > span:first-child { flex: 1 1 auto; min-width: 0; overflow-wrap: anywhere; }
.cc-pick-item + .cc-pick-item { border-top: 1px solid #ececf0; }
.cc-pick-item:first-child { border-radius: 12px 12px 0 0; }
.cc-pick-item:last-child { border-radius: 0 0 12px 12px; }
.cc-pick-item:only-child { border-radius: 12px; }
.cc-pick-item:hover { background: #fafafc; }
.cc-pick-item:active { background: #f0f0f3; }
</style>
