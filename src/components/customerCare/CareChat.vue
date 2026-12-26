<!-- 一段對話：手機版佔滿畫面，輸入列固定在鍵盤上方 -->
<template>
  <section ref="root" class="cc" :class="{ 'is-mobile': mobile }" :style="viewportStyle">
    <header class="cc-head">
      <button v-if="mobile" type="button" class="cc-back" aria-label="返回" @click="care.closeThread()"><v-icon size="30">mdi-chevron-left</v-icon></button>
      <button type="button" class="cc-who" @click="openCustomer">
        <LineAvatar class="cc-avatar" :src="thread?.pictureUrl" :size="38" />
        <span class="cc-title"><b>{{ thread?.title || '' }}</b><small>{{ subtitle }}</small></span>
      </button>
      <button v-if="needsReply" type="button" class="mac-btn cc-done" :disabled="busy" @click="setHandled(true)"><v-icon size="17">mdi-check</v-icon>已處理</button>
      <v-menu content-class="mac-menu" location="bottom end" :offset="4">
        <template #activator="{ props: menu }"><button type="button" class="mac-icon-btn cc-more" aria-label="更多" v-bind="menu"><v-icon size="22">mdi-dots-horizontal</v-icon></button></template>
        <v-card><v-list density="compact">
          <v-list-item v-for="id in thread?.unitIds || []" :key="id" prepend-icon="mdi-account-details-outline" :title="`${id} 客戶資料`" @click="care.openUnit(id)" />
          <v-list-item v-for="r in callable" :key="`t${r.unitId}`" prepend-icon="mdi-phone-outline" :title="`撥打 ${r.buyerPhone}`" :href="`tel:${r.buyerPhone}`" />
          <v-list-item v-if="!needsReply" prepend-icon="mdi-message-badge-outline" title="改為未回覆" @click="setHandled(false)" />
          <template v-if="thread && !thread.unitIds.length"><v-list-item v-for="s in care.assignees.value" :key="s.userKey" prepend-icon="mdi-account-check-outline" :title="`指派給 ${s.name}`" @click="assign(s.userKey)" /></template>
          <v-list-item v-if="care.me.value.isAdmin" prepend-icon="mdi-delete-outline" title="刪除對話" class="text-red" @click="purge" />
        </v-list></v-card>
      </v-menu>
    </header>

    <div v-if="thread && !thread.unitIds.length && !thread.blocked" class="cc-bind"><span>還沒有綁定戶別</span><button type="button" class="mac-btn" @click="linking = true"><v-icon size="16">mdi-link-variant</v-icon>傳綁定連結</button></div>

    <div ref="scroller" class="cc-body" @scroll.passive="onScroll">
      <div ref="content">
        <div v-if="error && !messages.length" class="cc-state"><div class="mac-callout mac-callout--error"><v-icon size="18">mdi-alert-circle-outline</v-icon>{{ error }}</div><button type="button" class="mac-btn" @click="load">重試</button></div>
        <div v-else-if="!loaded" class="cc-state"><v-progress-circular indeterminate size="26" width="3" color="#0071e3" /></div>
        <template v-else>
          <div v-if="more" class="cc-older"><button type="button" class="mac-btn" :disabled="loadingMore" @click="loadOlder">{{ loadingMore ? '讀取中' : '較早的訊息' }}</button></div>
          <div v-if="!messages.length" class="cc-state cc-none">還沒有訊息</div>
          <template v-for="(m, i) in messages" :key="m.id">
            <div v-if="i === 0 || !sameDay(messages[i - 1].at, m.at)" class="cc-day"><span>{{ dayTitle(m.at) }}</span></div>
            <CareBubble :message="m" :grouped="isGrouped(i)" :last="isLast(i)" :show-name="!mobile" @retry="resend(m)" @discard="discard(m)" @image="openImage(m)" @paid="paying = m" />
          </template>
        </template>
      </div>
      <div class="cc-end"></div>
    </div>
    <button v-if="!atBottom && loaded" type="button" class="cc-down" aria-label="到最新訊息" @click="toBottom(true)"><v-icon size="24">mdi-chevron-down</v-icon><span v-if="unseen" class="cc-unseen"></span></button>

    <div v-if="thread?.blocked" class="cc-blocked">客戶已封鎖官方帳號，無法傳送訊息</div>
    <CareComposer v-else ref="composer" :key="threadId" :thread-id="threadId" :unit-ids="thread?.unitIds || []" :mobile="mobile" @send="onSend" @focus="onFocus" />

    <BindLinkDialog v-if="linking" @close="linking = false" @pick="onBindLink" />
    <CareLightbox v-if="viewing" :images="images" :start="viewing" @close="viewing = ''" @paid="onPaidFromImage" />
    <CareProofDialog v-if="paying" :message="paying" :unit-ids="thread?.unitIds || []" @close="paying = null" @done="onPaid" />
  </section>
</template>

<script setup>
import { computed, nextTick, onActivated, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useToast } from './careToast';
import LineAvatar from '@/components/lineAi/LineAvatar.vue';
import BindLinkDialog from './BindLinkDialog.vue';
import CareBubble from './CareBubble.vue';
import CareComposer from './CareComposer.vue';
import CareLightbox from './CareLightbox.vue';
import CareProofDialog from './CareProofDialog.vue';
import { useCare } from './useCare';
import { careErrorText, dayTitle, newClientId, sameDay, uploadCareFile } from './careApi';

const props = defineProps({ threadId: { type: String, required: true }, thread: { type: Object, default: null } });
const care = useCare();
const toast = useToast();
const mobile = care.mobile;

const messages = ref([]);
const loaded = ref(false);
const more = ref(false);
const loadingMore = ref(false);
const error = ref('');
const busy = ref(false);
const scroller = ref(null);
const content = ref(null);
const atBottom = ref(true);
const unseen = ref(false);
const viewing = ref('');
const paying = ref(null);
const linking = ref(false);
const composer = ref(null);
function onBindLink(text) { linking.value = false; composer.value?.insert(text); }
const needsReply = computed(() => props.thread?.needsReply === true);
const subtitle = computed(() => [props.thread?.unitIds.length ? props.thread?.lineName : '未綁定', props.thread?.owner].filter(Boolean).join('・'));
const callable = computed(() => (props.thread?.rows || []).filter((r, i, all) => r.buyerPhone && all.findIndex(x => x.buyerPhone === r.buyerPhone) === i));

// ───── 讀取 ─────
const pendingKeys = new Set(); // 尚未送完的訊息：更新時不能被伺服器內容蓋掉
const byTime = (a, b) => String(a.at).localeCompare(String(b.at)) || String(a.id).localeCompare(String(b.id));
function merge(incoming) {
  const map = new Map(messages.value.map(m => [m.id, m]));
  incoming.forEach((m) => { if (!pendingKeys.has(m.id)) map.set(m.id, m); });
  messages.value = [...map.values()].sort(byTime);
}
async function load() {
  error.value = '';
  try {
    const r = await care.call('messages', { threadId: props.threadId });
    const known = new Set(messages.value.map(m => m.id));
    const fresh = r.messages.filter(m => !known.has(m.id));
    const first = !loaded.value;
    if (first) more.value = r.more;
    merge(r.messages);
    loaded.value = true;
    if (first || atBottom.value) toBottom(false);
    else if (fresh.some(m => m.dir === 'in')) unseen.value = true;
  } catch (e) { error.value = careErrorText(e); }
}
async function loadOlder() {
  loadingMore.value = true;
  const el = scroller.value;
  const height = el.scrollHeight - el.scrollTop;
  try {
    const first = messages.value.find(m => !pendingKeys.has(m.id));
    const r = await care.call('messages', { threadId: props.threadId, before: first.id });
    merge(r.messages);
    more.value = r.more;
    await nextTick();
    el.scrollTop = el.scrollHeight - height; // 停在原本看到的位置
  } catch (e) { toast.error(careErrorText(e)); } finally { loadingMore.value = false; }
}
watch(care.rev, load);

function toBottom(smooth) {
  unseen.value = false;
  nextTick(() => scroller.value?.scrollTo({ top: scroller.value.scrollHeight, behavior: smooth ? 'smooth' : 'auto' }));
}
function onScroll() {
  const el = scroller.value;
  if (!el) return;
  // 只有往上滑才算離開底部；圖片載入、平滑捲動途中不算
  if (el.scrollHeight - el.scrollTop - el.clientHeight < 80) atBottom.value = true;
  else if (el.scrollTop < lastTop) atBottom.value = false;
  lastTop = el.scrollTop;
  if (atBottom.value) unseen.value = false;
}
let lastTop = 0;
// 圖片載入、送出失敗多一列重送、鍵盤彈出：原本在底部的要維持在底部
let observer = null;
onMounted(() => {
  load();
  if (window.ResizeObserver) {
    observer = new ResizeObserver(() => { if (atBottom.value && scroller.value) scroller.value.scrollTop = scroller.value.scrollHeight; });
    observer.observe(scroller.value);
    observer.observe(content.value);
  }
});
onActivated(() => { if (loaded.value) { load(); toBottom(false); } });

const isGrouped = (i) => {
  const [a, b] = [messages.value[i - 1], messages.value[i]];
  return !!a && a.dir === b.dir && a.byName === b.byName && sameDay(a.at, b.at) && new Date(b.at) - new Date(a.at) < 5 * 60000;
};
const isLast = i => i === messages.value.length - 1 || !isGrouped(i + 1);

// ───── 鍵盤：手機鍵盤彈出時依可視範圍調整高度，輸入列才不會被遮住 ─────
const viewportStyle = ref({});
function syncViewport() {
  const v = window.visualViewport;
  if (!mobile.value || !v) { viewportStyle.value = {}; return; }
  viewportStyle.value = { top: `${v.offsetTop}px`, height: `${v.height}px` };
  if (atBottom.value) toBottom(false);
}
watch(mobile, syncViewport, { immediate: true });
window.visualViewport?.addEventListener('resize', syncViewport);
window.visualViewport?.addEventListener('scroll', syncViewport);
const onFocus = () => setTimeout(() => { if (atBottom.value) toBottom(false); }, 250);
onBeforeUnmount(() => {
  observer?.disconnect();
  window.visualViewport?.removeEventListener('resize', syncViewport);
  window.visualViewport?.removeEventListener('scroll', syncViewport);
  messages.value.forEach(m => m.localUrl && URL.revokeObjectURL(m.localUrl));
});

// ───── 發送：先顯示在畫面上，依序送出；失敗的留在原位可重送 ─────
let queue = Promise.resolve();
const patch = (id, value) => { messages.value = messages.value.map(m => (m.id === id ? { ...m, ...value } : m)); };

function onSend({ text, files }) {
  const base = { dir: 'out', status: 'sending', byName: care.me.value.name, byKey: care.me.value.userKey, body: {}, asset: null };
  const now = Date.now();
  const list = [
    ...files.map((f, i) => ({ ...base, type: f.kind, body: { name: f.file.name }, file: f.file, localUrl: f.kind === 'image' ? URL.createObjectURL(f.file) : null, at: new Date(now + i).toISOString() })),
    ...(text ? [{ ...base, type: 'text', body: { text }, at: new Date(now + files.length).toISOString() }] : []),
  ].map(m => { const clientId = newClientId(); return { ...m, clientId, id: `out_${clientId}_0` }; });
  list.forEach(m => pendingKeys.add(m.id));
  messages.value = [...messages.value, ...list];
  atBottom.value = true;
  toBottom(true);
  list.forEach((m) => { queue = queue.then(() => deliver(m.id)); });
}

async function deliver(id) {
  const m = messages.value.find(x => x.id === id);
  if (!m) return;
  patch(id, { status: 'sending', error: null });
  try {
    let assetId = m.assetId || m.asset?.id;
    if (m.file && !assetId) {
      assetId = (await uploadCareFile(care.projectId, m.file)).id;
      patch(id, { assetId });
    }
    const item = assetId ? { type: 'asset', assetId } : { type: 'text', text: m.body.text };
    const [saved] = (await care.call('send', { threadId: props.threadId, items: [item], clientId: m.clientId || id.replace(/^out_|_0$/g, '') })).messages;
    pendingKeys.delete(id);
    patch(id, saved);
    care.patchThread(props.threadId, { needsReply: false, pendingCount: 0 }); // 與後端相同：有回覆就離開未回覆
  } catch (e) { patch(id, { status: 'failed', error: careErrorText(e) }); }
}
function resend(m) { pendingKeys.add(m.id); queue = queue.then(() => deliver(m.id)); }
function discard(m) { pendingKeys.delete(m.id); messages.value = messages.value.filter(x => x.id !== m.id); }

// ───── 其他操作 ─────
async function setHandled(handled) {
  busy.value = true;
  try { await care.call('markHandled', { threadId: props.threadId, handled }); care.patchThread(props.threadId, { needsReply: !handled }); await care.loadThreads(); } catch (e) { toast.error(careErrorText(e)); } finally { busy.value = false; }
}
async function assign(assigneeKey) {
  try { await care.call('assignThread', { threadId: props.threadId, assigneeKey }); toast.success('已指派'); await care.loadThreads(); } catch (e) { toast.error(careErrorText(e)); }
}
async function purge() {
  if (!window.confirm(`刪除「${props.thread?.title || ''}」的所有對話與檔案？刪除後無法復原。`)) return;
  try { await care.call('purge', { threadId: props.threadId }); toast.success('已刪除'); await care.closeThread(); care.loadThreads(); } catch (e) { toast.error(careErrorText(e)); }
}
function openCustomer() { if (props.thread?.unitIds.length) care.openUnit(props.thread.unitIds[0]); }

const images = computed(() => messages.value.filter(m => m.type === 'image' && (m.asset || m.localUrl)).map(m => ({ id: m.id, url: m.asset?.url || m.localUrl, name: m.asset?.name || m.body?.name || '圖片', message: m })));
const openImage = (m) => { viewing.value = m.id; };
function onPaidFromImage(m) { viewing.value = ''; paying.value = m; }
function onPaid() { paying.value = null; care.loadOverview(); }
</script>

<style scoped>
.cc { position: relative; display: flex; flex-direction: column; background: #eceef2; }
.cc.is-mobile { position: fixed; z-index: 20; right: 0; left: 0; top: 0; height: 100dvh; }
.cc-head { flex-shrink: 0; display: flex; align-items: center; gap: 6px; min-height: 58px; padding: 6px 12px 6px 16px; background: rgba(255, 255, 255, 0.96); border-bottom: 1px solid rgba(0, 0, 0, 0.09); }
/* 手機左上角有全站選單按鈕，返回鍵放在它右邊 */
.is-mobile .cc-head { padding: 6px 6px 6px 54px; }
.cc-back { display: grid; place-items: center; width: 40px; height: 44px; margin-right: -4px; border: 0; background: transparent; color: #0071e3; cursor: pointer; }
.cc-who { flex: 1 1 auto; display: flex; align-items: center; gap: 10px; min-width: 0; padding: 3px 6px 3px 0; border: 0; border-radius: 10px; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.cc-title { min-width: 0; line-height: 1.25; }
.cc-title b { display: block; font-size: 16px; overflow-wrap: anywhere; }
.cc-title small { color: #6e6e73; font-size: 12.5px; overflow-wrap: anywhere; }
.cc-done { flex-shrink: 0; height: 34px; }
.cc-more { width: 40px; height: 40px; }
.cc-bind { flex-shrink: 0; display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 12px 8px 16px; background: #fff1d6; color: #6b4a00; font-weight: 500; }
.cc-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 12px 14px 10px; overscroll-behavior: contain; -webkit-overflow-scrolling: touch; }
.is-mobile .cc-body { padding: 10px 10px 8px; }
.cc-state { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; min-height: 160px; color: #8e8e93; }
.cc-end { height: 8px; }
.cc-older { display: flex; justify-content: center; padding: 4px 0 10px; }
.cc-day { display: flex; justify-content: center; margin: 14px 0 10px; }
.cc-day span { padding: 2px 11px; border-radius: 11px; background: rgba(60, 60, 67, 0.13); color: #48484a; font-size: 12px; font-weight: 500; }
.cc-down { position: absolute; right: 16px; bottom: 84px; z-index: 2; display: grid; place-items: center; width: 40px; height: 40px; border: 0; border-radius: 50%; background: #fff; color: #3a3a3c; box-shadow: 0 3px 12px rgba(0, 0, 0, 0.2); cursor: pointer; }
.cc-unseen { position: absolute; top: 1px; right: 1px; width: 11px; height: 11px; border-radius: 50%; background: #e0352b; box-shadow: 0 0 0 2px #fff; }
.cc-blocked { flex-shrink: 0; padding: 16px; background: #fff; border-top: 1px solid rgba(0, 0, 0, 0.09); color: #b3261b; font-weight: 500; text-align: center; }
/* 窄螢幕把空間留給戶別姓名與「已處理」 */
@media (max-width: 430px) { .cc-avatar { display: none; } }
</style>
