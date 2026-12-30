<!-- 合併計算名額：同一群組的項目在同一時段共用名額上限，未加入群組的各自計算 -->
<template>
  <div>
    <div class="bps-head">
      <span class="bps-title">合併計算名額</span><span class="bps-grow" />
      <button type="button" class="mac-btn mac-btn--primary" @click="$emit('add')"><v-icon size="16">mdi-plus</v-icon>新增群組</button>
    </div>
    <div v-if="!groups.length" class="mac-form-group bps-off">所有預約項目各自計算名額</div>
    <template v-else>
      <div v-for="(group, index) in groups" :key="index" class="mac-form-group bps-gap">
        <div class="mac-form-row">
          <span class="bps-row-text">群組 {{ index + 1 }}</span>
          <span v-if="(group.types || []).length < 2" class="mac-tag mac-tag--orange">請選 2 項以上</span>
          <button type="button" class="mac-icon-btn mac-icon-btn--danger" title="刪除" :aria-label="`刪除群組 ${index + 1}`" @click="$emit('remove', index)"><v-icon size="18">mdi-trash-can-outline</v-icon></button>
        </div>
        <div class="mac-form-pad bps-chips">
          <button v-for="title in optionsOf(group)" :key="title" type="button" class="bps-chip" :class="{ 'is-active': group.types?.includes(title) }"
            :aria-pressed="!!group.types?.includes(title)" @click="toggle(group, title)">{{ title }}</button>
        </div>
      </div>
      <div class="bps-note">同一群組的項目，在同一時段共用名額上限</div>
    </template>
  </div>
</template>

<script setup>
const props = defineProps({
  groups: { type: Array, default: () => [] }, // projectSettings.bookingCapacityGroups，直接修改
  titles: { type: Array, default: () => [] }, // 使用中的預約項目名稱
});
defineEmits(['add', 'remove']);

// 群組內可能留有已改名或刪除的項目，也列出來才能取消
const optionsOf = group => [...new Set([...props.titles, ...(group.types || [])])];
function toggle(group, title) {
  const types = group.types || [];
  group.types = types.includes(title) ? types.filter(type => type !== title) : [...types, title];
}
</script>
