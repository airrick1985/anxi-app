<!-- 預約系統狀態設定的左側選單：點主項目展開它的子區塊；手機改為下拉選單 -->
<template>
  <nav class="bsn" aria-label="設定區塊">
    <template v-for="entry in entries" :key="entry.id">
      <button type="button" class="bsn-item" :class="{ 'is-active': entry.id === section, 'is-open': entry === active && entry.children }"
        :aria-current="entry.id === section ? 'true' : undefined" :aria-expanded="entry.children ? entry === active : undefined" @click="open(entry)">
        <v-icon size="18">{{ entry.icon }}</v-icon><span class="bsn-text">{{ entry.label }}</span>
        <span v-if="entry.badge" class="bsn-badge">{{ entry.badge }}</span>
        <v-icon v-if="entry.children" size="16" class="bsn-arrow">{{ entry === active ? 'mdi-chevron-down' : 'mdi-chevron-right' }}</v-icon>
      </button>
      <div v-if="entry === active && entry.children" class="bsn-children">
        <template v-for="child in entry.children" :key="child.id">
          <div v-if="child.group" class="bsn-group">{{ child.group }}</div>
          <button type="button" class="bsn-item bsn-child" :class="{ 'is-active': child.id === section }"
            :aria-current="child.id === section ? 'true' : undefined" @click="section = child.id">
            <span class="bsn-text">{{ child.label }}</span><span v-if="child.badge" class="bsn-badge">{{ child.badge }}</span>
          </button>
        </template>
      </div>
    </template>
  </nav>
  <div class="bsn-mobile">
    <select v-model="section" class="mac-form-input mac-form-select" aria-label="設定區塊">
      <template v-for="entry in entries" :key="entry.id">
        <optgroup v-if="entry.children" :label="entry.label">
          <option v-for="child in entry.children" :key="child.id" :value="child.id">{{ optionText(child) }}</option>
        </optgroup>
        <option v-else :value="entry.id">{{ optionText(entry) }}</option>
      </template>
    </select>
  </div>
</template>

<script setup>
import { computed, reactive, watch } from 'vue';

const section = defineModel('section', { type: String, required: true });
const props = defineProps({
  entries: { type: Array, required: true }, // [{ id, label, icon, badge?, children?: [{ id, label, badge?, group? }] }]
});

const active = computed(() => props.entries.find(entry => entry.id === section.value || entry.children?.some(child => child.id === section.value)));
const optionText = entry => (entry.badge ? `${entry.label}（${entry.badge}）` : entry.label);

// 回到主項目時，停在上次看的子區塊
const lastChild = reactive({});
watch([section, active], ([id, entry]) => { if (entry?.children) lastChild[entry.id] = id; }, { immediate: true });
function open(entry) {
  if (!entry.children) section.value = entry.id;
  else if (entry !== active.value) section.value = entry.children.find(child => child.id === lastChild[entry.id])?.id || entry.children[0].id;
}
</script>

<style scoped>
.bsn { display: flex; flex-direction: column; gap: 2px; width: 212px; flex-shrink: 0; padding: 12px 10px; overflow-y: auto; border-right: 1px solid rgba(0, 0, 0, 0.08); background: #ececf0; }
.bsn-item { display: flex; align-items: center; gap: 8px; flex-shrink: 0; min-height: 34px; padding: 5px 8px 5px 10px; border-radius: 8px; font-size: 13.5px; font-weight: 500; text-align: left; cursor: pointer; }
.bsn-item:hover { background: rgba(0, 0, 0, 0.05); }
.bsn-item .v-icon { color: #6e6e73; }
.bsn-item.is-open { font-weight: 600; }
.bsn-item.is-active { background: #0071e3; color: #fff; }
.bsn-item.is-active .v-icon, .bsn-item.is-active .bsn-badge { color: #fff; }
.bsn-item:focus-visible { outline: 2px solid rgba(0, 113, 227, 0.5); outline-offset: 1px; }
.bsn-text { flex: 1; min-width: 0; line-height: 1.35; overflow-wrap: anywhere; }
.bsn-badge { flex-shrink: 0; color: #6e6e73; font-size: 12px; font-weight: 600; }
.bsn-children { display: grid; gap: 1px; margin: 0 0 6px 18px; padding-left: 7px; border-left: 1px solid rgba(0, 0, 0, 0.12); }
.bsn-child { min-height: 30px; font-size: 13px; }
.bsn-group { padding: 8px 10px 2px; color: #6e6e73; font-size: 11.5px; font-weight: 600; overflow-wrap: anywhere; }
.bsn-group:first-child { padding-top: 2px; }
.bsn-mobile { display: none; }

@media (max-width: 759.98px) {
  .bsn { display: none; }
  .bsn-mobile { display: block; padding: 10px 10px 0; background: #f5f5f7; }
  .bsn-mobile .mac-form-input { width: 100%; height: 40px; font-size: 16px; font-weight: 600; }
}
</style>
