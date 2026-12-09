<template>
  <!-- 退戶補調價紀錄：每次補調價一張表（各次調整的前後價差＋合計） -->
  <div class="pch">
    <div v-for="record in records" :key="record.id" class="pch-record">
      <div class="pch-head">
        <span class="pch-time">{{ fmtTime(record.at) }}</span>
        <span v-if="record.by?.name" class="pch-by">{{ record.by.name }}</span>
      </div>
      <div class="pch-scroll">
        <table class="pch-table">
          <thead>
            <tr>
              <th>項目</th>
              <th class="num">調整前</th>
              <th class="num">調整後</th>
              <th class="num">價差</th>
            </tr>
          </thead>
          <tbody>
            <template v-for="(step, i) in record.steps" :key="i">
              <tr class="pch-step">
                <td colspan="4">
                  <span class="pch-step-title">{{ step.jobId ? fmtTime(step.at) : '手動調整' }}</span>
                  <span class="pch-step-sub">{{ step.summary }}</span>
                </td>
              </tr>
              <tr v-for="item in step.items" :key="item.key">
                <td class="pch-item">{{ itemLabel(item) }}</td>
                <td class="num">{{ fmt(item.from) }}</td>
                <td class="num pch-to">{{ fmt(item.to) }}</td>
                <td class="num pch-delta" :class="{ 'is-minus': item.to < item.from }">{{ fmtSigned(item.to - item.from) }}</td>
              </tr>
            </template>
          </tbody>
          <tfoot v-if="record.totals.length">
            <tr class="pch-step">
              <td colspan="4"><span class="pch-step-title">合計</span></td>
            </tr>
            <tr v-for="t in record.totals" :key="t.key">
              <td class="pch-item">{{ itemLabel(t) }}</td>
              <td class="num">{{ fmt(t.from) }}</td>
              <td class="num pch-to">{{ fmt(t.to) }}</td>
              <td class="num pch-delta" :class="{ 'is-minus': t.delta < 0 }">{{ fmtSigned(t.delta) }}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  </div>
</template>

<script setup>
import { itemLabel } from '@/utils/priceCatchUp';

defineProps({
  // [{ id, at, by: { name }, steps: [{ jobId, at, summary, items }], totals }]
  records: { type: Array, default: () => [] },
});

const pad2 = (n) => String(n).padStart(2, '0');
function fmtTime(ms) {
  if (!ms) return '';
  const d = new Date(ms);
  return `${d.getFullYear()}/${pad2(d.getMonth() + 1)}/${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}
const fmt = (n) => (n === null || n === undefined ? '—' : Number(n).toLocaleString('zh-TW', { maximumFractionDigits: 2 }));
function fmtSigned(n) {
  const v = Math.round(n * 100) / 100;
  return `${v > 0 ? '+' : ''}${v.toLocaleString('zh-TW', { maximumFractionDigits: 2 })}`;
}
</script>

<style scoped>
.pch { display: flex; flex-direction: column; gap: 10px; font-size: 13px; color: #1d1d1f; }
.pch-record {
  max-width: 760px;
  background: #fff;
  border-radius: 10px;
  box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.08), 0 0.5px 1.5px rgba(0, 0, 0, 0.05);
  overflow: hidden;
}
.pch-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 10px;
  min-height: 36px;
  padding: 6px 12px;
  background: #f6f6f8;
}
.pch-time { font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap; }
.pch-by { color: #6e6e73; }
.pch-scroll { overflow-x: auto; }
.pch-table { width: 100%; border-collapse: collapse; }
.pch-table th {
  padding: 6px 10px;
  color: #6e6e73;
  font-size: 11.5px;
  font-weight: 600;
  text-align: left;
  white-space: nowrap;
}
.pch-table td { padding: 6px 10px; border-top: 1px solid #f0f0f3; vertical-align: middle; }
.pch-table .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.pch-step td { background: #fafafc; }
.pch-step-title { font-weight: 600; margin-right: 8px; white-space: nowrap; font-variant-numeric: tabular-nums; }
.pch-step-sub { color: #6e6e73; overflow-wrap: anywhere; }
.pch-item { font-weight: 500; overflow-wrap: anywhere; }
.pch-to { font-weight: 600; }
.pch-delta { color: #1f7a36; font-weight: 600; }
.pch-delta.is-minus { color: #d70015; }

@media (max-width: 600px) {
  .pch-table th, .pch-table td { padding: 6px 7px; }
}
</style>
