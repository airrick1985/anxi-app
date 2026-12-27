<script setup>
// 合約套印（從銷控系統「功能」開啟）：先進範本清單，上方選戶別後帶入該戶資料。
// 價款與期款由「合約製作設定」計算（只取結果、不顯示視窗），與從戶別開啟時的金額相同。
import { computed, defineAsyncComponent, ref, shallowRef, watch } from 'vue'
import { withDealParkings } from '@/utils/unitDocContext'
import ContractPrintDialog from './ContractPrintDialog.vue'

const ContractDocDialog = defineAsyncComponent(() => import('@/components/contractDoc/ContractDocDialog.vue'))

const props = defineProps({
  show: Boolean,
  projectId: { type: String, required: true },
  projectName: { type: String, default: '' },
  allData: { type: Object, default: () => ({}) }, // { 戶別, 車位, 銷售人員, … }
})
const emit = defineEmits(['update:show'])

const unitId = ref('')
const households = computed(() => props.allData?.['戶別'] || [])
const units = computed(() =>
  households.value
    .filter((h) => h.unitId)
    .map((h) => ({ unitId: String(h.unitId), note: [h.buyerName, h.salesStatus_backend].filter(Boolean).join('・') }))
    .sort((a, b) => a.unitId.localeCompare(b.unitId, 'zh-Hant', { numeric: true })),
)
/** 本戶資料：成交車位以 salesParkings 為準（與戶別視窗相同） */
const unitData = computed(() => {
  const hit = unitId.value && households.value.find((h) => String(h.unitId) === unitId.value)
  return hit ? withDealParkings(hit, props.allData?.['車位'] || []) : null
})

// 合約製作算好的價款與期款；換戶別後、算好之前不可沿用上一戶的
const models = shallowRef(null)
const ready = computed(() => (models.value?.ready && models.value.unitId === unitId.value ? models.value : null))
watch(unitId, () => (models.value = null))
</script>

<template>
  <ContractPrintDialog
    v-model:unit-id="unitId"
    :show="show"
    :project-id="projectId"
    :units="units"
    :loading="!!unitData && !ready"
    :unit-data="unitData"
    :price-model="ready?.priceModel"
    :split-model="ready?.splitModel"
    :all-parkings="unitData ? allData?.['車位'] || [] : []"
    @update:show="emit('update:show', $event)"
  />
  <ContractDocDialog
    v-if="show && unitData"
    :key="unitId"
    data-only
    show
    :project-id="projectId"
    :project-name="projectName"
    :unit-data="unitData"
    :all-data="allData"
    @models="models = $event"
  />
</template>
