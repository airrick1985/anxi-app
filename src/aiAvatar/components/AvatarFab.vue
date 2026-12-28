<template>
  <Teleport to="body">
    <button
      ref="fabEl" type="button" class="ai-avatar-fab" :class="{ 'is-dragging': dragging }" :style="style"
      :aria-label="store.pendingCount ? `AI 分身，${store.pendingCount} 項待確認` : 'AI 分身'" title="AI 分身"
      @keydown.enter.prevent="store.open()" @keydown.space.prevent="store.open()"
    >
      <AiOrbIcon :size="smAndDown ? 48 : 56" :state="store.busy ? 'thinking' : store.pendingCount ? 'needsInput' : 'idle'" :badge="store.pendingCount" />
    </button>
  </Teleport>
</template>

<script setup>
import { ref } from 'vue';
import { useDisplay } from 'vuetify';
import { useUserStore } from '@/store/user';
import { useFloatingDrag } from '@/composables/useFloatingDrag';
import AiOrbIcon from '@/components/salesAi/AiOrbIcon.vue';
import { useAvatarStore } from '../store';

const store = useAvatarStore();
const userStore = useUserStore();
const { smAndDown } = useDisplay();
const fabEl = ref(null);
const { style, dragging } = useFloatingDrag(fabEl, {
  storageKey: `aiAvatar.fab.pos.${userStore.user?.key || 'anon'}`,
  margin: 16,
  defaultYPct: 0.88,
  bottomOffset: () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--v-layout-bottom')) || 0,
  onClick: () => store.open(),
});
</script>

<style scoped>
/* 高於對話框（2400），視窗開著時也能叫出 AI */
.ai-avatar-fab {
  position: fixed; z-index: 2500; padding: 0; border: 0; border-radius: 50%; background: transparent; cursor: pointer;
  user-select: none; -webkit-tap-highlight-color: transparent; transition: left 0.22s, right 0.22s, top 0.22s;
}
.ai-avatar-fab:focus-visible { outline: 3px solid #0071e3; outline-offset: 3px; }
.ai-avatar-fab.is-dragging { cursor: grabbing; transition: none; }
@media (prefers-reduced-motion: reduce) { .ai-avatar-fab { transition: none; } }
@media print { .ai-avatar-fab { display: none; } }
</style>

<style>
/* 頁面選單（功能、下拉）展開時讓到選單下方，避免蓋住項目 */
html:has(.v-overlay--active.v-menu) .ai-avatar-fab { z-index: 1900; }
</style>
