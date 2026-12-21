<template>
  <ul class="bsh">
    <li v-for="r in rows" :key="r.entry.id" class="bsh-row">
      <div class="bsh-main">
        <div class="bsh-diff"><s>{{ r.from }}</s><v-icon size="14">mdi-arrow-right</v-icon><b>{{ r.to }}</b></div>
        <div class="bsh-meta">{{ r.at }}<template v-if="r.entry.by">・{{ r.entry.by }}</template><span v-if="r.entry.restored" class="bsh-tag">還原</span></div>
      </div>
      <button
        v-if="canRestore && r.canRestore" type="button" class="mac-btn mac-btn--sm bsh-btn"
        :title="`改回 ${r.from}`" @click.stop="emit('restore', r.entry)" @mousedown.stop
      ><v-icon size="15">mdi-undo</v-icon>還原</button>
    </li>
  </ul>
</template>

<script setup>
/** 預約改期紀錄列表；按「還原」由父層以 BookingScheduleRestore 確認後送出 */
import { computed } from 'vue';
import { scheduleHistoryRows } from '@/utils/bookingScheduleHistory';

const props = defineProps({
  history: { type: Array, default: () => [] },
  date: { type: [Date, String, Object], default: null }, // 目前的預約日期
  timeSlot: { type: String, default: '' },
  canRestore: { type: Boolean, default: false },
});
const emit = defineEmits(['restore']);
const rows = computed(() => scheduleHistoryRows(props.history, props));
</script>

<style scoped>
.bsh { list-style: none; margin: 0; padding: 0; width: 100%; font-size: 14px; }
.bsh-row { display: flex; align-items: center; gap: 10px; padding: 8px 0; }
.bsh-row + .bsh-row { border-top: 1px solid rgba(0, 0, 0, 0.08); }
.bsh-main { flex: 1 1 auto; min-width: 0; }
.bsh-diff { display: flex; flex-wrap: wrap; align-items: center; gap: 0 6px; font-variant-numeric: tabular-nums; }
.bsh-diff s { color: #8e8e93; }
.bsh-diff b { font-weight: 600; }
.bsh-diff .v-icon { color: #8e8e93; }
.bsh-meta { font-size: 12px; color: #6e6e73; overflow-wrap: anywhere; }
.bsh-tag { margin-left: 6px; padding: 0 6px; border-radius: 4px; background: rgba(0, 122, 255, 0.12); color: #0a60c4; }
.bsh-btn { flex: 0 0 auto; }
</style>
