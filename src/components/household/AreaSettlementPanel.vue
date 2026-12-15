<template>
  <div>
    <AreaTableBoard v-show="view === 'table'" v-bind="props" v-on="forward" @upload="emit('upload')" @unit-click="openDocument">
      <template #view><component :is="viewSeg"></component></template>
    </AreaTableBoard>
    <AreaSettlementBoard
      v-if="documentMounted"
      v-show="view === 'document'"
      v-bind="props"
      :focus-unit="focusUnit"
      v-on="forward"
    >
      <template #view><component :is="viewSeg"></component></template>
    </AreaSettlementBoard>
  </div>
</template>

<script setup>
/** 面積找補：表格（一次看、改多戶）與單據（單戶 A4）切換；第一次切到單據才載入 */
import { defineAsyncComponent, h, ref, shallowRef } from 'vue';
import AreaTableBoard from './AreaTableBoard.vue';

const AreaSettlementBoard = defineAsyncComponent(() => import('./AreaSettlementBoard.vue'));

const props = defineProps({
  projectId: { type: String, required: true },
  projectName: { type: String, default: '' },
  projectConfig: { type: Object, default: null },
  households: { type: Array, default: () => [] },
});
const emit = defineEmits(['notify', 'update:area-settings', 'upload']);
const forward = {
  notify: (...a) => emit('notify', ...a),
  'update:area-settings': (v) => emit('update:area-settings', v),
};

const VIEWS = [
  { key: 'table', label: '表格' },
  { key: 'document', label: '單據' },
];
const view = ref('table');
const documentMounted = ref(false);
const focusUnit = shallowRef(null); // { docId }：每次點戶號都換新物件，重複點同一戶也會再定位
const show = (key) => {
  if (key === 'document') documentMounted.value = true;
  view.value = key;
};
const openDocument = (docId) => {
  focusUnit.value = { docId };
  show('document');
};

// 兩種檢視的工具列放同一組切換鈕
const viewSeg = () => h('div', { class: 'mac-form-seg', role: 'tablist', 'aria-label': '檢視方式' }, VIEWS.map(v => h('button', {
  key: v.key,
  type: 'button',
  role: 'tab',
  class: ['mac-form-seg-btn', { 'is-active': view.value === v.key }],
  'aria-selected': view.value === v.key,
  onClick: () => show(v.key),
}, v.label)));
</script>
