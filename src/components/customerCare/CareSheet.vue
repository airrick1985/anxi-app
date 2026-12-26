<!-- 共用視窗：桌機為置中視窗，手機為底部面板或全螢幕 -->
<template>
  <v-dialog :model-value="true" :max-width="mobile ? undefined : width" :fullscreen="mobile && full" :persistent="persistent" scrollable :content-class="!mobile ? 'mac-dialog-fit' : full ? '' : 'care-sheet-bottom'" :transition="mobile && !full ? 'dialog-bottom-transition' : undefined" @update:model-value="v => !v && $emit('close')">
    <div class="mac-sheet cs" :class="{ 'cs--full': mobile && full, 'cs--bottom': mobile && !full }" :style="height && !mobile ? { height } : undefined">
      <div class="mac-sheet-head cs-head"><slot name="title">{{ title }}</slot><button type="button" class="mac-sheet-close cs-close" aria-label="關閉" @click="$emit('close')"><v-icon size="20">mdi-close</v-icon></button></div>
      <div class="cs-body"><slot /></div>
      <div v-if="$slots.foot" class="mac-sheet-foot cs-foot"><slot name="foot" /></div>
    </div>
  </v-dialog>
</template>

<script setup>
import { computed } from 'vue';
import { useDisplay } from 'vuetify';
import './care.css';

defineProps({ title: { type: String, default: '' }, width: { type: Number, default: 560 }, height: { type: String, default: '' }, full: Boolean, persistent: Boolean });
defineEmits(['close']);
const { width: screen } = useDisplay();
const mobile = computed(() => screen.value < 900);
</script>

<style>
.care-sheet-bottom.v-overlay__content { align-self: flex-end; width: 100% !important; max-width: 100% !important; margin: 0 !important; }
</style>
<style scoped>
.cs { display: flex; flex-direction: column; width: 100%; max-height: 88vh; max-height: 88dvh; background: #fff; }
.cs-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; -webkit-overflow-scrolling: touch; }
.cs-head, .cs-foot { flex-shrink: 0; }
.cs-head { font-size: 15px; }
.cs--full { height: 100%; max-height: none; border-radius: 0 !important; }
/* 全螢幕時標題避開全站選單按鈕 */
.cs--full .cs-head { min-height: 58px; padding-left: 60px; font-size: 17px; }
.cs--bottom { max-height: 82dvh; border-radius: 16px 16px 0 0 !important; }
.cs--bottom .cs-foot, .cs--full .cs-foot { padding-bottom: calc(10px + env(safe-area-inset-bottom, 0px)); }
.cs--bottom .cs-close, .cs--full .cs-close { width: 40px; height: 40px; }
.cs--bottom .cs-foot :deep(.mac-btn), .cs--full .cs-foot :deep(.mac-btn) { height: 40px; }
</style>
