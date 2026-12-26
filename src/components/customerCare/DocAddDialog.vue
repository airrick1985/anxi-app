<!-- 新增給客戶看的文件：確認檔案，並選擇是否用官方 LINE 通知 -->
<template>
  <CareSheet title="新增文件" :width="480" persistent @close="$emit('close')">
    <div class="da">
      <AttachRow ref="attach" v-model="docs" :max="10" />
      <label class="da-check" :class="{ 'is-off': !canNotify }"><input v-model="notify" type="checkbox" class="mac-check" :disabled="!canNotify" />{{ canNotify ? '用官方 LINE 通知客戶（1 則）' : lineState === 'blocked' ? '客戶已封鎖官方 LINE' : '客戶未綁定官方 LINE' }}</label>
    </div>
    <template #foot><span class="mac-spacer"></span><button type="button" class="mac-btn" :disabled="saving" @click="$emit('close')">取消</button><button type="button" class="mac-btn mac-btn--primary" :disabled="!ready || saving" @click="save"><v-progress-circular v-if="saving" indeterminate size="14" width="2" />新增</button></template>
  </CareSheet>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { useToast } from './careToast';
import CareSheet from './CareSheet.vue';
import AttachRow from './AttachRow.vue';
import { useCare } from './useCare';
import { careErrorText } from './careApi';

const props = defineProps({ unitId: { type: String, required: true }, files: { type: Array, required: true }, lineState: { type: String, default: 'none' } });
const emit = defineEmits(['close', 'changed']);
const care = useCare();
const toast = useToast();
const attach = ref(null);
const docs = ref([]);
const canNotify = props.lineState === 'bound';
const notify = ref(canNotify);
const saving = ref(false);
const ready = computed(() => docs.value.length > 0 && docs.value.every(f => f.id));
onMounted(() => attach.value.add(props.files));

async function save() {
  saving.value = true;
  try {
    const { notifyError } = await care.call('docAdd', { unitIds: [props.unitId], docs: docs.value.map(f => ({ assetId: f.id, title: f.name.replace(/\.[^.]*$/, '') })), notify: notify.value });
    if (notifyError) toast.warning(`已新增，但沒有通知到客戶：${notifyError}`); else toast.success(notify.value ? '已新增並通知客戶' : '已新增');
    emit('changed');
    emit('close');
  } catch (e) { toast.error(careErrorText(e)); } finally { saving.value = false; }
}
</script>

<style scoped>
.da { display: flex; flex-direction: column; gap: 14px; padding: 16px; }
.da-check { display: flex; align-items: center; gap: 8px; min-height: 32px; cursor: pointer; }
.da-check.is-off { color: #6e6e73; cursor: default; }
</style>
