<template>
  <v-dialog :model-value="modelValue" max-width="420px" persistent @update:model-value="$emit('update:modelValue', $event)">
    <v-card>
      <v-card-title class="d-flex align-center text-white" :class="closing ? 'bg-error' : 'bg-primary'">
        <v-icon start>mdi-power</v-icon>
        {{ closing ? '關閉預約系統？' : '預約系統目前關閉' }}
      </v-card-title>
      <v-card-text class="pt-4 text-body-1">
        <template v-if="closing">關閉後客戶立即無法預約。</template>
        <template v-else>開啟後，客戶才能預約「{{ batchLabel }}」。</template>
      </v-card-text>
      <v-card-actions class="bg-grey-lighten-5">
        <v-spacer></v-spacer>
        <v-btn variant="text" @click="$emit('update:modelValue', false)">{{ closing ? '取消' : '暫不開啟' }}</v-btn>
        <v-btn :color="closing ? 'error' : 'primary'" variant="flat" @click="$emit('confirm')">
          {{ closing ? '關閉系統' : '開啟系統' }}
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script setup>
import { computed } from 'vue';

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  // close：關閉總開關前確認；open：開放批次後詢問是否一併開啟
  mode: { type: String, default: 'open' },
  batchLabel: { type: String, default: '' },
});
defineEmits(['update:modelValue', 'confirm']);

const closing = computed(() => props.mode === 'close');
</script>
