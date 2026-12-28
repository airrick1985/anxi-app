<template>
  <div class="avm">
    <div v-if="!messages.length" class="avm__empty">沒有訊息</div>
    <div v-for="m in messages" :key="m.id" class="avm__row" :class="m.role === 'user' ? 'is-user' : 'is-model'">
      <div class="avm__bubble">
        <template v-if="m.type === 'text' || m.type === 'system'">
          <span v-if="m.type === 'system'" class="mac-tag">系統回報</span>
          <div class="avm__text">{{ m.text }}</div>
          <div v-if="m.payload?.attachments?.length" class="avm__files">
            <span v-for="f in m.payload.attachments" :key="f.id" class="mac-tag mac-tag--blue"><v-icon size="12">mdi-paperclip</v-icon>{{ f.name }}</span>
          </div>
        </template>

        <template v-else-if="m.type === 'table'">
          <div class="avm__title">{{ m.payload?.title }}<span class="avm__sub">共 {{ m.payload?.total }} 筆</span></div>
          <div class="avm__scroll">
            <table>
              <thead><tr><th v-for="c in m.payload?.columns || []" :key="c">{{ c }}</th></tr></thead>
              <tbody><tr v-for="(row, i) in (m.payload?.rows || []).slice(0, 50)" :key="i"><td v-for="c in m.payload.columns" :key="c">{{ cell(row[c]) }}</td></tr></tbody>
            </table>
          </div>
          <div v-if="(m.payload?.rows?.length || 0) > 50" class="avm__sub">顯示前 50 筆</div>
        </template>

        <template v-else-if="m.type === 'chart'">
          <div class="avm__title"><v-icon size="16">mdi-chart-bar</v-icon>{{ m.payload?.title }}</div>
          <div class="avm__scroll">
            <table>
              <thead><tr><th>{{ m.payload?.x }}</th><th v-for="s in m.payload?.series || []" :key="s">{{ s }}</th></tr></thead>
              <tbody><tr v-for="(row, i) in m.payload?.rows || []" :key="i"><td>{{ cell(row[m.payload.x]) }}</td><td v-for="s in m.payload.series" :key="s">{{ cell(row[s]) }}</td></tr></tbody>
            </table>
          </div>
        </template>

        <template v-else-if="m.type === 'proposal'">
          <div class="avm__title">
            <v-icon size="16">mdi-clipboard-check-outline</v-icon>{{ m.payload?.label }}
            <span class="mac-tag" :class="proposalTag(m.payload).tone">{{ proposalTag(m.payload).text }}</span>
          </div>
          <div class="avm__sub">{{ [m.payload?.projectName, `${m.payload?.items?.length || 0} 筆`].filter(Boolean).join('・') }}</div>
          <RowChanges v-if="m.payload?.preview?.rows" :rows="m.payload.preview.rows" />
          <ul v-else class="avm__list"><li v-for="(item, i) in (m.payload?.items || []).slice(0, 20)" :key="i">{{ Object.values(item).map(cell).join('・') }}</li></ul>
          <div v-for="(t, i) in m.payload?.result?.failed || []" :key="i" class="avm__fail">{{ t }}</div>
          <div v-if="m.payload?.prepareError" class="avm__fail">{{ m.payload.prepareError }}</div>
        </template>

        <template v-else-if="m.type === 'question'">
          <div v-for="(q, i) in m.payload?.questions || []" :key="i" class="avm__text">{{ q.label }}<span v-if="q.options?.length" class="avm__sub">{{ q.options.join('／') }}</span></div>
          <div v-if="m.payload?.answers && Object.keys(m.payload.answers).length" class="avm__sub">回答：{{ Object.values(m.payload.answers).map(cell).join('、') }}</div>
        </template>

        <template v-else-if="m.type === 'action'">
          <span class="mac-tag mac-tag--blue"><v-icon size="12">mdi-open-in-new</v-icon>{{ m.payload?.label }}</span>
        </template>

        <div v-else class="avm__text">{{ m.text }}</div>
      </div>
      <div class="avm__time">{{ dateTime(m.createdAt) }}</div>
    </div>
  </div>
</template>

<script setup>
// 對話的唯讀呈現（管理後台查閱用）
import RowChanges from './RowChanges.vue';
import { dateTime } from './useAvatarAdmin';

defineProps({ messages: { type: Array, default: () => [] } });

const cell = v => (v === null || v === undefined || v === '' ? '' : Array.isArray(v) ? v.join('、') : typeof v === 'object' ? JSON.stringify(v) : String(v));

function proposalTag(p) {
  if (p?.undone) return { text: '已復原', tone: '' };
  const result = { success: ['成功', 'mac-tag--green'], partial: ['部分成功', 'mac-tag--orange'], failed: ['失敗', 'mac-tag--red'] }[p?.result?.status];
  const status = result || { pending: ['未確認', 'mac-tag--orange'], cancelled: ['已取消', ''], executing: ['執行中', 'mac-tag--blue'] }[p?.status] || ['', ''];
  return { text: status[0], tone: status[1] };
}
</script>

<style scoped>
.avm { display: flex; flex-direction: column; gap: 12px; font-size: 13.5px; }
.avm__empty { color: #8e8e93; text-align: center; padding: 24px; }
.avm__row { display: flex; flex-direction: column; align-items: flex-start; min-width: 0; }
.avm__row.is-user { align-items: flex-end; }
.avm__bubble { max-width: 92%; min-width: 0; padding: 9px 12px; border-radius: 12px; background: #fff; box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.12); overflow-wrap: anywhere; }
.is-user .avm__bubble { background: #e5f1fd; }
.avm__text { white-space: pre-wrap; }
.avm__title { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; font-weight: 600; margin-bottom: 4px; }
.avm__sub { color: #6e6e73; font-size: 12px; font-weight: 400; margin-left: 4px; }
.avm__files { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 6px; }
.avm__files .mac-tag { white-space: normal; }
.avm__scroll { overflow: auto; max-height: 320px; }
.avm__scroll table { border-collapse: collapse; font-size: 12.5px; }
.avm__scroll th, .avm__scroll td { padding: 4px 10px; border-bottom: 1px solid #ececf0; text-align: left; white-space: nowrap; }
.avm__list { padding-left: 18px; margin-top: 4px; }
.avm__fail { color: #b3261b; font-size: 12.5px; }
.avm__time { font-size: 11px; color: #8e8e93; margin-top: 2px; }
</style>
