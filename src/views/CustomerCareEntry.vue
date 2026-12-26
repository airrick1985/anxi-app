<!-- 簽約客戶管理的 LINE 通知入口：以 LINE 身分登入後，直接開到指定的對話、戶別或分頁 -->
<template>
  <div class="cce">
    <div v-if="!error" class="cce-loading"><v-progress-circular indeterminate size="28" width="3" color="#0071e3" />開啟中</div>
    <div v-else class="mac-sheet cce-card">
      <div class="mac-sheet-head">無法開啟</div>
      <div class="mac-sheet-section">{{ error }}</div>
      <div class="cce-actions">
        <a v-if="kind === 'binding'" class="mac-btn mac-btn--primary mac-btn--lg mac-btn--block" href="/?liff_path=line-binding">綁定 LINE</a>
        <button v-if="kind === 'failed'" type="button" class="mac-btn mac-btn--primary mac-btn--lg mac-btn--block" @click="reload">重試</button>
        <button type="button" class="mac-btn mac-btn--lg mac-btn--block" @click="manualLogin">帳號密碼登入</button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { careErrorText } from '@/components/customerCare/careApi';
import { nextTick, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import liff from '@line/liff';
import { useUserStore } from '@/store/user';
import { getLiffProfileOrRelogin, initializeLiff, initLiffAndEnsureLogin } from '@/utils/liffAuth';
import { careLoginRedirectUri, LIFF_IDS } from '@/utils/liffApps';

const props = defineProps({ projectId: { type: String, required: true } });
const route = useRoute();
const router = useRouter();
const userStore = useUserStore();
const error = ref('');
const kind = ref('failed'); // failed：可重試；binding：未綁定 LINE；denied：權限不足

const query = () => Object.fromEntries(['tab', 'thread', 'unit'].map(k => [k, String(route.query[k] || '')]).filter(([, v]) => v));
const target = () => {
  const q = query();
  if (q.tab === 'cases') q.tab = 'tasks';
  return { name: 'CustomerCare', params: { projectId: props.projectId }, query: q };
};
const fail = (k, message) => { kind.value = k; error.value = message; };
const reload = () => window.location.reload();
const manualLogin = () => router.replace({ name: 'Login', query: { redirect: router.resolve(target()).fullPath } });

onMounted(async () => {
  // App.vue 會依 liff_path 再導到本頁一次，等它跑完再導頁，否則會被取消
  await nextTick();
  if (userStore.isLoggedIn) { router.replace(target()); return; }
  try {
    await initializeLiff(LIFF_IDS.customerManagement);
    if (!liff.isInClient()) { manualLogin(); return; } // 一般瀏覽器用帳號密碼登入
    const redirectUri = careLoginRedirectUri(window.location.origin, props.projectId, query());
    if (!await initLiffAndEnsureLogin(LIFF_IDS.customerManagement, { redirectUri })) return;
    const profile = await getLiffProfileOrRelogin({ redirectUri });
    if (!profile) return;
    if (!await userStore.fetchUserByLineId(profile.userId)) { fail('binding', '您的 LINE 尚未綁定系統帳號'); return; }
    if (!userStore.canUseCustomerCare) { fail('denied', '您沒有「簽約客戶管理」權限'); return; }
    router.replace(target());
  } catch (e) {
    console.error('[CustomerCareEntry]', e);
    fail('failed', careErrorText(e));
  }
});
</script>

<style scoped>
.cce { display: grid; place-items: center; min-height: 100dvh; padding: 24px 16px; background: #f5f5f7; }
.cce-loading { display: flex; flex-direction: column; align-items: center; gap: 12px; color: #6e6e73; }
.cce-card { width: 100%; max-width: 400px; background: #fff; overflow-wrap: anywhere; }
.cce-actions { display: flex; flex-direction: column; gap: 10px; padding: 4px 16px 18px; }
</style>
