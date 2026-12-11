<template>
  <div class="bqt">
    <div v-if="!start || !end" class="bqt-empty">請先設定可預約的起訖日期</div>
    <template v-else>
      <section v-for="(group, gi) in groups" :key="group.id" class="bqt-group">
        <header class="bqt-head">
          <button type="button" class="bqt-dates" :class="{ 'is-open': openDates === group.id, 'is-empty': !group.dates.length }"
            :aria-expanded="openDates === group.id" @click="openDates = openDates === group.id ? null : group.id">
            <v-icon size="18">mdi-calendar-month-outline</v-icon>
            <span class="bqt-dates-text">{{ group.dates.length ? describeDates(group.dates) : '選擇日期' }}</span>
            <span v-if="group.dates.length" class="bqt-dates-count">{{ group.dates.length }} 天</span>
            <v-icon size="18">{{ openDates === group.id ? 'mdi-chevron-up' : 'mdi-chevron-down' }}</v-icon>
          </button>
          <span class="bqt-head-space"></span>
          <button type="button" class="mac-icon-btn mac-icon-btn--danger" title="刪除這一組" aria-label="刪除這一組"
            @click="removeGroup(gi)">
            <v-icon size="18">mdi-delete-outline</v-icon>
          </button>
        </header>

        <div v-if="openDates === group.id" class="bqt-cal">
          <div class="bqt-cal-tools">
            <button type="button" class="mac-btn mac-btn--sm" @click="pickDates(group, 'weekdays')">平日</button>
            <button type="button" class="mac-btn mac-btn--sm" @click="pickDates(group, 'all')">全部</button>
            <button type="button" class="mac-btn mac-btn--sm" @click="pickDates(group, 'none')">清除</button>
            <span v-if="groups.length > 1" class="bqt-cal-legend"><i class="bqt-dot"></i>已在別組</span>
          </div>
          <div class="bqt-cal-grid">
            <span v-for="name in WEEK_HEAD" :key="name" class="bqt-cal-week">{{ name }}</span>
            <template v-for="cell in calendarCells" :key="cell.key">
              <span v-if="!cell.date" class="bqt-cal-blank"></span>
              <button v-else type="button" class="bqt-day"
                :class="{ 'is-on': group.dates.includes(cell.date), 'is-other': ownerOf(cell.date) && ownerOf(cell.date) !== group, 'is-past': cell.date <= today }"
                :aria-pressed="group.dates.includes(cell.date)" @click="toggleDate(group, cell.date)">
                {{ shortDate(cell.date) }}
              </button>
            </template>
          </div>
        </div>

        <div class="bqt-scroll">
          <div class="bqt-table" :style="{ '--bqt-cols': columns.length }">
            <div class="bqt-row bqt-row--head">
              <span class="bqt-c bqt-c--time">時段</span>
              <span class="bqt-c bqt-c--cap">時段名額</span>
              <span v-for="col in columns" :key="col.key" class="bqt-c" :class="{ 'bqt-c--sub': col.kind === 'sub' }">
                <span v-if="col.kind === 'sub'" class="bqt-parent">{{ col.method }}</span>{{ col.label }}
              </span>
              <span class="bqt-c bqt-c--del"></span>
            </div>
            <div v-for="(row, ri) in group.rows" :key="row.time" class="bqt-row">
              <span class="bqt-c bqt-c--time">{{ row.time }}</span>
              <span class="bqt-c bqt-c--cap">
                <span class="bqt-label">時段名額</span>
                <span v-if="autoOf(row) !== null" class="bqt-auto" title="各方式限額合計">{{ autoOf(row) }}</span>
                <input v-else class="mac-form-input bqt-num" type="number" min="1" step="1" inputmode="numeric"
                  :value="row.capacity || ''" :aria-label="`${row.time} 時段名額`"
                  @input="setCapacity(row, $event.target.value)" />
              </span>
              <span v-for="col in columns" :key="col.key" class="bqt-c" :class="{ 'bqt-c--sub': col.kind === 'sub' }">
                <span class="bqt-label"><span v-if="col.kind === 'sub'" class="bqt-parent">{{ col.method }}</span>{{ col.label }}</span>
                <span class="bqt-seg" :class="{ 'is-disabled': isLocked(row, col) }" role="group" :aria-label="`${row.time} ${col.label}`">
                  <button type="button" class="bqt-seg-btn" :class="{ 'is-on is-unlimited': isOpenState(row, col) }"
                    :disabled="isLocked(row, col)" @click="setMode(row, col, 'unlimited')">{{ col.hasSubs ? '開放' : '不限' }}</button>
                  <span v-if="!col.hasSubs" class="bqt-seg-btn bqt-seg-limit" :class="{ 'is-on is-limit': row.cells[col.key].mode === 'limit' }"
                    role="button" :tabindex="isLocked(row, col) || row.cells[col.key].mode === 'limit' ? -1 : 0"
                    @click="setMode(row, col, 'limit', $event)" @keydown.enter.prevent="setMode(row, col, 'limit', $event)">
                    限額
                    <input v-if="row.cells[col.key].mode === 'limit'" class="bqt-seg-num" type="number" min="1" step="1" inputmode="numeric"
                      :value="row.cells[col.key].limit || ''" :aria-label="`${row.time} ${col.label} 限額`"
                      @click.stop @input="setLimit(row, col, $event.target.value)" />
                  </span>
                  <button type="button" class="bqt-seg-btn" :class="{ 'is-on is-closed': row.cells[col.key].mode === 'closed' }"
                    :disabled="isLocked(row, col)" @click="setMode(row, col, 'closed')">不開放</button>
                </span>
              </span>
              <span class="bqt-c bqt-c--del">
                <button type="button" class="mac-icon-btn mac-icon-btn--danger" :title="`刪除 ${row.time}`" :aria-label="`刪除 ${row.time}`"
                  @click="removeRow(group, ri)">
                  <v-icon size="18">mdi-close</v-icon>
                </button>
              </span>
            </div>
            <div v-if="!group.rows.length" class="bqt-norows">還沒有時段</div>
          </div>
        </div>

        <form class="bqt-add" @submit.prevent="addRows(group)">
          <input v-model="newTime[group.id]" class="mac-form-input bqt-add-input" placeholder="時段，例 09:00"
            @input="addError[group.id] = ''"
            :list="`bqt-times-${uid}`" aria-label="新增時段" />
          <button type="submit" class="mac-btn" :disabled="!String(newTime[group.id] || '').trim()">
            <v-icon size="16">mdi-plus</v-icon>新增時段
          </button>
          <span v-if="addError[group.id]" class="bqt-error">{{ addError[group.id] }}</span>
        </form>
      </section>

      <datalist :id="`bqt-times-${uid}`">
        <option v-for="t in TIME_PRESETS" :key="t" :value="t"></option>
      </datalist>

      <div class="bqt-foot">
        <button type="button" class="mac-btn" @click="addGroup">
          <v-icon size="16">mdi-plus</v-icon>另一組日期
        </button>
        <span v-if="freeDates.length" class="bqt-free">未設定 {{ freeDates.length }} 天</span>
      </div>
    </template>
  </div>
</template>

<script setup>
// 預約批次的時段表：設定相同的日期歸成一組，一組一張「時段 × 方式」表。
// v-model＝{ 日期: { slots, ruleId? } }；可預約區間外的日期不顯示、原樣保留。
import { computed, reactive, ref, useId, watch } from 'vue';
import {
  MODE, autoCapacity, datesBetween, describeDates, groupsFromRules, newRow, rulesFromGroups, shortDate,
  tableColumns, validateGroups, weekdayOf,
} from '@/utils/batchQuotaTable';

const props = defineProps({
  modelValue: { type: Object, default: () => ({}) },
  methods: { type: Array, default: () => [] }, // [{ method, subOptions }]
  start: { type: String, default: '' },
  end: { type: String, default: '' },
  resetKey: { type: [String, Number], default: 0 }, // 換批次（重新載入資料）時改變
});
const emit = defineEmits(['update:modelValue']);

const WEEK_HEAD = ['一', '二', '三', '四', '五', '六', '日'];
const TIME_PRESETS = Array.from({ length: 19 }, (_, i) => `${String(9 + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);
const uid = useId();
const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' });

const columns = computed(() => tableColumns(props.methods));
const rangeDates = computed(() => datesBetween(props.start, props.end));
const inRange = date => !!props.start && !!props.end && date >= props.start && date <= props.end;

const groups = ref([]);
const openDates = ref(null);
const newTime = reactive({});
const addError = reactive({});
let seq = 0;

function load() {
  const loaded = groupsFromRules(props.modelValue, columns.value, inRange);
  if (loaded.length) {
    groups.value = loaded;
    openDates.value = null;
    return;
  }
  // 還沒有任何時段：先帶一組平日，日期展開給使用者確認
  const group = { id: `n${++seq}`, dates: rangeDates.value.filter(d => ![0, 6].includes(weekdayOf(d))), rows: [] };
  groups.value = [group];
  openDates.value = group.id;
}
watch(() => [props.resetKey, props.start, props.end, columns.value.map(c => c.key).join('|')], load, { immediate: true });

function commit() {
  emit('update:modelValue', rulesFromGroups(groups.value, columns.value, props.modelValue, inRange));
}

// 以星期排版的月曆格（週一開頭），只列可預約區間
const calendarCells = computed(() => {
  const dates = rangeDates.value;
  if (!dates.length) return [];
  const lead = (weekdayOf(dates[0]) + 6) % 7;
  return [
    ...Array.from({ length: lead }, (_, i) => ({ key: `blank-${i}`, date: '' })),
    ...dates.map(date => ({ key: date, date })),
  ];
});
const ownerOf = date => groups.value.find(g => g.dates.includes(date)) || null;
const freeDates = computed(() => rangeDates.value.filter(d => !ownerOf(d)));

function toggleDate(group, date) {
  if (group.dates.includes(date)) {
    group.dates = group.dates.filter(d => d !== date);
  } else {
    for (const other of groups.value) other.dates = other.dates.filter(d => d !== date);
    group.dates = [...group.dates, date].sort();
  }
  commit();
}

// 平日／全部只加入還沒被別組選走的日期
function pickDates(group, kind) {
  if (kind === 'none') group.dates = [];
  else {
    const mine = rangeDates.value.filter(d => (!ownerOf(d) || ownerOf(d) === group)
      && (kind === 'all' || ![0, 6].includes(weekdayOf(d))));
    group.dates = mine;
  }
  commit();
}

function addGroup() {
  const last = groups.value[groups.value.length - 1];
  const rows = (last?.rows || []).map(row => ({
    time: row.time, capacity: row.capacity, cells: JSON.parse(JSON.stringify(row.cells)), base: {}, dirty: true,
  }));
  const group = { id: `n${++seq}`, dates: [], rows };
  groups.value = [...groups.value, group];
  openDates.value = group.id;
}

function removeGroup(index) {
  const group = groups.value[index];
  if (group.dates.length && group.rows.length && !confirm(`刪除 ${describeDates(group.dates)} 的全部時段？`)) return;
  groups.value = groups.value.filter((_, i) => i !== index);
  if (!groups.value.length) groups.value = [{ id: `n${++seq}`, dates: [], rows: [] }];
  commit();
}

// 「9」「930」「9:30」「09：30」→ HH:MM；看不懂回 null
function parseTime(text) {
  const m = String(text).trim().replace(/[：﹕]/g, ':').match(/^(\d{1,2})(?::?(\d{2}))?$/);
  if (!m) return null;
  const hour = Number(m[1]);
  const minute = Number(m[2] || 0);
  if (hour > 23 || minute > 59) return null;
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

function addRows(group) {
  const parts = String(newTime[group.id] || '').split(/[\s,，、;；]+/).filter(Boolean);
  const times = parts.map(parseTime);
  if (!parts.length) return;
  if (times.includes(null)) { addError[group.id] = '時段格式：09:00'; return; }
  const fresh = [...new Set(times)].filter(t => !group.rows.some(r => r.time === t));
  if (!fresh.length) { addError[group.id] = '時段已存在'; return; }
  // 新時段：名額沿用上一列，方式一律先開放（不限）
  const capacity = group.rows[group.rows.length - 1]?.capacity || 1;
  for (const time of fresh) group.rows.push(newRow(time, capacity, columns.value));
  group.rows.sort((a, b) => a.time.localeCompare(b.time));
  newTime[group.id] = '';
  addError[group.id] = '';
  commit();
}

function removeRow(group, index) {
  group.rows.splice(index, 1);
  commit();
}

const autoOf = row => (row.dirty ? autoCapacity(row, columns.value) : null);
const methodCell = (row, col) => row.cells[`m:${col.method}`];
// 子選項：方式不開放時不能設定
const isLocked = (row, col) => col.kind === 'sub' && methodCell(row, col)?.mode === MODE.closed;
// 有子選項的方式只分開放／不開放（原有的方式上限保留，算開放）
const isOpenState = (row, col) => {
  const mode = row.cells[col.key].mode;
  return col.hasSubs ? mode !== MODE.closed : mode === MODE.unlimited;
};

function touch(row) {
  row.dirty = true;
  const auto = autoCapacity(row, columns.value);
  if (auto !== null) row.capacity = auto;
  commit();
}

function setCapacity(row, value) {
  row.capacity = value === '' ? 0 : Math.max(0, Math.floor(Number(value) || 0));
  touch(row);
}

function setMode(row, col, mode, event) {
  if (isLocked(row, col)) return;
  const cell = row.cells[col.key];
  if (col.hasSubs && mode === MODE.unlimited && cell.mode !== MODE.closed) return; // 已開放，保留原設定
  if (cell.mode === mode) return;
  cell.mode = mode;
  if (mode === MODE.limit) {
    cell.limit = cell.limit || 1;
    const host = event?.currentTarget;
    requestAnimationFrame(() => host?.querySelector('input')?.select());
  } else {
    cell.limit = null;
  }
  touch(row);
}

function setLimit(row, col, value) {
  row.cells[col.key].limit = value === '' ? null : Math.max(0, Math.floor(Number(value) || 0));
  touch(row);
}

// 儲存前由父層呼叫：回傳問題文字，沒有問題回 ''
defineExpose({ validate: () => validateGroups(groups.value) });
</script>

<style scoped>
.bqt {
  --bqt-line: rgba(0, 0, 0, 0.1);
  --bqt-secondary: #6e6e73;
  color: #1d1d1f;
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Helvetica Neue", "PingFang TC", "Noto Sans TC", sans-serif;
  font-size: 13px;
}
.bqt-empty { padding: 24px; text-align: center; color: var(--bqt-secondary); }
.bqt-group {
  margin-bottom: 14px;
  border: 1px solid var(--bqt-line);
  border-radius: 12px;
  background: #fff;
  overflow: hidden;
}
.bqt-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  background: #f5f5f7;
  border-bottom: 1px solid var(--bqt-line);
}
.bqt-head-space { flex: 1; }
.bqt-dates {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 32px;
  padding: 4px 10px;
  border: 0;
  border-radius: 8px;
  background: #fff;
  color: inherit;
  font: inherit;
  font-weight: 600;
  text-align: left;
  cursor: pointer;
  box-shadow: 0 0.5px 1px rgba(0, 0, 0, 0.2), 0 0 0 0.5px rgba(0, 0, 0, 0.08);
}
.bqt-dates.is-empty { color: #0071e3; }
.bqt-dates:focus-visible, .bqt-day:focus-visible, .bqt-seg-btn:focus-visible { outline: 2px solid rgba(0, 113, 227, 0.5); outline-offset: 1px; }
.bqt-dates-text { white-space: normal; line-height: 1.35; }
.bqt-dates-count { flex-shrink: 0; padding: 1px 7px; border-radius: 999px; background: rgba(0, 113, 227, 0.12); color: #0058b0; font-size: 12px; font-weight: 600; }

.bqt-cal { padding: 10px 12px 12px; border-bottom: 1px solid var(--bqt-line); background: #fbfbfd; }
.bqt-cal-tools { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-bottom: 8px; }
.bqt-cal-legend { display: inline-flex; align-items: center; gap: 4px; margin-left: auto; color: var(--bqt-secondary); font-size: 12px; }
.bqt-dot { display: inline-block; width: 6px; height: 6px; border-radius: 50%; background: #ff9f0a; }
.bqt-cal-grid { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 4px; max-width: 520px; }
.bqt-cal-week { padding: 2px 0; text-align: center; color: var(--bqt-secondary); font-size: 12px; }
.bqt-day {
  position: relative;
  height: 34px;
  border: 1px solid var(--bqt-line);
  border-radius: 8px;
  background: #fff;
  color: inherit;
  font: inherit;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
}
.bqt-day.is-past { color: #a1a1a6; }
.bqt-day.is-other::after { content: ''; position: absolute; top: 4px; right: 4px; width: 6px; height: 6px; border-radius: 50%; background: #ff9f0a; }
.bqt-day.is-on { border-color: #0071e3; background: #0071e3; color: #fff; font-weight: 600; }

.bqt-scroll { overflow-x: auto; }
.bqt-table { min-width: calc(200px + var(--bqt-cols) * 196px); }
.bqt-row {
  display: grid;
  grid-template-columns: 72px 96px repeat(var(--bqt-cols), minmax(188px, 1fr)) 40px;
  align-items: center;
  border-bottom: 1px solid var(--bqt-line);
}
.bqt-row:last-child { border-bottom: 0; }
.bqt-row--head { background: #fafafa; color: var(--bqt-secondary); font-size: 12px; font-weight: 600; }
.bqt-c { padding: 8px 8px; min-width: 0; }
.bqt-row--head .bqt-c { padding: 7px 8px; overflow-wrap: anywhere; }
.bqt-c--time { font-weight: 700; font-variant-numeric: tabular-nums; padding-left: 12px; }
.bqt-c--sub { background: rgba(0, 0, 0, 0.018); }
.bqt-c--del { display: flex; justify-content: center; padding: 0; }
.bqt-label { display: none; }
.bqt-parent { margin-right: 4px; color: #a1a1a6; font-weight: 400; }
.bqt-parent::after { content: ' ›'; }
.bqt-num { width: 68px; flex: none; height: 30px; text-align: center; font-variant-numeric: tabular-nums; }
.bqt-auto {
  display: inline-flex; align-items: center; justify-content: center;
  width: 68px; height: 30px; border-radius: 6px; background: rgba(0, 0, 0, 0.05);
  font-weight: 600; font-variant-numeric: tabular-nums;
}
.bqt-norows { padding: 14px; text-align: center; color: var(--bqt-secondary); }

.bqt-seg { display: inline-flex; padding: 2px; border-radius: 8px; background: rgba(0, 0, 0, 0.06); }
.bqt-seg.is-disabled { opacity: 0.4; }
.bqt-seg-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 4px;
  min-height: 28px; padding: 0 9px; border: 0; border-radius: 6px;
  background: transparent; color: #3a3a3c; font: inherit; font-size: 13px; white-space: nowrap; cursor: pointer;
}
.bqt-seg-btn:disabled { cursor: default; }
.bqt-seg-btn.is-on { background: #fff; font-weight: 600; box-shadow: 0 0.5px 1px rgba(0, 0, 0, 0.2), 0 0 0 0.5px rgba(0, 0, 0, 0.06); }
.bqt-seg-btn.is-unlimited { color: #1f7a36; }
.bqt-seg-btn.is-limit { color: #0058b0; }
.bqt-seg-btn.is-closed { background: #8e8e93; color: #fff; }
.bqt-seg-num {
  width: 44px; height: 22px; padding: 0 2px; border: 1px solid rgba(0, 88, 176, 0.35); border-radius: 5px;
  background: #fff; color: #0058b0; font: inherit; font-weight: 600; text-align: center; outline: none;
}
.bqt-seg-num:focus { border-color: #0071e3; box-shadow: 0 0 0 2px rgba(0, 113, 227, 0.22); }

.bqt-add { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 10px 12px; border-top: 1px solid var(--bqt-line); background: #fbfbfd; }
.bqt-add-input { flex: 0 1 220px; height: 30px; }
.bqt-error { color: #d62d20; font-size: 12px; }
.bqt-foot { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.bqt-free { color: #9a5b00; }

/* 手機：一個時段一張卡，方式一行一個 */
@media (max-width: 899px) {
  .bqt-table { min-width: 0; }
  .bqt-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; padding: 10px 12px; }
  .bqt-row.bqt-row--head { display: none; }
  .bqt-c { padding: 0; }
  .bqt-c--time { order: 1; font-size: 16px; padding-left: 0; }
  .bqt-c--cap { order: 2; display: flex; align-items: center; gap: 6px; margin-left: auto; }
  .bqt-c--del { order: 3; }
  .bqt-row > .bqt-c:not(.bqt-c--time):not(.bqt-c--cap):not(.bqt-c--del) {
    order: 4; flex: 1 1 100%; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 4px 8px; background: none;
  }
  .bqt-c--sub .bqt-label { padding-left: 14px; }
  .bqt-label { display: inline; color: var(--bqt-secondary); overflow-wrap: anywhere; }
  .bqt-c--cap .bqt-label { font-size: 12px; }
  .bqt-seg-btn { min-height: 32px; padding: 0 10px; }
  .bqt-add-input { flex: 1 1 100%; }
}
</style>
