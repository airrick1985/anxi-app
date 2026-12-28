<template>
  <Teleport to="body">
    <!-- 事件不往外傳：v-dialog 在 document 監聽 focusin／keydown，會把焦點搶回去或被 Esc 關掉 -->
    <section
      ref="panelEl" class="aap v-theme--light" :class="{ 'aap--full': full, 'aap--narrow': narrow, 'is-dropping': dropping }"
      :style="full ? null : { width: `${width}px` }" aria-label="AI 助理"
      @focusin.stop @keydown.stop="onKeydown" @paste.stop="onPaste" @keyup.stop
      @dragenter.prevent.stop="onDragOver" @dragover.prevent.stop="onDragOver" @dragleave.stop="onDragLeave" @drop.prevent.stop="onDrop"
    >
      <div
        v-if="!full" class="aap__resize" role="separator" aria-orientation="vertical" aria-label="調整寬度" tabindex="0"
        :aria-valuenow="width" :aria-valuemin="MIN_W" :aria-valuemax="maxWidth()"
        @pointerdown="startResize" @keydown.left.prevent="nudge(24)" @keydown.right.prevent="nudge(-24)"
      />

      <aside v-if="showList" class="aap__side" :class="{ 'aap__side--drawer': drawer }">
        <ThreadList @picked="listOpen = false" />
      </aside>
      <div v-if="drawer && showList" class="aap__shade" @click="listOpen = false" />

      <div class="aap__main">
        <header class="aap__head">
          <button v-if="drawer" type="button" class="aap__icon" aria-label="對話紀錄" title="對話紀錄" :aria-expanded="listOpen" @click="listOpen = !listOpen">
            <v-icon icon="mdi-menu-open" size="19" />
          </button>
          <div class="aap__title">{{ title }}</div>
          <button type="button" class="aap__icon" aria-label="新對話" title="新對話" @click="store.newThread()"><v-icon icon="mdi-square-edit-outline" size="18" /></button>
          <button v-if="!narrow" type="button" class="aap__icon" :aria-label="full ? '停靠右側' : '展開全頁'" :title="full ? '停靠右側' : '展開全頁'" @click="store.toggleFull()">
            <v-icon :icon="full ? 'mdi-dock-right' : 'mdi-arrow-expand'" size="18" />
          </button>
          <button type="button" class="aap__icon" aria-label="關閉" title="關閉" @click="store.close()"><v-icon icon="mdi-close" size="19" /></button>
        </header>

        <MessageList class="aap__messages" />
        <Composer ref="composer" />
      </div>
      <div v-if="dropping" class="aap__drop">放開以加入附件</div>
    </section>
  </Teleport>
</template>

<script setup>
// 停靠（推擠左側畫面）／全頁／手機全螢幕
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useDisplay } from 'vuetify';
import { useAvatarStore } from '../store';
import ThreadList from './ThreadList.vue';
import MessageList from './MessageList.vue';
import Composer from './Composer.vue';
import '../dock.css';

const MIN_W = 340;
const WIDTH_KEY = 'aiAvatar.dockWidth';

const store = useAvatarStore();
const { width: viewport } = useDisplay();
const panelEl = ref(null);
const composer = ref(null);
const listOpen = ref(false);
const dropping = ref(false);

const narrow = computed(() => viewport.value < 960);
const full = computed(() => narrow.value || store.mode === 'full');
const drawer = computed(() => !full.value || narrow.value);
const showList = computed(() => !drawer.value || listOpen.value);
const title = computed(() => store.threads.find(t => t.id === store.threadId)?.title || 'AI 助理');

// ---- 寬度 ----
const maxWidth = () => Math.max(MIN_W, Math.floor(window.innerWidth / 2));
const clamp = w => Math.min(Math.max(Math.round(w) || 420, MIN_W), maxWidth());
let preferred = 420;
try { preferred = Number(localStorage.getItem(WIDTH_KEY)) || 420; } catch { /* 忽略 */ }
const width = ref(clamp(preferred));
const resizing = ref(false);
function remember() {
  preferred = width.value;
  try { localStorage.setItem(WIDTH_KEY, String(width.value)); } catch { /* 忽略 */ }
}
function nudge(delta) { width.value = clamp(width.value + delta); remember(); }
function startResize(e) {
  e.preventDefault();
  const el = e.currentTarget;
  el.setPointerCapture?.(e.pointerId);
  resizing.value = true;
  const move = ev => { width.value = clamp(window.innerWidth - ev.clientX); };
  const up = () => {
    el.removeEventListener('pointermove', move);
    el.removeEventListener('pointerup', up);
    el.removeEventListener('pointercancel', up);
    resizing.value = false;
    remember();
    notifyResize();
  };
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
}

// ---- 版面推擠 ----
let timer = null;
/** 表格與圖表依 resize 重算寬度 */
function notifyResize() {
  clearTimeout(timer);
  timer = setTimeout(() => window.dispatchEvent(new Event('resize')), 80);
}
const unmarkOverlays = () => document.querySelectorAll('[data-ai-under]').forEach(el => delete el.dataset.aiUnder);

function apply() {
  const html = document.documentElement;
  html.classList.toggle('ai-docked', !full.value);
  html.classList.toggle('ai-full', full.value);
  if (full.value) html.style.removeProperty('--ai-dock-w');
  else html.style.setProperty('--ai-dock-w', `${width.value}px`);
}
watch(full, value => {
  unmarkOverlays();
  if (value) document.querySelectorAll('.v-overlay-container > .v-overlay--active').forEach(el => { el.dataset.aiUnder = ''; });
  listOpen.value = false;
  apply();
  notifyResize();
}, { immediate: true });
watch(width, () => { apply(); if (!resizing.value) notifyResize(); });

const onWindowResize = () => { const next = clamp(preferred); if (next !== width.value && !resizing.value) width.value = next; };
onMounted(() => {
  window.addEventListener('resize', onWindowResize);
  nextTick(() => { if (!narrow.value) composer.value?.focus(); });
});
onBeforeUnmount(() => {
  window.removeEventListener('resize', onWindowResize);
  const html = document.documentElement;
  html.classList.remove('ai-docked', 'ai-full');
  html.style.removeProperty('--ai-dock-w');
  unmarkOverlays();
  notifyResize();
});

// ---- 鍵盤與附件 ----
function onKeydown(e) {
  if (e.key === 'Escape' && listOpen.value) listOpen.value = false;
}
function onPaste(e) {
  const files = [...(e.clipboardData?.files || [])];
  if (files.length) { e.preventDefault(); composer.value?.addFiles(files); }
}
const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
function onDragOver(e) { if (hasFiles(e)) dropping.value = true; }
function onDragLeave(e) { if (!panelEl.value?.contains(e.relatedTarget)) dropping.value = false; }
function onDrop(e) {
  dropping.value = false;
  const files = [...(e.dataTransfer?.files || [])];
  if (files.length) composer.value?.addFiles(files);
}
</script>

<style scoped>
.aap {
  position: fixed; top: 0; right: 0; bottom: 0; z-index: 1600; display: flex;
  background: #f5f5f7; border-left: 1px solid rgba(0, 0, 0, 0.12); color: #1d1d1f; text-align: left;
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Helvetica Neue", "PingFang TC", "Noto Sans TC", sans-serif;
}
.aap--full { left: 0; width: auto; border-left: 0; }
/* 手機：跟著可視高度，鍵盤與網址列不遮住輸入框 */
.aap--narrow { bottom: auto; height: 100vh; height: 100dvh; padding-bottom: env(safe-area-inset-bottom); }
.aap__resize { position: absolute; top: 0; bottom: 0; left: -4px; width: 9px; z-index: 3; cursor: col-resize; touch-action: none; }
.aap__resize:hover, .aap__resize:focus-visible { background: rgba(0, 113, 227, 0.3); outline: none; }
.aap__side { flex: 0 0 264px; min-height: 0; background: #ececef; border-right: 1px solid rgba(0, 0, 0, 0.08); }
.aap__side--drawer { position: absolute; top: 0; bottom: 0; left: 0; z-index: 5; width: min(280px, 86%); box-shadow: 8px 0 24px rgba(0, 0, 0, 0.16); }
.aap__shade { position: absolute; inset: 0; z-index: 4; background: rgba(0, 0, 0, 0.18); }
.aap__main { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
.aap__head { display: flex; align-items: center; gap: 2px; min-height: 48px; padding: 0 8px; background: #f6f6f8; border-bottom: 1px solid rgba(0, 0, 0, 0.08); }
.aap__title { flex: 1; min-width: 0; padding: 0 8px; font-size: 14px; font-weight: 600; line-height: 1.35; overflow-wrap: anywhere; }
.aap__icon { display: inline-flex; flex: 0 0 auto; align-items: center; justify-content: center; width: 34px; height: 34px; border: 0; border-radius: 8px; background: transparent; color: #6e6e73; cursor: pointer; }
.aap__icon:hover { background: rgba(0, 0, 0, 0.06); color: #1d1d1f; }
.aap__icon:focus-visible { outline: 2px solid rgba(0, 113, 227, 0.5); }
.aap__messages { flex: 1; min-height: 0; }
.aap__drop { position: absolute; inset: 8px; z-index: 6; display: flex; align-items: center; justify-content: center; border: 2px dashed #0071e3; border-radius: 12px; background: rgba(235, 244, 255, 0.92); color: #0071e3; font-size: 14px; font-weight: 600; pointer-events: none; }
@media print { .aap { display: none; } }
</style>
