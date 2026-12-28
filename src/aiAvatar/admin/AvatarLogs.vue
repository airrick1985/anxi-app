<template>
  <div>
    <FilterBar :filters="filters" :projects="meta?.projects" :loading="loading" @search="load()">
      <select v-model="filters.status" class="mac-form-input mac-form-select avl__status" aria-label="結果">
        <option value="">全部結果</option>
        <option v-for="(s, key) in STATUS" :key="key" :value="key">{{ s.text }}</option>
        <option value="undone">已復原</option>
      </select>
      <template #actions>
        <button type="button" class="mac-btn" :disabled="exporting" @click="exportExcel"><v-icon size="16">mdi-microsoft-excel</v-icon>匯出</button>
      </template>
    </FilterBar>

    <div class="mac-list">
      <button v-for="l in items" :key="l.id" type="button" class="mac-list-row avl__row" @click="open(l)">
        <span class="mac-list-main">
          <span class="avl__title">
            {{ l.label }}
            <span class="mac-tag" :class="tagOf(l).tone">{{ tagOf(l).text }}</span>
            <span v-if="l.undoStatus === 'undone'" class="mac-tag">已復原</span>
            <span v-if="l.risk === 'high'" class="mac-tag mac-tag--orange">高風險</span>
          </span>
          <span class="avl__meta">{{ [dateTime(l.createdAt), l.userName, l.projectName, `${l.rowCount} 筆`].filter(Boolean).join('・') }}</span>
        </span>
        <v-icon size="18" class="avl__go">mdi-chevron-right</v-icon>
      </button>
    </div>
    <div v-if="loading" class="text-center pa-4"><v-progress-circular indeterminate size="24" /></div>
    <div v-else-if="!items.length" class="avl__empty">{{ cursor ? '這一段沒有符合的紀錄' : '沒有紀錄' }}</div>
    <div v-if="cursor && !loading" class="text-center pa-3"><button type="button" class="mac-btn" @click="load(true)">載入更多</button></div>

    <v-dialog v-model="visible" max-width="720" scrollable content-class="mac-dialog-fit">
      <v-card class="mac-sheet">
        <div class="mac-sheet-head">
          <span>{{ current?.label }}</span>
          <button type="button" class="mac-sheet-close" aria-label="關閉" @click="visible = false"><v-icon size="18">mdi-close</v-icon></button>
        </div>
        <v-card-text class="pa-0">
          <div v-if="current" class="mac-sheet-section avl__facts">
            <div><span>操作人</span>{{ current.userName }}</div>
            <div><span>時間</span>{{ dateTime(current.createdAt) }}</div>
            <div v-if="current.projectName"><span>建案</span>{{ current.projectName }}</div>
            <div><span>結果</span>{{ tagOf(current).text }}</div>
            <div v-if="current.undoStatus"><span>復原</span>{{ current.undoStatus === 'undone' ? `已復原 ${dateTime(current.undoneAt)}` : current.undoStatus === 'failed' ? `復原失敗 ${current.undoMessage}` : '復原中' }}</div>
            <div v-if="current.sourceMessage"><span>原訊息</span>{{ current.sourceMessage }}</div>
          </div>
          <div v-if="current?.failed?.length" class="mac-sheet-section">
            <div class="mac-sheet-label">失敗</div>
            <div v-for="(t, i) in current.failed" :key="i" class="avl__fail">{{ t }}</div>
          </div>
          <div class="mac-sheet-section">
            <div class="mac-sheet-label">改前／改後</div>
            <div v-if="!current?.rows" class="text-center pa-4"><v-progress-circular indeterminate size="22" /></div>
            <RowChanges v-else :rows="current.rows" />
          </div>
        </v-card-text>
      </v-card>
    </v-dialog>
  </div>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import FilterBar from './FilterBar.vue';
import RowChanges from './RowChanges.vue';
import { dateTime, useAvatarAdmin, useCursorList } from './useAvatarAdmin';

const STATUS = {
  success: { text: '成功', tone: 'mac-tag--green' },
  partial: { text: '部分成功', tone: 'mac-tag--orange' },
  failed: { text: '失敗', tone: 'mac-tag--red' },
  executing: { text: '執行中', tone: 'mac-tag--blue' },
};
const tagOf = l => STATUS[l.status] || { text: l.status, tone: '' };

const { meta, run, loadMeta, toast } = useAvatarAdmin();
const { filters, items, cursor, loading, load } = useCursorList('listLogs', 'logs', { person: '', projectId: '', from: '', to: '', keyword: '', status: '' });

const visible = ref(false);
const current = ref(null);
const exporting = ref(false);

async function open(l) {
  current.value = l;
  visible.value = true;
  const r = await run('getLog', { logId: l.id });
  if (current.value?.id !== l.id) return;
  if (r) current.value = r.log;
  else visible.value = false;
}

const value = v => (v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : v);

/** 一個欄位一列，方便在 Excel 篩選 */
async function exportExcel() {
  exporting.value = true;
  try {
    const r = await run('exportLogs', { ...filters });
    if (!r) return;
    if (!r.logs.length) { toast.info('沒有可匯出的紀錄'); return; }
    const rows = r.logs.flatMap(l => {
      const base = {
        時間: dateTime(l.createdAt), 操作人: l.userName, 建案: l.projectName, 操作: l.label,
        結果: tagOf(l).text, 已復原: l.undoStatus === 'undone' ? '是' : '', 原訊息: l.sourceMessage,
      };
      const changes = (l.rows || []).flatMap(row => (row.fields?.length ? row.fields : [{}]).map(f => ({ ...base, 項目: row.title, 欄位: f.label || '', 改前: value(f.before), 改後: value(f.after) })));
      return changes.length ? changes : [base];
    });
    const XLSX = await import('xlsx');
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(rows), '操作紀錄');
    XLSX.writeFile(book, `AI分身操作紀錄_${new Date().toLocaleDateString('sv-SE')}.xlsx`);
    if (r.truncated) toast.warning('紀錄太多，只匯出較新的部分，請縮小日期範圍');
  } finally {
    exporting.value = false;
  }
}

onMounted(() => { loadMeta(); load(); });
</script>

<style scoped>
.avl__status { flex: 0 1 120px; height: 34px; }
.avl__row { align-items: center; text-align: left; cursor: pointer; }
.avl__title { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; font-weight: 600; font-size: 14px; }
.avl__meta { display: block; font-size: 12px; color: #6e6e73; }
.avl__go { color: #c7c7cc; margin-left: auto; }
.avl__empty { text-align: center; color: #8e8e93; padding: 24px; }
.avl__facts { font-size: 13px; overflow-wrap: anywhere; }
.avl__facts > div { display: flex; gap: 10px; padding: 2px 0; }
.avl__facts span { flex: 0 0 52px; color: #6e6e73; }
.avl__fail { color: #b3261b; font-size: 12.5px; overflow-wrap: anywhere; }
@media (max-width: 600px) { .avl__status { flex-basis: 45%; font-size: 16px; } }
</style>
