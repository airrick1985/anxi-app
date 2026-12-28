<template>
  <div ref="scroller" class="ml" role="log" aria-live="polite" @scroll.passive="onScroll">
    <div v-if="store.loadingThread" class="ml__loading">載入中</div>
    <div v-else-if="!store.messages.length && !store.busy" class="ml__empty">
      <AiOrbIcon :size="60" />
      <div class="ml__hello">{{ userName }}，您好</div>
      <div v-if="store.quickPrompts.length" class="ml__quick">
        <button v-for="q in store.quickPrompts" :key="q.label" type="button" class="mac-btn mac-btn--lg" :disabled="store.quotaExhausted" @click="store.send(q.text)">{{ q.label }}</button>
      </div>
    </div>
    <div v-else ref="content" class="ml__items">
      <div v-for="m in store.messages" :key="m.id" class="ml__msg" :class="[`ml__msg--${m.role}`, `ml__msg--${m.type}`]">
        <template v-if="m.type === 'text'">
          <template v-if="m.role === 'user'">
            <div v-if="m.payload?.attachments?.length" class="ml__files">
              <span v-for="f in m.payload.attachments" :key="f.id" class="ml__file"><v-icon :icon="fileIcon(f.kind)" size="14" />{{ f.name }}</span>
            </div>
            <div v-if="m.text" class="ml__bubble ml__bubble--user">{{ m.text }}</div>
          </template>
          <div v-else class="ml__bubble" :class="{ 'ml__bubble--error': m.payload?.error }" v-html="renderReply(m.text)" />
        </template>
        <TableMessage v-else-if="m.type === 'table'" :payload="m.payload" />
        <ChartMessage v-else-if="m.type === 'chart'" :payload="m.payload" />
        <QuestionMessage v-else-if="m.type === 'question'" :message="m" />
        <ProposalCard v-else-if="m.type === 'proposal'" :message="m" />
        <button v-else-if="m.type === 'action'" type="button" class="mac-btn mac-btn--lg ml__action" @click="go(m.payload)">
          <v-icon icon="mdi-open-in-app" size="16" />{{ m.payload.label }}<small v-if="m.payload.projectName">{{ m.payload.projectName }}</small>
        </button>
      </div>
      <div v-if="store.busy" class="ml__busy" role="status"><span class="ml__dots"><i /><i /><i /></span>{{ store.progress || '思考中' }}</div>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useDisplay } from 'vuetify';
import { useUserStore } from '@/store/user';
import AiOrbIcon from '@/components/salesAi/AiOrbIcon.vue';
import { useAvatarStore } from '../store';
import { renderReply } from '../render';
import TableMessage from './TableMessage.vue';
import ChartMessage from './ChartMessage.vue';
import QuestionMessage from './QuestionMessage.vue';
import ProposalCard from './ProposalCard.vue';

const store = useAvatarStore();
const userStore = useUserStore();
const { width } = useDisplay();
const userName = computed(() => userStore.user?.name || '');
const scroller = ref(null);
const content = ref(null);

const fileIcon = kind => ({ image: 'mdi-image-outline', pdf: 'mdi-file-pdf-box', sheet: 'mdi-file-table-outline' }[kind] || 'mdi-paperclip');

function go(action) {
  store.go(action);
  if (width.value < 960) store.close(); // 手機面板蓋住整個畫面
}

// 停在底部才跟著捲；往上翻看時不打斷
let stick = true;
let observer = null;
function onScroll() { const el = scroller.value; stick = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }
function toBottom() { const el = scroller.value; if (el) el.scrollTop = el.scrollHeight; }
watch(() => store.messages.length, (n, o) => {
  if (n > o && store.messages[n - 1]?.role === 'user') stick = true;
  nextTick(() => { if (stick) toBottom(); });
});
watch(() => store.threadId, () => { stick = true; });
watch(content, el => {
  observer?.disconnect();
  if (!el) return;
  observer = new ResizeObserver(() => { if (stick) toBottom(); });
  observer.observe(el);
});
onMounted(() => nextTick(toBottom));
onBeforeUnmount(() => observer?.disconnect());
</script>

<style scoped>
.ml { overflow-y: auto; overscroll-behavior: contain; }
.ml__loading { padding: 24px; text-align: center; font-size: 13px; color: #6e6e73; }
.ml__empty { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 16px; min-height: 100%; padding: 24px 16px; }
.ml__hello { font-size: 17px; font-weight: 700; }
.ml__quick { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
.ml__items { display: flex; flex-direction: column; gap: 12px; max-width: 820px; margin: 0 auto; padding: 16px 12px; }
.ml__msg { display: flex; flex-direction: column; align-items: flex-start; min-width: 0; }
.ml__msg--user { align-items: flex-end; }
.ml__msg--table, .ml__msg--chart, .ml__msg--question, .ml__msg--proposal { align-items: stretch; }
.ml__bubble { max-width: 100%; padding: 8px 12px; border-radius: 14px; border-top-left-radius: 4px; background: #fff; box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.08), 0 1px 2px rgba(0, 0, 0, 0.05); font-size: 13.5px; line-height: 1.65; overflow-wrap: anywhere; }
.ml__bubble--user { max-width: 88%; border-radius: 14px; border-bottom-right-radius: 4px; background: #0a6fdc; color: #fff; white-space: pre-wrap; }
.ml__bubble--error { background: #fdecea; color: #a41b11; }
.ml__bubble :deep(p) { margin: 0 0 6px; }
.ml__bubble :deep(p:last-child) { margin-bottom: 0; }
.ml__bubble :deep(ul), .ml__bubble :deep(ol) { margin: 4px 0; padding-left: 20px; }
.ml__bubble :deep(h1), .ml__bubble :deep(h2), .ml__bubble :deep(h3) { margin: 8px 0 4px; font-size: 14px; }
.ml__bubble :deep(table) { display: block; max-width: 100%; margin: 6px 0; overflow-x: auto; border-collapse: collapse; font-size: 12.5px; }
.ml__bubble :deep(th), .ml__bubble :deep(td) { padding: 3px 8px; border: 1px solid #e3e3e8; white-space: nowrap; }
.ml__bubble :deep(pre) { max-width: 100%; overflow-x: auto; }
.ml__bubble :deep(code) { padding: 1px 4px; border-radius: 4px; background: #f0f0f3; font-size: 12.5px; }
.ml__files { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 4px; max-width: 88%; margin-bottom: 4px; }
.ml__file { display: inline-flex; align-items: center; gap: 4px; padding: 3px 8px; border-radius: 6px; background: #fff; box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.12); font-size: 12px; overflow-wrap: anywhere; }
.ml__action { height: auto; min-height: 36px; padding-block: 8px; white-space: normal; line-height: 1.4; text-align: left; }
.ml__action small { font-size: 12px; color: #6e6e73; }
.ml__busy { display: flex; align-items: center; gap: 8px; font-size: 12.5px; color: #6e6e73; }
.ml__dots { display: inline-flex; gap: 3px; }
.ml__dots i { width: 5px; height: 5px; border-radius: 50%; background: #0071e3; animation: ml-dot 1.2s infinite ease-in-out; }
.ml__dots i:nth-child(2) { animation-delay: 0.2s; }
.ml__dots i:nth-child(3) { animation-delay: 0.4s; }
@keyframes ml-dot { 0%, 80%, 100% { opacity: 0.25; } 40% { opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .ml__dots i { animation: none; } }
</style>
