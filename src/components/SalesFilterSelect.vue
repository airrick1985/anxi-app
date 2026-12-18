<template>
  <component
    :is="searchable ? VAutocomplete : VSelect"
    :model-value="modelValue" :items="items"
    :item-title="tags ? 'text' : 'title'" :item-value="tags ? 'text' : 'value'"
    :label="field.label" :class="field.key"
    color="primary" variant="outlined" rounded="lg" density="compact"
    multiple hide-details clearable :menu-props="{ maxHeight: 320 }"
    @update:search="query = $event || ''"
    @update:model-value="emit('update:modelValue', $event || [])"
  >
    <template #prepend-item>
      <v-list-item
        v-if="visible.length"
        class="select-all" role="checkbox"
        :aria-checked="selection.all || (selection.count ? 'mixed' : false)"
        @mousedown.prevent @click="emit('update:modelValue', selection.next)"
      >
        <template #prepend>
          <v-icon :icon="selection.all ? 'mdi-checkbox-marked' : selection.count ? 'mdi-minus-box' : 'mdi-checkbox-blank-outline'" />
        </template>
        {{ selection.all ? '取消全選' : '全選' }}{{ query ? '搜尋結果' : '' }}
        <template #append><small>{{ selection.count }} / {{ visible.length }}</small></template>
      </v-list-item>
    </template>
    <template #selection="{ item, index }">
      <template v-if="index === 0">
        <span v-if="modelValue.length > 1" class="selection count"><span>已選 </span>{{ modelValue.length }} 項</span>
        <span v-else class="selection">{{ item.title }}</span>
      </template>
    </template>
    <template v-if="tags" #item="{ props: itemProps, item }">
      <v-list-item v-bind="itemProps" role="option" :title="undefined">
        <template #prepend="{ isSelected }">
          <v-icon :icon="isSelected ? 'mdi-checkbox-marked' : 'mdi-checkbox-blank-outline'" />
        </template>
        <span class="tag" :style="{ backgroundColor: item.raw.bgColor, color: item.raw.textColor }">{{ item.title }}</span>
        <template #append><small>{{ item.raw.count }} 戶</small></template>
      </v-list-item>
    </template>
  </component>
</template>

<script setup>
import { computed, ref } from 'vue';
import { VAutocomplete, VSelect } from 'vuetify/components';
import { filterSelection } from '@/utils/salesFilters';

const props = defineProps({
  field: { type: Object, required: true },
  items: { type: Array, required: true },
  modelValue: { type: Array, required: true },
});
const emit = defineEmits(['update:modelValue']);
const tags = computed(() => props.field.key === 'tags');
const searchable = computed(() => props.field.key === 'salesperson' || props.items.length > 12);
const query = ref('');
const visible = computed(() => {
  const values = tags.value ? props.items.map(tag => tag.text) : props.items;
  const search = query.value.toLocaleLowerCase();
  return searchable.value && search
    ? values.filter(value => value.toLocaleLowerCase().includes(search))
    : values;
});
const selection = computed(() => filterSelection(props.modelValue, visible.value));
</script>

<style scoped>
.select-all {
  /* 固定勾選前後的最小寬度，避免「取消全選」讓靠右的選單重新定位。 */
  min-width: min(270px, calc(100vw - 32px));
  position: sticky;
  top: 0;
  z-index: 1;
  background: #f1f6fd;
  color: rgb(var(--v-theme-primary));
  font-weight: 600;
  border-bottom: 1px solid #dce6f3;
}
.select-all :deep(.v-icon) { opacity: 1; }
.select-all small { margin-left: 10px; white-space: nowrap; }
@container (max-width: 440px) {
  .buildings .count span, .floors .count span { display: none; }
}
.selection { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tag { padding: 3px 8px; border-radius: 6px; background: #eef2f6; overflow-wrap: anywhere; }
</style>
