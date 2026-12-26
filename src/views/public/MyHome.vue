<!-- 客戶自助查詢（由官方 LINE 開啟）：繳款、文件、預約、提出問題；只看得到自己綁定的戶別 -->
<template>
  <div class="mh">
    <div v-if="error" class="mh-state"><v-icon size="44" color="#8e8e93">mdi-alert-circle-outline</v-icon><b>無法開啟</b><p>{{ error }}</p><button type="button" class="mh-btn" @click="start">重試</button></div>
    <div v-else-if="!data" class="mh-state"><v-progress-circular indeterminate size="40" width="4" color="#0071e3" /></div>
    <div v-else-if="!data.bound" class="mh-state"><v-icon size="44" color="#8e8e93">mdi-link-variant-off</v-icon><b>尚未綁定戶別</b><p>請向服務人員索取綁定 QR Code</p><a class="mh-btn" :href="data.addFriendUrl">開啟官方 LINE</a></div>
    <template v-else>
      <header class="mh-head">
        <span class="mh-project">{{ data.projectName }}</span>
        <div v-if="data.units.length > 1" class="mh-units"><button v-for="u in data.units" :key="u.unitId" type="button" :class="{ 'is-active': u.unitId === unit?.unitId }" @click="setUnit(u.unitId)">{{ u.unitId }}</button></div>
        <h1 v-else-if="unit">{{ unit.unitId }}</h1>
        <span v-if="unit" class="mh-name">{{ unit.buyerName }}</span>
      </header>
      <div v-if="!unit" class="mh-state"><b>{{ data.pendingUnits.join('、') }}</b><p>簽約完成後即可查詢</p></div>
      <template v-else>
        <nav class="mh-tabs" role="tablist"><button v-for="t in TABS" :key="t.id" type="button" role="tab" :aria-selected="tab === t.id" :class="{ 'is-active': tab === t.id }" @click="setTab(t.id)"><v-icon size="22">{{ t.icon }}</v-icon>{{ t.label }}</button></nav>

        <main v-if="tab === 'payments'">
          <section v-if="next" class="mh-card mh-next">
            <span class="mh-kicker" :class="{ 'is-late': next.state === 'overdue' }">{{ next.state === 'overdue' ? '已過繳款日' : '下一期' }}</span>
            <strong>{{ next.expectedAmount ? `NT$ ${money(next.expectedAmount)}` : '金額待通知' }}</strong>
            <span class="mh-next-meta">{{ next.period }}<br />繳款日 {{ slashDate(next.expectedDate) || '待通知' }}</span>
            <div v-if="data.bankInfo" class="mh-bank"><small>匯款資訊</small>{{ data.bankInfo }}</div>
            <button type="button" class="mh-btn" @click="proofFor = next">{{ unit.proofs[next.id] ? '重新上傳匯款證明' : '上傳匯款證明' }}</button>
            <span v-if="unit.proofs[next.id]" class="mh-ok"><v-icon size="18">mdi-check-circle</v-icon>{{ fullTime(unit.proofs[next.id]) }} 已上傳，等待確認</span>
          </section>
          <section class="mh-card mh-sum"><div><small>已繳</small><b>{{ money(unit.paidYuan) }}</b></div><div><small>待繳</small><b>{{ money(sumExpected(own)) }}</b></div></section>
          <template v-if="own.length"><h2>待繳</h2><section class="mh-card"><div v-for="r in own" :key="r.id" class="mh-row"><span><b>{{ r.period }}</b><small :class="{ 'is-late': r.state === 'overdue' }">{{ slashDate(r.expectedDate) || '日期待通知' }}</small><small v-if="unit.proofs[r.id]" class="is-ok">已上傳證明</small></span><strong>{{ r.expectedAmount ? money(r.expectedAmount) : '—' }}</strong><button type="button" class="mh-mini" :aria-label="`上傳 ${r.period} 匯款證明`" @click="proofFor = r"><v-icon size="22">mdi-upload</v-icon></button></div></section></template>
          <template v-if="bank.length"><h2>銀行貸款</h2><section class="mh-card"><div v-for="r in bank" :key="r.id" class="mh-row"><span><b>{{ r.period }}</b><small>{{ r.expectedDate >= todayKey() ? `預計 ${slashDate(r.expectedDate)} 撥款` : '待撥款' }}</small></span><strong>{{ r.expectedAmount ? money(r.expectedAmount) : '—' }}</strong></div></section></template>
          <template v-if="unit.paid.length"><h2>已繳</h2><section class="mh-card"><div v-for="r in unit.paid" :key="r.id" class="mh-row"><span><b>{{ r.period }}</b><small>{{ slashDate(r.date) }}</small></span><strong>{{ money(r.amount) }}</strong><v-icon size="22" color="#248a3d">mdi-check-circle</v-icon></div></section></template>
          <div v-if="!unit.planned.length && !unit.paid.length" class="mh-none">目前沒有繳款資料</div>
        </main>

        <main v-else-if="tab === 'docs'">
          <section v-if="unit.docs.length" class="mh-card"><button v-for="d in unit.docs" :key="d.id" type="button" class="mh-row" @click="openFile(d.file.url)"><v-icon size="28" color="#6e6e73">mdi-file-document-outline</v-icon><span><b>{{ d.title }}</b><small>{{ shortTime(d.at) }}</small></span><v-icon size="22" color="#c7c7cc">mdi-chevron-right</v-icon></button></section>
          <div v-else class="mh-none">目前沒有文件</div>
        </main>

        <main v-else-if="tab === 'bookings'">
          <section v-if="unit.bookings.length" class="mh-card"><div v-for="(b, i) in unit.bookings" :key="i" class="mh-row"><span><b>{{ b.type }}</b><small>{{ slashDate(b.date) }} {{ b.timeSlot }}</small></span><span class="mh-tag">{{ b.status || '預約中' }}</span></div></section>
          <div v-else class="mh-none">目前沒有預約</div>
          <button v-if="data.bookingUrl" type="button" class="mh-btn mh-wide" @click="openFile(data.bookingUrl)">前往預約</button>
        </main>

        <main v-else>
          <button type="button" class="mh-btn mh-wide" @click="writing = true">提出問題</button>
          <section v-for="c in unit.cases" :key="c.id" class="mh-card mh-case">
            <button type="button" class="mh-row" :aria-expanded="openCase === c.id" @click="openCase = openCase === c.id ? '' : c.id"><span><b>{{ c.title }}</b><small>#{{ c.no }}・{{ shortTime(c.updatedAt) }}</small></span><span class="mh-tag" :class="{ 'is-done': c.status === 'done' }">{{ c.statusLabel }}</span><v-icon size="22" color="#c7c7cc">{{ openCase === c.id ? 'mdi-chevron-up' : 'mdi-chevron-down' }}</v-icon></button>
            <div v-if="openCase === c.id" class="mh-thread">
              <p v-if="c.text">{{ c.text }}</p><FileChips :files="c.files" />
              <div v-for="(u, i) in c.updates" :key="i" class="mh-update"><small>{{ fullTime(u.at) }}<template v-if="u.status">・{{ u.statusLabel }}</template></small><p v-if="u.text">{{ u.text }}</p><FileChips :files="u.files" /></div>
              <button type="button" class="mh-btn mh-btn--plain" @click="replyTo = c">補充說明</button>
            </div>
          </section>
          <div v-if="!unit.cases.length" class="mh-none">還沒有提出過問題</div>
        </main>
      </template>
    </template>
    <MyHomeSheet v-if="sheet" :mode="sheet.mode" :title="sheet.title" :types="data.caseTypes" :submit="sheet.submit" :upload="upload" @close="closeSheet" />
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import liff from '@line/liff';
import { customerCarePortalApi } from '@/api';
import FileChips from '@/components/customerCare/FileChips.vue';
import MyHomeSheet from '@/components/customerCare/MyHomeSheet.vue';
import { careErrorText, fullTime, money, newClientId, portalFile, shortTime, slashDate, todayKey } from '@/components/customerCare/careApi';
import { getLiffAccessToken, getLiffProfileOrRelogin, initLiffAndEnsureLogin } from '@/utils/liffAuth';
import { LIFF_IDS, myHomeLoginRedirectUri } from '@/utils/liffApps';

const TABS = [{ id: 'payments', label: '繳款', icon: 'mdi-cash-multiple' }, { id: 'docs', label: '文件', icon: 'mdi-file-document-outline' }, { id: 'bookings', label: '預約', icon: 'mdi-calendar-check-outline' }, { id: 'cases', label: '問題', icon: 'mdi-comment-question-outline' }];
const route = useRoute();
const router = useRouter();
const projectId = computed(() => String(route.params.projectId || ''));
const tab = computed(() => (TABS.some(t => t.id === route.query.tab) ? route.query.tab : 'payments'));
const setTab = (id) => { router.replace({ query: { ...route.query, tab: id } }); window.scrollTo({ top: 0 }); };
// 戶別放在網址：從通知進來直接開到那一戶，登入回跳與重新整理也留在同一戶
const unitId = computed(() => String(route.query.unit || ''));
const setUnit = id => router.replace({ query: { ...route.query, unit: id } });

const data = ref(null);
const error = ref('');
const unit = computed(() => data.value?.units.find(u => u.unitId === unitId.value) || data.value?.units[0] || null);
// 銀行貸款由銀行撥款：和客戶要繳的分開列，不請客戶匯款或上傳證明
const own = computed(() => (unit.value?.planned || []).filter(r => r.state !== 'bank'));
const bank = computed(() => (unit.value?.planned || []).filter(r => r.state === 'bank'));
const next = computed(() => own.value.find(r => r.expectedDate) || own.value[0] || null);
const sumExpected = list => list.reduce((sum, r) => sum + (r.expectedAmount || 0), 0);
const proofFor = ref(null);
const writing = ref(false);
const replyTo = ref(null);
const openCase = ref('');
watch(() => data.value?.projectName, (name) => { if (name) document.title = name; });

const call = (action, payload = {}) => customerCarePortalApi({ ...payload, action, projectId: projectId.value, accessToken: getLiffAccessToken() });
async function start() {
  error.value = '';
  data.value = null;
  try {
    const redirectUri = myHomeLoginRedirectUri(window.location.origin, projectId.value, { tab: tab.value, unit: unitId.value });
    if (!await initLiffAndEnsureLogin(LIFF_IDS.form, { redirectUri })) return;
    // 登入憑證過期時在這裡重新登入，不讓客戶看到驗證錯誤
    if (!await getLiffProfileOrRelogin({ redirectUri })) return;
    data.value = await call('home');
  } catch (e) { console.error('[MyHome]', e); error.value = careErrorText(e); }
}
start();

const upload = async file => call('upload', await portalFile(file));
// LINE 內建瀏覽器在部分手機無法顯示 PDF，改用外部瀏覽器開啟
const openFile = (url) => { if (liff.isInClient()) liff.openWindow({ url, external: true }); else window.open(url, '_blank', 'noopener'); };

const sheet = computed(() => {
  if (proofFor.value) return { mode: 'proof', title: `${proofFor.value.period} 匯款證明`, submit: async ({ assetIds, clientId }) => { data.value = await call('proof', { unitId: unit.value.unitId, recordId: proofFor.value.id, assetId: assetIds[0], clientId }); } };
  if (replyTo.value) return { mode: 'reply', title: '補充說明', submit: async ({ text, assetIds }) => { data.value = await call('caseReply', { id: replyTo.value.id, text, assetIds }); } };
  if (writing.value) return { mode: 'case', title: '提出問題', submit: async ({ title, type, text, assetIds }) => { data.value = await call('caseCreate', { unitId: unit.value.unitId, title, type, text, assetIds, clientId: newClientId() }); } };
  return null;
});
function closeSheet() { proofFor.value = null; replyTo.value = null; writing.value = false; }
</script>

<style scoped>
.mh { min-height: 100dvh; padding-bottom: calc(32px + env(safe-area-inset-bottom, 0px)); background: #f2f2f7; color: #1d1d1f; font-family: -apple-system, BlinkMacSystemFont, "PingFang TC", "Noto Sans TC", sans-serif; font-size: 17px; line-height: 1.45; overflow-wrap: anywhere; }
.mh > *, .mh main > * { max-width: 560px; margin-right: auto; margin-left: auto; }
.mh button { font: inherit; }
.mh-state { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; min-height: 56dvh; padding: 24px; text-align: center; }
.mh-state b { font-size: 21px; } .mh-state p { margin: 0 0 10px; color: #48484a; }
.mh-head { padding: 22px 20px 12px; }
.mh-project { color: #6e6e73; font-size: 16px; }
.mh-head h1 { margin: 0; font-size: 32px; line-height: 1.2; letter-spacing: -0.02em; }
.mh-name { font-size: 18px; }
.mh-units { display: flex; flex-wrap: wrap; gap: 8px; margin: 8px 0; }
.mh-units button { min-height: 44px; padding: 0 18px; border: 0; border-radius: 22px; background: #e3e3e8; color: #1d1d1f; font-weight: 600; }
.mh-units .is-active { background: #1d1d1f; color: #fff; }
.mh-tabs { position: sticky; top: 0; z-index: 2; display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px; padding: 8px 12px; background: rgba(242, 242, 247, 0.97); }
.mh-tabs button { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; min-height: 58px; border: 0; border-radius: 13px; background: transparent; color: #48484a; font-size: 15px; font-weight: 500; }
.mh-tabs .is-active { background: #fff; color: #0066cc; font-weight: 700; box-shadow: 0 1px 4px rgba(0, 0, 0, 0.09); }
.mh main { display: flex; flex-direction: column; gap: 12px; padding: 8px 14px 0; }
.mh h2 { width: 100%; margin: 12px auto -4px; padding: 0 6px; color: #6e6e73; font-size: 16px; font-weight: 600; }
.mh-card { width: 100%; overflow: hidden; border-radius: 16px; background: #fff; }
.mh-next { display: flex; flex-direction: column; gap: 6px; padding: 18px; }
.mh-kicker { color: #0066cc; font-weight: 600; }
.is-late { color: #b3261b !important; font-weight: 600; } .is-ok { color: #1f7a36 !important; font-weight: 600; }
.mh-next strong { font-size: 33px; line-height: 1.15; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
.mh-next-meta { color: #48484a; }
.mh-bank { margin: 6px 0; padding: 12px 14px; border-radius: 12px; background: #f2f2f7; white-space: pre-wrap; user-select: text; }
.mh-bank small { display: block; color: #6e6e73; font-size: 14px; }
.mh-ok { display: inline-flex; align-items: center; gap: 5px; color: #1f7a36; font-size: 15px; }
.mh-btn { display: inline-flex; align-items: center; justify-content: center; min-height: 50px; padding: 0 24px; border: 0; border-radius: 13px; background: #0071e3; color: #fff; font-weight: 600; text-decoration: none; }
.mh-btn:active { background: #005bb8; }
.mh-btn--plain { width: 100%; margin-top: 12px; background: #e8f1fd; color: #0058b0; }
.mh-wide { width: 100%; }
.mh-sum { display: grid; grid-template-columns: 1fr 1fr; }
.mh-sum div { padding: 13px 18px; } .mh-sum div + div { border-left: 1px solid #ececf0; }
.mh-sum small { display: block; color: #6e6e73; font-size: 15px; } .mh-sum b { font-size: 21px; font-variant-numeric: tabular-nums; }
.mh-row { display: flex; align-items: center; gap: 12px; width: 100%; min-height: 62px; padding: 10px 16px; border: 0; background: #fff; color: #1d1d1f; text-align: left; }
.mh-row + .mh-row { border-top: 1px solid #ececf0; }
.mh-row > span:not(.mh-tag) { flex: 1 1 auto; min-width: 0; }
.mh-row b { display: block; font-weight: 600; } .mh-row small { display: block; color: #6e6e73; font-size: 15px; }
.mh-row strong { font-variant-numeric: tabular-nums; }
.mh-mini { display: grid; place-items: center; flex-shrink: 0; width: 44px; height: 44px; margin-right: -6px; border: 0; border-radius: 50%; background: #e8f1fd; color: #0066cc; }
.mh-tag { flex-shrink: 0; padding: 4px 12px; border-radius: 14px; background: #e8f1fd; color: #0058b0; font-size: 15px; font-weight: 600; }
.mh-tag.is-done { background: #e0f5e5; color: #1f7a36; }
.mh-thread { padding: 4px 16px 16px; border-top: 1px solid #ececf0; }
.mh-thread p { margin: 6px 0 0; white-space: pre-wrap; }
.mh-update { margin-top: 12px; padding: 11px 14px; border-radius: 12px; background: #f2f2f7; }
.mh-update small { color: #6e6e73; font-size: 14px; }
.mh-none { padding: 32px 16px; color: #6e6e73; text-align: center; }
</style>
