<!-- 逾期待發：勾選逾期的款項，一次發送繳款通知 -->
<template>
  <div>
    <div v-if="!rows" class="mac-list-loading"><v-progress-circular indeterminate size="26" width="3" color="#0071e3" /></div>
    <div v-else-if="!rows.length" class="mac-list-empty">沒有逾期款項</div>
    <template v-else>
      <div class="cd-card">
        <label class="cd-row cd-all"><input type="checkbox" class="mac-check" :checked="allOn" :indeterminate.prop="!allOn && picked.size > 0" @change="toggleAll" /><b>全選</b><span class="cd-sub">{{ rows.length }} 筆</span></label>
        <div v-for="r in rows" :key="keyOf(r)" class="cd-row">
          <input type="checkbox" class="mac-check" :aria-label="`選擇 ${r.unitId}`" :checked="picked.has(keyOf(r))" @change="toggle(keyOf(r))" />
          <button type="button" class="cd-main" @click="care.openUnit(r.unitId, 'pay')">
            <b>{{ r.unitId }} {{ r.buyerName }}</b><span class="cd-sub">{{ r.period }}・{{ slashDate(r.expectedDate) }}<template v-if="r.assigneeName">・{{ r.assigneeName }}</template></span>
            <span class="cd-tags"><span class="mac-tag mac-tag--red">逾期 {{ r.daysLate }} 天</span><span class="mac-tag" :class="LINE_TAG[r.line]">{{ LINE_LABEL[r.line] }}</span><span v-if="r.remindedAt" class="mac-tag">{{ shortTime(r.remindedAt) }} 已通知</span><span v-if="r.remindPaused" class="mac-tag">暫停提醒</span></span>
          </button>
          <strong>{{ r.amount ? money(r.amount) : '—' }}</strong>
        </div>
      </div>
      <div class="cd-sticky"><span>已選 {{ picked.size }} 筆</span><button type="button" class="mac-btn mac-btn--primary" :disabled="!picked.size" @click="send">發送繳款通知</button></div>
    </template>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { useCare } from './useCare';
import { LINE_LABEL, LINE_TAG, money, shortTime, slashDate } from './careApi';

const props = defineProps({ rows: { type: Array, default: null } });
const care = useCare();
const picked = ref(new Set());
const keyOf = r => `${r.unitId}|${r.recordId}`;
watch(() => props.rows, (rows) => { const keys = new Set((rows || []).map(keyOf)); picked.value = new Set([...picked.value].filter(k => keys.has(k))); });

const allOn = computed(() => props.rows.length > 0 && props.rows.every(r => picked.value.has(keyOf(r))));
function toggle(k) { const next = new Set(picked.value); if (!next.delete(k)) next.add(k); picked.value = next; }
function toggleAll() { picked.value = allOn.value ? new Set() : new Set(props.rows.map(keyOf)); }
function send() {
  care.openNotice({
    type: 'payment', kind: 'overdue', title: '逾期繳款通知', body: '{姓名} 您好，提醒您以下款項已過繳款日，若已完成匯款請忽略此訊息。',
    targets: props.rows.filter(r => picked.value.has(keyOf(r))).map(r => ({ unitId: r.unitId, recordId: r.recordId })), onSent: () => { picked.value = new Set(); },
  });
}
</script>

<style scoped>
.cd-card { overflow: hidden; border-radius: 14px; background: #fff; box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.08); }
.cd-row { display: flex; align-items: center; gap: 13px; padding: 13px 16px; }
.cd-row + .cd-row { border-top: 1px solid #f0f0f3; }
.cd-all { cursor: pointer; }
.cd-main { flex: 1 1 auto; display: flex; flex-direction: column; gap: 3px; min-width: 0; padding: 0; border: 0; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.cd-main > b { font-size: 15.5px; font-weight: 600; overflow-wrap: anywhere; }
.cd-sub { color: #6e6e73; font-size: 13px; }
.cd-tags { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 2px; }
.cd-row strong { font-size: 16px; font-variant-numeric: tabular-nums; }
.cd-sticky { position: sticky; bottom: 0; display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: 12px; padding: 10px 10px 10px 18px; border-radius: 14px; background: rgba(255, 255, 255, 0.97); box-shadow: 0 4px 18px rgba(0, 0, 0, 0.14); font-weight: 600; }
.cd-sticky .mac-btn { height: 38px; }
</style>
