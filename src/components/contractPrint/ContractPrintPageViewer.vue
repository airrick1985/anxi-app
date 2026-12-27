<script setup>
// 合約套印：放大檢視一頁。翻頁、縮放在這裡；刪除、選取等動作由使用的地方放進 slot。
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { mdiChevronLeft, mdiChevronRight, mdiClose, mdiMinus, mdiPlus } from '@mdi/js'
import McIcon from './McIcon.js'

const props = defineProps({
  pdf: { type: Object, default: null }, // pdfjs 文件；空白頁不用給
  n: { type: Number, default: 1 }, // 第幾頁
  blank: { type: Object, default: null }, // 空白頁尺寸 { w, h }
  label: { type: String, default: '' },
  badge: { type: String, default: '' }, // 蓋在頁面上的標示（已刪除）
  hasPrev: Boolean,
  hasNext: Boolean,
})
const emit = defineEmits(['close', 'prev', 'next'])

const MAX_ZOOM = 5
const rootEl = ref(null)
const stageEl = ref(null)
const canvasEl = ref(null)
const size = ref(null) // 頁面尺寸（pt）
const stage = ref({ w: 0, h: 0 })
const zoom = ref(1) // 1＝整頁剛好放進畫面
const failed = ref(false)

const fit = computed(() => (size.value ? Math.max(0.05, Math.min((stage.value.w - 32) / size.value.w, (stage.value.h - 32) / size.value.h)) : 1))
const scale = computed(() => fit.value * zoom.value)
const box = computed(() => (size.value ? { width: `${size.value.w * scale.value}px`, height: `${size.value.h * scale.value}px` } : null))

/** 縮放時讓畫面中心（或滑鼠位置）的內容停在原地 */
async function setZoom(next, at) {
  const el = stageEl.value
  const z = Math.min(MAX_ZOOM, Math.max(1, next))
  if (!el || z === zoom.value) return
  const r = el.getBoundingClientRect()
  const px = at ? at.clientX - r.left : r.width / 2
  const py = at ? at.clientY - r.top : r.height / 2
  const fx = (el.scrollLeft + px) / el.scrollWidth
  const fy = (el.scrollTop + py) / el.scrollHeight
  zoom.value = z
  await nextTick()
  el.scrollLeft = fx * el.scrollWidth - px
  el.scrollTop = fy * el.scrollHeight - py
}
const toggleZoom = (e) => setZoom(zoom.value > 1 ? 1 : 2, e)
function onWheel(e) {
  if (!e.ctrlKey && !e.metaKey) return
  e.preventDefault()
  setZoom(zoom.value * Math.exp(-e.deltaY / 200), e)
}

// ── 繪製：先沿用舊圖放大，停手後再畫清楚的 ──
let seq = 0
let task = null
let timer = 0
async function render(fresh) {
  const id = ++seq
  clearTimeout(timer)
  task?.cancel()
  failed.value = false
  if (fresh && canvasEl.value) canvasEl.value.width = 0
  if (props.blank) {
    size.value = { w: props.blank.w, h: props.blank.h }
    return
  }
  if (!props.pdf) return
  try {
    const page = await props.pdf.getPage(props.n)
    const base = page.getViewport({ scale: 1 })
    if (id !== seq) return
    size.value = { w: base.width, h: base.height }
    let s = scale.value * (window.devicePixelRatio || 1)
    const px = base.width * base.height * s * s
    if (px > 24e6) s *= Math.sqrt(24e6 / px)
    const viewport = page.getViewport({ scale: s })
    const off = document.createElement('canvas')
    off.width = Math.ceil(viewport.width)
    off.height = Math.ceil(viewport.height)
    task = page.render({ canvasContext: off.getContext('2d'), viewport })
    await task.promise
    if (id !== seq || !canvasEl.value) return
    canvasEl.value.width = off.width
    canvasEl.value.height = off.height
    canvasEl.value.getContext('2d').drawImage(off, 0, 0)
  } catch (e) {
    if (id === seq && e?.name !== 'RenderingCancelledException') {
      console.error(e)
      failed.value = true
    }
  }
}
watch(() => [props.pdf, props.n, props.blank], () => {
  zoom.value = 1
  render(true)
})
watch(scale, () => {
  clearTimeout(timer)
  timer = setTimeout(() => render(false), 160)
})

function onKey(e) {
  const act = {
    Escape: () => emit('close'),
    ArrowLeft: () => props.hasPrev && emit('prev'),
    ArrowRight: () => props.hasNext && emit('next'),
    '+': () => setZoom(zoom.value * 1.25),
    '=': () => setZoom(zoom.value * 1.25),
    '-': () => setZoom(zoom.value / 1.25),
  }[e.key]
  if (!act) return
  e.preventDefault()
  e.stopPropagation()
  act()
}

let ro = null
onMounted(() => {
  const measure = () => (stage.value = { w: stageEl.value.clientWidth, h: stageEl.value.clientHeight })
  // 量外框（不受捲軸影響），避免放大後捲軸出現又改變尺寸
  ro = new ResizeObserver(() => stageEl.value && (stage.value = { w: stageEl.value.offsetWidth, h: stageEl.value.offsetHeight }))
  ro.observe(stageEl.value)
  measure()
  render(true)
  rootEl.value.focus({ preventScroll: true })
})
onBeforeUnmount(() => {
  seq++
  clearTimeout(timer)
  task?.cancel()
  ro?.disconnect()
})
</script>

<template>
  <div ref="rootEl" class="cpv" role="dialog" aria-label="放大檢視" tabindex="-1" @keydown="onKey" @click.stop @pointerdown.stop>
    <header class="cpv-bar">
      <span class="cpv-label">{{ label }}</span>
      <span class="cpv-zoom">
        <button class="mac-icon-btn" title="縮小" aria-label="縮小" :disabled="zoom <= 1" @click="setZoom(zoom / 1.25)"><McIcon :d="mdiMinus" /></button>
        <button class="cpv-pct" title="整頁" @click="setZoom(1)">{{ Math.round(zoom * 100) }}%</button>
        <button class="mac-icon-btn" title="放大" aria-label="放大" :disabled="zoom >= MAX_ZOOM" @click="setZoom(zoom * 1.25)"><McIcon :d="mdiPlus" /></button>
      </span>
      <button class="mac-icon-btn cpv-close" title="關閉放大" aria-label="關閉放大" @click="emit('close')"><McIcon :d="mdiClose" /></button>
    </header>
    <div class="cpv-body">
      <div ref="stageEl" class="cpv-stage" @wheel="onWheel">
        <div v-if="failed" class="cpv-fail">這一頁無法顯示</div>
        <div v-else class="cpv-page" :class="{ 'is-off': badge, 'is-zoomed': zoom > 1 }" :style="box" @dblclick="toggleZoom">
          <canvas v-show="!blank" ref="canvasEl" />
        </div>
      </div>
      <span v-if="badge" class="cpv-badge">{{ badge }}</span>
      <button class="cpv-nav is-prev" title="上一頁" aria-label="上一頁" :disabled="!hasPrev" @click="emit('prev')"><McIcon :d="mdiChevronLeft" :size="26" /></button>
      <button class="cpv-nav is-next" title="下一頁" aria-label="下一頁" :disabled="!hasNext" @click="emit('next')"><McIcon :d="mdiChevronRight" :size="26" /></button>
    </div>
    <footer v-if="$slots.default" class="cpv-acts"><slot /></footer>
  </div>
</template>

<style scoped>
.cpv { position: fixed; inset: 0; z-index: 3200; display: flex; flex-direction: column; background: #e4e4e8; color: #1d1d1f; outline: none; }
.cpv, .cpv :deep(*) { box-sizing: border-box; }
.cpv-bar { flex: none; display: flex; align-items: center; gap: 12px; padding: 10px 14px; background: #f5f5f7; border-bottom: 1px solid rgba(0, 0, 0, 0.1); }
.cpv-label { flex: 1 1 0; min-width: 0; font-size: 14px; font-weight: 600; }
.cpv-zoom { display: inline-flex; align-items: center; gap: 4px; }
.cpv-bar .mac-icon-btn { width: 32px; height: 32px; }
.cpv-bar .mac-icon-btn:disabled { opacity: 0.35; cursor: default; }
.cpv-pct { min-width: 56px; height: 28px; border: 0; border-radius: 6px; background: transparent; font: inherit; font-size: 13px; font-variant-numeric: tabular-nums; color: #1d1d1f; cursor: pointer; }
.cpv-pct:hover { background: rgba(0, 0, 0, 0.06); }
.cpv-close { margin-left: auto; }
.cpv-zoom + .cpv-close { margin-left: 0; }
.cpv-body { position: relative; flex: 1; min-height: 0; }
.cpv-stage { position: absolute; inset: 0; overflow: auto; display: flex; padding: 16px; }
.cpv-page { position: relative; flex: none; margin: auto; background: #fff; box-shadow: 0 1px 8px rgba(0, 0, 0, 0.22); cursor: zoom-in; }
.cpv-page.is-zoomed { cursor: zoom-out; }
.cpv-page canvas { display: block; width: 100%; height: 100%; }
.cpv-page.is-off canvas { opacity: 0.3; }
.cpv-fail { margin: auto; font-size: 14px; color: #6e6e73; }
.cpv-badge {
  position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); pointer-events: none;
  padding: 6px 18px; border-radius: 16px; background: #d62d20; color: #fff; font-size: 15px; font-weight: 600; white-space: nowrap;
}
.cpv-nav {
  position: absolute; top: 50%; transform: translateY(-50%); display: grid; place-items: center; width: 44px; height: 44px; padding: 0;
  border: 0; border-radius: 50%; background: rgba(255, 255, 255, 0.92); box-shadow: 0 1px 6px rgba(0, 0, 0, 0.22); color: #1d1d1f; cursor: pointer;
}
.cpv-nav.is-prev { left: 14px; }
.cpv-nav.is-next { right: 14px; }
.cpv-nav:disabled { opacity: 0; pointer-events: none; }
.cpv-acts {
  flex: none; display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; padding: 10px 14px calc(10px + env(safe-area-inset-bottom));
  background: #f5f5f7; border-top: 1px solid rgba(0, 0, 0, 0.1);
}
@media (max-width: 600px) {
  .cpv-nav { top: auto; bottom: 14px; transform: none; }
}
</style>
