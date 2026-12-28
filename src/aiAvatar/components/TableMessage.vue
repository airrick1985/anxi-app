<template>
  <div class="tm">
    <div class="tm__head">
      <div class="tm__title">{{ payload.title }}<small>{{ countText }}</small></div>
      <button v-if="!payload.noExport" type="button" class="mac-btn" :disabled="!rows.length || downloading" @click="download"><v-icon icon="mdi-download" size="15" />Excel</button>
    </div>
    <div v-if="rows.length" class="tm__scroll">
      <table>
        <thead>
          <tr>
            <th v-for="c in columns" :key="c" :class="{ 'is-num': numeric[c] }" :aria-sort="sort.column === c ? (sort.desc ? 'descending' : 'ascending') : 'none'">
              <button type="button" @click="toggleSort(c)">{{ c }}<v-icon v-if="sort.column === c" :icon="sort.desc ? 'mdi-arrow-down' : 'mdi-arrow-up'" size="12" /></button>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(row, i) in shown" :key="i">
            <td v-for="c in columns" :key="c" :class="{ 'is-num': numeric[c] }">{{ text(row[c]) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <div v-else class="tm__empty">查無資料</div>
    <button v-if="rows.length > PREVIEW" type="button" class="tm__more" :aria-expanded="expanded" @click="expanded = !expanded">
      {{ expanded ? '收合' : `展開全部 ${rows.length} 筆` }}
    </button>
  </div>
</template>

<script setup>
import { computed, reactive, ref } from 'vue';

const PREVIEW = 10;
const props = defineProps({ payload: { type: Object, required: true } });
const rows = computed(() => props.payload?.rows || []);
const columns = computed(() => props.payload?.columns?.length ? props.payload.columns : Object.keys(rows.value[0] || {}));
const expanded = ref(false);
const downloading = ref(false);
const sort = reactive({ column: null, desc: false });

const countText = computed(() => {
  const total = props.payload?.total ?? rows.value.length;
  return total > rows.value.length ? `共 ${total} 筆，僅保留 ${rows.value.length} 筆` : `${total} 筆`;
});
const empty = v => v === null || v === undefined || v === '';
const numeric = computed(() => Object.fromEntries(columns.value.map(c => {
  const values = rows.value.slice(0, 200).map(r => r[c]).filter(v => !empty(v));
  return [c, values.length > 0 && values.every(v => typeof v === 'number')];
})));
const sorted = computed(() => {
  const { column, desc } = sort;
  if (!column) return rows.value;
  return [...rows.value].sort((a, b) => {
    const x = a[column]; const y = b[column];
    if (empty(x) || empty(y)) return empty(x) - empty(y); // 空值一律排最後
    const d = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'zh-TW', { numeric: true });
    return desc ? -d : d;
  });
});
const shown = computed(() => (expanded.value ? sorted.value : sorted.value.slice(0, PREVIEW)));

function toggleSort(c) {
  if (sort.column !== c) Object.assign(sort, { column: c, desc: false });
  else if (!sort.desc) sort.desc = true;
  else sort.column = null;
}
function text(v) {
  if (empty(v)) return '';
  if (typeof v === 'number') return v.toLocaleString('zh-TW', { maximumFractionDigits: 6 });
  if (typeof v === 'boolean') return v ? '是' : '否';
  if (Array.isArray(v)) return v.map(text).join('、');
  return typeof v === 'object' ? JSON.stringify(v) : String(v);
}
async function download() {
  downloading.value = true;
  try {
    const XLSX = await import('xlsx');
    const data = sorted.value.map(r => Object.fromEntries(columns.value.map(c => [c, r[c] && typeof r[c] === 'object' ? text(r[c]) : r[c] ?? ''])));
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(data, { header: columns.value }), '資料');
    XLSX.writeFile(book, `${String(props.payload.title || '資料').replace(/[\\/:*?"<>|]/g, '_')}.xlsx`);
  } finally { downloading.value = false; }
}
</script>

<style scoped>
.tm { overflow: hidden; border-radius: 10px; background: #fff; box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.1), 0 1px 2px rgba(0, 0, 0, 0.05); }
.tm__head { display: flex; align-items: center; gap: 8px; padding: 8px 10px 8px 12px; border-bottom: 1px solid #ececf0; }
.tm__title { flex: 1; min-width: 0; font-size: 13px; font-weight: 600; overflow-wrap: anywhere; }
.tm__title small { margin-left: 6px; font-size: 12px; font-weight: 400; color: #6e6e73; }
.tm__scroll { max-height: 420px; overflow: auto; }
table { width: 100%; border-collapse: separate; border-spacing: 0; font-size: 12.5px; }
th, td { padding: 6px 10px; border-bottom: 1px solid #f0f0f3; text-align: left; white-space: nowrap; }
th { position: sticky; top: 0; z-index: 1; background: #fafafc; color: #6e6e73; font-weight: 600; }
th button { display: inline-flex; align-items: center; gap: 2px; padding: 0; border: 0; background: transparent; color: inherit; font: inherit; cursor: pointer; }
.is-num { text-align: right; font-variant-numeric: tabular-nums; }
.tm__empty { padding: 16px; text-align: center; font-size: 12.5px; color: #6e6e73; }
.tm__more { display: block; width: 100%; padding: 8px; border: 0; background: #fafafc; color: #0071e3; font: inherit; font-size: 12.5px; font-weight: 600; cursor: pointer; }
</style>
