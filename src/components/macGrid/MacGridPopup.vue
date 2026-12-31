<template>
  <Teleport to="body">
    <div
      ref="panel"
      class="mg-popup"
      :class="{ 'is-menu': menu }"
      :style="pos"
      :role="menu ? 'menu' : 'dialog'"
      tabindex="-1"
      @keydown.esc.stop="emit('close', true)"
      @contextmenu.prevent
    ><slot></slot></div>
  </Teleport>
</template>

<script setup>
/** MacGrid 的浮層（篩選、選單）：貼著錨點顯示，超出畫面時往內收；點外面、Esc、視窗縮放時關閉 */
import { nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';

const props = defineProps({
  anchor: { type: Object, required: true }, // { x, y, w, h }（畫面座標；滑鼠位置則 w、h 為 0）
  menu: { type: Boolean, default: false },
});
const emit = defineEmits(['close']); // close(是否把焦點還給表格)

const GAP = 4;
const EDGE = 8;
const panel = ref(null);
const pos = reactive({ left: '0px', top: '0px', visibility: 'hidden' });

const place = () => {
  const el = panel.value;
  if (!el) return;
  const { x, y, h } = props.anchor;
  const w = el.offsetWidth;
  const height = el.offsetHeight;
  const below = y + h + GAP;
  const top = below + height <= window.innerHeight - EDGE ? below : Math.max(EDGE, Math.min(y - height - GAP, window.innerHeight - height - EDGE));
  pos.left = `${Math.max(EDGE, Math.min(x, window.innerWidth - w - EDGE))}px`;
  pos.top = `${top < EDGE ? EDGE : top}px`;
  pos.visibility = 'visible';
};

// 日曆等 Vuetify 浮層開在外面，點它們不算點外面
const inside = (t) => t instanceof Element && (panel.value?.contains(t) || t.closest('.v-overlay-container'));
const onPointerDown = (e) => { if (!inside(e.target)) emit('close', false); };
const onResize = () => emit('close', false);

let observer = null;
let frame = 0;
onMounted(() => {
  place();
  observer = new ResizeObserver(() => { cancelAnimationFrame(frame); frame = requestAnimationFrame(place); }); // 清單篩選後高度會變
  observer.observe(panel.value);
  document.addEventListener('pointerdown', onPointerDown, true);
  // 手機開鍵盤也會觸發 resize，只看寬度變化
  let width = window.innerWidth;
  resizeHandler = () => { if (window.innerWidth !== width) { width = window.innerWidth; onResize(); } };
  window.addEventListener('resize', resizeHandler);
});
let resizeHandler = null;
watch(() => props.anchor, () => nextTick(place));
onBeforeUnmount(() => {
  observer?.disconnect();
  cancelAnimationFrame(frame);
  document.removeEventListener('pointerdown', onPointerDown, true);
  window.removeEventListener('resize', resizeHandler);
});
</script>

<style>
/* 內容掛在 body，不用 scoped */
.mg-popup {
  position: fixed;
  z-index: 1990; /* 低於 Vuetify 浮層（2000 起），日曆才會在上面 */
  max-width: calc(100vw - 16px);
  max-height: calc(100vh - 16px);
  overflow: auto;
  outline: none;
  border-radius: 10px;
  background: #fff;
  box-shadow: 0 12px 34px rgba(0, 0, 0, 0.2), 0 0 0 0.5px rgba(0, 0, 0, 0.14);
  color: #1d1d1f;
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Helvetica Neue", "PingFang TC", "Noto Sans TC", sans-serif;
  font-size: 13px;
}
.mg-popup.is-menu { min-width: 190px; padding: 5px; }
.mg-menu-item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: 28px;
  padding: 3px 10px 3px 8px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  white-space: nowrap;
  cursor: pointer;
}
.mg-menu-item .v-icon { color: #6e6e73; }
.mg-menu-item:hover:not(:disabled),
.mg-menu-item:focus-visible { background: #0071e3; color: #fff; outline: none; }
.mg-menu-item:hover:not(:disabled) .v-icon,
.mg-menu-item:focus-visible .v-icon,
.mg-menu-item:hover:not(:disabled) .mg-menu-key { color: #fff; }
.mg-menu-item:disabled { opacity: 0.4; cursor: default; }
.mg-menu-key { margin-left: auto; padding-left: 18px; color: #8e8e93; font-size: 12px; }
.mg-menu-line { height: 1px; margin: 5px 8px; background: rgba(0, 0, 0, 0.1); }
@media (pointer: coarse) {
  .mg-menu-item { min-height: 40px; font-size: 15px; }
  .mg-menu-key { display: none; }
}
</style>
