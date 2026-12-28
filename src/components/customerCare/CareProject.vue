<!-- 一個建案的主畫面：桌機分頁在上方，手機在底部；客戶頁與批次通知疊在上面 -->
<template>
  <div class="care" :class="{ 'care--mobile': mobile, 'care--chat': chatFull }">
    <header v-show="!chatFull" class="care-top">
      <v-menu v-if="projects && projects.length > 1" content-class="mac-menu" location="bottom start" :offset="4">
        <template #activator="{ props: menu }">
          <button type="button" class="care-project" v-bind="menu"><span>{{ title }}</span><v-icon size="18">mdi-chevron-down</v-icon></button>
        </template>
        <v-card>
          <v-list density="compact">
            <v-list-item v-for="p in projects" :key="p.id" :active="p.id === projectId" :title="p.name" @click="emit('switch', p.id)" />
          </v-list>
        </v-card>
      </v-menu>
      <div v-else class="care-project"><span>{{ title }}</span></div>

      <nav v-if="!mobile" class="care-tabs" role="tablist">
        <button v-for="t in TABS" :key="t.id" type="button" role="tab" class="care-tab" :class="{ 'is-active': tab === t.id }" :aria-selected="tab === t.id" @click="go(t.id)">
          <v-icon size="17">{{ t.icon }}</v-icon>{{ t.label }}<span v-if="badges[t.id]" class="care-badge">{{ badges[t.id] }}</span>
        </button>
      </nav>

      <div class="care-actions">
        <button v-if="care.boot.value" type="button" class="mac-icon-btn care-icon" :title="care.me.value.muted ? '開啟 LINE 通知' : '關閉 LINE 通知'" :aria-pressed="!care.me.value.muted" @click="toggleMute">
          <v-icon size="20">{{ care.me.value.muted ? 'mdi-bell-off-outline' : 'mdi-bell-outline' }}</v-icon>
        </button>
        <button type="button" class="mac-icon-btn care-icon" title="設定" @click="settingsOpen = true"><v-icon size="20">mdi-cog-outline</v-icon></button>
      </div>
    </header>

    <main class="care-main">
      <div v-if="care.error.value" class="care-state">
        <div class="mac-callout mac-callout--error"><v-icon size="18">mdi-alert-circle-outline</v-icon>{{ care.error.value }}</div>
        <button type="button" class="mac-btn" @click="care.start()">重試</button>
      </div>
      <div v-else-if="!care.boot.value" class="care-state"><v-progress-circular indeterminate size="28" width="3" color="#0071e3" /></div>
      <template v-else>
        <!-- 切換分頁時保留捲動位置、篩選與輸入中的內容 -->
        <KeepAlive>
          <component :is="panes[tab]" :key="tab" />
        </KeepAlive>
      </template>
    </main>

    <nav v-if="mobile && !chatFull" class="care-bottom" role="tablist">
      <button v-for="t in TABS" :key="t.id" type="button" role="tab" class="care-bottom-btn" :class="{ 'is-active': tab === t.id }" :aria-selected="tab === t.id" @click="go(t.id)">
        <span class="care-bottom-icon"><v-icon size="24">{{ tab === t.id ? t.active : t.icon }}</v-icon><span v-if="badges[t.id]" class="care-badge">{{ badges[t.id] }}</span></span>
        {{ t.label }}
      </button>
    </nav>

    <CareUnit v-if="unitId" :key="unitId" :unit-id="unitId" :initial-section="unitSection" @close="closeUnit" />
    <NoticeComposer v-if="noticeDraft" :draft="noticeDraft" @close="noticeDraft = null" />
    <CareSettings v-if="settingsOpen" @close="settingsOpen = false" />
  </div>
</template>

<script setup>
import { useAiContext } from '@/aiAvatar/context';
import { computed, defineAsyncComponent, markRaw, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useDisplay } from 'vuetify';
import { useToast } from './careToast';
import CareOverview from './CareOverview.vue';
import CareInbox from './CareInbox.vue';
import { provideCare } from './useCare';
import { careErrorText } from './careApi';
import './care.css';

const CareUnit = defineAsyncComponent(() => import('./CareUnit.vue'));
const NoticeComposer = defineAsyncComponent(() => import('./NoticeComposer.vue'));
const CareSettings = defineAsyncComponent(() => import('./CareSettings.vue'));

const props = defineProps({ projectId: { type: String, required: true }, projects: { type: Array, default: null } });
const emit = defineEmits(['switch']);
const route = useRoute();
const router = useRouter();
const toast = useToast();
const { width } = useDisplay();
const mobile = computed(() => width.value < 900);

const TABS = [
  { id: 'overview', label: '總覽', icon: 'mdi-view-grid-outline', active: 'mdi-view-grid' },
  { id: 'inbox', label: '訊息', icon: 'mdi-message-text-outline', active: 'mdi-message-text' },
  { id: 'payments', label: '繳款', icon: 'mdi-cash-multiple', active: 'mdi-cash-multiple' },
  { id: 'notices', label: '通知', icon: 'mdi-bullhorn-outline', active: 'mdi-bullhorn' },
  { id: 'tasks', label: '待辦', icon: 'mdi-checkbox-marked-circle-outline', active: 'mdi-checkbox-marked-circle' },
  { id: 'logs', label: '紀錄', icon: 'mdi-history', active: 'mdi-history' },
];
const panes = {
  overview: markRaw(CareOverview), inbox: markRaw(CareInbox),
  payments: markRaw(defineAsyncComponent(() => import('./CarePayments.vue'))),
  notices: markRaw(defineAsyncComponent(() => import('./CareNotices.vue'))), tasks: markRaw(defineAsyncComponent(() => import('./CareTasks.vue'))), logs: markRaw(defineAsyncComponent(() => import('./CareLogs.vue'))),
};

// 目前畫面都放在網址：重新整理、上一頁、LINE 通知連結都能回到同一個位置
const query = key => String(route.query[key] || '');
const tab = computed(() => (query('thread') ? 'inbox' : TABS.some(t => t.id === query('tab')) ? query('tab') : 'overview'));
const threadId = computed(() => query('thread'));
const unitId = computed(() => query('unit'));
const unitSection = ref('');
const chatFull = computed(() => mobile.value && tab.value === 'inbox' && !!threadId.value);
const setQuery = (patch, { replace = false } = {}) => {
  const next = Object.fromEntries(Object.entries({ ...route.query, ...patch }).filter(([, v]) => v));
  return router[replace ? 'replace' : 'push']({ query: next });
};
const go = id => setQuery({ tab: id === 'overview' ? '' : id, thread: '', unit: '' });

const noticeDraft = ref(null);
const settingsOpen = ref(false);
const nav = {
  mobile, tab, threadId, go,
  openUnit: (id, section = '') => { unitSection.value = section; setQuery({ unit: id }); },
  closeUnit: () => setQuery({ unit: '' }, { replace: true }),
  openThread: id => setQuery({ tab: 'inbox', thread: id, unit: '' }, { replace: !!threadId.value && !mobile.value }),
  closeThread: () => setQuery({ tab: 'inbox', thread: '' }, { replace: true }),
  /** @param {{ unitIds?: string[], targets?: object[], type?: string, kind?: string }} draft */
  openNotice: (draft = {}) => { noticeDraft.value = draft; },
};
const closeUnit = nav.closeUnit;
const care = provideCare(props.projectId, nav);
const title = computed(() => care.boot.value?.projectName || props.projects?.find(p => p.id === props.projectId)?.name || '簽約客戶管理');
const badges = computed(() => ({
  inbox: care.pendingThreads.value,
  payments: care.customers.value.reduce((n, r) => n + (r.proofs || 0), 0),
  tasks: care.customers.value.filter(r => r.state === 'handed').length + care.customers.value.reduce((n, r) => n + r.openCases, 0),
}));

async function toggleMute() {
  const muted = !care.me.value.muted;
  try {
    await care.call('mute', { muted });
    care.boot.value = { ...care.boot.value, me: { ...care.me.value, muted } };
    toast.success(muted ? '已關閉 LINE 通知' : '已開啟 LINE 通知');
  } catch (e) { toast.error(careErrorText(e)); }
}
useAiContext(() => ({
  projectId: props.projectId,
  page: '簽約客戶管理',
  details: { 分頁: TABS.find(t => t.id === tab.value)?.label, ...(unitId.value ? { 目前戶別: unitId.value } : {}), ...(threadId.value ? { 目前對話ID: threadId.value } : {}) },
}), { refresh: () => { care.refresh(); } });
onMounted(care.start);
</script>

<style scoped>
.care {
  position: fixed; inset: 0; display: flex; flex-direction: column; overflow: hidden; background: #f5f5f7; color: #1d1d1f; font-size: 14px;
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Helvetica Neue", "PingFang TC", "Noto Sans TC", sans-serif;
}
/* 左側留給全站選單按鈕 */
.care-top { flex-shrink: 0; display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: center; gap: 8px 12px; min-height: 58px; padding: 8px 14px 8px 60px; background: rgba(255, 255, 255, 0.92); border-bottom: 1px solid rgba(0, 0, 0, 0.09); }
.care-project { display: inline-flex; align-items: center; justify-self: start; gap: 2px; max-width: 100%; min-height: 36px; padding: 0 6px; border: 0; border-radius: 8px; background: transparent; font: inherit; font-size: 17px; font-weight: 700; line-height: 1.25; text-align: left; }
.care-project span { min-width: 0; overflow-wrap: anywhere; }
button.care-project { cursor: pointer; }
button.care-project:hover { background: rgba(0, 0, 0, 0.05); }
.care-tabs { display: flex; padding: 3px; border-radius: 10px; background: rgba(0, 0, 0, 0.055); }
.care-tab { display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 14px; border: 0; border-radius: 8px; background: transparent; color: #3a3a3c; font: inherit; font-weight: 500; white-space: nowrap; cursor: pointer; transition: background-color .15s, box-shadow .15s; }
.care-tab:hover:not(.is-active) { background: rgba(0, 0, 0, 0.04); }
.care-tab.is-active { background: #fff; color: #0066cc; font-weight: 600; box-shadow: 0 1px 2px rgba(0, 0, 0, 0.14), 0 0 0 0.5px rgba(0, 0, 0, 0.05); }
.care-badge { min-width: 18px; padding: 0 5px; border-radius: 9px; background: #e0352b; color: #fff; font-size: 11.5px; font-weight: 700; line-height: 18px; text-align: center; font-variant-numeric: tabular-nums; }
.care-actions { justify-self: end; display: flex; gap: 4px; }
.care-icon { width: 36px; height: 36px; border-radius: 9px; }
.care-main { position: relative; flex: 1 1 auto; min-height: 0; }
.care-main > * { height: 100%; }
.care-state { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px; padding: 24px; }
.care--mobile .care-top { grid-template-columns: minmax(0, 1fr) auto; min-height: 56px; padding-right: 8px; }
.care--mobile .care-icon { width: 40px; height: 40px; }
.care-bottom { flex-shrink: 0; display: grid; grid-template-columns: repeat(6, 1fr); padding-bottom: env(safe-area-inset-bottom, 0px); background: rgba(255, 255, 255, 0.96); border-top: 1px solid rgba(0, 0, 0, 0.1); }
.care-bottom-btn { display: flex; flex-direction: column; align-items: center; gap: 1px; padding: 6px 0 5px; border: 0; background: transparent; color: #6e6e73; font: inherit; font-size: 11px; font-weight: 500; cursor: pointer; -webkit-tap-highlight-color: transparent; }
.care-bottom-btn.is-active { color: #0071e3; font-weight: 600; }
.care-bottom-icon { position: relative; display: block; line-height: 1; }
.care-bottom-icon .care-badge { position: absolute; top: -4px; left: calc(100% - 9px); box-shadow: 0 0 0 1.5px #fff; }
</style>
