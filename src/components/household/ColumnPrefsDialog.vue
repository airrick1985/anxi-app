<template>
  <!-- 戶別資料總表個人欄位：勾選顯示、拖曳排序、凍結；每次調整立即套用並由頁面儲存 -->
  <v-dialog :model-value="modelValue" max-width="420" scrollable content-class="mac-dialog-fit" @update:model-value="close">
    <v-card class="mac-sheet hcp">
      <div class="mac-sheet-head">
        <v-icon size="18">mdi-view-column-outline</v-icon>
        <span>欄位</span>
        <span class="hcp-count">{{ visibleCount }} / {{ items.length }}</span>
        <button type="button" class="mac-sheet-close" title="關閉" @click="close"><v-icon size="18">mdi-close</v-icon></button>
      </div>

      <div class="hcp-body">
        <draggable
          :model-value="items"
          item-key="colId"
          handle=".hcp-handle"
          :animation="150"
          tag="div"
          class="hcp-list"
          @update:model-value="onReorder"
        >
          <template #item="{ element }">
            <div class="hcp-row" :class="{ 'is-hidden': element.hide }">
              <v-icon class="hcp-handle" size="18" title="拖曳排序">mdi-drag-horizontal-variant</v-icon>
              <input
                :id="`hcp-${element.colId}`"
                type="checkbox"
                class="mac-check"
                :checked="!element.hide"
                :disabled="element.locked"
                @change="toggleVisible(element, $event.target.checked)"
              >
              <label :for="`hcp-${element.colId}`" class="hcp-name">{{ element.label }}</label>
              <button
                type="button"
                class="mac-icon-btn hcp-pin"
                :class="{ 'is-on': element.pinned === 'left' }"
                :title="element.pinned === 'left' ? '取消凍結' : '凍結在左側'"
                :aria-pressed="element.pinned === 'left'"
                @click="togglePin(element)"
              >
                <v-icon size="16">{{ element.pinned === 'left' ? 'mdi-pin' : 'mdi-pin-outline' }}</v-icon>
              </button>
            </div>
          </template>
        </draggable>
      </div>

      <div class="mac-sheet-foot">
        <button type="button" class="mac-btn" @click="$emit('reset')">恢復預設</button>
        <button type="button" class="mac-btn" :disabled="visibleCount === items.length" @click="showAll">全部顯示</button>
        <span class="mac-spacer"></span>
        <button type="button" class="mac-btn mac-btn--primary" @click="close">完成</button>
      </div>
    </v-card>
  </v-dialog>
</template>

<script setup>
import { computed } from 'vue';
import draggable from 'vuedraggable';

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  // 目前表格的欄位（清單順序）：[{ colId, label, hide, pinned, locked }]
  items: { type: Array, default: () => [] },
});
// change：整份新清單（順序＝新的欄位順序），頁面套用到表格並儲存
const emit = defineEmits(['update:modelValue', 'change', 'reset']);

const visibleCount = computed(() => props.items.filter(i => !i.hide).length);

const close = () => emit('update:modelValue', false);
const patch = (colId, changes) => emit('change', props.items.map(i => (i.colId === colId ? { ...i, ...changes } : i)));

const onReorder = (list) => emit('change', list);
const toggleVisible = (item, visible) => { if (!item.locked) patch(item.colId, { hide: !visible }); };
const togglePin = (item) => patch(item.colId, { pinned: item.pinned === 'left' ? null : 'left' });
const showAll = () => emit('change', props.items.map(i => (i.hide ? { ...i, hide: false } : i)));
</script>

<style scoped>
.hcp-count { color: #8e8e93; font-size: 12px; font-weight: 400; }
.hcp-body {
  max-height: min(66vh, 620px);
  overflow-y: auto;
  padding: 6px 8px;
  background: #fff;
}
.hcp-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 36px;
  padding: 3px 6px;
  border-radius: 7px;
  font-size: 13px;
  color: #1d1d1f;
}
.hcp-row:hover { background: #f5f5f7; }
.hcp-row.is-hidden .hcp-name { color: #8e8e93; }
.hcp-row.sortable-ghost { background: rgba(0, 113, 227, 0.1); }
.hcp-handle { flex-shrink: 0; color: #a1a1a6; cursor: grab; touch-action: none; }
.hcp-name { flex: 1 1 auto; min-width: 0; overflow-wrap: anywhere; cursor: pointer; }
.hcp-pin { color: #c7c7cc; }
.hcp-pin.is-on { color: #0071e3; }
.mac-check:disabled { opacity: 0.45; cursor: default; }
</style>
