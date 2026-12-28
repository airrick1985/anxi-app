<template>
  <figure class="cm">
    <figcaption class="cm__head">
      <span class="cm__title">{{ payload.title }}<small v-if="payload.unit">單位：{{ payload.unit }}</small></span>
      <button type="button" class="mac-btn" :aria-pressed="table" @click="table = !table">
        <v-icon :icon="table ? 'mdi-chart-box-outline' : 'mdi-table'" size="15" />{{ table ? '圖表' : '數值' }}
      </button>
    </figcaption>
    <div v-if="table" class="cm__table">
      <table>
        <thead><tr><th>{{ payload.x }}</th><th v-for="s in payload.series" :key="s">{{ s }}</th></tr></thead>
        <tbody><tr v-for="(row, i) in payload.rows" :key="i"><th scope="row">{{ row[payload.x] }}</th><td v-for="s in payload.series" :key="s">{{ format(row[s]) }}</td></tr></tbody>
      </table>
    </div>
    <template v-else>
      <ul v-if="payload.chart !== 'pie' && payload.series.length > 1" class="cm__legend">
        <li v-for="(s, i) in payload.series" :key="s"><i :style="{ background: COLORS[i] }" />{{ s }}</li>
      </ul>
      <div class="cm__canvas" :class="{ 'cm__canvas--pie': payload.chart === 'pie' }" :style="{ height: `${height}px` }">
        <canvas ref="canvas" role="img" :aria-label="`${payload.title}圖表，按「數值」看明細`" />
      </div>
      <ul v-if="payload.chart === 'pie'" class="cm__legend cm__legend--pie">
        <li v-for="(slice, i) in slices" :key="slice.name"><i :style="{ background: COLORS[i] }" /><span>{{ slice.name }}</span><b>{{ format(slice.value) }}</b><em>{{ slice.percent }}%</em></li>
      </ul>
    </template>
  </figure>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';

// dataviz 參考色盤（固定順序，相鄰色已通過色弱檢查）
const COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17'];
const MAX_SLICES = 6;

const props = defineProps({ payload: { type: Object, required: true } });
const canvas = ref(null);
const table = ref(false);
let chart = null;
let alive = true;

const num = v => (typeof v === 'number' ? v : Number(String(v ?? '').replace(/,/g, '')) || 0);
const format = v => (v === null || v === undefined || v === '' ? '—' : num(v).toLocaleString('zh-TW', { maximumFractionDigits: 2 }));

/** 圓餅最多 6 塊，其餘併成「其他」 */
const slices = computed(() => {
  if (props.payload.chart !== 'pie') return [];
  const key = props.payload.series[0];
  let list = props.payload.rows.map(r => ({ name: String(r[props.payload.x] ?? ''), value: num(r[key]) })).sort((a, b) => b.value - a.value);
  if (list.length > MAX_SLICES) list = [...list.slice(0, MAX_SLICES - 1), { name: '其他', value: list.slice(MAX_SLICES - 1).reduce((s, x) => s + x.value, 0) }];
  const total = list.reduce((s, x) => s + x.value, 0) || 1;
  return list.map(x => ({ ...x, percent: Math.round((x.value / total) * 1000) / 10 }));
});

const labels = computed(() => props.payload.rows.map(r => String(r[props.payload.x] ?? '')));
// 類別多或名稱長時改橫條，名稱才放得下
const horizontal = computed(() => props.payload.chart === 'bar' && (labels.value.length > 8 || labels.value.some(l => l.length > 6)));
const height = computed(() => {
  if (props.payload.chart === 'pie') return 200;
  return horizontal.value ? Math.max(220, labels.value.length * (props.payload.series.length * 14 + 14) + 40) : 240;
});

async function draw() {
  chart?.destroy(); chart = null;
  if (table.value) return;
  const { default: Chart } = await import('chart.js/auto');
  await nextTick();
  if (!alive || !canvas.value || table.value) return;
  const { chart: type, series, rows, unit } = props.payload;
  const tooltipValue = v => `${format(v)}${unit ? ` ${unit}` : ''}`;
  const pie = type === 'pie';
  const datasets = pie
    ? [{ data: slices.value.map(s => s.value), backgroundColor: COLORS, borderColor: '#fff', borderWidth: 2 }]
    : series.map((s, i) => ({
      label: s, data: rows.map(r => num(r[s])), backgroundColor: COLORS[i], borderColor: COLORS[i],
      ...(type === 'line' ? { borderWidth: 2, pointRadius: rows.length > 30 ? 0 : 4, pointHoverRadius: 6, tension: 0 } : { borderWidth: 0, borderRadius: 4, maxBarThickness: 28 }),
    }));
  const grid = { color: '#ececf0' };
  const value = { beginAtZero: true, grid, border: { display: false }, ticks: { callback: v => Number(v).toLocaleString('zh-TW') } };
  const category = { grid: { display: false }, ticks: { autoSkip: !horizontal.value } };
  chart = new Chart(canvas.value, {
    type: pie ? 'pie' : type,
    data: { labels: pie ? slices.value.map(s => s.name) : labels.value, datasets },
    options: {
      responsive: true, maintainAspectRatio: false,
      animation: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? false : { duration: 300 },
      indexAxis: horizontal.value ? 'y' : 'x',
      interaction: pie ? { mode: 'nearest', intersect: true } : { mode: 'index', intersect: false, axis: horizontal.value ? 'y' : 'x' },
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => `${pie ? c.label : c.dataset.label}：${tooltipValue(c.raw)}` } } },
      scales: pie ? {} : horizontal.value ? { x: value, y: category } : { x: category, y: value },
    },
  });
}
watch(table, () => nextTick(draw));
onMounted(draw);
onBeforeUnmount(() => { alive = false; chart?.destroy(); });
</script>

<style scoped>
.cm { min-width: 0; margin: 0; padding: 0 0 10px; overflow: hidden; border-radius: 10px; background: #fff; box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.1), 0 1px 2px rgba(0, 0, 0, 0.05); }
.cm__head { display: flex; align-items: center; gap: 8px; padding: 8px 10px 8px 12px; border-bottom: 1px solid #ececf0; }
.cm__title { flex: 1; min-width: 0; font-size: 13px; font-weight: 600; overflow-wrap: anywhere; }
.cm__title small { margin-left: 8px; font-size: 12px; font-weight: 400; color: #6e6e73; }
.cm__canvas { position: relative; min-width: 0; margin: 10px 12px 0; }
.cm__legend { display: flex; flex-wrap: wrap; gap: 4px 14px; margin: 8px 12px 0; padding: 0; list-style: none; font-size: 12px; color: #6e6e73; }
.cm__legend li { display: inline-flex; align-items: center; gap: 6px; }
.cm__legend i { width: 10px; height: 10px; flex: 0 0 auto; border-radius: 3px; }
.cm__legend--pie { display: grid; gap: 5px; color: #1d1d1f; }
.cm__legend--pie span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.cm__legend--pie b, .cm__legend--pie em { font-variant-numeric: tabular-nums; font-style: normal; font-weight: 600; }
.cm__legend--pie em { min-width: 48px; text-align: right; font-weight: 400; color: #6e6e73; }
.cm__table { max-height: 320px; overflow: auto; }
.cm__table table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
.cm__table th, .cm__table td { padding: 6px 12px; border-bottom: 1px solid #f0f0f3; text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
.cm__table th:first-child { text-align: left; font-weight: 500; }
</style>
