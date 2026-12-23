<!-- 客戶官方 LINE 綁定總覽：各戶狀態、篩選、批次列印綁定 QR Code -->
<template>
  <v-dialog :model-value="show" max-width="1080" scrollable content-class="mac-dialog-fit" @update:model-value="$emit('update:show', $event)">
    <div class="mac-sheet lbo">
      <div class="mac-sheet-head">
        LINE 綁定總覽
        <span v-if="data?.channelName" class="lbo-channel">{{ data.channelName }}</span>
        <button type="button" class="mac-sheet-close" aria-label="關閉" @click="$emit('update:show', false)"><v-icon size="18">mdi-close</v-icon></button>
      </div>

      <div v-if="error" class="mac-sheet-section">
        <div class="mac-callout mac-callout--error"><v-icon size="18">mdi-alert-circle-outline</v-icon>{{ error }}</div>
      </div>
      <div v-else-if="!data" class="lbo-loading"><v-progress-circular indeterminate size="28" width="3" color="#0071e3" /></div>
      <template v-else>
        <div v-if="!data.enabled" class="mac-sheet-section">
          <div class="mac-callout mac-callout--warning"><v-icon size="18">mdi-alert-outline</v-icon>請先到後台設定的「官方 LINE」設定官方帳號</div>
        </div>
        <div class="lbo-filters">
          <div class="lbo-status" role="group" aria-label="綁定狀態">
            <button v-for="s in statusOptions" :key="s.key" type="button" class="lbo-pill" :class="{ 'is-active': status === s.key }" :aria-pressed="status === s.key" @click="status = s.key">
              {{ s.label }}<b>{{ s.count }}</b>
            </button>
          </div>
          <div class="lbo-tools">
            <select v-if="buildings.length > 1" v-model="building" class="lbo-select" aria-label="棟別">
              <option value="">全部棟別</option>
              <option v-for="b in buildings" :key="b" :value="b">{{ b }}</option>
            </select>
            <v-text-field v-model="search" class="mac-vfield mac-vfield--search" placeholder="戶別、買方、LINE、銷售" prepend-inner-icon="mdi-magnify" variant="solo" flat density="compact" hide-details clearable />
          </div>
        </div>

        <div class="lbo-scroll">
          <v-table class="mac-table" density="compact">
            <thead>
              <tr>
                <th class="lbo-check"><input type="checkbox" class="mac-check" aria-label="全選" :checked="allSelected" :indeterminate.prop="someSelected" :disabled="!selectableRows.length" @change="toggleAll" /></th>
                <th>戶別</th><th>買方</th><th>狀態</th><th>LINE</th><th>客資卡</th><th>銷售</th>
              </tr>
            </thead>
            <tbody>
              <tr v-if="!rows.length"><td colspan="7" class="lbo-empty">沒有符合的戶別</td></tr>
              <tr v-for="r in rows" :key="r.unitId">
                <td class="lbo-check"><input v-if="canInvite(r)" v-model="selected" type="checkbox" class="mac-check" :value="r.unitId" :aria-label="`選取 ${r.unitId}`" /></td>
                <td class="lbo-unit">{{ r.unitId }}</td>
                <td>{{ r.buyerName || '—' }}</td>
                <td><span class="mac-tag" :class="BINDING_STATUS[r.status].tag">{{ BINDING_STATUS[r.status].label }}</span></td>
                <td>
                  <div v-if="r.binding" class="lbo-line">
                    <LineAvatar :src="r.binding.pictureUrl" :size="28" />
                    <div><div>{{ r.binding.lineName || 'LINE 使用者' }}</div><small>{{ bindingTime(r.binding.boundAt) }}</small></div>
                  </div>
                  <template v-else>—</template>
                </td>
                <td>
                  <template v-if="r.card">
                    <div>{{ bindingTime(r.card.submittedAt) }}</div>
                    <small v-if="r.card.diff.length" class="lbo-diff">不同：{{ r.card.diff.join('、') }}</small>
                  </template>
                  <template v-else>—</template>
                </td>
                <td>{{ r.salesperson.join('、') || '—' }}</td>
              </tr>
            </tbody>
          </v-table>
        </div>
        <div class="mac-sheet-foot">
          <span class="lbo-selected">已選 {{ selected.length }} 戶</span>
          <span class="mac-spacer" />
          <button type="button" class="mac-btn mac-btn--primary" :disabled="!selected.length || printing || !data.enabled" @click="print"><v-icon size="16">mdi-qrcode</v-icon>列印 QR Code</button>
        </div>
      </template>
    </div>
  </v-dialog>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { useToast } from 'vue-toastification';
import LineAvatar from '@/components/lineAi/LineAvatar.vue';
import { BINDING_STATUS, staffBindingCall, bindingErrorText, bindingTime, printBindingCards } from '@/utils/customerLineBinding';

const props = defineProps({
  show: { type: Boolean, default: false },
  projectId: { type: String, required: true },
});
defineEmits(['update:show']);
const toast = useToast();

const data = ref(null);
const error = ref('');
const status = ref('all');
const building = ref('');
const search = ref('');
const selected = ref([]);
const printing = ref(false);

const naturalSort = (a, b) => String(a).localeCompare(String(b), 'zh-Hant-TW', { numeric: true, sensitivity: 'base' });

async function load() {
  data.value = null;
  error.value = '';
  selected.value = [];
  try {
    const result = await staffBindingCall('overview', props.projectId);
    result.rows.sort((a, b) => naturalSort(a.unitId, b.unitId));
    data.value = result;
  } catch (e) {
    error.value = bindingErrorText(e);
  }
}
watch(() => props.show, (visible) => { if (visible) load(); }, { immediate: true });

const buildings = computed(() => [...new Set((data.value?.rows || []).map(r => r.building).filter(Boolean))].sort(naturalSort));
// 狀態以外的條件先套用，各狀態的戶數才會跟著棟別與搜尋變動
const scoped = computed(() => {
  const kw = String(search.value || '').trim().toLowerCase();
  return (data.value?.rows || []).filter(r => (!building.value || r.building === building.value)
    && (!kw || [r.unitId, r.buyerName, r.binding?.lineName, ...r.salesperson].some(v => String(v || '').toLowerCase().includes(kw))));
});
const matches = (r, key) => key === 'all' || (key === 'diff' ? !!r.card?.diff.length : r.status === key);
const statusOptions = computed(() => [
  { key: 'all', label: '全部' },
  ...Object.entries(BINDING_STATUS).map(([key, { label }]) => ({ key, label })),
  { key: 'diff', label: '資料不同' },
].map(o => ({ ...o, count: scoped.value.filter(r => matches(r, o.key)).length })));
const rows = computed(() => scoped.value.filter(r => matches(r, status.value)));

const canInvite = r => r.hasBuyer && !r.binding;
const selectableRows = computed(() => rows.value.filter(canInvite));
const selectedInView = computed(() => selectableRows.value.filter(r => selected.value.includes(r.unitId)).length);
const allSelected = computed(() => selectableRows.value.length > 0 && selectedInView.value === selectableRows.value.length);
const someSelected = computed(() => selectedInView.value > 0 && !allSelected.value);
// 列印的戶別要看得到才選得到：篩選後看不見的取消勾選
watch(selectableRows, (list) => {
  const visible = new Set(list.map(r => r.unitId));
  if (selected.value.some(id => !visible.has(id))) selected.value = selected.value.filter(id => visible.has(id));
});
function toggleAll(e) {
  selected.value = e.target.checked ? selectableRows.value.map(r => r.unitId) : [];
}

async function print() {
  printing.value = true;
  const order = rows.value.map(r => r.unitId).filter(id => selected.value.includes(id));
  try {
    await printBindingCards(async () => {
      const result = await staffBindingCall('createInvites', props.projectId, { unitIds: order });
      if (!result.invites.length) throw new Error('選取的戶別都無法產生 QR Code');
      if (result.skipped.length) toast.warning(`略過 ${result.skipped.map(s => `${s.unitId}（${s.reason}）`).join('、')}`);
      return result;
    });
  } catch (e) {
    toast.error(bindingErrorText(e));
  } finally {
    printing.value = false;
  }
}
</script>

<style scoped>
.lbo { display: flex; flex-direction: column; max-height: 100%; background: #fff; }
.lbo-channel { font-weight: 400; color: #6e6e73; font-size: 13px; }
.lbo-loading { display: grid; place-items: center; height: 280px; }
.lbo-filters { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; padding: 12px 16px; }
.lbo-status { display: flex; flex-wrap: wrap; gap: 6px; }
.lbo-pill { display: inline-flex; align-items: center; gap: 5px; height: 28px; padding: 0 10px; border: 0; border-radius: 14px; background: #f0f0f3; color: #1d1d1f; font-size: 13px; white-space: nowrap; cursor: pointer; }
.lbo-pill b { color: #6e6e73; font-weight: 600; font-variant-numeric: tabular-nums; }
.lbo-pill.is-active { background: #0071e3; color: #fff; }
.lbo-pill.is-active b { color: #fff; }
.lbo-pill:focus-visible { outline: 2px solid rgba(0, 113, 227, 0.4); outline-offset: 2px; }
.lbo-tools { display: flex; flex: 1 1 280px; justify-content: flex-end; gap: 8px; }
.lbo-tools .mac-vfield { flex: 1 1 auto; max-width: 280px; }
.lbo-select { height: 34px; padding: 0 8px; border: 0; border-radius: 7px; background: #f0f0f3; font-size: 13px; }
.lbo-scroll { flex: 1 1 auto; min-height: 160px; overflow: auto; }
.lbo-scroll :deep(table) { min-width: 820px; }
.lbo-scroll td { overflow-wrap: anywhere; }
.lbo-scroll small { color: #6e6e73; font-size: 12px; white-space: nowrap; }
.lbo-scroll small.lbo-diff { color: #9a5b00; white-space: normal; }
.lbo-check { width: 40px; }
.lbo-unit { font-weight: 600; white-space: nowrap; }
.lbo-line { display: flex; align-items: center; gap: 8px; padding: 4px 0; line-height: 1.35; }
.lbo-empty { height: 120px; text-align: center; color: #8e8e93; }
.lbo-selected { font-size: 13px; color: #6e6e73; }
@media (max-width: 600px) {
  .lbo-filters { padding: 10px 12px; }
  .lbo-tools { flex-basis: 100%; }
  .lbo-tools .mac-vfield { max-width: none; }
  .lbo-pill { height: 32px; }
  .lbo-select { height: 40px; font-size: 16px; }
}
</style>
