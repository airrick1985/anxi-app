<script setup>
// 合約套印：從別的 PDF 或本建案其他範本挑頁面，插入目前的範本
import { computed, markRaw, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { getContractPrintTemplate, getContractPrintTemplatePdf, listContractPrintTemplates } from '@/api'
import { openPdfBytes } from '@/utils/contractPrint/pdfjsLoader.js'
import ContractPrintPageGrid from './ContractPrintPageGrid.vue'

const props = defineProps({
  file: { type: Object, default: null }, // 有給＝從這份 PDF 挑；沒給＝從其他範本挑
  projectId: { type: String, default: '' },
  excludeId: { type: String, default: '' }, // 目前的範本
})
const emit = defineEmits(['close', 'add'])

const list = ref([]) // 其他範本
const templateId = ref('')
const source = shallowRef(null) // { key, bytes, pdf, objects, removed }
const picked = ref([])
const state = ref('loading') // loading | ready | empty | error

const counts = computed(() => {
  const map = {}
  for (const o of source.value?.objects || []) if (!o.todo) map[o.page] = (map[o.page] || 0) + 1
  return map
})

let used = false // 已交給頁面視窗使用的 PDF 不可銷毀
let seq = 0
function drop() {
  if (source.value && !used) source.value.pdf.destroy()
  source.value = null
}
async function open(read) {
  const id = ++seq
  drop()
  picked.value = []
  state.value = 'loading'
  try {
    const { bytes, objects = [], removed = [], key } = await read()
    const pdf = markRaw(await openPdfBytes(bytes))
    if (id !== seq) return pdf.destroy()
    source.value = { key, bytes, pdf, objects, removed }
    if (pdf.numPages === 1) picked.value = [1]
    state.value = 'ready'
  } catch (e) {
    console.error(e)
    if (id === seq) state.value = 'error'
  }
}
const openTemplate = () =>
  open(async () => {
    const t = await getContractPrintTemplate(templateId.value)
    return { key: `tpl-${t.id}`, bytes: await getContractPrintTemplatePdf(t), objects: t.objects || [], removed: t.removedPages || [] }
  })

onMounted(async () => {
  if (props.file) {
    return open(async () => ({ key: `pdf-${Math.random().toString(36).slice(2, 10)}`, bytes: new Uint8Array(await props.file.arrayBuffer()) }))
  }
  try {
    list.value = (await listContractPrintTemplates(props.projectId)).filter((t) => t.id !== props.excludeId)
  } catch (e) {
    console.error(e)
    state.value = 'error'
    return
  }
  if (!list.value.length) {
    state.value = 'empty'
    return
  }
  templateId.value = list.value[0].id
  openTemplate()
})
onBeforeUnmount(() => {
  seq++
  drop()
})

function add() {
  const s = source.value
  if (!s || !picked.value.length) return
  used = true
  emit('add', {
    source: { key: s.key, bytes: s.bytes, pdf: s.pdf },
    pages: picked.value.map((n) => ({ n, objects: s.objects.filter((o) => o.page === n) })),
    detect: !!props.file,
  })
}
</script>

<template>
  <div class="cpk-mask" @pointerdown.self="emit('close')">
    <div class="cpk mac-sheet" role="dialog" aria-label="選擇頁面">
      <div class="mac-sheet-head">選擇頁面</div>
      <div class="cpk-body">
        <div v-if="file" class="cpk-file">{{ file.name }}</div>
        <select v-else-if="list.length" v-model="templateId" class="mac-form-input mac-form-select" aria-label="範本" @change="openTemplate">
          <option v-for="t in list" :key="t.id" :value="t.id">{{ t.name }}</option>
        </select>
        <ContractPrintPageGrid v-if="source" v-model="picked" class="cpk-grid" :pdf="source.pdf" :skip="source.removed" :counts="counts" />
        <div v-else class="cpk-empty">{{ { loading: '載入中…', empty: '本建案沒有其他範本', error: '無法讀取這個 PDF' }[state] }}</div>
      </div>
      <div class="mac-sheet-foot">
        <span class="mac-spacer" />
        <button class="mac-btn" @click="emit('close')">取消</button>
        <button class="mac-btn mac-btn--primary" :disabled="!picked.length" @click="add">{{ picked.length ? `插入 ${picked.length} 頁` : '插入' }}</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.cpk-mask { position: fixed; inset: 0; z-index: 3100; display: grid; place-items: center; padding: 16px; background: rgba(0, 0, 0, 0.25); }
.cpk { display: flex; flex-direction: column; width: min(760px, 100%); max-height: min(760px, 100%); background: #fff; box-shadow: 0 20px 60px rgba(0, 0, 0, 0.3); }
.cpk, .cpk :deep(*) { box-sizing: border-box; }
.cpk-body { flex: 1; min-height: 0; display: flex; flex-direction: column; padding: 4px 16px 16px; }
.cpk-file { font-size: 13px; color: #6e6e73; word-break: break-all; }
.cpk-body > .mac-form-select { flex: none; width: 100%; }
.cpk-grid { flex: 1; min-height: 0; }
.cpk-empty { display: grid; place-items: center; min-height: 200px; color: #8e8e93; font-size: 14px; }
</style>
