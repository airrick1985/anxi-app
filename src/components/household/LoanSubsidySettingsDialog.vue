<template>
  <v-dialog :model-value="modelValue" max-width="460" scrollable content-class="mac-dialog-fit" @update:model-value="close">
    <v-card class="mac-sheet lss">
      <div class="mac-sheet-head">
        <v-icon size="18">mdi-tune-variant</v-icon>
        <span>利息補貼設定</span>
        <button type="button" class="mac-sheet-close" title="關閉" @click="close"><v-icon size="18">mdi-close</v-icon></button>
      </div>

      <div class="mac-form lss-body">
        <div class="mac-form-label">補貼基準</div>
        <div class="mac-form-group">
          <label v-for="b in LOAN_BASES" :key="b.key" class="mac-form-row lss-radio">
            <input v-model="form.basis" type="radio" name="lss-basis" :value="b.key">
            <span>{{ b.label }}</span>
          </label>
        </div>

        <div class="mac-form-label">計算</div>
        <div class="mac-form-group">
          <div class="mac-form-row">
            <span class="mac-form-row-label">進位</span>
            <div class="mac-form-seg lss-seg">
              <button
                v-for="r in ROUNDINGS"
                :key="r.key"
                type="button"
                class="mac-form-seg-btn"
                :class="{ 'is-active': form.rounding === r.key }"
                @click="form.rounding = r.key"
              >{{ r.label }}</button>
            </div>
          </div>
          <label class="mac-form-row">
            <span class="mac-form-row-label">房屋比例</span>
            <span class="mac-form-input mac-form-unit lss-unit">
              <input v-model="form.housePct" inputmode="decimal"><span>%</span>
            </span>
          </label>
          <div class="mac-form-row">
            <span class="mac-form-row-label">土地比例</span>
            <span class="lss-land">{{ landPct }}</span>
          </div>
        </div>

        <div v-if="error" class="mac-callout mac-callout--error lss-error">
          <v-icon size="16">mdi-alert-circle-outline</v-icon><span>{{ error }}</span>
        </div>
      </div>

      <div class="mac-sheet-foot">
        <button type="button" class="mac-btn" @click="resetAll">還原預設</button>
        <span class="mac-spacer"></span>
        <button type="button" class="mac-btn" @click="close">取消</button>
        <button type="button" class="mac-btn mac-btn--primary" @click="save">儲存</button>
      </div>
    </v-card>
  </v-dialog>
</template>

<script setup>
import { computed, reactive, ref } from 'vue';
import { excelRound, toNumber } from '@/utils/areaSettlement';
import { DEFAULT_LOAN_SETTINGS, LOAN_BASES, ROUNDINGS } from '@/utils/handoverSettlement';

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  settings: { type: Object, required: true }, // resolveSettleSettings().loan
});
const emit = defineEmits(['update:modelValue', 'save']);

const form = reactive({
  basis: props.settings.basis,
  rounding: props.settings.rounding,
  housePct: String(props.settings.housePct),
});
const error = ref('');

const landPct = computed(() => {
  const n = toNumber(form.housePct);
  return n === null || n < 0 || n > 100 ? '—' : `${excelRound(100 - n, 4)}%`;
});

const resetAll = () => {
  form.basis = DEFAULT_LOAN_SETTINGS.basis;
  form.rounding = DEFAULT_LOAN_SETTINGS.rounding;
  form.housePct = String(DEFAULT_LOAN_SETTINGS.housePct);
  error.value = '';
};

const close = () => emit('update:modelValue', false);

const save = () => {
  const pct = toNumber(form.housePct);
  if (pct === null || pct < 0 || pct > 100) {
    error.value = '「房屋比例」請輸入 0–100';
    return;
  }
  emit('save', { basis: form.basis, rounding: form.rounding, housePct: pct });
  close();
};
</script>

<style scoped>
.lss-body {
  max-height: min(70vh, 620px);
  overflow-y: auto;
  padding: 0 16px 16px;
}
.lss-radio { gap: 10px; cursor: pointer; }
.lss-radio input { margin: 0; accent-color: #0071e3; }
.lss-seg { margin-left: auto; }
.lss-unit { margin-left: auto; max-width: 140px; }
.lss-unit input { text-align: right; font-variant-numeric: tabular-nums; }
.lss-land { margin-left: auto; color: #6e6e73; font-variant-numeric: tabular-nums; }
.mac-form-row > .mac-form-row-label { width: 84px; }
.lss-error { margin-top: 12px; }
</style>
