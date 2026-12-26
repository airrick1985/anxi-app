<!-- 修改或刪除已繳款前填寫原因。用法：const reason = await reasonDialog.value.ask()，取消時回傳 null -->
<template>
  <v-dialog v-model="open" max-width="420" persistent content-class="mac-dialog-fit">
    <v-card class="mac-sheet">
      <div class="mac-sheet-head"><span>修改已繳款</span><button type="button" class="mac-sheet-close" aria-label="關閉" @click="settle(null)"><v-icon size="18">mdi-close</v-icon></button></div>
      <div class="prd-body"><label class="prd-label" :for="id">原因</label><input :id="id" v-model.trim="reason" class="pay-input" maxlength="200" @keydown.enter="reason && settle(reason)" /></div>
      <div class="mac-sheet-foot"><span class="mac-spacer"></span><button type="button" class="mac-btn" @click="settle(null)">取消</button><button type="button" class="mac-btn mac-btn--primary" :disabled="!reason" @click="settle(reason)">繼續</button></div>
    </v-card>
  </v-dialog>
</template>

<script setup>
import { onBeforeUnmount, ref } from 'vue';
import './payment.css';

const id = `prd-${Math.random().toString(36).slice(2, 8)}`;
const open = ref(false);
const reason = ref('');
let resolver = null;
function ask() {
  reason.value = '';
  open.value = true;
  return new Promise((resolve) => { resolver = resolve; });
}
function settle(value) {
  open.value = false;
  resolver?.(value);
  resolver = null;
}
onBeforeUnmount(() => settle(null));
defineExpose({ ask });
</script>

<style scoped>
.prd-body { padding: 14px 16px; }
.prd-label { display: block; margin-bottom: 4px; color: #6e6e73; font-size: 12.5px; font-weight: 600; }
</style>
