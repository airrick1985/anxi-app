<template>
  <div class="avr">
    <div v-for="(row, i) in shown" :key="i" class="avr__row">
      <div class="avr__title">{{ row.title }}</div>
      <div v-for="f in row.fields || []" :key="f.key" class="avr__field">
        <span class="avr__label">{{ f.label }}</span>
        <span class="avr__before">{{ text(f.before) }}</span>
        <v-icon size="12">mdi-arrow-right</v-icon>
        <span class="avr__after">{{ text(f.after) }}</span>
      </div>
    </div>
    <button v-if="rows.length > limit" type="button" class="mac-link-btn" @click="limit += 50">還有 {{ rows.length - limit }} 筆</button>
  </div>
</template>

<script setup>
// 改前 → 改後
import { computed, ref } from 'vue';

const props = defineProps({ rows: { type: Array, default: () => [] } });
const limit = ref(20);
const shown = computed(() => props.rows.slice(0, limit.value));
const text = v => (v === null || v === undefined || v === '' ? '（空白）' : Array.isArray(v) ? v.join('、') || '（空白）' : typeof v === 'object' ? JSON.stringify(v) : v === true ? '是' : v === false ? '否' : String(v));
</script>

<style scoped>
.avr__row { padding: 6px 0; border-bottom: 1px solid #ececf0; }
.avr__title { font-weight: 600; font-size: 13px; }
.avr__field { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; font-size: 12.5px; overflow-wrap: anywhere; }
.avr__label { color: #6e6e73; }
.avr__before { color: #8e8e93; text-decoration: line-through; }
.avr__after { font-weight: 600; }
</style>
