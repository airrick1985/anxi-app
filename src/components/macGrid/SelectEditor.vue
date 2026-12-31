<template>
  <div ref="root" class="mgs">
    <input ref="inputEl" class="mgs-input" :value="query" autocomplete="off" :aria-label="params.colDef?.headerName || '選項'" @input="onInput" @keydown="onKeydown">
    <v-icon size="16" class="mgs-caret">mdi-chevron-down</v-icon>
    <Teleport to="body">
      <div v-if="pos" ref="listEl" class="mg-popup mg-editor-popup mgs-list" :style="pos" @mousedown.prevent>
        <button
          v-for="(o, i) in shown"
          :key="String(o)"
          type="button"
          class="mg-menu-item"
          :class="{ 'is-active': i === active }"
          @pointermove="active = i"
          @click="pick(o)"
        ><v-icon size="15" :style="{ visibility: same(o) ? 'visible' : 'hidden' }">mdi-check</v-icon>{{ o === '' ? '(空白)' : o }}</button>
        <div v-if="!shown.length" class="mgs-empty">沒有相符項目</div>
      </div>
    </Teleport>
  </div>
</template>

<script setup>
/** 下拉選單編輯器：打字篩選、上下鍵選、Enter 或點選完成；只能選清單裡的值 */
import { computed, nextTick, ref } from 'vue';

const props = defineProps({ params: { type: Object, required: true } });

const root = ref(null);
const inputEl = ref(null);
const listEl = ref(null);
const pos = ref(null);
const current = props.params.value ?? '';
const typed = typeof props.params.eventKey === 'string' && props.params.eventKey.length === 1 ? props.params.eventKey : '';
const query = ref(typed || String(current));
const filtering = ref(!!typed);
const picked = ref(undefined);

const same = (o) => String(o) === String(current);
const shown = computed(() => {
  const q = query.value.trim().toLowerCase();
  return filtering.value && q ? props.params.values.filter(o => String(o).toLowerCase().includes(q)) : props.params.values;
});
const active = ref(Math.max(0, props.params.values.findIndex(same)));
if (typed) active.value = 0;

const scrollToActive = () => nextTick(() => listEl.value?.children[active.value]?.scrollIntoView({ block: 'nearest' }));
const onInput = (e) => {
  query.value = e.target.value;
  filtering.value = true;
  active.value = 0;
};
const onKeydown = (e) => {
  if (e.isComposing || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
  e.preventDefault();
  const n = shown.value.length;
  if (n) active.value = (active.value + (e.key === 'ArrowDown' ? 1 : -1) + n) % n;
  scrollToActive();
};
const pick = (o) => {
  picked.value = o;
  props.params.stopEditing();
};

// 清單貼著儲存格，下方放不下就往上開
function openList() {
  const r = root.value.getBoundingClientRect();
  const height = Math.min(264, props.params.values.length * 30 + 12);
  const up = r.bottom + 4 + height > window.innerHeight && r.top - 4 - height > 0;
  pos.value = {
    left: `${Math.max(8, Math.min(r.left, window.innerWidth - Math.max(180, r.width) - 8))}px`,
    minWidth: `${Math.max(180, r.width)}px`,
    maxHeight: '264px',
    ...(up ? { bottom: `${window.innerHeight - r.top + 4}px` } : { top: `${r.bottom + 4}px` }),
  };
  scrollToActive();
}

function afterGuiAttached() {
  inputEl.value?.focus({ preventScroll: true });
  if (!typed) inputEl.value?.select();
  openList();
}
/** 沒有相符項目時維持原值 */
function getValue({ byEnter = false } = {}) {
  if (picked.value !== undefined) return picked.value === '' ? null : picked.value;
  const exact = props.params.values.find(o => String(o) === query.value.trim());
  const v = byEnter && shown.value.length ? shown.value[active.value] : exact;
  if (v === undefined) return props.params.value;
  return v === '' ? null : v;
}
defineExpose({ afterGuiAttached, getValue });
</script>

<style scoped>
.mgs { position: relative; display: flex; align-items: center; width: 100%; height: 100%; }
.mgs-input { width: 100%; min-width: 0; height: 100%; padding: 0 26px 0 var(--mg-pad, 10px); border: 0; outline: none; background: transparent; color: inherit; font: inherit; }
.mgs-caret { position: absolute; right: 6px; color: #6e6e73; pointer-events: none; }
.mgs-list { padding: 5px; box-sizing: border-box; }
.mgs-list .mg-menu-item { white-space: normal; }
.mgs-list .mg-menu-item:hover:not(.is-active) { background: transparent; color: inherit; }
.mgs-list .mg-menu-item.is-active { background: #0071e3; color: #fff; }
.mgs-list .mg-menu-item.is-active .v-icon { color: #fff; }
.mgs-empty { padding: 10px; color: #8e8e93; text-align: center; }
</style>
