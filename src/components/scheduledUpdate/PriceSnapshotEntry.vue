<template>
  <!-- 排程更新清單上方的「價格快照」入口 -->
  <button type="button" class="sud-snap-entry" @click="emit('open')">
    <v-icon size="16" class="sud-snap-entry-icon">mdi-camera-outline</v-icon>
    <span class="sud-snap-entry-label">價格快照</span>
    <v-icon size="16" class="sud-snap-entry-chev">mdi-chevron-right</v-icon>
  </button>
</template>

<script setup>
const emit = defineEmits(['open']);
</script>

<style scoped>
.sud-snap-entry {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0 6px 6px;
  min-height: 38px;
  padding: 6px 6px 6px 10px;
  border: 0;
  border-radius: 7px;
  background: rgba(0, 0, 0, 0.04);
  color: #1d1d1f;
  font: 500 13px -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang TC", "Noto Sans TC", sans-serif;
  text-align: left;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
.sud-snap-entry:hover { background: rgba(0, 0, 0, 0.07); }
.sud-snap-entry:focus-visible { outline: none; box-shadow: inset 0 0 0 2px rgba(0, 113, 227, 0.4); }
.sud-snap-entry-icon { color: #6e6e73; }
.sud-snap-entry-label { flex: 1 1 auto; min-width: 0; }
.sud-snap-entry-chev { flex-shrink: 0; color: #c7c7cc; }
</style>
