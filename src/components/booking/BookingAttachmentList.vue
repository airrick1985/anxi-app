<template>
  <ul class="bal">
    <li v-for="(item, i) in items" :key="item.url || i" class="bal-row">
      <button type="button" class="bal-main" @click="$emit('preview', item)">
        <v-icon size="26" :color="isPdf(item) ? 'red' : 'blue-grey-darken-1'">{{ isPdf(item) ? 'mdi-file-pdf-box' : 'mdi-file-image-outline' }}</v-icon>
        <span class="bal-name">{{ item.name }}</span>
      </button>
      <button type="button" class="bal-download" :aria-label="`下載 ${item.name}`" @click="$emit('download', item)">
        <v-icon size="18">mdi-download</v-icon>下載
      </button>
    </li>
  </ul>
</template>

<script setup>
defineProps({ items: { type: Array, required: true } });
defineEmits(['preview', 'download']);

const isPdf = (item) => String(item?.name || '').toLowerCase().endsWith('.pdf');
</script>

<style scoped>
.bal { display: flex; flex-direction: column; gap: 8px; margin: 0; padding: 0; list-style: none; }
.bal-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px 6px 12px;
  background: #fff;
  border: 1px solid #f0d5c6;
  border-radius: 12px;
}
.bal-main {
  display: flex;
  align-items: center;
  gap: 10px;
  flex: 1 1 auto;
  min-width: 0;
  min-height: 44px;
  text-align: left;
  cursor: pointer;
}
.bal-name { min-width: 0; font-size: 15px; font-weight: 600; line-height: 1.4; color: #1d1d1f; overflow-wrap: anywhere; }
.bal-main:hover .bal-name { text-decoration: underline; }
.bal-download {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  flex-shrink: 0;
  height: 36px;
  padding: 0 12px;
  border-radius: 18px;
  background: #fdeee6;
  color: #b93a08;
  font-size: 14px;
  font-weight: 700;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
}
.bal-download:hover { background: #fbdfd0; }
.bal-main:focus-visible,
.bal-download:focus-visible { outline: 3px solid rgba(0, 113, 227, 0.45); outline-offset: 2px; }
</style>
