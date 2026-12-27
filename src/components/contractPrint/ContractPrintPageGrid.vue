<script setup>
// 合約套印：以縮圖勾選 PDF 的頁面（新增範本、插入頁面共用）。Shift＋點選可一次選一段；放大鏡可放大看內容。
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { mdiCheck, mdiMagnifyPlusOutline } from '@mdi/js'
import McIcon from './McIcon.js'
import ContractPrintPageViewer from './ContractPrintPageViewer.vue'
import { pageThumb } from '@/utils/contractPrint/pdfjsLoader.js'

const props = defineProps({
  pdf: { type: Object, required: true }, // pdfjs 文件
  skip: { type: Array, default: () => [] }, // 不列出的頁碼
  counts: { type: Object, default: () => ({}) }, // 各頁的欄位格數
  disabled: Boolean,
})
const picked = defineModel({ type: Array, default: () => [] }) // 已勾選的頁碼（由小到大）

const thumbs = reactive({}) // 頁碼 → { url, w, h }
const pages = computed(() => Array.from({ length: props.pdf.numPages }, (_, i) => i + 1).filter((n) => !props.skip.includes(n)))
const set = computed(() => new Set(picked.value))
const all = computed(() => pages.value.length > 0 && pages.value.every((n) => set.value.has(n)))
const last = ref(0)

function toggle(n, e) {
  if (props.disabled) return
  const next = new Set(picked.value)
  const on = !next.has(n)
  const from = e.shiftKey && last.value ? last.value : n
  const [a, b] = from < n ? [from, n] : [n, from]
  for (const p of pages.value) if (p >= a && p <= b) on ? next.add(p) : next.delete(p)
  last.value = n
  picked.value = [...next].sort((x, y) => x - y)
}
// 放大檢視：在裡面也能翻頁與勾選
const viewing = ref(0) // 頁碼
const viewAt = computed(() => pages.value.indexOf(viewing.value))
const step = (d) => (viewing.value = pages.value[viewAt.value + d] || viewing.value)
const toggleAll = () => (picked.value = all.value ? [] : [...pages.value])

let run = 0
watch(
  () => props.pdf,
  async (pdf) => {
    const id = ++run
    viewing.value = 0
    for (const k of Object.keys(thumbs)) delete thumbs[k]
    for (const n of pages.value) {
      const t = await pageThumb(pdf, n).catch(() => null)
      if (id !== run) return
      if (t) thumbs[n] = t
    }
  },
  { immediate: true },
)
onBeforeUnmount(() => run++)
</script>

<template>
  <div class="cpg">
    <div class="cpg-bar">
      <span class="cpg-sum">已選 {{ picked.length }} / {{ pages.length }} 頁</span>
      <button type="button" class="mac-btn mac-btn--sm" :disabled="disabled" @click="toggleAll">{{ all ? '全不選' : '全選' }}</button>
    </div>
    <div class="cpg-grid">
      <div v-for="n in pages" :key="n" class="cpg-page" :class="{ 'is-on': set.has(n) }">
        <button type="button" class="cpg-main" role="checkbox" :aria-checked="set.has(n)" :aria-label="`第 ${n} 頁`" @click="toggle(n, $event)">
          <span class="cpg-thumb"><img v-if="thumbs[n]" :src="thumbs[n].url" alt="" /></span>
          <span class="cpg-check"><McIcon v-if="set.has(n)" :d="mdiCheck" :size="14" /></span>
          <span class="cpg-meta">第 {{ n }} 頁<span v-if="counts[n]" class="cpg-count">{{ counts[n] }} 格</span></span>
        </button>
        <button type="button" class="cpg-mag" title="放大" :aria-label="`放大第 ${n} 頁`" @click="viewing = n"><McIcon :d="mdiMagnifyPlusOutline" :size="17" /></button>
      </div>
    </div>
    <ContractPrintPageViewer
      v-if="viewing"
      :pdf="pdf"
      :n="viewing"
      :label="`第 ${viewing} 頁`"
      :has-prev="viewAt > 0"
      :has-next="viewAt < pages.length - 1"
      @close="viewing = 0"
      @prev="step(-1)"
      @next="step(1)"
    >
      <button class="mac-btn" :class="{ 'mac-btn--primary': !set.has(viewing) }" :disabled="disabled" @click="toggle(viewing, $event)">
        {{ set.has(viewing) ? '取消選取' : '選取這一頁' }}
      </button>
    </ContractPrintPageViewer>
  </div>
</template>

<style scoped>
.cpg { display: flex; flex-direction: column; min-height: 0; }
.cpg-bar { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 10px 0; }
.cpg-sum { font-size: 12.5px; font-weight: 600; color: #6e6e73; }
.cpg-grid {
  flex: 1; min-height: 160px; overflow-y: auto; padding: 12px; border-radius: 10px; background: #f0f0f3;
  display: grid; grid-template-columns: repeat(auto-fill, minmax(108px, 1fr)); grid-auto-rows: max-content; align-content: start; gap: 12px;
}
.cpg-page {
  position: relative; border-radius: 8px; overflow: hidden; background: #fff; color: #1d1d1f;
  box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.12);
}
.cpg-main { display: flex; flex-direction: column; width: 100%; padding: 0; border: 0; background: transparent; cursor: pointer; font: inherit; color: inherit; text-align: left; }
.cpg-mag {
  position: absolute; right: 6px; bottom: 34px; display: grid; place-items: center; width: 30px; height: 30px; padding: 0; border: 0; border-radius: 50%;
  background: rgba(255, 255, 255, 0.95); box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.15), 0 1px 4px rgba(0, 0, 0, 0.18); color: #1d1d1f; cursor: zoom-in;
}
.cpg-mag:hover { color: #0071e3; }
.cpg-page.is-on { box-shadow: 0 0 0 2px #0071e3; }
.cpg-main:focus-visible { outline: 3px solid rgba(0, 113, 227, 0.35); outline-offset: -3px; }
.cpg-thumb { position: relative; display: block; padding-top: 141.4%; background: #ececf0; }
.cpg-thumb img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; background: #fff; }
.cpg-page:not(.is-on) .cpg-thumb img { opacity: 0.45; }
.cpg-check {
  position: absolute; top: 6px; right: 6px; display: grid; place-items: center; width: 20px; height: 20px; border-radius: 50%;
  background: rgba(255, 255, 255, 0.9); box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.25); color: #fff;
}
.is-on .cpg-check { background: #0071e3; box-shadow: none; }
.cpg-meta { display: flex; justify-content: space-between; gap: 6px; padding: 5px 8px; font-size: 12px; }
.cpg-count { color: #0071e3; font-size: 11.5px; font-weight: 600; }
</style>
