<template>
  <!-- 退戶記錄事後補調價 -->
  <v-dialog :model-value="modelValue" max-width="640" scrollable persistent content-class="mac-dialog-fit" @update:model-value="v => { if (!v) close(); }">
    <v-card class="mac-sheet">
      <div class="mac-sheet-head">
        <v-icon size="18">mdi-cash-sync</v-icon>
        <span>補調價 {{ unitId }}</span>
        <button type="button" class="mac-sheet-close" aria-label="關閉" @click="close">
          <v-icon size="18">mdi-close</v-icon>
        </button>
      </div>

      <v-card-text class="pcd-body">
        <div v-if="loading" class="pcd-state">
          <v-progress-circular indeterminate size="22" width="2" color="primary" />
        </div>
        <div v-else-if="error" class="pcd-state pcd-state--error">{{ error }}</div>
        <div v-else-if="preview?.blocked" class="pcd-state">{{ preview.blocked }}</div>
        <PriceCatchUpPanel
          v-else-if="preview"
          v-model="selection"
          :unit="preview.unit"
          :spots="preview.spots"
          :steps="preview.steps"
          :no-sale-date="!preview.saleStart"
        />
      </v-card-text>

      <div class="mac-sheet-foot">
        <span class="mac-spacer"></span>
        <button type="button" class="mac-btn" :disabled="saving" @click="close">取消</button>
        <button type="button" class="mac-btn mac-btn--primary" :disabled="!canApply" @click="apply">
          <v-progress-circular v-if="saving" indeterminate size="14" width="2" color="white" />
          補上調價
        </button>
      </div>
    </v-card>
  </v-dialog>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { useToast } from 'vue-toastification';
import { scheduledUpdateApi } from '@/api';
import { useUserStore } from '@/store/user';
import PriceCatchUpPanel from './PriceCatchUpPanel.vue';

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  projectId: { type: String, required: true },
  cancelledDocId: { type: String, required: true },
  unitId: { type: String, default: '' },
});
// applied：(record) 已寫入的補調價紀錄
const emit = defineEmits(['update:modelValue', 'applied']);

const toast = useToast();
const userStore = useUserStore();

const loading = ref(false);
const saving = ref(false);
const error = ref('');
const preview = ref(null);
const selection = ref({ steps: [], expect: {}, count: 0 });

const canApply = computed(() => !loading.value && !saving.value && !!preview.value && !preview.value.blocked && selection.value.count > 0);

const call = (action, extra = {}) => scheduledUpdateApi({
  action, projectId: props.projectId, userKey: userStore.user?.key || '', cancelledDocId: props.cancelledDocId, ...extra,
});

async function load() {
  loading.value = true;
  error.value = '';
  preview.value = null;
  const res = await call('catchUpPreview');
  loading.value = false;
  if (res?.status === 'success') preview.value = res;
  else error.value = res?.message || '讀取失敗';
}

async function apply() {
  if (!canApply.value) return;
  saving.value = true;
  const res = await call('catchUpApply', { steps: selection.value.steps, expect: selection.value.expect });
  saving.value = false;
  if (res?.status !== 'success') {
    toast.error(res?.message || '補調價失敗');
    return;
  }
  toast.success('已補上調價');
  emit('applied', res.record);
  close();
}

function close() {
  if (saving.value) return;
  emit('update:modelValue', false);
}

watch(() => props.modelValue, (open) => { if (open) load(); }, { immediate: true });
</script>

<style scoped>
.pcd-body { padding: 14px 16px !important; background: #f5f5f7; }
.pcd-state { display: flex; justify-content: center; padding: 28px 12px; color: #6e6e73; font-size: 13px; text-align: center; }
.pcd-state--error { color: #d62d20; }

@media (max-width: 600px) {
  .pcd-body { padding: 12px !important; }
}
</style>
