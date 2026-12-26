<!-- 發送通知：編輯 → 預覽（收得到與收不到的戶、會用幾則、剩幾則、先發給自己）→ 確認發送 -->
<template>
  <CareSheet full :title="step === 'edit' ? '發送通知' : '確認發送'" :width="820" height="min(88vh, 780px)" :persistent="dirty" @close="close">
    <div v-if="!care.boot.value.lineReady" class="nc-pad"><div class="mac-callout mac-callout--warning"><v-icon size="18">mdi-alert-outline</v-icon>本案還沒有設定官方 LINE</div></div>

    <div v-else-if="step === 'edit'" class="nc-pad nc-form">
      <div class="nc-field"><span class="nc-label">對象</span>
        <div class="nc-targets">
          <template v-if="picked.length"><span v-for="t in shownTargets" :key="t.key" class="nc-chip">{{ t.label }}<button type="button" :aria-label="`移除 ${t.label}`" @click="removeTarget(t.key)"><v-icon size="14">mdi-close</v-icon></button></span><button v-if="picked.length > shownTargets.length" type="button" class="mac-link-btn" @click="showAll = true">還有 {{ picked.length - shownTargets.length }} 戶</button></template>
          <button v-if="!fixed" type="button" class="mac-btn" @click="picking = true"><v-icon size="16">mdi-plus</v-icon>選擇戶別</button>
        </div>
      </div>
      <div class="nc-field"><span class="nc-label">類型</span>
        <div class="mac-form-seg mac-form-seg--block nc-seg"><button type="button" class="mac-form-seg-btn" :class="{ 'is-active': form.type === 'text' }" :disabled="fixed" @click="form.type = 'text'">一般訊息</button><button type="button" class="mac-form-seg-btn" :class="{ 'is-active': form.type === 'payment' }" @click="form.type = 'payment'">繳款通知</button></div>
      </div>
      <label class="nc-field"><span class="nc-label">名稱</span><input v-model="form.title" class="nc-input" maxlength="60" :placeholder="form.type === 'payment' ? '繳款通知' : '內部辨識用，例如：工程進度 12 月'" /></label>
      <div class="nc-field"><span class="nc-label">內容</span>
        <div class="nc-body">
          <textarea ref="area" v-model="form.body" class="nc-input" rows="7" maxlength="2500" :placeholder="form.type === 'payment' ? '選填；期別、金額、繳款日與匯款資訊會自動附上' : '輸入訊息'"></textarea>
          <div class="nc-tools"><button v-for="v in VARS" :key="v" type="button" class="nc-var" @click="insertVar(v)">{{ v }}</button><span class="nc-grow"></span><button type="button" class="mac-btn" @click="templates = true"><v-icon size="16">mdi-text-box-outline</v-icon>範本</button><button type="button" class="mac-btn nc-ai" :disabled="!form.body.trim() || polishing" @click="polish"><v-progress-circular v-if="polishing" indeterminate size="14" width="2" /><v-icon v-else size="16">mdi-auto-fix</v-icon>潤飾</button></div>
        </div>
      </div>
      <div class="nc-field"><span class="nc-label">附件</span><AttachRow v-model="files" :max="4" /></div>
      <div class="nc-field"><span class="nc-label">未綁定</span><label class="nc-check"><input v-model="form.sms" type="checkbox" class="mac-switch" />改發簡訊</label></div>
      <div class="nc-field"><span class="nc-label">時間</span>
        <div class="nc-time"><div class="mac-form-seg"><button type="button" class="mac-form-seg-btn" :class="{ 'is-active': !form.later }" @click="form.later = false">立即</button><button type="button" class="mac-form-seg-btn" :class="{ 'is-active': form.later }" @click="form.later = true">預約</button></div>
          <template v-if="form.later"><MacDateInput v-model="form.date" aria-label="發送日期" class="nc-date" /><select v-model="form.time" class="care-select nc-input nc-select" aria-label="發送時間"><option v-for="t in TIMES" :key="t">{{ t }}</option></select></template></div>
      </div>
      <div v-if="error" class="mac-callout mac-callout--error"><v-icon size="18">mdi-alert-circle-outline</v-icon>{{ error }}</div>
    </div>

    <div v-else class="nc-review">
      <div class="nc-phone">
        <div class="nc-phone-head">{{ care.boot.value.channelName || care.boot.value.projectName }}</div>
        <template v-if="preview.sample">
          <div v-if="preview.sample.payment" class="nc-bubble nc-card">
            <small>{{ care.boot.value.projectName }}</small><b>{{ preview.sample.payment.overdue ? '繳款確認' : '繳款通知' }}</b><p v-if="preview.sample.texts[0]">{{ preview.sample.texts[0] }}</p>
            <dl><dt>戶別</dt><dd>{{ preview.sample.unitId }}</dd><dt>期別</dt><dd>{{ preview.sample.payment.period }}</dd><template v-if="preview.sample.payment.amount"><dt>金額</dt><dd><b>NT$ {{ money(preview.sample.payment.amount) }}</b></dd></template><dt>繳款日</dt><dd>{{ preview.sample.payment.dueDate || '—' }}</dd></dl>
            <p v-if="preview.sample.bankInfo" class="nc-bank">{{ preview.sample.bankInfo }}</p><span class="nc-card-btn">查看繳款／上傳匯款證明</span>
          </div>
          <div v-for="(t, i) in preview.sample.payment ? [] : preview.sample.texts" :key="i" class="nc-bubble">{{ t }}</div>
          <template v-for="f in files" :key="f.key"><img v-if="f.kind === 'image'" :src="f.previewUrl || f.url" :alt="f.name" class="nc-shot" /><div v-else class="nc-bubble nc-file"><v-icon size="22" color="#6e6e73">mdi-file-document-outline</v-icon>{{ f.name }}</div></template>
          <small class="nc-sample">{{ preview.sample.unitId }} {{ preview.sample.name }} 收到的內容</small>
        </template>
      </div>
      <div class="nc-side">
        <div class="nc-stats">
          <div><small>收件</small><b>{{ preview.recipients.length }}</b><span>位客戶</span></div>
          <div :class="{ 'is-bad': short }"><small>LINE</small><b>{{ preview.usage.line }}</b><span>{{ preview.quota?.remaining == null ? '則' : `則・剩 ${money(preview.quota.remaining)}` }}</span></div>
          <div v-if="form.sms"><small>簡訊</small><b>{{ preview.usage.sms }}</b><span>則</span></div>
        </div>
        <div v-if="short" class="mac-callout mac-callout--error"><v-icon size="18">mdi-alert-circle-outline</v-icon>官方帳號本月剩餘則數不足</div>
        <div v-if="form.later" class="nc-when"><v-icon size="18" color="#0066cc">mdi-clock-outline</v-icon>{{ slashDate(form.date) }} {{ form.time }} 發送</div>
        <button type="button" class="mac-btn nc-self" :disabled="testing || !preview.recipients.length || !care.me.value.hasLine" @click="test"><v-progress-circular v-if="testing" indeterminate size="14" width="2" /><v-icon v-else size="16">mdi-cellphone-message</v-icon>{{ care.me.value.hasLine ? '先發給自己看' : '您的帳號未綁定 LINE' }}</button>
        <details v-if="preview.skipped.length" class="nc-list" open><summary>收不到 {{ preview.skipped.length }}</summary><div v-for="s in preview.skipped" :key="s.unitId"><b>{{ s.unitId }}</b> {{ s.name }}<span>{{ s.reason }}</span></div></details>
        <details class="nc-list"><summary>收件人 {{ preview.recipients.length }}</summary><div v-for="r in preview.recipients" :key="r.unitIds.join()"><b>{{ r.unitIds.join('、') }}</b> {{ r.name }}<span>{{ r.channel === 'sms' ? '簡訊' : 'LINE' }}</span></div></details>
      </div>
    </div>

    <template v-if="care.boot.value.lineReady" #foot>
      <button v-if="step === 'review'" type="button" class="mac-btn" :disabled="sending" @click="step = 'edit'">返回修改</button><span class="mac-spacer"></span>
      <button v-if="step === 'edit'" type="button" class="mac-btn mac-btn--primary" :disabled="!canPreview || loading" @click="review"><v-progress-circular v-if="loading" indeterminate size="14" width="2" />預覽</button>
      <button v-else type="button" class="mac-btn mac-btn--primary" :disabled="sending || short || !preview.recipients.length" @click="submit"><v-progress-circular v-if="sending" indeterminate size="14" width="2" />{{ sending ? '發送中' : form.later ? '確認預約' : `發送給 ${preview.recipients.length} 位客戶` }}</button>
    </template>
    <UnitPicker v-if="picking" :model-value="picked.map(t => t.unitId)" @close="picking = false" @pick="onPick" />
    <TemplatePicker v-if="templates" raw @close="templates = false" @pick="useTemplate" />
  </CareSheet>
</template>

<script setup>
import { computed, nextTick, reactive, ref, watch } from 'vue';
import { useToast } from './careToast';
import MacDateInput from '@/components/MacDateInput.vue';
import CareSheet from './CareSheet.vue';
import UnitPicker from './UnitPicker.vue';
import TemplatePicker from './TemplatePicker.vue';
import AttachRow from './AttachRow.vue';
import { useCare } from './useCare';
import { careErrorText, money, newClientId, slashDate, taipeiIso, todayKey } from './careApi';

const props = defineProps({ draft: { type: Object, default: () => ({}) } });
const emit = defineEmits(['close']);
const care = useCare();
const toast = useToast();
const VARS = ['姓名', '戶別', '建案', '期別', '金額', '繳款日'];
const TIMES = Array.from({ length: 27 }, (_, i) => `${String(8 + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);
const MAX_CHIPS = 24;

const fixed = !!props.draft.targets; // 已指定期別（單期通知、逾期清單）：不能換戶別
const picked = ref((props.draft.targets || (props.draft.unitIds || []).map(unitId => ({ unitId }))).map(t => ({ unitId: t.unitId, recordId: t.recordId || undefined })));
const form = reactive({ type: props.draft.type || 'text', title: props.draft.title || '', body: props.draft.body || '', sms: false, later: false, date: todayKey(), time: '10:00' });
const files = ref([]);
const step = ref('edit');
const preview = ref(null);
const error = ref('');
const loading = ref(false);
const sending = ref(false);
const testing = ref(false);
const polishing = ref(false);
const picking = ref(!picked.value.length);
const templates = ref(false);
const showAll = ref(false);
const area = ref(null);
let clientId = newClientId(); // 同一份內容重按送出只會建立一次；內容改變才換編號
const dirty = computed(() => !!(form.body.trim() || files.value.length || step.value === 'review'));

const keyOf = t => `${t.unitId}|${t.recordId || ''}`;
const shownTargets = computed(() => (showAll.value ? picked.value : picked.value.slice(0, MAX_CHIPS)).map(t => ({ key: keyOf(t), label: `${t.unitId} ${care.customerMap.value.get(t.unitId)?.buyerName || ''}`.trim() })));
const removeTarget = (key) => { picked.value = picked.value.filter(t => keyOf(t) !== key); };
function onPick(ids) { picked.value = ids.map(unitId => ({ unitId })); picking.value = false; }

function insertVar(v) {
  const el = area.value;
  const [a, b] = [el.selectionStart, el.selectionEnd];
  form.body = `${form.body.slice(0, a)}{${v}}${form.body.slice(b)}`;
  nextTick(() => { el.focus(); el.setSelectionRange(a + v.length + 2, a + v.length + 2); });
}
function useTemplate(body) { form.body = form.body.trim() ? `${form.body.trim()}\n${body}` : body; templates.value = false; }
async function polish() {
  polishing.value = true;
  try { form.body = (await care.call('assist', { mode: 'polish', text: form.body })).text; } catch (e) { toast.error(careErrorText(e)); } finally { polishing.value = false; }
}

const canPreview = computed(() => picked.value.length > 0 && files.value.every(f => f.id) && (form.type === 'payment' || !!form.body.trim() || files.value.length > 0) && (!form.later || !!form.date));
const payload = () => ({ type: form.type, targets: picked.value, title: form.title, body: form.body, assetIds: files.value.map(f => f.id), sms: form.sms });
watch([form, picked, files], () => { clientId = newClientId(); }, { deep: true });
const short = computed(() => preview.value?.quota?.remaining != null && preview.value.quota.remaining < preview.value.usage.line);

async function review() {
  error.value = '';
  if (form.later && new Date(taipeiIso(form.date, form.time)) <= new Date()) { error.value = '預約時間需晚於現在'; return; }
  loading.value = true;
  try { preview.value = await care.call('noticePreview', payload()); step.value = 'review'; } catch (e) { error.value = careErrorText(e); } finally { loading.value = false; }
}
async function test() {
  testing.value = true;
  try { await care.call('noticeTest', payload()); toast.success('已發到您的 LINE'); } catch (e) { toast.error(careErrorText(e)); } finally { testing.value = false; }
}
async function submit() {
  sending.value = true;
  try {
    const { id } = await care.call('noticeCreate', { ...payload(), kind: props.draft.kind, scheduledAt: form.later ? taipeiIso(form.date, form.time) : null, clientId });
    if (form.later) toast.success('已預約');
    else {
      const { notice } = await care.call('notice', { id });
      const bad = (notice.counts?.failed || 0) + (notice.counts?.uncertain || 0);
      if (notice.status === 'failed') toast.error(notice.error || '發送未完成');
      else if (bad) toast.warning(`成功 ${notice.counts.sent}，失敗 ${bad}`);
      else toast.success(notice.status === 'done' ? `已發送給 ${notice.counts.sent} 位客戶` : '發送中，可在通知查看結果');
    }
    care.loadOverview();
    care.refresh();
    props.draft.onSent?.();
    emit('close');
  } catch (e) { toast.error(careErrorText(e)); } finally { sending.value = false; }
}
function close() { if (sending.value || (form.body.trim() && !window.confirm('放棄這則通知？'))) return; emit('close'); }
</script>

<style scoped>
.nc-pad { padding: 16px; }
.nc-form { display: flex; flex-direction: column; gap: 16px; }
.nc-field { display: grid; grid-template-columns: 62px minmax(0, 1fr); gap: 12px; align-items: start; }
.nc-label { padding-top: 9px; color: #6e6e73; font-weight: 600; }
.nc-input { width: 100%; min-height: 40px; padding: 8px 12px; border: 1px solid #d8d8dd; border-radius: 9px; background: #fff; color: #1d1d1f; font: inherit; font-size: 16px; line-height: 1.5; }
.nc-input:focus { border-color: #0071e3; outline: 2px solid rgba(0, 113, 227, 0.2); }
textarea.nc-input { display: block; resize: vertical; }
.nc-targets { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding-top: 3px; }
.nc-chip { display: inline-flex; align-items: center; gap: 2px; min-height: 32px; padding: 2px 4px 2px 11px; border-radius: 16px; background: #e8f1fd; color: #0058b0; font-weight: 500; }
.nc-chip button { display: grid; place-items: center; width: 24px; height: 24px; border: 0; border-radius: 50%; background: transparent; color: inherit; cursor: pointer; }
.nc-seg { max-width: 320px; }
.nc-tools { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 8px; }
.nc-var { height: 30px; padding: 0 11px; border: 0; border-radius: 15px; background: #eeeef1; color: #3a3a3c; font: inherit; font-size: 13px; cursor: pointer; }
.nc-var:hover { background: #e2e2e7; }
.nc-grow { flex: 1 1 auto; }
.nc-ai { color: #7b46d1; }
.nc-check { display: inline-flex; align-items: center; gap: 10px; min-height: 40px; cursor: pointer; }
.nc-time { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; min-height: 40px; }
.nc-date { flex: 0 0 160px; }
.nc-select { width: auto; }
.nc-review { display: grid; grid-template-columns: 330px minmax(0, 1fr); min-height: 100%; }
.nc-phone { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; padding: 16px; background: #8fabcf; }
.nc-phone-head { align-self: center; margin-bottom: 4px; color: #fff; font-weight: 600; text-align: center; }
.nc-bubble { max-width: 100%; padding: 10px 14px; border-radius: 16px; background: #fff; font-size: 15px; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; }
.nc-card { display: flex; flex-direction: column; gap: 6px; width: 100%; white-space: normal; }
.nc-card > small { color: #8a8a8e; } .nc-card > b { font-size: 18px; }
.nc-card p { margin: 0; white-space: pre-wrap; }
.nc-card dl { display: grid; grid-template-columns: auto 1fr; gap: 4px 14px; margin: 2px 0; padding-top: 8px; border-top: 1px solid #ececf0; font-size: 14px; }
.nc-card dt { color: #8a8a8e; } .nc-card dd { margin: 0; text-align: right; overflow-wrap: anywhere; }
.nc-bank { padding-top: 8px; border-top: 1px solid #ececf0; font-size: 14px; }
.nc-card-btn { padding: 9px; border-radius: 9px; background: #0071e3; color: #fff; font-weight: 600; text-align: center; }
.nc-shot { max-width: 220px; border-radius: 14px; }
.nc-file { display: flex; align-items: center; gap: 8px; }
.nc-sample { align-self: center; padding: 2px 10px; border-radius: 10px; background: rgba(0, 0, 0, 0.22); color: #fff; font-size: 12px; }
.nc-side { display: flex; flex-direction: column; gap: 14px; padding: 16px; }
.nc-stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(100px, 1fr)); gap: 10px; }
.nc-stats div { padding: 10px 13px; border-radius: 12px; background: #f5f5f7; }
.nc-stats small, .nc-stats span { display: block; color: #6e6e73; font-size: 12.5px; }
.nc-stats b { font-size: 26px; line-height: 1.2; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
.nc-stats .is-bad { background: #ffe9e7; } .nc-stats .is-bad b { color: #b3261b; }
.nc-when { display: flex; align-items: center; gap: 7px; font-weight: 600; }
.nc-self { align-self: flex-start; height: 36px; }
.nc-list { border-radius: 12px; background: #f5f5f7; }
.nc-list summary { padding: 11px 14px; font-weight: 600; cursor: pointer; }
.nc-list div { display: flex; flex-wrap: wrap; gap: 2px 8px; padding: 8px 14px; border-top: 1px solid #e6e6ea; }
.nc-list span { margin-left: auto; color: #6e6e73; }
@media (max-width: 899px) {
  .nc-field { grid-template-columns: minmax(0, 1fr); gap: 5px; }
  .nc-label { padding: 0 2px; font-size: 13px; }
  .nc-seg { max-width: none; }
  .nc-review { display: flex; flex-direction: column-reverse; justify-content: flex-end; }
  .nc-phone { align-items: flex-start; }
}
</style>
