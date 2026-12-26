<!-- 一則通知的發送結果 -->
<template>
  <CareSheet :title="data?.notice.title || '通知'" :width="640" full @close="$emit('close')">
    <div v-if="error" class="mac-callout mac-callout--error nd-error">{{ error }}</div>
    <div v-else-if="!data" class="mac-list-loading"><v-progress-circular indeterminate size="24" width="3" color="#0071e3" /></div>
    <template v-else>
      <div class="nd-head">
        <div class="nd-meta"><span class="mac-tag" :class="NOTICE_STATUS[data.notice.status]?.tag">{{ NOTICE_STATUS[data.notice.status]?.label }}</span><span>{{ data.notice.status === 'scheduled' ? `${fullTime(data.notice.scheduledAt)} 發送` : fullTime(data.notice.doneAt || data.notice.createdAt) }}</span><span>{{ data.notice.createdByName }}</span></div>
        <div v-if="data.notice.error" class="mac-callout mac-callout--error"><v-icon size="18">mdi-alert-circle-outline</v-icon>{{ data.notice.error }}</div>
        <p v-if="data.notice.body">{{ data.notice.body }}</p><FileChips :files="data.files" />
      </div>
      <div v-if="data.results.length" class="nd-filter"><button v-for="f in filters" :key="f.id" type="button" :class="{ 'is-active': filter === f.id }" @click="filter = f.id">{{ f.label }}<span>{{ f.count }}</span></button></div>
      <component :is="r.threadId ? 'button' : 'div'" v-for="r in shown" :key="r.id" :type="r.threadId ? 'button' : undefined" class="nd-row" @click="r.threadId && openThread(r.threadId)">
        <span><b>{{ r.unitIds.join('、') }} {{ r.name }}</b><small v-if="r.error">{{ r.error }}</small></span><span class="nd-channel">{{ { line: 'LINE', sms: '簡訊' }[r.channel] || '' }}</span><span class="mac-tag" :class="RESULT_STATUS[r.status]?.tag">{{ RESULT_STATUS[r.status]?.label }}</span>
      </component>
      <div v-if="data.notice.status === 'scheduled'" class="mac-list-empty">{{ data.notice.targetCount }} 戶，發送時依當下資料產生名單</div>
    </template>
    <template v-if="data && (data.notice.status === 'scheduled' || canRetry)" #foot><span class="mac-spacer"></span><button v-if="data.notice.status === 'scheduled'" type="button" class="mac-btn mac-btn--danger" :disabled="busy" @click="run('noticeCancel', '已取消')">取消預約</button><button v-else type="button" class="mac-btn mac-btn--primary" :disabled="busy" @click="run('noticeRetry', '已重送')"><v-progress-circular v-if="busy" indeterminate size="14" width="2" />重送失敗的客戶</button></template>
  </CareSheet>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import { useToast } from './careToast';
import CareSheet from './CareSheet.vue';
import FileChips from './FileChips.vue';
import { useCare } from './useCare';
import { careErrorText, fullTime, NOTICE_STATUS, RESULT_STATUS } from './careApi';

const props = defineProps({ noticeId: { type: String, required: true } });
const emit = defineEmits(['close', 'changed']);
const care = useCare();
const toast = useToast();
const data = ref(null);
const error = ref('');
const busy = ref(false);
const filter = ref('all');
const load = async () => { try { data.value = await care.call('notice', { id: props.noticeId }); } catch (e) { if (!data.value) error.value = careErrorText(e); } };
onMounted(load);
watch(care.rev, load);
const groups = { all: () => true, sent: r => r.status === 'sent', bad: r => ['failed', 'uncertain'].includes(r.status), skipped: r => r.status === 'skipped' };
const filters = computed(() => [['all', '全部'], ['sent', '成功'], ['bad', '失敗'], ['skipped', '未發送']].map(([id, label]) => ({ id, label, count: data.value.results.filter(groups[id]).length })).filter(f => f.id === 'all' || f.count));
const shown = computed(() => data.value.results.filter(groups[filter.value]));
const canRetry = computed(() => (data.value.notice.status === 'done' && data.value.results.some(r => r.status === 'failed')) || data.value.notice.status === 'failed');
function openThread(id) { emit('close'); care.openThread(id); }
async function run(action, message) {
  busy.value = true;
  try { await care.call(action, { id: props.noticeId }); toast.success(message); emit('changed'); } catch (e) { toast.error(careErrorText(e)); } finally { busy.value = false; load(); }
}
</script>

<style scoped>
.nd-error { margin: 16px; }
.nd-head { display: flex; flex-direction: column; gap: 10px; padding: 14px 16px; }
.nd-head p { margin: 0; padding: 11px 14px; border-radius: 12px; background: #f5f5f7; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; }
.nd-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; color: #6e6e73; }
.nd-filter { display: flex; gap: 6px; padding: 2px 16px 12px; overflow-x: auto; }
.nd-filter button { flex-shrink: 0; height: 32px; padding: 0 13px; border: 0; border-radius: 16px; background: #eeeef1; color: #3a3a3c; font: inherit; font-weight: 500; cursor: pointer; }
.nd-filter span { margin-left: 5px; opacity: 0.7; }
.nd-filter .is-active { background: #1d1d1f; color: #fff; }
.nd-row { display: flex; align-items: center; gap: 12px; width: 100%; min-height: 48px; padding: 9px 16px; border: 0; border-top: 1px solid #f0f0f3; background: #fff; color: #1d1d1f; font: inherit; text-align: left; }
button.nd-row { cursor: pointer; } button.nd-row:hover { background: #f7f7f9; }
.nd-row > span:first-child { flex: 1 1 auto; min-width: 0; overflow-wrap: anywhere; }
.nd-row b { font-weight: 600; } .nd-row small { display: block; color: #b3261b; font-size: 13px; }
.nd-channel { color: #6e6e73; font-size: 13px; }
</style>
