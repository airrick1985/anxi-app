<template>
  <!-- 報價單紀錄：訂閱各輪與專案服務的報價單彙整，一張報價單一列 -->
  <div>
    <v-card-title class="pb-0">
      <v-row dense align="center">
        <v-col cols="12" md="4">
          <v-text-field
            v-model="search"
            label="搜尋編號、買受人、案件或品項..."
            prepend-inner-icon="mdi-magnify"
            variant="outlined"
            density="compact"
            hide-details
            clearable
          ></v-text-field>
        </v-col>
        <v-col cols="6" sm="4" md="2">
          <v-select v-model="kindFilter" :items="KIND_OPTIONS" label="類型" variant="outlined" density="compact" hide-details clearable></v-select>
        </v-col>
        <v-col cols="6" sm="4" md="3">
          <v-select
            v-model="statusFilter"
            :items="STATUS_OPTIONS"
            label="狀態"
            variant="outlined"
            density="compact"
            hide-details
            multiple
            clearable
            chips
            closable-chips
          ></v-select>
        </v-col>
        <v-col cols="6" sm="4" md="2">
          <v-select v-model="monthFilter" :items="monthOptions" label="月份" variant="outlined" density="compact" hide-details clearable></v-select>
        </v-col>
        <v-col cols="6" sm="12" md="1" class="d-flex align-center">
          <span class="text-caption text-grey text-no-wrap">共 {{ filtered.length }} 筆</span>
        </v-col>
      </v-row>
      <div class="text-body-2 text-grey-darken-1 mt-2">報價合計 {{ money(totalAmount) }}</div>
    </v-card-title>

    <v-data-table
      :headers="headers"
      :items="filtered"
      :sort-by="[{ key: 'date', order: 'desc' }]"
      :loading="loading"
      :items-per-page="25"
      density="comfortable"
      hover
      fixed-header
      class="elevation-1 quote-record-table mt-3"
      items-per-page-text="每頁顯示："
      :page-text="`第 {0} - {1} 筆，共 {2} 筆`"
      @click:row="(e, { item }) => emit('open', item)"
    >
      <template v-slot:item.no="{ item }">
        <span v-if="item.no" class="text-no-wrap font-weight-medium">{{ item.no }}</span>
        <span v-else class="text-grey">—</span>
      </template>
      <template v-slot:item.kind="{ item }">
        <v-chip :color="item.kind === 'service' ? 'deep-purple' : 'blue'" size="small" label variant="tonal">
          {{ item.kind === 'service' ? '專案服務' : '訂閱' }}
        </v-chip>
      </template>
      <template v-slot:item.billToName="{ item }">
        <span v-if="item.billToName">{{ item.billToName }}</span>
        <span v-else class="text-grey">—</span>
      </template>
      <template v-slot:item.caseName="{ item }">
        <div class="font-weight-medium">{{ item.caseName }}</div>
        <div v-if="item.caseSub" class="text-caption text-grey">{{ item.caseSub }}</div>
      </template>
      <template v-slot:item.amount="{ item }">
        <span class="text-no-wrap">{{ money(item.amount) }}</span>
      </template>
      <template v-slot:item.version="{ item }">v{{ item.version }}</template>
      <template v-slot:item.date="{ item }">
        <span class="text-no-wrap">{{ item.date || '—' }}</span>
      </template>
      <template v-slot:item.status="{ item }">
        <v-chip :color="statusMeta(item.status).color" size="small" label variant="flat">{{ statusMeta(item.status).label }}</v-chip>
      </template>
      <template v-slot:item.pdf="{ item }">
        <v-btn
          v-if="item.pdf"
          icon="mdi-file-pdf-box"
          size="small"
          variant="text"
          color="red-darken-1"
          title="開啟 PDF"
          :href="item.pdf.url"
          target="_blank"
          rel="noopener"
          @click.stop
        ></v-btn>
        <span v-else class="text-grey">—</span>
      </template>
      <template v-slot:no-data>
        <div class="pa-4 text-center">目前沒有報價單</div>
      </template>
    </v-data-table>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue';
import { QUOTE_STATUSES } from '@/utils/subscriptionPipeline';

const props = defineProps({
  // [{ key, caseId, kind, cycleNo, no, billToName, caseName, caseSub, firstItem, amount, version, date, status, pdf }]
  records: { type: Array, default: () => [] },
  loading: { type: Boolean, default: false },
});
const emit = defineEmits(['open']);

const KIND_OPTIONS = [{ title: '訂閱', value: 'subscription' }, { title: '專案服務', value: 'service' }];
const STATUS_OPTIONS = QUOTE_STATUSES.map(s => ({ title: s.label, value: s.key }));

const search = ref('');
const kindFilter = ref(null);
const statusFilter = ref([]);
const monthFilter = ref(null);

const monthOptions = computed(() => (
  [...new Set(props.records.map(r => (r.date || '').slice(0, 7)).filter(Boolean))].sort().reverse()
));

const filtered = computed(() => {
  const keyword = (search.value || '').trim().toLowerCase();
  return props.records.filter(r => {
    if (keyword) {
      const text = [r.no, r.billToName, r.caseName, r.caseSub, r.firstItem].filter(Boolean).join(' ').toLowerCase();
      if (!text.includes(keyword)) return false;
    }
    if (kindFilter.value && r.kind !== kindFilter.value) return false;
    if (statusFilter.value.length && !statusFilter.value.includes(r.status)) return false;
    if (monthFilter.value && (r.date || '').slice(0, 7) !== monthFilter.value) return false;
    return true;
  });
});

const totalAmount = computed(() => filtered.value.reduce((sum, r) => sum + (Number(r.amount) || 0), 0));

const statusRank = (r) => QUOTE_STATUSES.findIndex(s => s.key === r.status);

const headers = [
  { title: '編號', key: 'no', minWidth: 130 },
  { title: '類型', key: 'kind', width: 100 },
  { title: '買受人', key: 'billToName', minWidth: 150 },
  { title: '案件', key: 'caseName', minWidth: 170 },
  { title: '品項', key: 'firstItem', minWidth: 170 },
  { title: '金額', key: 'amount', align: 'end', width: 120 },
  { title: '版本', key: 'version', align: 'center', width: 70 },
  { title: '報價日期', key: 'date', width: 120 },
  { title: '狀態', key: 'status', width: 100, sortRaw: (a, b) => statusRank(a) - statusRank(b) },
  { title: 'PDF', key: 'pdf', sortable: false, align: 'center', width: 70 },
];

function statusMeta(key) {
  return QUOTE_STATUSES.find(s => s.key === key) || QUOTE_STATUSES[0];
}

function money(n) {
  return `$${(Number(n) || 0).toLocaleString()}`;
}
</script>

<style scoped>
.quote-record-table :deep(thead th) {
  white-space: nowrap;
  background-color: #f5f7fa !important;
  font-weight: 600 !important;
}
.quote-record-table :deep(tbody td) {
  vertical-align: middle;
  padding-top: 6px !important;
  padding-bottom: 6px !important;
}
.quote-record-table :deep(tbody tr) {
  cursor: pointer;
}
</style>
