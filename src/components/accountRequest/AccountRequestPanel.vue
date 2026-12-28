<!-- 人員管理「申請」分頁：帳號申請清單、審核視窗、申請連結 -->
<template>
  <div>
    <div class="arp-bar">
      <div class="mac-form-seg">
        <button v-for="s in STATUS" :key="s.value" type="button" class="mac-form-seg-btn" :class="{ 'is-active': status === s.value }" @click="status = s.value">{{ s.label }}</button>
      </div>
      <span class="mac-spacer"></span>
      <button type="button" class="mac-btn" @click="linksOpen = true"><v-icon size="16">mdi-link-variant</v-icon><span>申請連結</span></button>
    </div>

    <div v-if="loading" class="mac-list-loading"><v-progress-circular indeterminate size="24" width="2" color="grey" /></div>
    <div v-else-if="error" class="arp-error">
      <div class="mac-callout mac-callout--error"><v-icon size="16">mdi-alert-circle-outline</v-icon><span>{{ error }}</span></div>
      <button type="button" class="mac-btn" @click="load">重試</button>
    </div>
    <RequestList v-else :items="items" :empty-text="status === 'done' ? '沒有已處理的申請' : undefined" @open="opened = $event" />

    <v-dialog :model-value="!!opened" persistent :fullscreen="!mdAndUp" :max-width="mdAndUp ? 940 : undefined">
      <v-card v-if="opened" class="mac-sheet arp-sheet" :class="{ 'arp-sheet--full': !mdAndUp }">
        <div class="mac-sheet-head">
          <span>{{ opened.status === 'pending' ? '審核申請' : '申請紀錄' }}</span>
          <button type="button" class="mac-sheet-close" title="關閉" @click="opened = null"><v-icon size="18">mdi-close</v-icon></button>
        </div>
        <AccountReviewForm :request-id="opened.id" @done="onDone" />
      </v-card>
    </v-dialog>
    <ApplyLinkDialog v-model="linksOpen" />
  </div>
</template>

<script setup>
import { ref, watch } from 'vue';
import { useDisplay } from 'vuetify';
import { requestError, reviewCall } from '@/utils/accountRequest';
import AccountReviewForm from './AccountReviewForm.vue';
import ApplyLinkDialog from './ApplyLinkDialog.vue';
import RequestList from './RequestList.vue';

const emit = defineEmits(['count', 'approved']);
const { mdAndUp } = useDisplay();
const STATUS = [{ value: 'pending', label: '待審核' }, { value: 'done', label: '已處理' }];
const status = ref('pending');
const items = ref([]);
const loading = ref(true);
const error = ref('');
const opened = ref(null);
const linksOpen = ref(false);
let latest = 0;

async function load() {
  latest += 1;
  const ticket = latest;
  error.value = '';
  try {
    const result = await reviewCall('list', { status: status.value });
    if (ticket !== latest) return;
    items.value = result.items;
    emit('count', result.pendingCount);
  } catch (e) {
    if (ticket === latest) error.value = requestError(e).message;
  }
  if (ticket === latest) loading.value = false;
}
watch(status, () => { loading.value = true; load(); }, { immediate: true });

function onDone(result) {
  opened.value = null;
  load();
  if (result === 'approved') emit('approved');
}
defineExpose({ load });
</script>

<style scoped>
.arp-bar { display: flex; align-items: center; gap: 8px; padding: 10px 16px; }
.arp-bar .mac-spacer { flex: 1 1 auto; }
.arp-error { display: flex; align-items: center; gap: 8px; padding: 12px 16px; }
.arp-error .mac-callout { flex: 1 1 auto; }
.arp-sheet { display: flex; flex-direction: column; }
/* Vuetify 對話框卡片是 flex: 1 1 100%，會蓋掉高度；用 flex-basis 限制，內容才會在視窗內捲動 */
.mac-sheet.arp-sheet:not(.arp-sheet--full) { flex: 0 1 auto; max-height: min(86vh, 860px); }
.mac-sheet.arp-sheet--full { height: 100%; border-radius: 0 !important; }
.arp-sheet--full .mac-sheet-head { min-height: 56px; padding-left: 58px; }
</style>
