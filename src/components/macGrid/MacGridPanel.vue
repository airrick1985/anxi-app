<template>
  <div class="mgp">
    <div class="mgp-head">
      <input v-model="search" class="mac-form-input" placeholder="搜尋…" autocomplete="off" :aria-label="tab === 'columns' ? '搜尋欄位' : '搜尋篩選欄位'">
    </div>

    <div v-if="tab === 'columns'" class="mgp-body">
      <label v-if="shownColumns.length" class="mgp-row mgp-all">
        <span class="mgp-grip"></span>
        <input type="checkbox" class="mac-check" :checked="allVisible" :indeterminate.prop="!allVisible && someVisible" @change="toggleAll">
        <span>全選</span>
      </label>
      <draggable
        :model-value="shownColumns"
        item-key="colId"
        handle=".mgp-grip"
        :disabled="!!search"
        :animation="150"
        tag="div"
        @change="onDrag"
      >
        <template #item="{ element }">
          <label class="mgp-row" :class="{ 'is-off': element.hide }">
            <v-icon class="mgp-grip" size="16" :style="{ visibility: search ? 'hidden' : 'visible' }" @click.prevent>mdi-drag-horizontal-variant</v-icon>
            <input type="checkbox" class="mac-check" :checked="!element.hide" :disabled="grid.isLocked(element.colId)" @change="grid.setColumnsVisible([element.colId], $event.target.checked, 'toolPanelUi')">
            <span>{{ element.label }}</span>
            <v-icon v-if="element.pinned" size="13" class="mgp-pin">mdi-pin</v-icon>
          </label>
        </template>
      </draggable>
    </div>

    <div v-else class="mgp-body">
      <div v-for="c in shownFilters" :key="c.colId" class="mgp-filter">
        <button type="button" class="mgp-row" :aria-expanded="open === c.colId" @click="open = open === c.colId ? '' : c.colId">
          <v-icon size="16">{{ open === c.colId ? 'mdi-chevron-down' : 'mdi-chevron-right' }}</v-icon>
          <span>{{ c.label }}</span>
          <v-icon v-if="grid.filterModel.value[c.colId]" size="13" class="mgp-pin">mdi-filter</v-icon>
        </button>
        <MacGridFilter v-if="open === c.colId" :col="c" class="mgp-form" @close="() => {}" />
      </div>
    </div>
  </div>
</template>

<script setup>
/** MacGrid 右側面板：欄位（顯示、排序）與篩選器 */
import { computed, inject, ref } from 'vue';
import draggable from 'vuedraggable';
import MacGridFilter from './MacGridFilter.vue';

defineProps({ tab: { type: String, required: true } }); // columns | filters
const grid = inject('macGrid');

const search = ref('');
const open = ref('');
const hit = (label) => label.toLowerCase().includes(search.value.trim().toLowerCase());

const items = computed(() => grid.columnItems.value); // 顯示順序：[{ colId, label, hide, pinned }]
const shownColumns = computed(() => items.value.filter(i => hit(i.label)));
const shownFilters = computed(() => items.value.map(i => grid.colById.value.get(i.colId)).filter(c => c?.filterKind && hit(c.label)));

const allVisible = computed(() => shownColumns.value.every(i => !i.hide));
const someVisible = computed(() => shownColumns.value.some(i => !i.hide));
const toggleAll = () => {
  const visible = !allVisible.value;
  grid.setColumnsVisible(shownColumns.value.map(i => i.colId), visible, 'toolPanelUi');
};
// 放到兩個凍結欄之間就一起凍結，其他位置維持原本的凍結設定
const onDrag = ({ moved }) => {
  if (!moved) return;
  const list = items.value.filter(i => i.colId !== moved.element.colId);
  const before = list[moved.newIndex] || null;
  const prev = list[moved.newIndex - 1] || null;
  const pinned = before?.pinned === 'left' ? 'left' : prev?.pinned === 'right' ? 'right' : prev?.pinned === 'left' ? moved.element.pinned : null;
  grid.moveColumnTo(moved.element.colId, before?.colId ?? null, pinned, 'toolPanelDragAndDrop');
};
</script>

<style scoped>
.mgp { display: flex; flex-direction: column; width: 252px; height: 100%; background: #fff; }
.mgp-head { flex: none; display: flex; padding: 8px; border-bottom: 1px solid rgba(0, 0, 0, 0.08); }
.mgp-body { flex: 1; min-height: 0; padding: 6px; overflow-y: auto; overscroll-behavior: contain; }
.mgp-row {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: 30px;
  padding: 3px 6px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.mgp-row:hover { background: #f2f2f5; }
.mgp-row > span:not(.mgp-grip) { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.mgp-row.is-off > span { color: #8e8e93; }
.mgp-row.sortable-ghost { background: rgba(0, 113, 227, 0.1); }
.mgp-row .mac-check { flex: none; }
.mgp-row .mac-check:disabled { opacity: 0.45; }
.mgp-grip { flex: none; width: 16px; color: #a1a1a6; cursor: grab; }
.mgp-pin { flex: none; color: #0071e3; }
.mgp-form { width: 100%; padding: 4px 6px 12px 24px; }
</style>
