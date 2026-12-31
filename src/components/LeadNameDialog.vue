<template>
  <v-dialog v-model="visible" max-width="400" :persistent="saving" content-class="mac-dialog-fit">
    <v-card class="mac-sheet">
      <div class="mac-sheet-head">
        <v-icon size="18">mdi-pencil-outline</v-icon>修改姓名
        <button type="button" class="mac-sheet-close" title="關閉" :disabled="saving" @click="visible = false">
          <v-icon size="18">mdi-close</v-icon>
        </button>
      </div>
      <v-card-text class="mac-form pa-3">
        <div class="mac-form-group">
          <div v-if="phone" class="mac-form-row">
            <span class="lnd-label">電話</span>
            <span class="mac-form-row-main">{{ phone }}</span>
          </div>
          <div class="mac-form-row">
            <span class="lnd-label">姓名</span>
            <v-text-field
              v-model="draft"
              class="mac-form-row-main mac-vfield"
              variant="solo"
              flat
              density="compact"
              hide-details
              autofocus
              :maxlength="LEAD_NAME_MAX"
              :disabled="saving"
              aria-label="姓名"
              @keydown.enter="onEnter"
            ></v-text-field>
          </div>
        </div>
        <div v-if="error" class="mac-callout mac-callout--error lnd-error" role="alert">{{ error }}</div>
      </v-card-text>
      <div class="mac-sheet-foot">
        <span class="mac-spacer"></span>
        <button type="button" class="mac-btn" :disabled="saving" @click="visible = false">取消</button>
        <button type="button" class="mac-btn mac-btn--primary" :disabled="!canSave" @click="submit">
          <v-progress-circular v-if="saving" indeterminate size="14" width="2"></v-progress-circular>儲存
        </button>
      </div>
    </v-card>
  </v-dialog>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { LEAD_NAME_MAX } from '@/utils/linkedLeads';

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  name: { type: String, default: '' },
  phone: { type: String, default: '' },
  // async (name) => void；失敗時丟出錯誤，訊息顯示在視窗內
  save: { type: Function, required: true },
});
const emit = defineEmits(['update:modelValue']);

const visible = computed({
  get: () => props.modelValue,
  set: v => emit('update:modelValue', v),
});
const draft = ref('');
const saving = ref(false);
const error = ref('');

watch(() => props.modelValue, open => {
  if (!open) return;
  draft.value = props.name;
  error.value = '';
}, { immediate: true });

const cleaned = computed(() => String(draft.value ?? '').trim());
const canSave = computed(() => !saving.value && !!cleaned.value && cleaned.value !== props.name);

const submit = async () => {
  if (!canSave.value) return;
  saving.value = true;
  error.value = '';
  try {
    await props.save(cleaned.value);
    visible.value = false;
  } catch (err) {
    error.value = err?.message || '儲存失敗';
  } finally {
    saving.value = false;
  }
};
// 輸入法選字的 Enter 不送出
const onEnter = e => { if (!e.isComposing && e.keyCode !== 229) submit(); };
</script>

<style scoped>
.lnd-label { flex-shrink: 0; width: 40px; color: #6e6e73; }
.lnd-error { margin-top: 10px; }
</style>
