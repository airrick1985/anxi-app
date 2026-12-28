<template>
  <v-container fluid class="fill-height" style="background-color: #F4F4F7;">
    <v-row align="center" justify="center">
      <v-col cols="12" sm="8" md="4">
        <v-card class="elevation-12">
          <v-toolbar color="primary" dark flat>
            <v-toolbar-title class="text-center">綁定 LINE 帳號</v-toolbar-title>
          </v-toolbar>

          <v-card-text class="pa-6">
            <div v-if="isLoading" class="text-center">
              <v-progress-circular indeterminate color="primary" size="64"></v-progress-circular>
              <p class="mt-4">{{ loadingText }}</p>
            </div>

            <div v-else-if="pageStep === 0" class="text-center">
              <v-icon size="80" color="primary" class="mb-4">mdi-account-check-outline</v-icon>
              <p class="text-h6 mb-2">綁定狀態確認</p>
              <p>您的 LINE 帳號目前已綁定至用戶：</p>
              <p class="text-h5 font-weight-bold text-primary my-4">{{ foundUserName }}</p>
              <v-btn @click="pageStep = 1" color="primary" block size="large" variant="outlined" class="mt-6">
                綁定其他手機號碼
              </v-btn>
            </div>

            <div v-else-if="pageStep === 5" class="text-center">
              <v-icon size="80" color="error" class="mb-4">mdi-account-cancel-outline</v-icon>
              <p class="text-h6 mb-2">帳號已停用</p>
              <p>此帳號目前無法使用，請聯絡管理員。</p>
            </div>

            <div v-else-if="pageStep === 1">
              <p class="text-subtitle-1 mb-4">請輸入您在系統中登記的手機號碼，以進行身分驗證。</p>
              <v-form ref="phoneForm" @submit.prevent="verifyPhoneNumber">
                <v-text-field
                  v-model="phoneNumber"
                  label="手機號碼"
                  prepend-inner-icon="mdi-phone"
                  variant="outlined"
                  :rules="[v => !!v || '手機號碼為必填']"
                  autofocus
                ></v-text-field>
                <v-btn :loading="isVerifying" :disabled="isVerifying" color="primary" block size="large" class="mt-4" type="submit">
                  驗證手機號碼
                </v-btn>
                <v-btn :href="applyUrl" color="primary" block size="large" variant="text" class="mt-2">沒有帳號？申請帳號</v-btn>
              </v-form>
            </div>

            <div v-else-if="pageStep === 2" class="text-center">
              <p class="text-h6 mb-2">請確認您的身分</p>
              <p>我們在系統中找到的使用者是：</p>
              <p class="text-h5 font-weight-bold text-primary my-4">{{ foundUserName }}</p>
              <p>請問這是您本人嗎？</p>
              <p v-if="maskedEmail" class="text-body-2 text-medium-emphasis mt-2">驗證信將寄至 <b>{{ maskedEmail }}</b></p>
              <v-alert v-else type="warning" variant="tonal" density="compact" class="mt-3 text-left">
                此帳號未設定 Email，請聯絡管理員。
              </v-alert>
              <v-row class="mt-4">
                <v-col><v-btn @click="resetProcess" block size="large" variant="outlined">這不是我</v-btn></v-col>
                <v-col>
                  <v-btn @click="initiateBinding" :loading="isBinding" :disabled="isBinding || !maskedEmail" color="success" block size="large" variant="elevated">
                    是的，發送驗證信
                  </v-btn>
                </v-col>
              </v-row>
            </div>
            
            <div v-else-if="pageStep === 4" class="text-center">
              <v-icon size="80" color="info" class="mb-4">mdi-email-fast-outline</v-icon>
              <p class="text-h5 font-weight-bold">請至您的信箱收信</p>
              <p class="mt-2">驗證信已寄至 <b>{{ maskedEmail }}</b></p>
              <p class="text-body-2 text-medium-emphasis">點擊信中的連結即完成綁定（15 分鐘內有效）</p>
              <v-btn
                class="mt-6"
                variant="outlined"
                color="primary"
                block
                size="large"
                prepend-icon="mdi-email-sync-outline"
                :loading="isBinding"
                :disabled="isBinding || resendCountdown > 0"
                @click="initiateBinding"
              >
                {{ resendCountdown > 0 ? `重新寄送（${resendCountdown} 秒）` : '重新寄送' }}
              </v-btn>
              <p v-if="resentNotice" class="text-body-2 text-success mt-2">已重新寄出</p>
              <p class="text-caption text-grey mt-4">Email 有誤請聯絡管理員</p>
            </div>
            <div v-else-if="pageStep === 3" class="text-center">
              <v-icon size="80" color="success" class="mb-4">mdi-check-circle-outline</v-icon>
              <p class="text-h5 font-weight-bold">綁定成功！</p>
              <p class="mt-2">您的 LINE 帳號已成功綁定至 {{ foundUserName }}。</p>
              <p class="text-caption text-grey mt-4">您可以關閉此頁面了。</p>
            </div>
            
            <v-alert v-if="errorMessage" type="error" class="mt-4" prominent border="start">
              {{ errorMessage }}
              <v-btn v-if="canReload" class="mt-3" variant="outlined" size="small" prepend-icon="mdi-refresh" @click="reloadPage">
                重新載入
              </v-btn>
            </v-alert>

          </v-card-text>
        </v-card>

        <div class="text-caption text-grey text-center mt-6 d-flex align-center justify-center">
          <span>本服務由</span>
          <v-chip class="ml-2" href="https://anxismart.com/" target="_blank" rel="noopener noreferrer" color="blue-grey" variant="tonal" size="small" label>
            <v-icon start size="x-small">mdi-rocket-launch-outline</v-icon>
            anxismart安熙智慧建案管理系統
          </v-chip>
          <span>提供技術支援</span>
        </div>
        
      </v-col>
    </v-row>
  </v-container>
</template>

<script setup>
import { ref, onMounted, onBeforeUnmount } from 'vue';
import liff from '@line/liff';
import { initializeLiff } from '@/utils/liffAuth';
import { accountApplyUrl, LIFF_IDS } from '@/utils/liffApps';
// ✓ 匯入新的 API 函式
import { verifyUserByPhone, initiateLineBindingVerification, checkLineBindingStatus } from '@/api';
import { describeBindingError, withBindingRetry } from '@/utils/lineBindingError';

const applyUrl = accountApplyUrl({ kind: 'inspection' });
const isLoading = ref(true);
const loadingText = ref('正在初始化...');
const isVerifying = ref(false);
const isBinding = ref(false);
const pageStep = ref(1);
const errorMessage = ref('');

const phoneForm = ref(null);
const phoneNumber = ref('');
const foundUserName = ref('');
const lineUserId = ref('');
const maskedEmail = ref('');
const canReload = ref(false);
const resentNotice = ref(false);
const resendCountdown = ref(0);
let countdownTimer = null;

const startCountdown = (seconds) => {
  clearInterval(countdownTimer);
  resendCountdown.value = Math.max(0, Math.ceil(Number(seconds) || 0));
  if (!resendCountdown.value) return;
  countdownTimer = setInterval(() => {
    resendCountdown.value -= 1;
    if (resendCountdown.value <= 0) clearInterval(countdownTimer);
  }, 1000);
};
onBeforeUnmount(() => clearInterval(countdownTimer));

const reloadPage = () => window.location.reload();

onMounted(async () => {
  try {
    loadingText.value = '正在與 LINE 連接...';
    
    // ✓ START: 修改 LIFF 初始化邏輯，攔截 token revoked 錯誤
    await initializeLiff(LIFF_IDS.lineBinding).catch((err) => {
      // 如果錯誤是因為 token 失效，強制重新登入
      if (err.message && err.message.includes('access token revoked')) {
        console.warn('Token 失效，嘗試重新登入...');
        liff.login();
        // 回傳一個未完成的 Promise 以中止後續代碼執行 (等待頁面跳轉)
        return new Promise(() => {}); 
      }
      // 其他錯誤則繼續拋出
      throw err;
    });
    // ✓ END

    if (!liff.isLoggedIn()) {
      liff.login();
      return;
    }

    const profile = await liff.getProfile();
    lineUserId.value = profile.userId;

    loadingText.value = '正在檢查綁定狀態...';
    const statusResult = await withBindingRetry(() => checkLineBindingStatus({ lineId: lineUserId.value }));

    if (statusResult.status === 'found') {
      foundUserName.value = statusResult.name;
      pageStep.value = 0;
    } else if (statusResult.status === 'disabled') {
      // 綁定的帳號已被管理員停用：不引導重新綁定
      pageStep.value = 5;
    } else {
      pageStep.value = 1;
    }

    isLoading.value = false;

  } catch (error) {
    console.error('LIFF 初始化或狀態檢查失敗:', error);
    // 後端錯誤（functions/…）改成看得懂的訊息；LIFF 本身的錯誤保留原文
    errorMessage.value = String(error?.code || '').startsWith('functions/')
      ? describeBindingError(error).message
      : `初始化失敗：${error.message}`;
    canReload.value = true;
    isLoading.value = false;
  }
});

const verifyPhoneNumber = async () => {
  const { valid } = await phoneForm.value.validate();
  if (!valid) return;

  isVerifying.value = true;
  errorMessage.value = '';
  try {
    const result = await withBindingRetry(() => verifyUserByPhone({ phone: phoneNumber.value }));
    if (result.status === 'success') {
      foundUserName.value = result.name;
      maskedEmail.value = result.maskedEmail || '';
      pageStep.value = 2;
    } else {
      throw new Error(result.message || '發生未知錯誤');
    }
  } catch (error) {
    errorMessage.value = describeBindingError(error).message;
  } finally {
    isVerifying.value = false;
  }
};

// 寄送驗證信；在「請收信」頁也用來重新寄送。寄信不自動重試，避免重複寄出
const initiateBinding = async () => {
  const resending = pageStep.value === 4;
  isBinding.value = true;
  errorMessage.value = '';
  resentNotice.value = false;
  try {
    const result = await initiateLineBindingVerification({
      phone: phoneNumber.value,
      lineId: lineUserId.value,
    });
    if (result.status !== 'success') throw new Error(result.message || '發送驗證信時發生未知錯誤');
    if (result.maskedEmail) maskedEmail.value = result.maskedEmail;
    startCountdown(result.resendAfter ?? 60);
    resentNotice.value = resending;
    pageStep.value = 4;
  } catch (error) {
    const info = describeBindingError(error);
    if (info.reason === 'cooldown') {
      // 剛剛已寄出（例如上一次回應沒送達）：直接到收信頁，倒數結束才能重寄
      if (info.details.maskedEmail) maskedEmail.value = info.details.maskedEmail;
      startCountdown(info.details.retryAfter);
      pageStep.value = 4;
      return;
    }
    errorMessage.value = info.message;
  } finally {
    isBinding.value = false;
  }
};

const resetProcess = () => {
  pageStep.value = 1;
  phoneNumber.value = '';
  foundUserName.value = '';
  maskedEmail.value = '';
  errorMessage.value = '';
  resentNotice.value = false;
  startCountdown(0);
};

</script>