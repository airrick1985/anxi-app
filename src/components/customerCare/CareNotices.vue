<!-- 通知：發送結果、範本 -->
<template>
  <div class="cn">
    <div class="cn-bar">
      <div class="mac-form-seg cn-seg"><button v-for="v in VIEWS" :key="v.id" type="button" class="mac-form-seg-btn" :class="{ 'is-active': view === v.id }" @click="view = v.id">{{ v.label }}</button></div>
      <LineQuota class="cn-quota" />
      <button type="button" class="mac-btn mac-btn--primary cn-new" @click="view === 'templates' ? (editing = { title: '', body: '' }) : care.openNotice()"><v-icon size="17">mdi-plus</v-icon>{{ view === 'templates' ? '新增範本' : '發送通知' }}</button>
    </div>
    <div class="cn-body">
      <div v-if="error" class="mac-callout mac-callout--error"><v-icon size="18">mdi-alert-circle-outline</v-icon>{{ error }}<button type="button" class="mac-btn mac-btn--sm" @click="load">重試</button></div>

      <template v-if="view === 'sent'">
        <div v-if="!notices" class="mac-list-loading"><v-progress-circular indeterminate size="26" width="3" color="#0071e3" /></div>
        <div v-else-if="!notices.length" class="mac-list-empty">還沒有發送過通知</div>
        <div v-else class="cn-card">
          <button v-for="n in notices" :key="n.id" type="button" class="cn-row" @click="openId = n.id">
            <v-icon size="22" color="#6e6e73">{{ n.type === 'payment' ? 'mdi-cash-clock' : 'mdi-bullhorn-outline' }}</v-icon>
            <span class="cn-main"><b>{{ n.title }}</b><span v-if="n.body" class="cn-text">{{ n.body }}</span><span class="cn-sub">{{ n.status === 'scheduled' ? `${fullTime(n.scheduledAt)} 發送` : fullTime(n.doneAt || n.createdAt) }}・{{ n.createdByName }}<template v-if="n.counts">・成功 {{ n.counts.sent }}<b v-if="n.counts.failed + n.counts.uncertain" class="is-bad">・失敗 {{ n.counts.failed + n.counts.uncertain }}</b><template v-if="n.counts.skipped">・未發送 {{ n.counts.skipped }}</template></template><template v-else>・{{ n.targetCount }} 戶</template></span></span>
            <span class="mac-tag" :class="NOTICE_STATUS[n.status]?.tag">{{ NOTICE_STATUS[n.status]?.label }}</span>
          </button>
        </div>
      </template>

      <template v-else>
        <div v-if="!templates" class="mac-list-loading"><v-progress-circular indeterminate size="26" width="3" color="#0071e3" /></div>
        <div v-else-if="!templates.length" class="mac-list-empty">還沒有範本</div>
        <div v-else class="cn-card"><button v-for="t in templates" :key="t.id" type="button" class="cn-row" @click="editing = { ...t }"><span class="cn-main"><b>{{ t.title }}</b><span class="cn-text">{{ t.body }}</span></span><v-icon size="20" color="#c7c7cc">mdi-chevron-right</v-icon></button></div>
      </template>
    </div>

    <NoticeDetail v-if="openId" :notice-id="openId" @close="openId = ''" @changed="load" />
    <CareSheet v-if="editing" :title="editing.id ? '編輯範本' : '新增範本'" :width="520" persistent @close="editing = null">
      <div class="cn-edit"><input v-model="editing.title" class="cn-input" maxlength="40" placeholder="名稱" aria-label="名稱" /><textarea v-model="editing.body" class="cn-input" rows="8" maxlength="2000" placeholder="內容" aria-label="內容"></textarea><div class="cn-vars"><button v-for="v in ['姓名', '戶別', '建案', '期別', '金額', '繳款日']" :key="v" type="button" @click="editing.body += `{${v}}`">{{ v }}</button></div></div>
      <template #foot><button v-if="editing.id" type="button" class="mac-btn mac-btn--danger" :disabled="saving" @click="removeTemplate">刪除</button><span class="mac-spacer"></span><button type="button" class="mac-btn" @click="editing = null">取消</button><button type="button" class="mac-btn mac-btn--primary" :disabled="saving || !editing.title.trim() || !editing.body.trim()" @click="saveTemplate">儲存</button></template>
    </CareSheet>
  </div>
</template>

<script setup>
import { onActivated, onMounted, ref, watch } from 'vue';
import { useToast } from './careToast';
import CareSheet from './CareSheet.vue';
import LineQuota from './LineQuota.vue';
import NoticeDetail from './NoticeDetail.vue';
import { useCare } from './useCare';
import { careErrorText, fullTime, NOTICE_STATUS } from './careApi';

const care = useCare();
const toast = useToast();
const VIEWS = [{ id: 'sent', label: '發送紀錄' }, { id: 'templates', label: '範本' }];
const view = ref('sent');
const notices = ref(null);
const templates = ref(null);
const error = ref('');
const openId = ref('');
const editing = ref(null);
const saving = ref(false);

async function load() {
  error.value = '';
  try {
    const [a, b] = await Promise.all([care.call('notices'), care.call('templates')]);
    notices.value = a.notices;
    templates.value = b.templates;
  } catch (e) { error.value = careErrorText(e); }
}
onMounted(load);
let first = true;
onActivated(() => { if (first) { first = false; return; } load(); });
watch(care.rev, load);

async function saveTemplate() {
  saving.value = true;
  try { templates.value = (await care.call('templateSave', editing.value)).templates; editing.value = null; toast.success('已儲存'); } catch (e) { toast.error(careErrorText(e)); } finally { saving.value = false; }
}
async function removeTemplate() {
  if (!window.confirm(`刪除範本「${editing.value.title}」？`)) return;
  saving.value = true;
  try { templates.value = (await care.call('templateRemove', { id: editing.value.id })).templates; editing.value = null; } catch (e) { toast.error(careErrorText(e)); } finally { saving.value = false; }
}
</script>

<style scoped>
.cn { display: flex; flex-direction: column; }
.cn-bar { flex-shrink: 0; display: flex; flex-wrap: wrap; align-items: center; gap: 10px 14px; width: 100%; max-width: 1012px; margin: 0 auto; padding: 12px 16px; }
.cn-quota { flex: 0 1 290px; }
.cn-new { margin-left: auto; height: 36px; }
.cn-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 0 16px 24px; }
.cn-body > * { max-width: 980px; margin-right: auto; margin-left: auto; }
.cn-card { overflow: hidden; border-radius: 14px; background: #fff; box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.08); }
.cn-row { display: flex; align-items: center; gap: 13px; width: 100%; padding: 13px 16px; border: 0; background: #fff; color: #1d1d1f; font: inherit; text-align: left; cursor: pointer; }
.cn-row + .cn-row { border-top: 1px solid #f0f0f3; }
button.cn-row:hover { background: #f9f9fb; }
.cn-main { flex: 1 1 auto; display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.cn-main > b { font-size: 15.5px; font-weight: 600; overflow-wrap: anywhere; }
.cn-text { display: -webkit-box; overflow: hidden; color: #48484a; line-height: 1.45; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow-wrap: anywhere; }
.cn-sub { color: #6e6e73; font-size: 13px; }
.is-bad { color: #b3261b; }
.cn-row .mac-tag { flex-shrink: 0; }
.cn-edit { display: flex; flex-direction: column; gap: 10px; padding: 16px; }
.cn-input { width: 100%; padding: 9px 12px; border: 1px solid #d8d8dd; border-radius: 9px; background: #fff; color: #1d1d1f; font: inherit; font-size: 16px; line-height: 1.5; }
.cn-vars { display: flex; flex-wrap: wrap; gap: 6px; }
.cn-vars button { height: 30px; padding: 0 11px; border: 0; border-radius: 15px; background: #eeeef1; color: #3a3a3c; font: inherit; font-size: 13px; cursor: pointer; }
@media (max-width: 899px) { .cn-bar { padding: 10px 12px; } .cn-seg { order: -1; flex: 1 1 100%; display: flex; } .cn-seg .mac-form-seg-btn { flex: 1 1 0; } .cn-quota { flex: 1 1 0; } .cn-body { padding: 0 12px 20px; } }
</style>
