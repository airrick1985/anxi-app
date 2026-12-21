<template>
  <VueDatePicker
    ref="picker"
    :model-value="modelValue"
    :range="{ partialRange: false }"
    :multi-calendars="multiCalendars"
    :enable-time-picker="false"
    locale="zh-TW"
    auto-apply
    teleport
    @update:model-value="$emit('update:modelValue', $event)"
    @open="pendingStart = null"
    @range-start="pendingStart = $event"
  >
    <template #trigger>
      <button type="button" class="range-trigger" aria-haspopup="dialog">
        <v-icon size="18" color="primary" class="flex-shrink-0">mdi-calendar-range</v-icon>
        <span class="range-part"><span class="range-tag">起</span>{{ formatLabel(modelValue[0]) }}</span>
        <v-icon size="16" color="grey" class="flex-shrink-0">mdi-arrow-right-thin</v-icon>
        <span class="range-part"><span class="range-tag range-tag--end">迄</span>{{ formatLabel(modelValue[1]) }}</span>
      </button>
    </template>
    <template #menu-header>
      <div class="range-header">
        <div class="range-shortcuts" aria-label="快速選擇日期區間" role="group">
          <button v-for="preset in presets" :key="preset.label" type="button" @click="applyPreset(preset)">
            {{ preset.label }}
          </button>
        </div>
        <p aria-live="polite">{{ pendingStart ? `已選 ${format(pendingStart, 'M/d')}，請選擇訖日` : '請選擇起日' }}</p>
      </div>
    </template>
  </VueDatePicker>
</template>

<script setup>
import { ref } from 'vue';
import { addMonths, addWeeks, endOfMonth, endOfWeek, format, startOfMonth, startOfWeek } from 'date-fns';
import { zhTW } from 'date-fns/locale';
import VueDatePicker from '@vuepic/vue-datepicker';
import '@vuepic/vue-datepicker/dist/main.css';

defineProps({
  modelValue: { type: Array, required: true },
  multiCalendars: Boolean,
});
const emit = defineEmits(['update:modelValue']);
const picker = ref(null);
const pendingStart = ref(null);
const week = date => [startOfWeek(date, { weekStartsOn: 1 }), endOfWeek(date, { weekStartsOn: 1 })];
const month = date => [startOfMonth(date), endOfMonth(date)];
const presets = [
  { label: '今天', range: date => [date, date] },
  { label: '本週', range: week },
  { label: '下週', range: date => week(addWeeks(date, 1)) },
  { label: '本月', range: month },
  { label: '下個月', range: date => month(addMonths(date, 1)) },
];

function formatLabel(date) {
  return format(date, 'yyyy/MM/dd（EEEEE）', { locale: zhTW });
}

function applyPreset(preset) {
  emit('update:modelValue', preset.range(new Date()));
  picker.value.closeMenu();
}
</script>

<style scoped>
.range-header {
  padding: 10px 10px 6px;
  border-bottom: 1px solid #e0e0e0;
}
.range-header p {
  margin: 8px 0 0;
  font-size: 0.85rem;
  color: #37474f;
}
.range-shortcuts {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.range-shortcuts button {
  padding: 4px 8px;
  border-radius: 4px;
  background: #eff5fc;
  color: #155799;
  font-size: 0.875rem;
  cursor: pointer;
}
.range-shortcuts button:hover, .range-shortcuts button:focus-visible {
  background: #dceafd;
}
.range-trigger {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  min-height: 38px;
  padding: 4px 12px;
  background-color: #fff;
  border: 1px solid #c4c9cf;
  border-radius: 8px;
  cursor: pointer;
  user-select: none;
  transition: border-color 0.15s, box-shadow 0.15s;
}
.range-trigger:hover, .range-trigger:focus-visible {
  border-color: #1867c0;
  box-shadow: 0 0 0 1px rgba(24, 103, 192, 0.2);
}
.range-part {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 0.875rem;
  color: #212121;
  white-space: nowrap;
}
.range-tag {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 20px;
  height: 20px;
  padding: 0 4px;
  border-radius: 4px;
  font-size: 0.7rem;
  font-weight: 700;
  background-color: #e3f2fd;
  color: #1565c0;
}
.range-tag--end {
  background-color: #fff3e0;
  color: #e65100;
}
</style>
