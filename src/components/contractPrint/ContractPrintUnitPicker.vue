<script setup>
// 合約套印：選戶別（從銷控系統「功能」開啟時用；輸入戶別或買方姓名搜尋）
defineProps({
  modelValue: { type: String, default: '' },
  units: { type: Array, default: () => [] }, // [{ unitId, note }]
  loading: Boolean,
})
const emit = defineEmits(['update:modelValue'])

const match = (_title, query, item) => `${item.raw.unitId} ${item.raw.note}`.toLowerCase().includes(String(query || '').trim().toLowerCase())
</script>

<template>
  <v-autocomplete
    :model-value="modelValue || null"
    :items="units"
    item-title="unitId"
    item-value="unitId"
    :custom-filter="match"
    :loading="loading"
    class="mac-vfield cpu"
    variant="solo"
    flat
    density="compact"
    hide-details
    auto-select-first
    placeholder="選擇戶別"
    aria-label="選擇戶別"
    no-data-text="找不到戶別"
    @update:model-value="emit('update:modelValue', $event || '')"
  >
    <template #item="{ props: itemProps, item }">
      <v-list-item v-bind="itemProps" density="compact">
        <template #append><span class="cpu-note">{{ item.raw.note }}</span></template>
      </v-list-item>
    </template>
  </v-autocomplete>
</template>

<style scoped>
.cpu { flex: none; width: 160px; }
.cpu-note { margin-left: 16px; font-size: 12px; color: #6e6e73; }
</style>
