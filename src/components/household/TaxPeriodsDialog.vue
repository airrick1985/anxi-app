<template>
  <v-dialog :model-value="modelValue" max-width="560" scrollable content-class="mac-dialog-fit" @update:model-value="close">
    <v-card class="mac-sheet tpd">
      <div class="mac-sheet-head">
        <v-icon size="18">mdi-calendar-range</v-icon>
        <span>課稅期間</span>
        <button type="button" class="mac-sheet-close" title="關閉" @click="close"><v-icon size="18">mdi-close</v-icon></button>
      </div>

      <div class="mac-form tpd-body">
        <template v-for="t in TAX_TYPES" :key="t.key">
          <div class="mac-form-label">{{ t.label }}</div>
          <div class="mac-form-group">
            <div v-for="p in listOf(t.key)" :key="p.id" class="tpd-period">
              <div class="tpd-line">
                <input
                  v-model.trim="p.label"
                  class="mac-form-input tpd-name"
                  :placeholder="autoPeriodLabel(p.start, p.end) || '名稱'"
                  aria-label="名稱"
                >
                <span v-if="counts[p.id]" class="tpd-count">{{ counts[p.id] }} 戶已填稅額</span>
                <span class="tpd-spacer"></span>
                <button
                  v-if="pendingDelete === p.id"
                  type="button"
                  class="mac-btn mac-btn--sm mac-btn--danger-fill"
                  @click="remove(p)"
                >確定刪除</button>
                <button v-else type="button" class="mac-icon-btn mac-icon-btn--danger" title="刪除" @click="askRemove(p)">
                  <v-icon size="18">mdi-trash-can-outline</v-icon>
                </button>
              </div>
              <div class="tpd-dates">
                <label class="tpd-date">
                  <span>起日</span>
                  <MacDateInput v-model="p.start" class="tpd-input" aria-label="起日" />
                </label>
                <label class="tpd-date">
                  <span>迄日</span>
                  <MacDateInput v-model="p.end" class="tpd-input" aria-label="迄日" />
                </label>
                <label class="tpd-date">
                  <span>建商繳納日</span>
                  <MacDateInput v-model="p.paidDate" class="tpd-input" aria-label="建商繳納日" />
                </label>
              </div>
              <div v-if="daysOf(p)" class="tpd-days">{{ daysOf(p) }} 天</div>
            </div>
            <button type="button" class="mac-link-btn tpd-add" @click="add(t.key)">
              <v-icon size="16">mdi-plus</v-icon>新增{{ t.label }}期間
            </button>
          </div>
        </template>

        <div v-if="error" class="mac-callout mac-callout--error tpd-error">
          <v-icon size="16">mdi-alert-circle-outline</v-icon><span>{{ error }}</span>
        </div>
      </div>

      <div class="mac-sheet-foot">
        <span class="mac-spacer"></span>
        <button type="button" class="mac-btn" @click="close">取消</button>
        <button type="button" class="mac-btn mac-btn--primary" @click="trySave">儲存</button>
      </div>
    </v-card>
  </v-dialog>
</template>

<script setup>
import { reactive, ref } from 'vue';
import MacDateInput from '@/components/MacDateInput.vue';
import { formatDateIso } from '@/utils/dateInput';
import {
  TAX_TYPES, autoPeriodLabel, dayNumber, dayToDate, newPeriodId,
} from '@/utils/handoverSettlement';

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  periods: { type: Array, default: () => [] }, // normalizePeriods() 結果
  counts: { type: Object, default: () => ({}) }, // periodId → 已填稅額戶數
});
const emit = defineEmits(['update:modelValue', 'save']);

const list = reactive(props.periods.map(p => ({
  id: p.id, type: p.type, label: p.label, start: p.start, end: p.end, paidDate: p.paidDate,
})));
const error = ref('');
const pendingDelete = ref('');

const listOf = (type) => list.filter(p => p.type === type);
const daysOf = (p) => {
  const s = dayNumber(p.start);
  const e = dayNumber(p.end);
  return s !== null && e !== null && e >= s ? e - s + 1 : 0;
};

// 新期間：接在同稅別最後一期之後；地價稅預設整年、房屋稅預設一年
const add = (type) => {
  const last = listOf(type).map(p => dayNumber(p.end)).filter(n => n !== null).sort((a, b) => a - b).pop();
  let start = '';
  let end = '';
  if (last !== undefined) {
    const s = dayToDate(last + 1);
    start = formatDateIso(s);
    end = formatDateIso(new Date(s.getFullYear() + 1, s.getMonth(), s.getDate() - 1));
  } else if (type === 'land') {
    const y = new Date().getFullYear();
    start = `${y}-01-01`;
    end = `${y}-12-31`;
  }
  list.push({ id: newPeriodId(list), type, label: '', start, end, paidDate: '' });
};

const askRemove = (p) => {
  if (props.counts[p.id]) {
    pendingDelete.value = p.id;
    return;
  }
  remove(p);
};
const remove = (p) => {
  const i = list.indexOf(p);
  if (i >= 0) list.splice(i, 1);
  pendingDelete.value = '';
};

const close = () => emit('update:modelValue', false);

const save = () => {
  error.value = '';
  const out = [];
  for (const t of TAX_TYPES) {
    const items = listOf(t.key).map((p) => {
      const s = dayNumber(p.start);
      const e = dayNumber(p.end);
      const name = p.label || autoPeriodLabel(p.start, p.end) || '未命名';
      if (s === null || e === null) throw new Error(`${t.label}「${name}」請填起日與迄日`);
      if (e < s) throw new Error(`${t.label}「${name}」迄日早於起日`);
      return { p, s, e, name };
    });
    items.sort((a, b) => a.s - b.s);
    for (let i = 1; i < items.length; i += 1) {
      if (items[i].s <= items[i - 1].e) throw new Error(`${t.label}「${items[i - 1].name}」與「${items[i].name}」期間重疊`);
    }
    const names = items.map(x => x.name);
    const dup = names.find((n, i) => names.indexOf(n) !== i);
    if (dup) throw new Error(`${t.label}有兩個期間都叫「${dup}」`);
    for (const { p } of items) {
      out.push({
        id: p.id,
        type: p.type,
        label: p.label,
        start: formatDateIso(p.start),
        end: formatDateIso(p.end),
        paidDate: formatDateIso(p.paidDate),
      });
    }
  }
  emit('save', out);
  close();
};

const trySave = () => {
  try {
    save();
  } catch (e) {
    error.value = e.message;
  }
};
</script>

<style scoped>
.tpd-body {
  max-height: min(72vh, 680px);
  overflow-y: auto;
  padding: 0 16px 16px;
}
.tpd-period {
  padding: 10px 12px;
  border-bottom: 0.5px solid rgba(0, 0, 0, 0.08);
}
.tpd-line { display: flex; align-items: center; gap: 8px; }
.tpd-name { flex: 0 1 200px; min-width: 0; }
.tpd-count { color: #6e6e73; font-size: 12px; white-space: nowrap; }
.tpd-spacer { flex: 1 1 auto; }
.tpd-dates {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  margin-top: 8px;
}
.tpd-date { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.tpd-date > span { color: #6e6e73; font-size: 11.5px; }
.tpd-date .tpd-input { max-width: none; }
.tpd-days { margin-top: 4px; color: #8e8e93; font-size: 11.5px; text-align: right; }
.tpd-add { display: inline-flex; align-items: center; gap: 2px; margin: 8px 12px; }
.tpd-error { margin-top: 12px; }
@media (max-width: 600px) {
  .tpd-dates { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
</style>
