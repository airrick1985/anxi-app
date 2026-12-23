<!-- 客戶端：加入官方 LINE 並綁定。表單送出成功頁與 QR Code 綁定頁共用 -->
<template>
  <div class="lbi">
    <template v-if="state === 'bound'">
      <v-icon size="44" color="#06c755">mdi-check-circle</v-icon>
      <div class="lbi-title">{{ invite.unitId }} 已綁定官方 LINE</div>
    </template>
    <template v-else>
      <div class="lbi-title"><span>加入官方 LINE</span><span>「{{ invite.channelName }}」</span></div>
      <template v-if="isPhone">
        <a class="lbi-btn" :href="invite.messageUrl"><v-icon size="22">mdi-message</v-icon>開啟 LINE 綁定</a>
        <div class="lbi-tip"><span>開啟對話後按「傳送」，</span><span>收到「綁定成功」即完成</span></div>
        <a class="lbi-link" :href="invite.addFriendUrl"><span>無法開啟？先加入好友，</span><span>再回到這裡綁定</span></a>
      </template>
      <template v-else>
        <img v-if="qr" :src="qr" class="lbi-qr" alt="綁定 QR Code" />
        <div class="lbi-tip">請用手機掃描綁定</div>
      </template>
    </template>
  </div>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { bindPageUrl, bindingQrDataUrl, fetchInviteInfo } from '@/utils/customerLineBinding';

const props = defineProps({
  // { status, code, unitId, channelName, messageUrl, addFriendUrl }
  invite: { type: Object, required: true },
});

const state = ref(props.invite.status);
const qr = ref('');
// LINE 網址只支援 iOS 與 Android；電腦改用手機掃描
const isPhone = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

let checking = false;
// 從 LINE 切回來時確認是否已綁定
async function recheck() {
  if (document.visibilityState !== 'visible' || state.value === 'bound' || !props.invite.code || checking) return;
  checking = true;
  try {
    if ((await fetchInviteInfo(props.invite.code)).status === 'bound') state.value = 'bound';
  } catch (e) {
    console.warn('[LineBindingInvite] 確認綁定狀態失敗:', e);
  } finally {
    checking = false;
  }
}

onMounted(async () => {
  document.addEventListener('visibilitychange', recheck);
  if (!isPhone && props.invite.code) qr.value = await bindingQrDataUrl(bindPageUrl(props.invite.code)).catch(() => '');
});
onBeforeUnmount(() => document.removeEventListener('visibilitychange', recheck));
</script>

<style scoped>
.lbi { padding: 22px 18px; border-radius: 14px; background: #fff; color: #1d1d1f; text-align: center; }
.lbi-title { font-size: 18px; font-weight: 700; line-height: 1.4; overflow-wrap: anywhere; }
/* 斷行只落在片語之間 */
.lbi-title span, .lbi-tip span, .lbi-link span { display: inline-block; }
.lbi-btn { display: flex; align-items: center; justify-content: center; gap: 8px; min-height: 52px; margin-top: 16px; border-radius: 12px; background: #06c755; color: #fff; font-size: 18px; font-weight: 700; text-decoration: none; }
.lbi-btn:active { filter: brightness(0.94); }
.lbi-btn:focus-visible { outline: 3px solid rgba(6, 199, 85, 0.4); outline-offset: 2px; }
.lbi-tip { margin-top: 12px; color: #48484a; font-size: 15px; line-height: 1.6; }
.lbi-link { display: inline-block; margin-top: 10px; padding: 8px; color: #0071e3; font-size: 15px; text-decoration: none; }
.lbi-qr { display: block; width: 200px; height: 200px; margin: 14px auto 0; }
</style>
