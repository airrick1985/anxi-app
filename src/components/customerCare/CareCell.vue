<!-- 總覽矩陣的一格 -->
<template>
  <button
    v-if="row.customer" type="button" class="cell" :class="{ 'is-dim': dim, 'is-hit': hit, 'is-selected': selected, 'is-unit': showUnit }" :style="{ background: color, color: textColorFor(color) }"
    :aria-label="`${row.unitId} ${row.buyerName} ${label}`" :title="`${row.unitId} ${row.buyerName}`" :aria-pressed="selecting ? selected : undefined"
  >
    <span v-if="showUnit" class="cell-unit">{{ row.unitId }}</span>
    <span class="cell-label">{{ label }}</span>
    <span v-if="sub" class="cell-sub">{{ sub }}</span>
    <i v-if="alert" class="cell-alert" aria-label="未回覆"></i>
    <span v-if="selected" class="cell-check"><v-icon size="13">mdi-check-bold</v-icon></span>
  </button>
  <span v-else class="cell cell--off" :title="row.unitId"><span v-if="showUnit" class="cell-unit">{{ row.unitId }}</span></span>
</template>

<script setup>
import { textColorFor } from '@/utils/handoverBoard';

defineProps({
  row: { type: Object, required: true }, color: { type: String, default: '#FFFFFF' }, label: { type: String, default: '' }, sub: { type: String, default: '' },
  dim: Boolean, hit: Boolean, selecting: Boolean, selected: Boolean, alert: Boolean, showUnit: Boolean,
});
</script>

<style scoped>
.cell { position: relative; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 1px; width: 100%; min-width: 72px; min-height: 44px; padding: 3px 5px; border: 0; border-radius: 7px; box-shadow: inset 0 0 0 0.5px rgba(0, 0, 0, 0.1); font-family: inherit; line-height: 1.2; text-align: center; cursor: pointer; transition: transform .12s, opacity .15s, box-shadow .12s; -webkit-tap-highlight-color: transparent; }
@media (hover: hover) { button.cell:hover { z-index: 1; transform: scale(1.05); box-shadow: inset 0 0 0 0.5px rgba(0, 0, 0, 0.1), 0 3px 10px rgba(0, 0, 0, 0.16); } }
.cell:active { transform: scale(0.97); }
.cell:focus-visible { outline: 2px solid #0071e3; outline-offset: 1px; }
.cell--off { background: repeating-linear-gradient(135deg, #f7f7f9, #f7f7f9 5px, #f0f0f3 5px, #f0f0f3 10px); box-shadow: none; color: #aeaeb2; cursor: default; }
.is-dim { opacity: 0.2; }
.is-hit { box-shadow: inset 0 0 0 0.5px rgba(0, 0, 0, 0.1), 0 0 0 1.5px #0071e3; }
.is-selected { opacity: 1; box-shadow: 0 0 0 2.5px #0071e3; }
.is-unit { width: auto; min-width: 78px; min-height: 50px; }
.cell-label { font-size: 12.5px; font-weight: 600; overflow-wrap: anywhere; }
.cell-sub { font-size: 11px; font-weight: 500; opacity: 0.82; font-variant-numeric: tabular-nums; }
.cell-unit { font-size: 11.5px; font-weight: 700; }
.cell-alert { position: absolute; top: -3px; right: -3px; width: 11px; height: 11px; border-radius: 50%; background: #e0352b; box-shadow: 0 0 0 2px #fff; }
.cell-check { position: absolute; top: -5px; left: -5px; display: grid; place-items: center; width: 18px; height: 18px; border-radius: 50%; background: #0071e3; color: #fff; box-shadow: 0 0 0 1.5px #fff; }
</style>
