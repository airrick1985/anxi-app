<template>
  <!-- 車位狀態顏色：直接列出所有狀態，點一列挑顏色，立即套用並自動儲存（車位圖「顏色」、圖面設定「狀態顏色」共用） -->
  <div class="sce">
    <div class="sce-head">
      <span class="sce-title">狀態顏色</span>
      <button class="sce-close" title="關閉" @click="$emit('close')"><v-icon size="18">mdi-close</v-icon></button>
    </div>
    <div class="mac-form-seg mac-form-seg--block sce-seg" role="group" aria-label="狀態種類">
      <button
        v-for="m in MODES"
        :key="m.key"
        :class="['mac-form-seg-btn', { 'is-active': activeMode === m.key }]"
        @click="activeMode = m.key; openKey = ''"
      >{{ m.label }}</button>
    </div>

    <div class="sce-list">
      <div v-for="row in rows" :key="row.key" :class="['sce-item', { 'is-open': openKey === row.key }]">
        <button class="sce-row" :aria-expanded="openKey === row.key" @click="openKey = openKey === row.key ? '' : row.key">
          <span class="sce-swatch" :style="{ backgroundColor: row.color }"></span>
          <span class="sce-name">{{ row.label }}</span>
          <span v-if="row.sameAs" class="sce-same">同{{ row.sameAs }}</span>
          <v-icon size="18" class="sce-chevron">mdi-chevron-down</v-icon>
        </button>
        <div v-if="openKey === row.key" class="sce-palette">
          <button
            v-for="color in PALETTE"
            :key="color"
            :class="['sce-swatch', 'sce-pick', { 'is-active': row.color === color }]"
            :style="{ backgroundColor: color }"
            :title="color"
            @click="setColor(row.key, color)"
          ></button>
          <div class="sce-more">
            <label class="mac-btn mac-btn--sm sce-custom">
              <v-icon size="14">mdi-eyedropper</v-icon>自訂
              <input type="color" :value="row.color" aria-label="自訂顏色" @input="setColor(row.key, $event.target.value)" />
            </label>
            <button v-if="row.customized" class="mac-btn mac-btn--sm" @click="resetColor(row.key)">恢復預設</button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue';
import { defaultColors } from '@/store/statusColorStore';
import { BACKEND_STATUSES, SALES_STATUSES, spotColor, spotColorKey } from '@/utils/parkingSpotCard';

const props = defineProps({
  // { backend: { 狀態: 色碼 }, sales: { ... } }
  modelValue: { type: Object, required: true },
  // 開啟時先顯示哪一種狀態（跟著車位圖目前的顯示）
  mode: { type: String, default: 'backend' },
  // 車位實際用到的後台狀態，不在固定選項裡的也要能設定
  usedStatuses: { type: Array, default: () => [] },
  tierOverrides: { type: Object, default: undefined },
});
const emit = defineEmits(['update:modelValue', 'close']);

const MODES = [
  { key: 'backend', label: '後台狀態' },
  { key: 'sales', label: '銷售狀態' },
];
const PALETTE = [
  '#ffff00', '#ffd54f', '#ffb74d', '#ff8a65', '#f8788d', '#f48fb1', '#ce93d8',
  '#9fa8da', '#87cefa', '#00bfff', '#80cbc4', '#00ff00', '#aed581', '#f5f5f5',
];

const activeMode = ref(props.mode === 'sales' ? 'sales' : 'backend');
const openKey = ref('');

const labelOf = (key) => (key === 'default' ? '可售' : key);
// 舊設定可能帶透明度（#RRGGBBAA），色票與 <input type="color"> 只用前 7 碼
const toHex = (color) => String(color || '').slice(0, 7).toLowerCase();

const rows = computed(() => {
  const mode = activeMode.value;
  const colors = props.modelValue?.[mode] || {};
  const keys = mode === 'sales'
    ? ['default', ...SALES_STATUSES]
    : [...new Set(['default', ...BACKEND_STATUSES, ...props.usedStatuses, ...Object.keys(colors)])];
  return keys.map((key) => {
    const parking = key === 'default' ? null : { status_backend: key, status: key };
    const colorKey = spotColorKey(props.modelValue, mode, parking, props.tierOverrides);
    return {
      key,
      label: labelOf(key),
      color: toHex(spotColor(props.modelValue, mode, parking, props.tierOverrides).backgroundColor),
      // 沒有自己的顏色時，標示目前跟著哪個狀態
      sameAs: colorKey === key ? '' : labelOf(colorKey),
      customized: !!colors[key] && toHex(colors[key]) !== toHex(defaultColors[mode][key]),
    };
  });
});

const update = (modeColors) => emit('update:modelValue', { ...props.modelValue, [activeMode.value]: modeColors });
const setColor = (key, color) => update({ ...props.modelValue?.[activeMode.value], [key]: color });
const resetColor = (key) => {
  const { [key]: _removed, ...rest } = props.modelValue?.[activeMode.value] || {};
  const initial = defaultColors[activeMode.value][key];
  update(initial ? { ...rest, [key]: initial } : rest);
};
</script>

<style scoped>
.sce {
  display: flex;
  flex-direction: column;
  width: 300px;
  max-width: calc(100vw - 24px);
  max-height: min(620px, calc(100dvh - 140px));
  background: #fff;
  border: 1px solid rgba(0, 0, 0, 0.1);
  border-radius: 12px;
  box-shadow: 0 10px 32px rgba(0, 0, 0, 0.18);
  overflow: hidden;
  color: #1d1d1f;
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Helvetica Neue", "PingFang TC", "Noto Sans TC", sans-serif;
}
.sce-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 10px 8px 16px;
}
.sce-title { font-size: 15px; font-weight: 600; }
.sce-close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  border-radius: 8px;
  color: #6e6e73;
}
.sce-close:hover { background: rgba(0, 0, 0, 0.06); color: #1d1d1f; }
.sce-seg { width: auto; margin: 0 12px 8px; flex: 0 0 auto; }
.sce-list { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 0 8px 8px; }
.sce-item + .sce-item { border-top: 1px solid #f0f0f3; }
.sce-row {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-height: 42px;
  padding: 6px 8px;
  border-radius: 8px;
  text-align: left;
  font-size: 14.5px;
}
.sce-row:hover { background: #f5f5f7; }
.sce-name { flex: 1 1 auto; min-width: 0; overflow-wrap: anywhere; }
.sce-same { flex: 0 0 auto; font-size: 12.5px; color: #6e6e73; }
.sce-chevron { color: #a1a1a6; transition: transform 0.15s; }
.is-open .sce-chevron { transform: rotate(180deg); }
.sce-swatch {
  flex: 0 0 auto;
  width: 24px;
  height: 24px;
  border-radius: 7px;
  border: 1px solid rgba(0, 0, 0, 0.22);
}
.sce-palette {
  display: grid;
  grid-template-columns: repeat(7, 28px);
  justify-content: space-between;
  gap: 8px;
  padding: 4px 8px 12px;
}
.sce-pick { width: 28px; height: 28px; cursor: pointer; }
.sce-pick.is-active { outline: 2px solid #0071e3; outline-offset: 2px; }
.sce-more { grid-column: 1 / -1; display: flex; gap: 8px; padding-top: 2px; }
.sce-custom { position: relative; cursor: pointer; overflow: hidden; }
.sce-custom input { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; }
</style>
