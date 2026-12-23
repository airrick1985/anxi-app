<!-- 客戶掃描綁定 QR Code 的頁面：/#/bind/{綁定碼} -->
<template>
  <div class="lbp">
    <div v-if="loading" class="lbp-loading"><v-progress-circular indeterminate size="44" color="#06c755" /></div>
    <template v-else>
      <div v-if="failed || info.status === 'invalid'" class="lbp-card">
        <v-icon size="44" color="#8e8e93">mdi-link-variant-off</v-icon>
        <div class="lbp-title">{{ failed ? '暫時無法開啟' : 'QR Code 已失效' }}</div>
        <button v-if="failed" type="button" class="mac-btn mac-btn--lg mac-btn--primary" @click="load">重試</button>
        <div v-else class="lbp-sub">請洽服務人員重新取得</div>
      </div>
      <template v-else>
        <div class="lbp-head">
          <div class="lbp-project">{{ info.projectName }}</div>
          <div class="lbp-unit">{{ info.unitId }}</div>
          <div v-if="info.maskedName" class="lbp-sub">{{ info.maskedName }}</div>
        </div>
        <LineBindingInvite :key="code" :invite="{ ...info, code }" />
      </template>
    </template>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import LineBindingInvite from '@/components/customerLine/LineBindingInvite.vue';
import { fetchInviteInfo } from '@/utils/customerLineBinding';

const route = useRoute();
const code = computed(() => String(route.params.code || '').toUpperCase());
const loading = ref(true);
const failed = ref(false);
const info = ref(null);

async function load() {
  loading.value = true;
  failed.value = false;
  try {
    info.value = await fetchInviteInfo(code.value);
  } catch (e) {
    console.error('[LineBindPage] 載入失敗:', e);
    failed.value = true;
  } finally {
    loading.value = false;
  }
}
watch(code, load, { immediate: true });
</script>

<style scoped>
.lbp { min-height: 100dvh; padding: max(48px, 8dvh) 16px 32px; background: #f2f2f7; color: #1d1d1f; font-family: -apple-system, BlinkMacSystemFont, "PingFang TC", "Noto Sans TC", sans-serif; }
.lbp > * { max-width: 420px; margin-left: auto; margin-right: auto; }
.lbp-loading { display: grid; place-items: center; min-height: 40dvh; }
.lbp-card { padding: 28px 18px; border-radius: 14px; background: #fff; text-align: center; }
.lbp-card .mac-btn { margin-top: 16px; }
.lbp-title { margin-top: 8px; font-size: 20px; font-weight: 700; }
.lbp-head { margin-bottom: 18px; text-align: center; overflow-wrap: anywhere; }
.lbp-project { color: #6e6e73; font-size: 16px; }
.lbp-unit { font-size: 32px; font-weight: 700; line-height: 1.25; }
.lbp-sub { margin-top: 4px; color: #48484a; font-size: 16px; }
</style>
