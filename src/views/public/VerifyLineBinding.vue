<template>
  <v-container fluid class="fill-height" style="background-color: #F4F4F7;">
    <v-row align="center" justify="center">
      <v-col cols="12" sm="8" md="4">
        <v-card class="elevation-12 text-center pa-8">
          <div v-if="isLoading">
            <v-progress-circular indeterminate color="primary" size="64"></v-progress-circular>
            <p class="text-h6 mt-4">正在完成綁定...</p>
          </div>

          <div v-else-if="isSuccess">
            <v-icon color="success" size="80" class="mb-4">mdi-check-circle-outline</v-icon>
            <p class="text-h5 font-weight-bold">{{ message }}</p>
            <p v-if="boundName" class="mt-2">已綁定至 <b>{{ boundName }}</b></p>
            <p class="text-caption text-grey mt-4">您可以關閉此頁面了。</p>
          </div>

          <div v-else>
            <v-icon :color="canRetry ? 'warning' : 'error'" size="80" class="mb-4">
              {{ canRetry ? 'mdi-wifi-alert' : 'mdi-alert-circle-outline' }}
            </v-icon>
            <p class="text-h5 font-weight-bold">{{ message }}</p>
            <v-btn
              v-if="canRetry"
              class="mt-6"
              color="primary"
              size="large"
              block
              prepend-icon="mdi-refresh"
              @click="finalize"
            >
              再試一次
            </v-btn>
            <v-btn
              v-else-if="showRebind"
              class="mt-6"
              color="success"
              size="large"
              block
              prepend-icon="mdi-chat-outline"
              :href="LINE_BINDING_LIFF_URL"
            >
              回 LINE 重新綁定
            </v-btn>
          </div>
        </v-card>
      </v-col>
    </v-row>
  </v-container>
</template>

<script setup>
import { ref, onMounted } from 'vue';
import { useRoute } from 'vue-router';
import { finalizeLineBinding } from '@/api';
import { describeBindingError, withBindingRetry, LINE_BINDING_LIFF_URL } from '@/utils/lineBindingError';

const REBIND_MESSAGES = {
  expired: '驗證連結已過期',
  used: '此驗證連結已使用過',
  invalid: '驗證連結無效',
};

const route = useRoute();
const isLoading = ref(true);
const isSuccess = ref(false);
const canRetry = ref(false);
const showRebind = ref(false);
const message = ref('');
const boundName = ref('');

const showFailure = (text, { retry = false, rebind = false } = {}) => {
  message.value = text;
  canRetry.value = retry;
  showRebind.value = rebind;
  isSuccess.value = false;
};

// 後端被強制終止等暫時性錯誤會自動重試；同一個連結重點也安全（已綁定會直接顯示成功）
const finalize = async () => {
  const token = String(route.query.token || '').trim();
  if (!token) {
    showFailure(REBIND_MESSAGES.invalid, { rebind: true });
    isLoading.value = false;
    return;
  }

  isLoading.value = true;
  try {
    const result = await withBindingRetry(() => finalizeLineBinding({ token }));
    if (result.status !== 'success') throw new Error(result.message || '');
    isSuccess.value = true;
    message.value = result.alreadyBound ? '已完成綁定' : '綁定成功！';
    boundName.value = result.name || '';
  } catch (error) {
    const info = describeBindingError(error);
    if (REBIND_MESSAGES[info.reason]) showFailure(REBIND_MESSAGES[info.reason], { rebind: true });
    else showFailure(info.message, { retry: info.transient });
  } finally {
    isLoading.value = false;
  }
};

onMounted(finalize);
</script>
