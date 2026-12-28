<template>
  <!-- 首頁主打卡的示意銷控表：點任一戶，右側（手機在下方）換算該戶期款 -->
  <div class="sb">
    <div class="sb-head">
      <strong>銷控表</strong>
      <ul class="sb-legend">
        <li v-for="s in STATUSES" :key="s.key"><i :class="`is-${s.key}`"></i>{{ s.label }}</li>
      </ul>
      <span class="sb-tag">示意畫面</span>
    </div>

    <div class="sb-body">
      <div class="sb-grid" role="group" aria-label="示意銷控表，點選戶別試算期款">
        <span class="sb-axis" aria-hidden="true"></span>
        <span v-for="c in COLUMNS" :key="c.name" class="sb-axis" aria-hidden="true">{{ c.name }}</span>
        <template v-for="row in rows" :key="row.floor">
          <span class="sb-axis" aria-hidden="true">{{ row.floor }}F</span>
          <button
            v-for="u in row.units"
            :key="u.id"
            type="button"
            class="sb-unit"
            :class="[`is-${u.status}`, { 'is-active': u.id === activeId }]"
            :aria-pressed="u.id === activeId ? 'true' : 'false'"
            :aria-label="`${u.id}，${fmt(u.price)} 萬，${STATUS_LABEL[u.status]}`"
            @click="activeId = u.id"
          >
            <span>{{ u.id }}</span>
            <b>{{ fmt(u.price) }}<small> 萬</small></b>
          </button>
        </template>
      </div>

      <div class="sb-quote" aria-live="polite">
        <div class="sb-quote__head">
          <strong>{{ active.id }} 期款試算</strong>
          <span class="sb-chip" :class="`is-${active.status}`">{{ STATUS_LABEL[active.status] }}</span>
        </div>
        <p class="sb-total"><span>總價</span><b>{{ fmt(active.price) }}</b><span>萬</span></p>
        <dl>
          <div v-for="t in terms" :key="t.name">
            <dt>{{ t.name }}<span>{{ t.percent }}%</span></dt>
            <dd>{{ fmt(t.amount) }} 萬</dd>
          </div>
        </dl>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue';

// 狀態用字與色調同 ProductMock.vue 的車位圖例；假資料沿用同一組（A-3 3,450 萬、期款 3／7／10／80）
const STATUSES = [
  { key: 'open', label: '可售' },
  { key: 'hold', label: '暫時保留' },
  { key: 'booked', label: '已訂未簽' },
  { key: 'signed', label: '已簽約' },
];
const STATUS_LABEL = Object.fromEntries(STATUSES.map((s) => [s.key, s.label]));

// 各棟 2F 起始總價（萬），每層加 30；status 由 5F 到 2F
const COLUMNS = [
  { name: 'A', base: 3420, status: ['open', 'signed', 'open', 'signed'] },
  { name: 'B', base: 3585, status: ['hold', 'open', 'signed', 'signed'] },
  { name: 'C', base: 3823, status: ['open', 'booked', 'open', 'signed'] },
  { name: 'D', base: 3843, status: ['signed', 'open', 'booked', 'open'] },
  { name: 'E', base: 3760, status: ['open', 'signed', 'open', 'booked'] },
  { name: 'F', base: 3905, status: ['signed', 'open', 'hold', 'signed'] },
  { name: 'G', base: 3540, status: ['open', 'open', 'signed', 'open'] },
  { name: 'H', base: 3455, status: ['booked', 'signed', 'open', 'signed'] },
];
const FLOORS = [5, 4, 3, 2];
const rows = FLOORS.map((floor, i) => ({
  floor,
  units: COLUMNS.map((c) => ({ id: `${c.name}-${floor}`, price: c.base + (floor - 2) * 30, status: c.status[i] })),
}));
const units = Object.fromEntries(rows.flatMap((r) => r.units).map((u) => [u.id, u]));

const activeId = ref('A-3');
const active = computed(() => units[activeId.value]);

const TERMS = [['訂金', 3], ['簽約金', 7], ['工程期款', 10], ['交屋貸款', 80]];
// 尾數落在最後一項，各期加總一定等於總價
const terms = computed(() => {
  let rest = active.value.price;
  return TERMS.map(([name, percent], i) => {
    const amount = i === TERMS.length - 1 ? rest : Math.round(active.value.price * percent / 10) / 10;
    rest = Math.round((rest - amount) * 10) / 10;
    return { name, percent, amount };
  });
});

const fmt = (n) => n.toLocaleString('en-US', { maximumFractionDigits: 1 });
</script>

<style scoped>
.sb {
  --sb-ink: #111827;
  --sb-sub: #4B5563;
  --sb-line: #E5E7EB;
  border-radius: 16px;
  background: #fff;
  color: var(--sb-ink);
  font-variant-numeric: tabular-nums;
  text-align: left;
  overflow: hidden;
}
.sb-head {
  display: flex;
  align-items: center;
  gap: 8px 24px;
  flex-wrap: wrap;
  padding: 14px 24px;
  border-bottom: 1px solid var(--sb-line);
  font-size: 14px;
}
.sb-head strong { font-size: 16px; font-weight: 700; }
.sb-legend { display: flex; flex-wrap: wrap; gap: 4px 16px; margin: 0; padding: 0; list-style: none; color: var(--sb-sub); }
.sb-legend li { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; }
.sb-legend i { width: 12px; height: 12px; border-radius: 4px; }
.sb-tag { margin-left: auto; font-size: 13px; color: var(--sb-sub); }

.sb-body { display: grid; grid-template-columns: minmax(0, 1fr) 300px; }
.sb-grid {
  display: grid;
  grid-template-columns: 32px repeat(8, minmax(0, 1fr));
  gap: 6px;
  align-items: center;
  padding: 16px 24px 24px;
}
.sb-axis { font-size: 13px; font-weight: 600; color: var(--sb-sub); text-align: center; }

.sb-unit {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-width: 0;
  min-height: 58px;
  padding: 6px 2px;
  border: 1px solid transparent;
  border-radius: 9px;
  color: inherit;
  font: inherit;
  line-height: 1.35;
  cursor: pointer;
  transition: box-shadow 0.18s ease;
}
.sb-unit span { font-size: 13px; opacity: 0.85; }
.sb-unit b { font-size: 15px; font-weight: 700; white-space: nowrap; }
.sb-unit small { font-size: 12px; font-weight: 500; }
.sb-unit:hover { box-shadow: 0 0 0 1.5px currentColor; }
.sb-unit.is-active { box-shadow: 0 0 0 2.5px #2F6BFF; }
.sb-unit:focus-visible { outline: 2px solid #111827; outline-offset: 3px; }

.sb-quote { display: flex; flex-direction: column; padding: 20px 24px 24px; border-left: 1px solid var(--sb-line); }
.sb-quote__head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.sb-quote__head strong { font-size: 16px; font-weight: 700; }
.sb-chip { padding: 3px 9px; border: 1px solid transparent; border-radius: 7px; font-size: 13px; font-weight: 600; white-space: nowrap; }
.sb-total { display: flex; align-items: baseline; gap: 6px; margin: 14px 0 8px; font-size: 14px; color: var(--sb-sub); }
.sb-total b { font-size: 34px; font-weight: 700; line-height: 1.15; letter-spacing: -0.02em; color: var(--sb-ink); }
.sb-quote dl { margin: auto 0 0; }
.sb-quote dl > div { display: flex; align-items: center; justify-content: space-between; min-height: 40px; border-top: 1px solid var(--sb-line); font-size: 15px; }
.sb-quote dt span { margin-left: 8px; font-size: 13px; color: var(--sb-sub); }
.sb-quote dd { margin: 0; font-weight: 600; }

/* 狀態色：可售以白底框線呈現，其餘淡底色 */
.is-open { background: #fff; border-color: #CBD5E1; }
.is-hold { background: #DCE7FF; color: #1A3F9E; }
.is-booked { background: #FDE9C8; color: #7C3A06; }
.is-signed { background: #F9D9D6; color: #8E1B1B; }
.sb-legend .is-open { border: 1px solid #94A3B8; }

/* 平板顯示 6 棟、手機 4 棟（欄數含樓層欄），期款移到下方 */
@media (max-width: 1100px) {
  .sb-body { grid-template-columns: minmax(0, 1fr) 250px; }
  .sb-grid { grid-template-columns: 28px repeat(6, minmax(0, 1fr)); padding: 14px 16px 18px; gap: 5px; }
  .sb-grid > :nth-child(9n + 8), .sb-grid > :nth-child(9n) { display: none; }
  .sb-quote { padding: 18px 18px 20px; }
  .sb-unit b { font-size: 14px; }
}
@media (max-width: 860px) {
  .sb-body { grid-template-columns: minmax(0, 1fr) 222px; }
  .sb-grid { padding: 14px 12px 18px; }
  .sb-quote { padding: 18px 14px 20px; }
}
@media (max-width: 767.98px) {
  .sb-head { padding: 12px 14px; font-size: 13px; }
  .sb-legend { order: 3; width: 100%; gap: 4px 9px; }
  .sb-body { grid-template-columns: minmax(0, 1fr); }
  .sb-grid { grid-template-columns: 24px repeat(4, minmax(0, 1fr)); padding: 12px 14px 16px; }
  .sb-grid > :nth-child(9n + 6), .sb-grid > :nth-child(9n + 7) { display: none; }
  .sb-unit { min-height: 54px; }
  .sb-quote { padding: 16px 14px; border-left: 0; border-top: 1px solid var(--sb-line); }
  .sb-total { margin: 8px 0 10px; }
}
@media (max-width: 350px) {
  .sb-unit small { display: none; }
}
@media (prefers-reduced-motion: reduce) {
  .sb-unit { transition: none; }
}
</style>
