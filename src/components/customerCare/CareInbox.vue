<!-- 訊息：對話清單＋對話內容；手機一次顯示一個，桌機並排 -->
<template>
  <div class="ci" :class="{ 'is-mobile': mobile }">
    <section v-show="!mobile || !care.threadId.value" class="ci-list">
      <div class="ci-head">
        <v-text-field v-model="search" class="mac-vfield mac-vfield--search" variant="solo" flat density="compact" hide-details clearable prepend-inner-icon="mdi-magnify" placeholder="戶別、姓名、電話" />
        <div class="ci-filters">
          <button v-for="f in filters" :key="f.id" type="button" class="ci-filter" :class="{ 'is-active': filter === f.id }" @click="filter = f.id">{{ f.label }}<span v-if="f.count">{{ f.count }}</span></button>
        </div>
      </div>
      <div v-if="!care.boot.value.lineReady" class="mac-list-empty">本案尚未設定官方 LINE</div>
      <div v-else-if="!care.threads.value" class="mac-list-loading"><v-progress-circular indeterminate size="26" width="3" color="#0071e3" /></div>
      <div v-else class="ci-scroll">
        <button v-for="t in shown" :key="t.id" type="button" class="ci-row" :class="{ 'is-active': t.id === care.threadId.value, 'is-pending': t.needsReply }" @click="care.openThread(t.id)">
          <LineAvatar :src="t.pictureUrl" :size="mobile ? 50 : 44" />
          <span class="ci-main">
            <span class="ci-line"><b>{{ t.title }}</b><time>{{ shortTime(t.lastAt) }}</time></span>
            <span class="ci-line"><span class="ci-preview"><v-icon v-if="t.lastDir === 'out'" size="13">mdi-reply</v-icon>{{ t.preview }}</span><span v-if="t.needsReply" class="care-count">{{ t.pendingCount }}</span></span>
            <span v-if="!t.unitIds.length || t.blocked || t.owner" class="ci-tags">
              <span v-if="!t.unitIds.length" class="mac-tag mac-tag--orange">未綁定</span><span v-if="t.blocked" class="mac-tag mac-tag--red">已封鎖</span><span v-if="t.owner" class="ci-owner">{{ t.owner }}</span>
            </span>
          </span>
        </button>
        <div v-if="!shown.length" class="mac-list-empty">{{ filter === 'pending' && !search ? '都回覆了' : '沒有對話' }}</div>
        <!-- 已綁定但還沒有對話的客戶：搜尋時列出，可直接發訊息 -->
        <template v-if="starters.length">
          <div class="ci-group">開始新對話</div>
          <button v-for="r in starters" :key="r.unitId" type="button" class="ci-row" :disabled="starting" @click="startThread(r)">
            <LineAvatar :size="mobile ? 50 : 44" />
            <span class="ci-main"><b>{{ r.unitId }} {{ r.buyerName }}</b><span class="ci-tags"><span class="mac-tag" :class="LINE_TAG[r.line]">{{ LINE_LABEL[r.line] }}</span></span></span>
          </button>
        </template>
      </div>
    </section>
    <CareChat v-if="care.threadId.value" :key="care.threadId.value" :thread-id="care.threadId.value" :thread="current" class="ci-chat" />
    <section v-else-if="!mobile" class="ci-empty"><v-icon size="44" color="#c7c7cc">mdi-message-text-outline</v-icon>選擇一段對話</section>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue';
import LineAvatar from '@/components/lineAi/LineAvatar.vue';
import CareChat from './CareChat.vue';
import { useCare } from './useCare';
import { LINE_LABEL, LINE_TAG, shortTime } from './careApi';

const care = useCare();
const mobile = care.mobile;
const search = ref('');
const filter = ref('all');
const starting = ref(false);

/** 對話加上戶別、買方、負責客服 */
const list = computed(() => (care.threads.value?.threads || []).map((t) => {
  const rows = t.unitIds.map(id => care.customerMap.value.get(id)).filter(Boolean);
  const names = [...new Set(rows.map(r => r.buyerName).filter(Boolean))];
  return {
    ...t, rows, name: names.join('、') || t.lineName, title: t.unitIds.length ? `${t.unitIds.join('、')} ${names.join('、')}`.trim() : t.lineName || 'LINE 使用者',
    owner: [...new Set(rows.length ? rows.map(r => r.assigneeName).filter(Boolean) : [t.assigneeName].filter(Boolean))].join('、'),
    owners: rows.length ? rows.map(r => r.assigneeKey) : [t.assigneeKey],
  };
}));
const current = computed(() => list.value.find(t => t.id === care.threadId.value) || null);
const mine = t => t.owners.includes(care.me.value.userKey);
const filters = computed(() => [
  { id: 'all', label: '全部' }, { id: 'pending', label: '未回覆', count: list.value.filter(t => t.needsReply).length }, { id: 'mine', label: '我負責', count: list.value.filter(t => t.needsReply && mine(t)).length },
  { id: 'unbound', label: '未綁定', count: list.value.filter(t => t.needsReply && !t.unitIds.length).length },
]);
const keyword = computed(() => String(search.value || '').trim().toLowerCase());
const hit = (...values) => !keyword.value || values.some(v => String(v || '').toLowerCase().includes(keyword.value));
// 未回覆在最前面，等最久的排第一；其他依最後訊息時間
const shown = computed(() => list.value
  .filter(t => (filter.value === 'pending' ? t.needsReply : filter.value === 'mine' ? mine(t) : filter.value === 'unbound' ? !t.unitIds.length : true) && hit(t.title, t.lineName, ...t.rows.map(r => r.buyerPhone)))
  .sort((a, b) => Number(b.needsReply) - Number(a.needsReply) || (a.needsReply ? String(a.waitingSince).localeCompare(String(b.waitingSince)) : String(b.lastAt).localeCompare(String(a.lastAt)))));
const known = computed(() => new Set(list.value.flatMap(t => t.unitIds)));
const starters = computed(() => (keyword.value ? care.customers.value.filter(r => !known.value.has(r.unitId) && hit(r.unitId, r.buyerName, r.buyerPhone)).slice(0, 20) : []));

function startThread(row) {
  if (row.threadId) care.openThread(row.threadId);
  else care.openUnit(row.unitId); // 還沒綁定：到客戶頁提供 QR Code
}
</script>

<style scoped>
.ci { display: grid; grid-template-columns: 340px minmax(0, 1fr); background: #fff; }
.ci.is-mobile { grid-template-columns: minmax(0, 1fr); }
.ci-list { display: flex; flex-direction: column; min-height: 0; border-right: 1px solid rgba(0, 0, 0, 0.09); }
.is-mobile .ci-list { border-right: 0; }
.ci-head { flex-shrink: 0; padding: 12px 12px 8px; }
.ci-filters { display: flex; gap: 6px; margin-top: 10px; overflow-x: auto; scrollbar-width: none; }
.ci-filters::-webkit-scrollbar { display: none; }
.ci-filter { display: inline-flex; align-items: center; gap: 5px; flex-shrink: 0; height: 32px; padding: 0 12px; border: 0; border-radius: 16px; background: #eeeef1; color: #3a3a3c; font: inherit; font-size: 13.5px; font-weight: 500; cursor: pointer; }
.ci-filter.is-active { background: #1d1d1f; color: #fff; }
.ci-filter span { min-width: 18px; padding: 0 5px; border-radius: 9px; background: #e0352b; color: #fff; font-size: 11.5px; font-weight: 700; line-height: 18px; text-align: center; }
.ci-scroll { flex: 1 1 auto; min-height: 0; overflow-y: auto; -webkit-overflow-scrolling: touch; overscroll-behavior: contain; }
.ci-row { position: relative; display: flex; align-items: center; gap: 12px; width: 100%; padding: 10px 14px; border: 0; background: transparent; color: #1d1d1f; font: inherit; text-align: left; cursor: pointer; -webkit-tap-highlight-color: transparent; }
.ci-row::after { content: ''; position: absolute; right: 0; bottom: 0; left: 70px; height: 1px; background: #f0f0f3; }
.ci-row:hover { background: #f7f7f9; }
.ci-row:active { background: #eeeef1; }
.ci-row.is-active { background: rgba(0, 113, 227, 0.09); }
.ci-main { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.ci-line { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
.ci-line b, .ci-main > b { min-width: 0; font-size: 15px; font-weight: 600; line-height: 1.35; overflow-wrap: anywhere; }
.ci-line time { flex-shrink: 0; padding-top: 2px; color: #8e8e93; font-size: 12px; }
.ci-preview { display: -webkit-box; min-width: 0; overflow: hidden; color: #6e6e73; font-size: 13.5px; line-height: 1.4; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow-wrap: anywhere; }
.ci-preview .v-icon { margin-right: 2px; vertical-align: -1px; }
.is-pending .ci-preview { color: #1d1d1f; font-weight: 500; }
.care-count { flex-shrink: 0; min-width: 20px; padding: 0 6px; border-radius: 10px; background: #e0352b; color: #fff; font-size: 12px; font-weight: 700; line-height: 20px; text-align: center; }
.ci-tags { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; }
.ci-owner { color: #8e8e93; font-size: 12px; }
.ci-group { padding: 14px 14px 4px; color: #6e6e73; font-size: 12px; font-weight: 600; }
.ci-chat { min-width: 0; min-height: 0; }
.ci-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; background: #f5f5f7; color: #8e8e93; }
</style>
