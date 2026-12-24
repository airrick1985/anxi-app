<template>
  <!-- 外層只佔位、高度不變，內層固定於視窗頂端：捲動時 LOGO 縮放不會推動下方內容 -->
  <header class="btb" :style="{ height: `calc(${expandedHeight}px + env(safe-area-inset-top, 0px))` }">
    <div class="btb-bar" :class="{ 'is-scrolled': scrolled }">
      <div class="btb-side">
        <button v-if="backLabel" type="button" class="btb-btn btb-btn--back" :disabled="disabled" @click="$emit('back')">
          <v-icon size="20">mdi-arrow-left</v-icon>{{ xs ? '返回' : backLabel }}
        </button>
      </div>

      <img v-if="logoUrl" :src="logoUrl" :alt="projectName || 'LOGO'" class="btb-logo"
        :style="{ height: `${logoHeight}px`, maxWidth: logoMaxWidth }" @click="$emit('logo-click')">
      <!-- 沒有 LOGO 時顯示建案名稱，仍可點擊開啟歡迎視窗 -->
      <span v-else class="btb-name" @click="$emit('logo-click')">{{ projectName }}</span>

      <div class="btb-side btb-side--end">
        <button v-if="attachmentCount > 0" type="button" class="btb-btn btb-btn--files" @click="$emit('attachments')">
          <v-icon size="20">mdi-download</v-icon>附件下載<span class="btb-count">{{ attachmentCount }}</span>
        </button>
      </div>
    </div>
  </header>
</template>

<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { useDisplay } from 'vuetify';
import { AUTH_LOGO_HEIGHT_PX, getAuthLogoHeightPx } from '@/utils/authLetterLogo';

const props = defineProps({
  logoUrl: { type: String, default: '' },
  logoSize: { type: String, default: 'medium' }, // 後台「LOGO 顯示尺寸」
  projectName: { type: String, default: '' },
  backLabel: { type: String, default: '' }, // 空字串＝不顯示返回
  attachmentCount: { type: Number, default: 0 },
  disabled: { type: Boolean, default: false },
});
defineEmits(['back', 'logo-click', 'attachments']);

const COMPACT_LOGO_PX = 40;
const BAR_PADDING_PX = 16;
// 超寬橫式 LOGO 受最大寬度限制，由 object-fit: contain 等比縮小
const LOGO_MAX_WIDTH = {
  small: 'min(220px, 60vw)',
  medium: 'min(300px, 75vw)',
  large: 'min(400px, 90vw)',
  xlarge: 'min(520px, 92vw)',
  xxlarge: 'min(640px, 94vw)',
};

const { xs } = useDisplay();
const scrolled = ref(false);
const onScroll = () => {
  // 開啟視窗時 Vuetify 會鎖住頁面、scrollY 歸零，維持原狀避免 LOGO 忽大忽小
  if (document.documentElement.classList.contains('v-overlay-scroll-blocked')) return;
  scrolled.value = window.scrollY > 4;
};
onMounted(() => { window.addEventListener('scroll', onScroll, { passive: true }); onScroll(); });
onUnmounted(() => window.removeEventListener('scroll', onScroll));

const sizeKey = computed(() => (AUTH_LOGO_HEIGHT_PX[props.logoSize] ? props.logoSize : 'medium'));
// 手機同列有按鈕時，LOGO 一律用縮小尺寸才放得下
const sharesRow = computed(() => xs.value && !!(props.backLabel || props.attachmentCount > 0));
const fullLogoHeight = computed(() => (!props.logoUrl || sharesRow.value ? COMPACT_LOGO_PX : getAuthLogoHeightPx(sizeKey.value)));
const expandedHeight = computed(() => fullLogoHeight.value + BAR_PADDING_PX);
const logoHeight = computed(() => (scrolled.value ? Math.min(COMPACT_LOGO_PX, fullLogoHeight.value) : fullLogoHeight.value));
const logoMaxWidth = computed(() => (sharesRow.value ? '100%' : `min(100%, ${LOGO_MAX_WIDTH[sizeKey.value]})`));
</script>

<style scoped>
/* 用 fixed 而非 sticky：PublicLayout 的 v-layout 有行內 overflow: hidden，sticky 會失效 */
.btb-bar {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  z-index: 20;
  display: grid;
  grid-template-columns: minmax(max-content, 1fr) minmax(0, auto) minmax(max-content, 1fr);
  align-items: center;
  gap: 8px;
  min-height: 56px;
  /* 寬螢幕時內容收攏在 960px 內，按鈕靠近下方表單 */
  padding: calc(8px + env(safe-area-inset-top, 0px)) max(12px, calc((100% - 960px) / 2)) 8px;
  background: #f5f5f7;
  transition: box-shadow 0.2s ease, background-color 0.2s ease;
}
.btb-bar.is-scrolled {
  background: #fff;
  box-shadow: 0 1px 0 rgba(0, 0, 0, 0.08), 0 4px 14px rgba(0, 0, 0, 0.08);
}
.btb-side { display: flex; align-items: center; }
.btb-side--end { justify-content: flex-end; }
.btb-logo {
  display: block;
  min-width: 0;
  width: auto;
  object-fit: contain;
  object-position: center;
  cursor: pointer;
  transition: height 0.2s ease;
}
.btb-name {
  min-width: 0;
  font-size: 15px;
  font-weight: 700;
  line-height: 1.3;
  text-align: center;
  overflow-wrap: anywhere;
  color: #1d1d1f;
}
.btb-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  height: 40px;
  padding: 0 12px;
  border: 0;
  border-radius: 20px;
  font: inherit;
  font-size: 15px;
  font-weight: 700;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
  transition: filter 0.15s;
  -webkit-tap-highlight-color: transparent;
}
.btb-btn:hover:not(:disabled) { filter: brightness(0.95); }
.btb-btn:focus-visible { outline: 3px solid rgba(0, 113, 227, 0.45); outline-offset: 2px; }
.btb-btn:disabled { opacity: 0.5; cursor: default; }
.btb-btn--back {
  background: #fff;
  color: #1d1d1f;
  box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.16);
}
.btb-btn--files {
  background: #c2410c;
  color: #fff;
  box-shadow: 0 3px 10px rgba(194, 65, 12, 0.35);
}
.btb-count {
  min-width: 20px;
  height: 20px;
  margin-left: 2px;
  padding: 0 5px;
  border-radius: 10px;
  background: #fff;
  color: #c2410c;
  font-size: 12.5px;
  line-height: 20px;
  text-align: center;
}
@media (max-width: 599.98px) {
  .btb-bar { gap: 6px; padding-left: 8px; padding-right: 8px; }
  .btb-btn { padding: 0 10px; font-size: 14px; gap: 3px; }
}
</style>
