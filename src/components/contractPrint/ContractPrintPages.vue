<script setup>
// 合約套印：頁面管理——插入（PDF／空白頁／其他範本）、複製、拖曳排序、刪除／還原。
// 這裡只整理頁面清單，按儲存才由編輯器重組 PDF；原有頁面刪除後仍保留在 PDF 裡，可以還原。
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import draggable from 'vuedraggable'
import { mdiArrowLeft, mdiArrowRight, mdiClose, mdiContentCopy, mdiFileDocumentPlusOutline, mdiFilePdfBox, mdiFilePlusOutline, mdiMagnifyPlusOutline, mdiRestore, mdiTrashCanOutline } from '@mdi/js'
import McIcon from './McIcon.js'
import ContractPrintPagePicker from './ContractPrintPagePicker.vue'
import ContractPrintPageViewer from './ContractPrintPageViewer.vue'
import { pageThumb } from '@/utils/contractPrint/pdfjsLoader.js'
import { structureChanged } from '@/utils/contractPrint/pages.js'

const props = defineProps({
  pdf: { type: Object, required: true }, // pdfjs 文件
  removed: { type: Array, default: () => [] }, // 目前已刪除的頁碼
  objects: { type: Array, default: () => [] }, // 範本物件（顯示各頁有幾格）
  current: { type: Number, default: 1 }, // 編輯器目前那一頁：預設插在它後面
  projectId: { type: String, default: '' },
  templateId: { type: String, default: '' },
  busy: Boolean,
  error: { type: String, default: '' },
})
const emit = defineEmits(['close', 'save'])

const total = props.pdf.numPages
let seq = 0
const newKey = () => `new-${++seq}`
// src＋n＝縮圖與內容的來源頁；origin＝原範本的第幾頁（物件跟著搬）；objects＝插入的頁自帶的物件
const items = ref(Array.from({ length: total }, (_, i) => ({ key: `p${i + 1}`, src: 'doc', n: i + 1, origin: i + 1, removed: props.removed.includes(i + 1) })))
const thumbs = reactive({}) // key → { url, w, h }
const sources = new Map([['doc', { pdf: props.pdf }]])
const objectsOf = (n) => props.objects.filter((o) => o.page === n)
const cells = (it) => (it.origin ? objectsOf(it.origin) : it.objects || []).filter((o) => !o.todo).length

/** 頁碼只算沒刪除的頁，和編輯器上的頁碼一致 */
const numbers = computed(() => {
  const map = {}
  let i = 0
  for (const it of items.value) if (!it.removed) map[it.key] = ++i
  return map
})
const keptCount = computed(() => Object.keys(numbers.value).length)
const hiddenCells = computed(() => items.value.reduce((s, it) => s + (it.removed ? cells(it) : 0), 0))
const changed = computed(
  () => structureChanged(items.value, total) || items.value.some((it) => !!it.removed !== props.removed.includes(it.origin)),
)

// ── 插入位置：在哪一頁之後（''＝最前面） ──
const anchor = ref(`p${props.current}`)
const anchors = computed(() => items.value.filter((it) => !it.removed || it.key === anchor.value))
function insert(list) {
  const at = items.value.findIndex((it) => it.key === anchor.value) + 1
  items.value.splice(at, 0, ...list)
  anchor.value = list.at(-1).key
}

async function addBlank() {
  const i = Math.max(0, items.value.findIndex((it) => it.key === anchor.value))
  const near = items.value[i]
  let size = near.blank || thumbs[near.key]
  if (!size) {
    const vp = (await sources.get(near.src).pdf.getPage(near.n)).getViewport({ scale: 1 })
    size = { w: vp.width, h: vp.height }
  }
  insert([{ key: newKey(), blank: { w: size.w, h: size.h } }])
}
function copyPage(it) {
  const { blank, src, n } = it
  const copy = { key: newKey(), ...(blank ? { blank } : { src, n }), objects: it.origin ? objectsOf(it.origin) : it.objects || [], detect: !!it.detect }
  if (thumbs[it.key]) thumbs[copy.key] = thumbs[it.key]
  items.value.splice(items.value.indexOf(it) + 1, 0, copy)
}
function toggleRemove(it) {
  if (!it.removed && keptCount.value <= 1) return // 至少保留一頁
  if (it.origin) it.removed = !it.removed
  else items.value = items.value.filter((x) => x !== it) // 剛插入的頁直接拿掉
  if (!items.value.some((x) => x.key === anchor.value)) anchor.value = items.value.at(-1).key
}

// ── 放大檢視：點縮圖開啟，在裡面也能翻頁、移動、複製、刪除 ──
const viewKey = ref('')
const viewAt = computed(() => items.value.findIndex((it) => it.key === viewKey.value))
const viewing = computed(() => items.value[viewAt.value] || null)
const pageName = (it) => (it.removed ? '已刪除的頁' : `第 ${numbers.value[it.key]} 頁`)
function openView(it) {
  if (props.busy || !it) return
  viewKey.value = it.key
  if (!it.removed) anchor.value = it.key // 看過的頁當作插入位置
}
const step = (d) => openView(items.value[viewAt.value + d])
function move(d) {
  const from = viewAt.value
  const to = from + d
  if (to < 0 || to >= items.value.length) return
  const list = [...items.value]
  list.splice(to, 0, ...list.splice(from, 1))
  items.value = list
}
function copyViewing() {
  copyPage(viewing.value)
  step(1) // 看複製出來的那一頁
}
function removeViewing() {
  const at = viewAt.value
  toggleRemove(viewing.value)
  // 剛插入的頁會直接拿掉：接著看下一頁
  if (!viewing.value) openView(items.value[Math.min(at, items.value.length - 1)])
}

// ── 從 PDF／其他範本挑頁 ──
const fileEl = ref(null)
const picker = ref(null) // { file } | {}
function onFile(e) {
  const file = e.target.files?.[0]
  e.target.value = ''
  if (file) picker.value = { file }
}
function onAdd({ source, pages, detect }) {
  const old = sources.get(source.key)
  if (old) source.pdf.destroy()
  else sources.set(source.key, source)
  insert(pages.map((p) => ({ key: newKey(), src: source.key, n: p.n, objects: p.objects, detect })))
  picker.value = null
}

// ── 縮圖 ──
let alive = true
let running = false
async function loadThumbs() {
  if (running) return
  running = true
  const failed = new Set()
  for (;;) {
    const it = items.value.find((x) => !x.blank && !thumbs[x.key] && !failed.has(x.key))
    if (!it || !alive) break
    const t = await pageThumb(sources.get(it.src).pdf, it.n).catch(() => null)
    if (t) thumbs[it.key] = t
    else failed.add(it.key)
  }
  running = false
}
watch(() => items.value.length, loadThumbs, { immediate: true })
onBeforeUnmount(() => {
  alive = false
  for (const [key, s] of sources) if (key !== 'doc') s.pdf.destroy()
})

function save() {
  const bytes = {}
  for (const [key, s] of sources) if (key !== 'doc') bytes[key] = s.bytes
  emit('save', { entries: items.value.map(({ key, ...it }) => it), sources: bytes })
}
</script>

<template>
  <div class="cpp-mask" @pointerdown.self="!busy && emit('close')">
    <div class="cpp mac-sheet" role="dialog" aria-label="頁面">
      <div class="mac-sheet-head">
        頁面
        <span class="cpp-sum">共 {{ keptCount }} 頁</span>
        <button class="mac-sheet-close" title="關閉" :disabled="busy" @click="emit('close')"><McIcon :d="mdiClose" /></button>
      </div>
      <div class="cpp-tools">
        <label class="cpp-pos">
          插入到
          <select v-model="anchor" class="mac-form-input mac-form-select" :disabled="busy">
            <option value="">最前面</option>
            <option v-for="it in anchors" :key="it.key" :value="it.key">{{ it.removed ? '已刪除的頁之後' : `第 ${numbers[it.key]} 頁之後` }}</option>
          </select>
        </label>
        <button class="mac-btn" :disabled="busy" @click="fileEl.click()"><McIcon :d="mdiFilePdfBox" />PDF</button>
        <button class="mac-btn" :disabled="busy" @click="addBlank"><McIcon :d="mdiFilePlusOutline" />空白頁</button>
        <button class="mac-btn" :disabled="busy" @click="picker = {}"><McIcon :d="mdiFileDocumentPlusOutline" />其他範本</button>
        <input ref="fileEl" type="file" accept="application/pdf" hidden @change="onFile" />
      </div>
      <draggable
        v-model="items"
        item-key="key"
        class="cpp-grid"
        :animation="150"
        :delay="180"
        :delay-on-touch-only="true"
        :force-fallback="true"
        :fallback-tolerance="4"
        :disabled="busy"
        ghost-class="is-ghost"
      >
        <template #item="{ element: it }">
          <div class="cpp-page" :class="{ 'is-removed': it.removed, 'is-anchor': anchor === it.key }" >
            <div class="cpp-thumb" role="button" tabindex="0" :aria-label="`放大${pageName(it)}`" title="放大" @click="openView(it)" @keydown.enter.prevent="openView(it)">
              <img v-if="thumbs[it.key]" :src="thumbs[it.key].url" alt="" draggable="false" />
              <span v-if="it.removed" class="cpp-badge">已刪除</span>
              <span v-else-if="!it.origin" class="cpp-new">新</span>
              <span class="cpp-mag"><McIcon :d="mdiMagnifyPlusOutline" :size="17" /></span>
            </div>
            <div class="cpp-meta">
              <span class="cpp-no">{{ it.removed ? '—' : `第 ${numbers[it.key]} 頁` }}</span>
              <span v-if="cells(it)" class="cpp-count">{{ cells(it) }} 格</span>
              <span class="cpp-acts">
                <button v-if="!it.removed" type="button" title="複製" aria-label="複製" :disabled="busy" @click.stop="copyPage(it)"><McIcon :d="mdiContentCopy" :size="15" /></button>
                <button
                  type="button"
                  :class="{ 'is-del': !it.removed }"
                  :title="it.removed ? '還原' : '刪除'"
                  :aria-label="it.removed ? '還原' : '刪除'"
                  :disabled="busy || (!it.removed && keptCount <= 1)"
                  @click.stop="toggleRemove(it)"
                >
                  <McIcon :d="it.removed ? mdiRestore : mdiTrashCanOutline" :size="16" />
                </button>
              </span>
            </div>
          </div>
        </template>
      </draggable>
      <div class="mac-sheet-foot">
        <span v-if="error" class="cpp-err">{{ error }}</span>
        <span v-else-if="hiddenCells" class="cpp-warn">刪除的頁面上有 {{ hiddenCells }} 格欄位，會一起隱藏</span>
        <span class="mac-spacer" />
        <button class="mac-btn" :disabled="busy" @click="emit('close')">取消</button>
        <button class="mac-btn mac-btn--primary" :disabled="!changed || busy" @click="save">{{ busy ? '儲存中…' : '儲存' }}</button>
      </div>
    </div>
    <ContractPrintPagePicker
      v-if="picker"
      :file="picker.file"
      :project-id="projectId"
      :exclude-id="templateId"
      @close="picker = null"
      @add="onAdd"
    />
    <ContractPrintPageViewer
      v-if="viewing"
      :pdf="viewing.blank ? null : sources.get(viewing.src).pdf"
      :n="viewing.n"
      :blank="viewing.blank"
      :label="`${pageName(viewing)}${cells(viewing) ? `・${cells(viewing)} 格` : ''}`"
      :badge="viewing.removed ? '已刪除' : ''"
      :has-prev="viewAt > 0"
      :has-next="viewAt < items.length - 1"
      @close="viewKey = ''"
      @prev="step(-1)"
      @next="step(1)"
    >
      <button class="mac-btn" :disabled="viewAt <= 0" @click="move(-1)"><McIcon :d="mdiArrowLeft" />往前移</button>
      <button class="mac-btn" :disabled="viewAt >= items.length - 1" @click="move(1)">往後移<McIcon :d="mdiArrowRight" /></button>
      <button v-if="!viewing.removed" class="mac-btn" @click="copyViewing"><McIcon :d="mdiContentCopy" :size="16" />複製</button>
      <button v-if="viewing.removed" class="mac-btn" @click="removeViewing"><McIcon :d="mdiRestore" />還原</button>
      <button v-else class="mac-btn mac-btn--danger" :disabled="keptCount <= 1" @click="removeViewing"><McIcon :d="mdiTrashCanOutline" />刪除</button>
    </ContractPrintPageViewer>
  </div>
</template>

<style scoped>
.cpp-mask { position: fixed; inset: 0; z-index: 3000; display: grid; place-items: center; padding: 16px; background: rgba(0, 0, 0, 0.25); }
.cpp { display: flex; flex-direction: column; width: min(980px, 100%); max-height: min(860px, 100%); background: #fff; box-shadow: 0 20px 60px rgba(0, 0, 0, 0.3); }
.cpp, .cpp :deep(*) { box-sizing: border-box; }
.cpp-sum { margin-left: 4px; font-size: 12.5px; font-weight: 500; color: #6e6e73; }
.cpp-tools { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 10px 16px; border-bottom: 1px solid #ececf0; }
.cpp-tools .mac-btn svg { color: #6e6e73; }
.cpp-pos { display: inline-flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 600; color: #1d1d1f; white-space: nowrap; }
.cpp-pos .mac-form-select { width: 150px; font-weight: 400; }
.cpp-grid {
  flex: 1; min-height: 0; overflow-y: auto; padding: 16px;
  display: grid; grid-template-columns: repeat(auto-fill, minmax(132px, 1fr)); grid-auto-rows: max-content; align-content: start; gap: 14px;
  background: #f5f5f7;
}
.cpp-page {
  position: relative; display: flex; flex-direction: column; border-radius: 10px;
  background: #fff; cursor: grab; color: #1d1d1f; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;
  box-shadow: 0 0.5px 1px rgba(0, 0, 0, 0.12), 0 0 0 0.5px rgba(0, 0, 0, 0.06);
  transition: box-shadow 0.12s;
}
.cpp-page:hover { box-shadow: 0 2px 10px rgba(0, 0, 0, 0.14), 0 0 0 0.5px rgba(0, 0, 0, 0.08); }
/* 插入位置：這一頁右側的藍線 */
.cpp-page.is-anchor::after { content: ''; position: absolute; top: 0; bottom: 0; right: -8.5px; width: 3px; border-radius: 2px; background: #0071e3; }
.cpp-page.is-ghost { opacity: 0.35; }
.cpp-thumb { position: relative; flex: none; padding-top: 141.4%; background: #fff; border-radius: 10px 10px 0 0; overflow: hidden; border-bottom: 1px solid #ececf0; }
.cpp-thumb img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; }
.cpp-page.is-removed .cpp-thumb img { opacity: 0.25; }
.cpp-thumb { cursor: zoom-in; }
.cpp-thumb:focus-visible { outline: 3px solid rgba(0, 113, 227, 0.45); outline-offset: -3px; }
.cpp-mag {
  position: absolute; right: 6px; bottom: 6px; display: grid; place-items: center; width: 28px; height: 28px; border-radius: 50%;
  background: rgba(255, 255, 255, 0.95); box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.15), 0 1px 4px rgba(0, 0, 0, 0.18); color: #1d1d1f;
}
.cpp-badge {
  position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%);
  padding: 3px 10px; border-radius: 10px; background: #d62d20; color: #fff; font-size: 12px; font-weight: 600; white-space: nowrap;
}
.cpp-new { position: absolute; top: 6px; left: 6px; padding: 1px 7px; border-radius: 8px; background: #0071e3; color: #fff; font-size: 11px; font-weight: 600; }
.cpp-meta { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: 2px 6px; padding: 5px 6px 5px 8px; font-size: 12.5px; }
.cpp-no { white-space: nowrap; }
.cpp-count { color: #0071e3; font-size: 11.5px; font-weight: 600; white-space: nowrap; }
.cpp-acts { margin-left: auto; display: inline-flex; gap: 2px; }
.cpp-acts button { display: inline-grid; place-items: center; width: 24px; height: 24px; padding: 0; border: 0; border-radius: 6px; background: transparent; color: #6e6e73; cursor: pointer; }
.cpp-acts button:hover:not(:disabled) { background: rgba(0, 0, 0, 0.06); color: #0071e3; }
.cpp-acts button.is-del:hover:not(:disabled) { color: #d62d20; }
.cpp-acts button:disabled { opacity: 0.35; cursor: default; }
.is-removed .cpp-acts button { color: #0071e3; }
.cpp-warn { font-size: 12.5px; color: #b25f00; }
.cpp-err { font-size: 12.5px; color: #d62d20; }
@media (max-width: 600px) {
  .cpp-mask { padding: 8px; }
  .cpp-pos { flex: 1 1 100%; }
  .cpp-pos .mac-form-select { flex: 1; width: auto; }
  .cpp-tools .mac-btn { flex: 1; justify-content: center; }
  .cpp-acts button { width: 30px; height: 30px; }
}
</style>
