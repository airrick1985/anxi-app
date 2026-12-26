<!-- 總覽：矩陣／列表，可切換格子看法、篩選、勾選多戶直接操作 -->
<template>
  <div class="co" :class="{ 'is-selecting': selecting }">
    <div class="co-scroll">
      <div class="co-kpis">
        <button v-for="k in kpis" :key="k.id" type="button" class="co-kpi" :class="{ 'is-active': isKpi(k) }" @click="applyKpi(k)">
          <span class="co-kpi-label"><i :style="{ background: k.color }"></i>{{ k.label }}</span><b>{{ k.count }}</b>
        </button>
      </div>

      <div class="co-bar">
        <v-text-field v-model="search" class="mac-vfield mac-vfield--search co-search" variant="solo" flat density="compact" hide-details clearable prepend-inner-icon="mdi-magnify" placeholder="戶別、姓名、電話" />
        <div class="mac-form-seg co-view" role="group" aria-label="檢視方式">
          <button v-for="v in VIEWS" :key="v.id" type="button" class="mac-form-seg-btn" :class="{ 'is-active': view === v.id }" :title="v.label" @click="view = v.id"><v-icon size="16">{{ v.icon }}</v-icon>{{ v.label }}</button>
        </div>
        <v-menu :close-on-content-click="false" content-class="mac-menu" location="bottom end" :offset="4">
          <template #activator="{ props: menu }">
            <button type="button" class="mac-btn" :class="{ 'is-active': owner }" v-bind="menu"><v-icon size="16">mdi-account-outline</v-icon>{{ ownerLabel }}</button>
          </template>
          <v-card>
            <v-list density="compact">
              <v-list-item v-for="o in ownerOptions" :key="o.value" :title="o.title" :active="owner === o.value" @click="owner = o.value" />
            </v-list>
          </v-card>
        </v-menu>
        <button type="button" class="mac-btn" :class="{ 'mac-btn--primary': selecting }" @click="toggleSelecting"><v-icon size="16">mdi-checkbox-multiple-marked-outline</v-icon>{{ selecting ? '完成' : '選取' }}</button>
      </div>

      <div class="co-lenses" role="group" aria-label="格子顯示">
        <button v-for="l in LENSES" :key="l.id" type="button" class="co-lens" :class="{ 'is-active': lensId === l.id }" @click="setLens(l.id)"><v-icon size="16">{{ l.icon }}</v-icon>{{ l.label }}</button>
      </div>
      <div class="co-legend">
        <button v-for="s in states" :key="s.key" type="button" class="co-legend-item" :class="{ 'is-active': status === s.key, 'is-muted': status && status !== s.key }" @click="status = status === s.key ? '' : s.key">
          <i :style="{ background: s.color }"></i>{{ s.label }}<span>{{ counts[s.key] || 0 }}</span>
        </button>
        <span v-if="filtering" class="co-match">{{ matched.length }} 戶<button type="button" class="mac-link-btn" @click="clearFilters">清除篩選</button></span>
      </div>

      <div v-if="!care.overview.value" class="mac-list-loading"><v-progress-circular indeterminate size="26" width="3" color="#0071e3" /></div>
      <div v-else-if="!care.customers.value.length" class="mac-list-empty">還沒有已簽約的客戶</div>

      <section v-else-if="view === 'matrix'" class="co-card">
        <div v-if="matrix.floors.length" class="co-matrix">
          <table class="co-table" :class="{ 'has-towers': matrix.showTowers }">
            <thead>
              <tr v-if="matrix.showTowers" class="co-tower-row">
                <th class="co-floor"></th>
                <template v-for="(t, ti) in matrix.towers" :key="t.name"><th v-if="ti" class="co-gap"></th><th :colspan="t.cols.length" class="co-tower">{{ t.name }} 棟</th></template>
              </tr>
              <tr class="co-col-row">
                <th class="co-floor">樓層</th>
                <template v-for="(t, ti) in matrix.towers" :key="t.name">
                  <th v-if="ti" class="co-gap"></th>
                  <th v-for="col in t.cols" :key="col"><component :is="selecting ? 'button' : 'span'" class="co-axis" @click="selecting && toggleMany(r => colOf(r) === col)">{{ col }}</component></th>
                </template>
              </tr>
            </thead>
            <tbody>
              <tr v-for="floor in matrix.floors" :key="floor">
                <th class="co-floor"><component :is="selecting ? 'button' : 'span'" class="co-axis" @click="selecting && toggleMany(r => floorOf(r) === floor)">{{ floor }}F</component></th>
                <template v-for="(t, ti) in matrix.towers" :key="t.name">
                  <td v-if="ti" class="co-gap"></td>
                  <td v-for="col in t.cols" :key="col">
                    <CareCell v-if="matrix.cellMap[`${floor}|${col}`]" v-bind="cellProps(matrix.cellMap[`${floor}|${col}`])" @click="tap(matrix.cellMap[`${floor}|${col}`])" />
                  </td>
                </template>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-if="matrix.special.length" class="co-special">
          <span class="co-special-label">{{ matrix.specialLabel }}</span>
          <div class="co-special-list"><CareCell v-for="r in matrix.special" :key="r.unitId" show-unit v-bind="cellProps(r)" @click="tap(r)" /></div>
        </div>
      </section>

      <section v-else class="co-card">
        <div v-if="!matched.length" class="mac-list-empty">沒有符合的客戶</div>
        <div v-else-if="care.mobile.value" class="mac-list co-list">
          <button v-for="r in sorted" :key="r.unitId" type="button" class="mac-list-row" :style="{ '--mac-row-accent': stateOf(r)?.color }" @click="tap(r)">
            <span v-if="selecting" class="co-check" :class="{ 'is-on': selected.has(r.unitId) }"><v-icon v-if="selected.has(r.unitId)" size="14">mdi-check</v-icon></span>
            <span class="mac-list-main">
              <span class="mac-list-line1"><span class="mac-list-title">{{ r.unitId }} {{ r.buyerName }}</span><span v-if="r.needsReply" class="mac-tag mac-tag--red">未回覆 {{ r.pendingCount }}</span></span>
              <span class="co-row-tags">
                <span class="mac-tag" :class="PAY_TAG[r.pay.state]">{{ payText(r.pay) }}</span><span class="mac-tag" :class="LINE_TAG[r.line]">{{ LINE_LABEL[r.line] }}</span>
                <span v-if="r.state !== 'active'" class="mac-tag mac-tag--orange">{{ STATE_LABEL[r.state] }}</span><span v-if="r.openCases" class="mac-tag mac-tag--blue">案件 {{ r.openCases }}</span>
              </span>
              <span class="mac-list-meta">{{ r.assigneeName || '未指派' }}</span>
            </span>
          </button>
        </div>
        <v-table v-else class="mac-table co-grid" fixed-header>
          <thead><tr>
            <th v-if="selecting" class="co-th-check"><input type="checkbox" class="mac-check" :checked="allSelected" aria-label="全選" @change="toggleAll" /></th>
            <th v-for="c in COLUMNS" :key="c.key"><button type="button" class="co-sort" @click="sortBy(c.key)">{{ c.label }}<v-icon v-if="sort.key === c.key" size="14">{{ sort.asc ? 'mdi-arrow-up' : 'mdi-arrow-down' }}</v-icon></button></th>
          </tr></thead>
          <tbody>
            <tr v-for="r in sorted" :key="r.unitId" class="co-tr" :class="{ 'is-selected': selected.has(r.unitId) }" @click="tap(r)">
              <td v-if="selecting"><input type="checkbox" class="mac-check" :checked="selected.has(r.unitId)" :aria-label="r.unitId" @click.stop="toggle(r.unitId)" /></td>
              <td><b>{{ r.unitId }}</b></td><td>{{ r.buyerName }}</td><td class="co-num">{{ r.buyerPhone }}</td>
              <td><span class="mac-tag" :class="PAY_TAG[r.pay.state]">{{ payText(r.pay) }}</span></td>
              <td class="co-num">{{ r.pay.next?.amount ? money(r.pay.next.amount) : '' }}</td>
              <td><span class="mac-tag" :class="LINE_TAG[r.line]">{{ LINE_LABEL[r.line] }}</span></td>
              <td><span v-if="r.needsReply" class="mac-tag mac-tag--red">{{ r.pendingCount }} 則</span></td>
              <td>{{ r.assigneeName || '—' }}</td>
              <td><span class="mac-tag" :class="{ 'mac-tag--orange': r.state !== 'active' }">{{ STATE_LABEL[r.state] }}</span></td>
              <td><span v-if="r.openCases" class="mac-tag mac-tag--blue">{{ r.openCases }}</span></td>
            </tr>
          </tbody>
        </v-table>
      </section>
    </div>

    <transition name="co-up">
      <div v-if="selecting" class="co-actions">
        <b>已選 {{ selected.size }} 戶</b>
        <button type="button" class="mac-link-btn" @click="toggleAll">{{ allSelected ? '全部取消' : `全選 ${matched.length}` }}</button>
        <span class="mac-spacer"></span>
        <button v-if="handedCount" type="button" class="mac-btn" :disabled="busy" @click="accept">接手 {{ handedCount }}</button>
        <v-menu content-class="mac-menu" location="top end" :offset="6">
          <template #activator="{ props: menu }"><button type="button" class="mac-btn" :disabled="!selected.size || busy" v-bind="menu"><v-icon size="16">mdi-account-check-outline</v-icon>指派</button></template>
          <v-card><v-list density="compact">
            <v-list-item v-for="s in care.assignees.value" :key="s.userKey" :title="s.name" @click="assign(s.userKey)" />
            <v-list-item title="不指定" @click="assign('')" />
          </v-list></v-card>
        </v-menu>
        <button type="button" class="mac-btn mac-btn--primary" :disabled="!selected.size" @click="care.openNotice({ unitIds: [...selected], onSent: toggleSelecting })"><v-icon size="16">mdi-bullhorn-outline</v-icon>發通知</button>
      </div>
    </transition>
  </div>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { useToast } from './careToast';
import { parseUnitPosition } from '@/utils/handoverBoard';
import CareCell from './CareCell.vue';
import { useCare } from './useCare';
import { buildMatrix, buildProgress, compareUnits, LENSES } from './overviewLens';
import { careErrorText, LINE_LABEL, LINE_TAG, money, PAY_TAG, payText, STATE_LABEL } from './careApi';

const care = useCare();
const toast = useToast();
const VIEWS = [{ id: 'matrix', label: '矩陣', icon: 'mdi-view-grid-outline' }, { id: 'list', label: '列表', icon: 'mdi-format-list-bulleted' }];
const COLUMNS = [
  { key: 'unit', label: '戶別' }, { key: 'name', label: '買方' }, { key: 'phone', label: '電話' }, { key: 'pay', label: '下次繳款' }, { key: 'amount', label: '金額' },
  { key: 'line', label: 'LINE' }, { key: 'reply', label: '未回覆' }, { key: 'owner', label: '負責客服' }, { key: 'state', label: '交接' }, { key: 'cases', label: '案件' },
];

const PREF = 'customer-care-overview';
const saved = (() => { try { return JSON.parse(localStorage.getItem(PREF)) || {}; } catch { return {}; } })();
const view = ref(saved.view === 'list' ? 'list' : 'matrix');
const lensId = ref(LENSES.some(l => l.id === saved.lens) ? saved.lens : 'pay');
watch([view, lensId], () => { try { localStorage.setItem(PREF, JSON.stringify({ view: view.value, lens: lensId.value })); } catch { /* 無法記住檢視方式時沿用預設 */ } });

// 交屋進度另外讀取，切到這個看法才需要
const progressData = ref(null);
async function loadProgress() {
  try { progressData.value = await care.call('progress'); } catch (e) { toast.error(careErrorText(e)); }
}
watch([lensId, care.rev], () => { if (lensId.value === 'progress') loadProgress(); }, { immediate: true });
const progress = computed(() => buildProgress(care.customers.value, progressData.value));

const lens = computed(() => LENSES.find(l => l.id === lensId.value));
const states = computed(() => (lens.value.dynamic ? progress.value.states : lens.value.states));
const rows = computed(() => (lens.value.dynamic ? care.rows.value.map(r => ({ ...r, progress: progress.value.byUnit.get(r.unitId) })) : care.rows.value));
const customers = computed(() => rows.value.filter(r => r.customer));
const stateMap = computed(() => new Map(states.value.map(s => [s.key, s])));
const stateOf = r => stateMap.value.get(lens.value.of(r));

// ───── 篩選 ─────
const search = ref('');
const status = ref('');
const owner = ref('');
const keyword = computed(() => String(search.value || '').trim().toLowerCase());
const filtering = computed(() => !!keyword.value || !!status.value || !!owner.value);
const baseMatch = r => r.customer && (!keyword.value || [r.unitId, r.buyerName, r.buyerPhone].some(v => String(v || '').toLowerCase().includes(keyword.value)))
  && (!owner.value || (owner.value === '-' ? !r.assigneeKey : r.assigneeKey === owner.value));
const matches = r => baseMatch(r) && (!status.value || lens.value.of(r) === status.value);
const matched = computed(() => customers.value.filter(matches));
const counts = computed(() => customers.value.filter(baseMatch).reduce((map, r) => { const k = lens.value.of(r); map[k] = (map[k] || 0) + 1; return map; }, {}));
const ownerOptions = computed(() => [{ value: '', title: '全部客服' }, ...care.assignees.value.map(s => ({ value: s.userKey, title: s.userKey === care.me.value.userKey ? `${s.name}（我）` : s.name })), { value: '-', title: '未指派' }]);
const ownerLabel = computed(() => ownerOptions.value.find(o => o.value === owner.value)?.title || '全部客服');
function setLens(id) { lensId.value = id; status.value = ''; }
function clearFilters() { search.value = ''; status.value = ''; owner.value = ''; }

const kpis = computed(() => {
  const list = care.customers.value;
  const count = fn => list.filter(fn).length;
  return [
    { id: 'all', label: '已簽約', count: list.length, color: '#0a84ff' },
    { id: 'reply', label: '未回覆', count: count(r => r.needsReply), color: '#ff453a', lens: 'reply', status: 'waiting' },
    { id: 'overdue', label: '繳款逾期', count: count(r => r.pay.state === 'overdue'), color: '#ff6961', lens: 'pay', status: 'overdue' },
    { id: 'due', label: '7 天內到期', count: count(r => ['today', 'soon'].includes(r.pay.state)), color: '#ff9f0a', lens: 'pay', status: 'due' },
    { id: 'handed', label: '待接手', count: count(r => r.state === 'handed'), color: '#ffb340', lens: 'state', status: 'handed' },
    { id: 'line', label: '未綁定 LINE', count: count(r => r.line === 'none'), color: '#ffd60a', lens: 'line', status: 'none' },
  ];
});
const isKpi = k => (k.lens ? lensId.value === k.lens && status.value === k.status : false);
function applyKpi(k) {
  if (!k.lens || isKpi(k)) { clearFilters(); return; }
  lensId.value = k.lens; status.value = k.status;
}

// ───── 矩陣與列表 ─────
const matrix = computed(() => buildMatrix(rows.value));
const colOf = r => parseUnitPosition(r).col;
const floorOf = r => parseUnitPosition(r).floor;
function cellProps(r) {
  if (!r.customer) return { row: r };
  const s = stateOf(r);
  return {
    row: r, color: s?.color, label: lens.value.text?.(r) || s?.label || '', sub: lens.value.sub?.(r) || '', dim: filtering.value && !matches(r), hit: filtering.value && matches(r),
    selecting: selecting.value, selected: selected.has(r.unitId), alert: r.needsReply && lensId.value !== 'reply',
  };
}
const sort = reactive({ key: 'unit', asc: true });
const SORT = {
  unit: r => r.unitId, name: r => r.buyerName, phone: r => r.buyerPhone, pay: r => r.pay.next?.expectedDate || '9999', amount: r => r.pay.next?.amount || 0, line: r => r.line,
  reply: r => -r.pendingCount, owner: r => r.assigneeName || '\uffff', state: r => ['handed', 'pending', 'active'].indexOf(r.state), cases: r => -r.openCases,
};
function sortBy(key) { if (sort.key === key) sort.asc = !sort.asc; else Object.assign(sort, { key, asc: true }); }
const sorted = computed(() => [...matched.value].sort((a, b) => {
  const [x, y] = [SORT[sort.key](a), SORT[sort.key](b)];
  const base = typeof x === 'number' ? x - y : compareUnits(x, y);
  return (sort.asc ? base : -base) || compareUnits(a, b);
}));

// ───── 選取 ─────
const selecting = ref(false);
const selected = reactive(new Set());
const busy = ref(false);
function toggleSelecting() { selecting.value = !selecting.value; selected.clear(); }
const toggle = id => { if (!selected.delete(id)) selected.add(id); };
function toggleMany(fn) {
  const ids = matched.value.filter(fn).map(r => r.unitId);
  const all = ids.length > 0 && ids.every(id => selected.has(id));
  ids.forEach(id => (all ? selected.delete(id) : selected.add(id)));
}
const allSelected = computed(() => matched.value.length > 0 && matched.value.every(r => selected.has(r.unitId)));
const toggleAll = () => toggleMany(() => true);
const handedCount = computed(() => [...selected].filter(id => ['handed', 'pending'].includes(care.customerMap.value.get(id)?.state)).length);
function tap(r) {
  if (!r.customer) return;
  if (selecting.value) toggle(r.unitId); else care.openUnit(r.unitId);
}
async function act(action, payload, message) {
  busy.value = true;
  try {
    await care.call(action, payload);
    toast.success(message);
    await care.loadOverview();
    selected.clear();
  } catch (e) { toast.error(careErrorText(e)); } finally { busy.value = false; }
}
const assign = key => act('assign', { unitIds: [...selected], assigneeKey: key }, '已更新負責客服');
const accept = () => act('accept', { unitIds: [...selected].filter(id => care.customerMap.value.get(id)?.state !== 'active') }, '已接手');
</script>

<style scoped>
.co { position: relative; display: flex; flex-direction: column; }
.co-scroll { flex: 1 1 auto; min-height: 0; overflow: auto; padding: 14px 16px 24px; -webkit-overflow-scrolling: touch; }
.is-selecting .co-scroll { padding-bottom: 84px; }
.co-kpis { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 10px; }
.co-kpi { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 54px; padding: 8px 14px; border: 0; border-radius: 12px; background: #fff; box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.08), 0 1px 2px rgba(0, 0, 0, 0.04); font: inherit; text-align: left; cursor: pointer; transition: box-shadow .15s; }
.co-kpi:hover { box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.14), 0 2px 8px rgba(0, 0, 0, 0.08); }
.co-kpi.is-active { box-shadow: 0 0 0 2px #0071e3; }
.co-kpi-label { display: flex; align-items: center; gap: 7px; color: #48484a; font-size: 13px; line-height: 1.3; }
.co-kpi-label i { flex-shrink: 0; width: 8px; height: 8px; border-radius: 50%; }
.co-kpi b { font-size: 22px; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
.co-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 14px 0 10px; }
.co-search { flex: 0 1 280px; min-width: 160px; margin-right: auto; }
.co-view .mac-form-seg-btn { height: 26px; }
.co-lenses { display: flex; gap: 6px; margin-bottom: 10px; overflow-x: auto; scrollbar-width: none; }
.co-lenses::-webkit-scrollbar { display: none; }
.co-lens { display: inline-flex; align-items: center; gap: 5px; flex-shrink: 0; height: 34px; padding: 0 13px; border: 0; border-radius: 17px; background: #e9e9ed; color: #3a3a3c; font: inherit; font-weight: 500; cursor: pointer; transition: background-color .15s; }
.co-lens:hover:not(.is-active) { background: #dfdfe4; }
.co-lens.is-active { background: #1d1d1f; color: #fff; }
.co-legend { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-bottom: 12px; }
.co-legend-item { display: inline-flex; align-items: center; gap: 6px; min-height: 28px; padding: 2px 9px 2px 7px; border: 0; border-radius: 8px; background: #fff; box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.12); font: inherit; font-size: 13px; cursor: pointer; }
.co-legend-item i { width: 14px; height: 14px; border-radius: 4px; box-shadow: inset 0 0 0 0.5px rgba(0, 0, 0, 0.18); }
.co-legend-item span { color: #6e6e73; font-weight: 600; font-variant-numeric: tabular-nums; }
.co-legend-item.is-active { box-shadow: 0 0 0 2px #0071e3; }
.co-legend-item.is-muted { opacity: 0.55; }
.co-match { display: inline-flex; align-items: center; gap: 4px; margin-left: 4px; color: #0058b0; font-size: 13px; font-weight: 600; }
.co-card { overflow: hidden; border-radius: 12px; background: #fff; box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.1), 0 1px 3px rgba(0, 0, 0, 0.05); }
.co-matrix { overflow: auto; max-height: calc(100dvh - 150px); -webkit-overflow-scrolling: touch; }
.co-table { margin: 0 auto; padding: 0 6px 8px 0; border-collapse: separate; border-spacing: 3px; }
.co-table th { position: sticky; top: 0; z-index: 2; height: 30px; padding: 0 2px; background: #fff; color: #1d1d1f; font-size: 12.5px; font-weight: 600; white-space: nowrap; text-align: center; }
.co-table td { padding: 0; }
.co-tower-row th { height: 26px; }
.has-towers .co-col-row th { top: 29px; }
.co-tower { border-bottom: 2px solid #e5e5ea; }
.co-table .co-floor { left: 0; z-index: 1; min-width: 46px; color: #6e6e73; font-variant-numeric: tabular-nums; }
.co-table thead .co-floor { z-index: 3; }
.co-table .co-gap { width: 8px; min-width: 8px; background: transparent; }
.co-axis { display: inline-block; min-width: 40px; padding: 4px 6px; border: 0; border-radius: 6px; background: transparent; color: inherit; font: inherit; }
button.co-axis { background: rgba(0, 113, 227, 0.1); color: #0058b0; cursor: pointer; }
.co-special { display: flex; gap: 10px; padding: 12px; border-top: 1px solid rgba(0, 0, 0, 0.07); }
.co-special-label { flex-shrink: 0; padding-top: 14px; color: #6e6e73; font-size: 12.5px; font-weight: 600; }
.co-special-list { display: flex; flex-wrap: wrap; gap: 4px; }
.co-grid { max-height: calc(100dvh - 150px); }
.co-sort { display: inline-flex; align-items: center; gap: 2px; padding: 0; border: 0; background: transparent; font: inherit; color: inherit; cursor: pointer; }
.co-tr { cursor: pointer; }
.co-tr.is-selected > td { background: rgba(0, 113, 227, 0.07) !important; }
.co-num { font-variant-numeric: tabular-nums; }
.co-th-check { width: 40px; }
.co-row-tags { display: flex; flex-wrap: wrap; gap: 4px; }
.co-check { flex-shrink: 0; display: grid; place-items: center; width: 22px; height: 22px; margin-top: 1px; border-radius: 50%; box-shadow: inset 0 0 0 1.5px #c7c7cc; color: #fff; }
.co-check.is-on { background: #0071e3; box-shadow: none; }
.co-actions { position: absolute; right: 16px; bottom: 14px; left: 16px; z-index: 5; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; max-width: 760px; margin: 0 auto; padding: 10px 14px; border-radius: 14px; background: rgba(255, 255, 255, 0.97); box-shadow: 0 10px 34px rgba(0, 0, 0, 0.2), 0 0 0 0.5px rgba(0, 0, 0, 0.12); }
.co-actions .mac-spacer { flex: 1 1 auto; }
.co-up-enter-active, .co-up-leave-active { transition: transform .2s ease, opacity .2s; }
.co-up-enter-from, .co-up-leave-to { transform: translateY(20px); opacity: 0; }
@media (max-width: 1100px) { .co-kpis { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
@media (max-width: 899px) {
  .co-scroll { padding: 10px 10px 20px; }
  .co-kpis { gap: 7px; }
  .co-kpi { flex-direction: column; align-items: flex-start; justify-content: center; gap: 0; min-height: 60px; padding: 7px 10px; }
  .co-kpi-label { gap: 5px; font-size: 12px; }
  .co-kpi b { font-size: 20px; line-height: 1.2; }
  .co-bar { margin: 10px 0 8px; }
  .co-search { flex: 1 1 100%; }
  .co-bar .mac-btn { height: 34px; }
  .co-view { flex: 1 1 auto; }
  .co-view .mac-form-seg-btn { flex: 1 1 0; height: 30px; }
  .co-lens { height: 36px; }
  .co-legend-item { min-height: 32px; }
  .co-matrix { max-height: 68dvh; }
  .co-actions { right: 8px; bottom: 8px; left: 8px; padding: 9px 10px; }
  .co-actions .mac-btn { height: 36px; }
}
</style>
