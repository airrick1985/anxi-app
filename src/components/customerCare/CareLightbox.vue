<!-- 圖片檢視：左右切換、縮放、下載、標記已繳 -->
<template>
  <v-dialog :model-value="true" fullscreen transition="fade-transition" @update:model-value="v => !v && $emit('close')">
    <div class="lb" @click.self="$emit('close')">
      <div class="lb-top">
        <span>{{ index + 1 }} / {{ images.length }}</span>
        <button v-if="current?.message?.dir === 'in'" type="button" class="lb-text" @click="$emit('paid', current.message)"><v-icon size="19">mdi-cash-check</v-icon>標記已繳</button>
        <a class="lb-btn" :href="current?.url" :download="current?.name" target="_blank" rel="noopener" aria-label="下載"><v-icon size="22">mdi-download</v-icon></a>
        <button type="button" class="lb-btn" aria-label="關閉" @click="$emit('close')"><v-icon size="24">mdi-close</v-icon></button>
      </div>
      <div ref="stage" class="lb-stage" :class="{ 'is-zoomed': zoomed }" @touchstart.passive="start" @touchend.passive="end" @click.self="$emit('close')"><img :src="current?.url" :alt="current?.name" @click="zoomed = !zoomed" /></div>
      <button v-if="index > 0" type="button" class="lb-nav lb-prev" aria-label="上一張" @click="move(-1)"><v-icon size="30">mdi-chevron-left</v-icon></button>
      <button v-if="index < images.length - 1" type="button" class="lb-nav lb-next" aria-label="下一張" @click="move(1)"><v-icon size="30">mdi-chevron-right</v-icon></button>
    </div>
  </v-dialog>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';

const props = defineProps({ images: { type: Array, required: true }, start: { type: String, default: '' } });
const emit = defineEmits(['close', 'paid']);
const index = ref(Math.max(0, props.images.findIndex(i => i.id === props.start)));
const current = computed(() => props.images[index.value] || null);
const zoomed = ref(false);
function move(step) { const next = index.value + step; if (next >= 0 && next < props.images.length) { index.value = next; zoomed.value = false; } }
let startX = null;
const start = (e) => { startX = e.touches.length === 1 && !zoomed.value ? e.touches[0].clientX : null; };
function end(e) { if (startX === null) return; const dx = e.changedTouches[0].clientX - startX; if (Math.abs(dx) > 60) move(dx < 0 ? 1 : -1); }
const onKey = (e) => { if (e.key === 'ArrowLeft') move(-1); if (e.key === 'ArrowRight') move(1); if (e.key === 'Escape') emit('close'); };
onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));
</script>

<style scoped>
.lb { position: fixed; inset: 0; display: flex; flex-direction: column; background: rgba(0, 0, 0, 0.93); color: #fff; }
/* 左上角留給全站選單按鈕 */
.lb-top { flex-shrink: 0; display: flex; align-items: center; gap: 6px; min-height: 60px; padding: 8px 10px 8px 62px; }
.lb-top > span { margin-right: auto; font-size: 14px; font-variant-numeric: tabular-nums; }
.lb-btn, .lb-text { display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-width: 44px; height: 40px; border: 0; border-radius: 20px; background: rgba(255, 255, 255, 0.15); color: #fff; font-size: 14px; font-weight: 600; text-decoration: none; cursor: pointer; }
.lb-text { padding: 0 15px; }
.lb-stage { flex: 1 1 auto; display: grid; place-items: center; min-height: 0; overflow: auto; padding: 0 8px 16px; }
.lb-stage img { max-width: 100%; max-height: calc(100dvh - 84px); object-fit: contain; cursor: zoom-in; }
.is-zoomed img { max-width: none; max-height: none; cursor: zoom-out; }
.lb-nav { position: absolute; top: 50%; display: grid; place-items: center; width: 46px; height: 46px; margin-top: -23px; border: 0; border-radius: 50%; background: rgba(255, 255, 255, 0.17); color: #fff; cursor: pointer; }
.lb-prev { left: 12px; } .lb-next { right: 12px; }
@media (hover: none) { .lb-nav { display: none; } }
</style>
