<!-- 帳號申請審核：LINE 通知開啟（/account-review/{申請編號}），以 LINE 身分登入；處理完可接著看其他待審申請 -->
<template>
  <div class="arv">
    <div v-if="loading" class="arv-center"><v-progress-circular indeterminate size="32" width="3" color="#0071e3" /></div>
    <div v-else-if="error" class="arv-center">
      <div class="mac-sheet arv-card">
        <div class="arv-message">{{ error }}</div>
        <a v-if="needBinding" class="mac-btn mac-btn--primary mac-btn--lg mac-btn--block" href="/?liff_path=line-binding">綁定 LINE</a>
        <button v-else type="button" class="mac-btn mac-btn--primary mac-btn--lg mac-btn--block" @click="start()">重試</button>
      </div>
    </div>
    <template v-else>
      <div class="arv-head">
        <button v-if="openId" type="button" class="arv-back" aria-label="返回清單" @click="showList"><v-icon size="22">mdi-chevron-left</v-icon></button>
        <span>{{ openId ? '審核申請' : '帳號申請' }}</span>
      </div>
      <AccountReviewForm v-if="openId" :key="openId" :request-id="openId" @done="showList" />
      <RequestList v-else class="arv-list" :items="items" @open="openId = $event.id" />
    </template>
  </div>
</template>

<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import liff from '@line/liff';
import { useUserStore } from '@/store/user';
import { getLiffProfileOrRelogin, initLiffAndEnsureLogin } from '@/utils/liffAuth';
import { accountReviewLoginRedirectUri, LIFF_IDS } from '@/utils/liffApps';
import { withBindingRetry } from '@/utils/lineBindingError';
import { requestError, reviewCall, useLineIdentity } from '@/utils/accountRequest';
import AccountReviewForm from '@/components/accountRequest/AccountReviewForm.vue';
import RequestList from '@/components/accountRequest/RequestList.vue';

const props = defineProps({ requestId: { type: String, default: '' } });
const userStore = useUserStore();
const loading = ref(true);
const error = ref('');
const needBinding = ref(false);
const items = ref([]);
const openId = ref('');

function fail(e) {
  console.error('[AccountReview]', e);
  const info = requestError(e);
  error.value = info.message;
  needBinding.value = /尚未綁定/.test(info.message);
}

async function showList() {
  openId.value = '';
  loading.value = true;
  try { items.value = (await withBindingRetry(() => reviewCall('list'))).items; } catch (e) { fail(e); }
  loading.value = false;
}

// 電腦瀏覽器已登入系統時沿用登入身分（過期就改用 LINE）；LINE 內一律用 LINE 身分
async function start(byLine = liff.isInClient() || !userStore.sessionId) {
  loading.value = true;
  error.value = '';
  useLineIdentity(byLine);
  try {
    if (byLine) {
      const redirectUri = accountReviewLoginRedirectUri(window.location.origin, props.requestId);
      if (!await initLiffAndEnsureLogin(LIFF_IDS.lineBinding, { redirectUri })) return;
      if (!await getLiffProfileOrRelogin({ redirectUri })) return;
    }
    items.value = (await withBindingRetry(() => reviewCall('list'))).items;
    openId.value = props.requestId;
  } catch (e) {
    if (!byLine && requestError(e).code === 'unauthenticated') { await start(true); return; }
    fail(e);
  }
  loading.value = false;
}
onBeforeUnmount(() => useLineIdentity(false));

// App.vue 會依 liff_path 再導到本頁一次，等它跑完再開始
onMounted(async () => { await nextTick(); start(); });
</script>

<style scoped>
.arv { display: flex; flex-direction: column; height: 100dvh; background: #f5f5f7; color: #1d1d1f; font-family: -apple-system, BlinkMacSystemFont, "PingFang TC", "Noto Sans TC", sans-serif; }
.arv > * { width: 100%; max-width: 940px; margin-left: auto; margin-right: auto; }
.arv-center { display: grid; place-items: center; flex: 1 1 auto; padding: 24px 16px; }
.arv-card { width: 100%; max-width: 400px; padding: 20px 16px 16px; background: #fff; }
.arv-message { margin-bottom: 16px; font-size: 16px; text-align: center; overflow-wrap: anywhere; }
.arv-card .mac-btn { height: 46px; font-size: 16px; }
.arv-head { position: relative; display: flex; flex-shrink: 0; align-items: center; justify-content: center; min-height: 56px; background: #f6f6f8; border-bottom: 1px solid rgba(0, 0, 0, 0.08); font-size: 17px; font-weight: 600; }
.arv-back { position: absolute; left: 8px; display: grid; place-content: center; width: 44px; height: 44px; border: 0; background: none; color: #0071e3; cursor: pointer; }
.arv-list { flex: 1 1 auto; min-height: 0; background: #fff; overflow-y: auto; }
</style>
