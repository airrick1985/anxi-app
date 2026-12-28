<!-- 中央帶文字的 QR Code 編輯器：點文字修改（Enter 換行）、拖角落或滑桿縮放，並實際解碼確認掃得到 -->
<template>
  <div class="qle">
    <div class="qle-preview">
      <div ref="stageRef" class="qle-stage" :class="{ 'is-empty': !url }" :style="{ flexBasis: `${size}px` }">
        <template v-if="url && !loading">
          <img v-if="previewUrl" :src="previewUrl" class="qle-qr" :alt="alt" draggable="false" />

          <template v-if="!readonly">
            <textarea
              v-if="editing"
              ref="editRef"
              class="qle-edit"
              :value="draft"
              :style="editStyle"
              :maxlength="QR_LABEL_MAX_CHARS"
              spellcheck="false"
              aria-label="中央文字"
              @input="onEditInput"
              @blur="finishEdit"
              @keydown.esc.stop.prevent="cancelEdit"
              @keydown.meta.enter.prevent="$event.target.blur()"
              @keydown.ctrl.enter.prevent="$event.target.blur()"
            ></textarea>

            <div v-else-if="box" class="qle-label" :class="{ 'is-resizing': resizing }" :style="labelStyle">
              <button type="button" class="qle-label-hit" title="點一下修改文字" aria-label="修改中央文字" @click="startEdit"></button>
              <span
                v-for="c in CORNERS"
                :key="c"
                class="qle-handle"
                :class="`qle-handle--${c}`"
                title="拖曳調整大小"
                @pointerdown.stop.prevent="startResize"
              ></span>
            </div>

            <button v-else type="button" class="mac-btn mac-btn--sm qle-add" @click="startEdit">
              <v-icon size="15">mdi-plus</v-icon>文字
            </button>
          </template>
        </template>
        <v-progress-circular v-else-if="loading" indeterminate size="28" width="3" color="#8e8e93" />
        <v-icon v-else size="56" color="#c7c7cc">mdi-qrcode</v-icon>
      </div>
      <slot />
    </div>
    <slot name="bar" />

    <template v-if="url && !loading && !readonly">
      <div class="qle-tools">
        <button type="button" class="mac-icon-btn" title="縮小文字" aria-label="縮小文字" :disabled="!box" @click="nudge(-1)">
          <v-icon size="18">mdi-format-font-size-decrease</v-icon>
        </button>
        <input
          type="range"
          class="qle-range"
          :min="QR_FONT_MIN"
          :max="QR_FONT_MAX"
          step="0.001"
          :value="currentRatio"
          :disabled="!box"
          aria-label="文字大小"
          @input="setRatio(Number($event.target.value))"
        />
        <button type="button" class="mac-icon-btn" title="放大文字" aria-label="放大文字" :disabled="!box" @click="nudge(1)">
          <v-icon size="18">mdi-format-font-size-increase</v-icon>
        </button>
        <span v-if="printMm" class="qle-pt">{{ box ? `${toPt(currentRatio)} pt` : '' }}</span>
        <button type="button" class="mac-btn mac-btn--sm" :class="{ 'is-active': !label.fontRatio }" :disabled="!box" @click="setAuto">自動</button>
      </div>
      <div v-if="label.custom" class="qle-restore">
        <button type="button" class="mac-link-btn" @click="restoreName">還原為建案名稱</button>
      </div>
    </template>
  </div>
</template>

<script setup>
import { ref, reactive, computed, watch, nextTick, onBeforeUnmount } from 'vue';
import {
  fitIntroQr,
  drawIntroQr,
  measureIntroLabel,
  QR_FONT_MIN,
  QR_FONT_MAX,
  QR_LABEL_FONT,
  QR_LABEL_COLOR,
  QR_LABEL_LINE_HEIGHT,
  QR_LABEL_MAX_CHARS,
} from '@/utils/quoteQrCode';

const props = defineProps({
  url: { type: String, default: '' },
  name: { type: String, default: '' }, // 預設文字（建案名稱）
  label: { type: Object, required: true }, // { custom, text, fontRatio }：text 只在 custom 時使用；fontRatio 為 null 表示自動大小
  loading: { type: Boolean, default: false },
  readonly: { type: Boolean, default: false }, // 只顯示，不能改文字
  color: { type: String, default: QR_LABEL_COLOR },
  size: { type: Number, default: 290 },
  printMm: { type: Number, default: 0 }, // 有固定列印尺寸時，顯示列印後的字級
  alt: { type: String, default: 'QR Code 預覽' },
});
// state：{ image, limited, verified, settled }；cleared：編輯後沒有留下文字
const emit = defineEmits(['update:label', 'state', 'cleared', 'error']);

const PREVIEW_SIZE = 640;
const CORNERS = ['nw', 'ne', 'sw', 'se'];

// 拖曳時連續修改，不等父層把新值傳回來
const label = reactive({ custom: false, text: '', fontRatio: null });
watch(() => props.label, (v) => {
  if (v.custom === label.custom && v.text === label.text && v.fontRatio === label.fontRatio) return;
  Object.assign(label, { custom: !!v.custom, text: v.text || '', fontRatio: v.fontRatio || null });
  refresh();
}, { deep: true });
function setLabel(patch) {
  Object.assign(label, patch);
  emit('update:label', { ...label });
}
const currentLabel = computed(() => ({
  custom: label.custom,
  text: label.custom ? label.text : props.name,
  fontRatio: label.fontRatio,
  color: props.color,
}));

// ---------- 預覽 ----------
const stageRef = ref(null);
const previewUrl = ref('');
const image = ref('');
const fit = reactive({ version: 0, fontRatio: null, limited: false, verified: false });
const settled = ref(false);

// 尚未驗證完成前，先用上次的密度即時畫
const drawLabelData = computed(() => ({
  ...currentLabel.value,
  fontRatio: settled.value ? fit.fontRatio : currentLabel.value.fontRatio,
  version: fit.version || undefined,
}));
const box = computed(() => measureIntroLabel(drawLabelData.value));
const currentRatio = computed(() => box.value?.fontRatio || QR_FONT_MIN);
const toPt = ratio => ((ratio * props.printMm * 72) / 25.4).toFixed(1);

function paint() {
  if (!props.url) {
    previewUrl.value = '';
    image.value = '';
    return;
  }
  try {
    previewUrl.value = drawIntroQr(props.url, drawLabelData.value, PREVIEW_SIZE, { hideLabel: editing.value }).toDataURL('image/png');
    if (!editing.value) image.value = previewUrl.value;
  } catch (e) {
    console.error('[QrLabelEditor] 產生 QR Code 失敗:', e);
    previewUrl.value = '';
    image.value = '';
    emit('error', '網址太長，無法產生 QR Code');
  }
}

let seq = 0;
let settleTimer = null;
// 立即重畫，停下來再驗證能不能掃
function refresh(delay = 160) {
  seq += 1;
  settled.value = false;
  clearTimeout(settleTimer);
  paint();
  if (props.url) settleTimer = setTimeout(settle, delay);
}
async function settle() {
  clearTimeout(settleTimer);
  if (!props.url) return;
  const mine = seq;
  try {
    const result = await fitIntroQr(props.url, currentLabel.value);
    if (mine !== seq) return;
    Object.assign(fit, result);
    // 手動大小超過可掃描範圍：停在上限
    if (label.fontRatio && result.fontRatio) setLabel({ fontRatio: result.fontRatio });
    settled.value = true;
    paint();
  } catch (e) {
    if (mine !== seq) return;
    console.error('[QrLabelEditor] 驗證 QR Code 失敗:', e);
    Object.assign(fit, { limited: false, verified: false });
  }
}

// ---------- 大小 ----------
function setRatio(ratio) {
  setLabel({ fontRatio: Math.min(QR_FONT_MAX, Math.max(QR_FONT_MIN, ratio)) });
  refresh();
}
function nudge(direction) {
  setRatio(currentRatio.value + direction * 0.006);
}
function setAuto() {
  setLabel({ fontRatio: null });
  refresh(0);
}

const labelStyle = computed(() => ({
  width: `${box.value.w * 100}%`,
  height: `${box.value.h * 100}%`,
}));

// 拖角落：依離中心的距離等比縮放
const resizing = ref(false);
let stopResize = null;
function startResize(e) {
  const rect = stageRef.value.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const startDistance = Math.max(8, Math.hypot(e.clientX - cx, e.clientY - cy));
  const startRatio = currentRatio.value;
  resizing.value = true;
  const move = (ev) => setRatio(startRatio * (Math.hypot(ev.clientX - cx, ev.clientY - cy) / startDistance));
  const up = () => {
    stopResize?.();
    settle();
  };
  stopResize = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    resizing.value = false;
    stopResize = null;
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
}

// ---------- 文字 ----------
const editRef = ref(null);
const editing = ref(false);
const draft = ref('');
let beforeEdit = null;
const defaultText = computed(() =>
  (measureIntroLabel({ text: props.name, custom: false, fontRatio: null })?.lines || []).join('\n')
);

const editStyle = computed(() => {
  const stage = stageRef.value?.clientWidth || props.size;
  const b = box.value || { w: 0.24, h: 0.12, pad: 0.016, fontRatio: 0.08 };
  // 手機字級小於 16px 時 iOS 會自動放大畫面
  const fontSize = Math.max(16, b.fontRatio * stage);
  const k = fontSize / (b.fontRatio * stage);
  return {
    width: `${Math.max(b.w * stage * k + fontSize * 0.5, 56)}px`,
    height: `${Math.max(b.h * stage * k, fontSize * 1.5) + 4}px`,
    padding: `${b.pad * stage + 2}px 0`,
    fontSize: `${fontSize}px`,
    fontFamily: QR_LABEL_FONT,
    lineHeight: QR_LABEL_LINE_HEIGHT,
    color: props.color,
  };
});

// 編輯時以看到的斷行為準
function startEdit() {
  beforeEdit = { custom: label.custom, text: label.text };
  draft.value = (box.value?.lines || []).join('\n');
  editing.value = true;
  paint();
  nextTick(() => {
    editRef.value?.focus();
    editRef.value?.select();
  });
}
function onEditInput(e) {
  draft.value = e.target.value;
  applyText(draft.value);
}
// 與建案名稱相同就沿用建案名稱（之後改名會跟著變）
function applyText(text) {
  const same = [props.name.trim(), defaultText.value].includes(text.trim());
  setLabel({ custom: !same, text: same ? '' : text });
  refresh();
}
function finishEdit() {
  if (!editing.value) return;
  editing.value = false;
  setLabel({ text: label.text.trim() });
  refresh(0);
  if (label.custom && !label.text) emit('cleared');
}
function cancelEdit() {
  setLabel(beforeEdit);
  editing.value = false;
  refresh(0);
}
function restoreName() {
  editing.value = false;
  setLabel({ custom: false, text: '' });
  refresh(0);
}

// ---------- 載入與更新 ----------
watch(() => props.loading, (v) => {
  if (!v) return;
  editing.value = false;
  previewUrl.value = '';
  image.value = '';
});
watch(() => [props.url, props.name, props.loading], ([url], [oldUrl] = []) => {
  if (props.loading) return;
  if (url !== oldUrl) editing.value = false;
  refresh(url !== oldUrl ? 250 : 160);
});
watch(() => [image.value, fit.limited, fit.verified, settled.value], ([img, limited, verified, done]) => {
  emit('state', { image: img, limited, verified, settled: done });
});
Object.assign(label, { custom: !!props.label.custom, text: props.label.text || '', fontRatio: props.label.fontRatio || null });
if (!props.loading) refresh();

/** 立刻完成驗證，回傳確認過的圖 */
defineExpose({ settle: async () => { await settle(); return image.value; } });

onBeforeUnmount(() => {
  clearTimeout(settleTimer);
  stopResize?.();
});
</script>

<style scoped>
/* 預覽 */
.qle-preview { display: flex; align-items: flex-end; justify-content: center; gap: 18px; padding: 18px 14px 16px; }
.qle-stage {
  position: relative;
  flex: 0 1 290px;
  min-width: 0;
  aspect-ratio: 1;
  display: grid;
  place-content: center;
  border-radius: 8px;
  user-select: none;
  -webkit-user-select: none;
}
.qle-stage.is-empty { background: #f5f5f7; }
.qle-qr { position: absolute; inset: 0; width: 100%; height: 100%; display: block; -webkit-user-drag: none; }

/* 中央文字：虛線框＋四角控制點 */
.qle-label {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
}
.qle-label-hit {
  position: absolute;
  inset: -3px;
  padding: 0;
  border: 1.5px dashed rgba(0, 113, 227, 0.75);
  border-radius: 6px;
  background: transparent;
  cursor: text;
}
.qle-label-hit:hover { background: rgba(0, 113, 227, 0.07); border-style: solid; }
.qle-label-hit:focus-visible { outline: 3px solid rgba(0, 113, 227, 0.3); }
.qle-label.is-resizing .qle-label-hit { border-style: solid; }
.qle-handle { position: absolute; width: 30px; height: 30px; margin: -15px; touch-action: none; }
.qle-handle::after {
  content: '';
  position: absolute;
  inset: 9px;
  border: 2px solid #0071e3;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.25);
}
.qle-handle--nw { top: -3px; left: -3px; cursor: nwse-resize; }
.qle-handle--ne { top: -3px; right: -3px; cursor: nesw-resize; }
.qle-handle--sw { bottom: -3px; left: -3px; cursor: nesw-resize; }
.qle-handle--se { bottom: -3px; right: -3px; cursor: nwse-resize; }

.qle-edit {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  box-sizing: border-box;
  max-width: 100%;
  border: 2px solid #0071e3;
  border-radius: 8px;
  outline: none;
  background: #fff;
  box-shadow: 0 0 0 3px rgba(0, 113, 227, 0.22);
  font-weight: 700;
  text-align: center;
  white-space: pre;
  overflow: hidden;
  resize: none;
  user-select: text;
  -webkit-user-select: text;
}
.qle-add { position: relative; z-index: 1; color: #0071e3; box-shadow: 0 1px 6px rgba(0, 0, 0, 0.28), 0 0 0 0.5px rgba(0, 0, 0, 0.1); }
.qle-add .v-icon { color: #0071e3; }

/* 大小 */
.qle-tools { display: flex; align-items: center; gap: 8px; padding: 10px 14px; border-top: 1px solid #ececf0; }
.qle-tools .mac-icon-btn:disabled { opacity: 0.4; cursor: default; }
.qle-range {
  appearance: none;
  -webkit-appearance: none;
  flex: 1 1 auto;
  min-width: 60px;
  height: 4px;
  border-radius: 2px;
  background: rgba(0, 0, 0, 0.16);
  outline: none;
  cursor: pointer;
}
.qle-range:disabled { opacity: 0.5; cursor: default; }
.qle-range::-webkit-slider-thumb {
  -webkit-appearance: none;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.18), 0 1px 3px rgba(0, 0, 0, 0.25);
}
.qle-range::-moz-range-thumb {
  width: 18px;
  height: 18px;
  border: 0;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.18), 0 1px 3px rgba(0, 0, 0, 0.25);
}
.qle-range:focus-visible::-webkit-slider-thumb { box-shadow: 0 0 0 3px rgba(0, 113, 227, 0.35); }
.qle-pt { flex-shrink: 0; min-width: 46px; text-align: right; font-size: 12.5px; color: #6e6e73; font-variant-numeric: tabular-nums; }
.qle-restore { padding: 0 14px 10px; text-align: center; }

@media (max-width: 600px) {
  .qle-preview { gap: 12px; padding: 16px 12px 14px; }
  .qle-tools { gap: 6px; padding: 10px; }
}
</style>
