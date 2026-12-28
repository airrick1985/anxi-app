<!-- 帳號申請：由建案 LINE 帳號開啟（/account-apply?project=…&kind=…），功能見 functions/accountRequests -->
<template>
  <div class="aa mac-form">
    <div v-if="view === 'loading'" class="aa-center"><v-progress-circular indeterminate size="32" width="3" color="#0071e3" /></div>

    <div v-else-if="view === 'message'" class="aa-card aa-message">
      <v-icon size="44" :color="message.color">{{ message.icon }}</v-icon>
      <div class="aa-title">{{ message.title }}</div>
      <div v-if="message.text" class="aa-text">{{ message.text }}</div>
      <button v-if="message.retry" type="button" class="mac-btn mac-btn--primary mac-btn--lg mac-btn--block" @click="load">重試</button>
    </div>

    <template v-else>
      <div class="aa-head">
        <div class="aa-title">{{ view === 'choose' ? '選擇建案' : '帳號申請' }}</div>
        <template v-if="target">
          <div class="aa-project">{{ target.projectName }}</div>
          <button v-if="projects.length > 1" type="button" class="mac-link-btn" @click="choose(null)">更換建案</button>
        </template>
      </div>

      <!-- 加了多個建案帳號：由申請人選 -->
      <div v-if="view === 'choose'" class="mac-form-group">
        <button v-for="p in projects" :key="`${p.projectId}_${p.kind}`" type="button" class="mac-form-row mac-form-link aa-option" @click="choose(p)">
          <span class="mac-form-row-main"><span class="mac-form-row-title">{{ p.projectName }}</span></span>
          <span v-if="p.state !== 'none'" class="mac-tag" :class="STATE_TAG[p.state].tag">{{ STATE_TAG[p.state].label }}</span>
          <span class="mac-tag">{{ p.kindLabel }}</span>
          <v-icon size="18" color="#c7c7cc">mdi-chevron-right</v-icon>
        </button>
      </div>

      <div v-else-if="view === 'active'" class="aa-card aa-message">
        <v-icon size="44" color="#248a3d">mdi-check-circle-outline</v-icon>
        <div class="aa-title">已可使用</div>
        <div class="aa-text">{{ account?.name }}，您已有此建案的權限</div>
      </div>

      <div v-else-if="view === 'pending'" class="aa-card aa-message">
        <v-icon size="44" color="#c27400">mdi-clock-outline</v-icon>
        <div class="aa-title">審核中</div>
        <div class="aa-text">審核結果會以 LINE 通知</div>
        <dl class="aa-summary">
          <template v-for="row in summary" :key="row[0]"><dt>{{ row[0] }}</dt><dd>{{ row[1] }}</dd></template>
        </dl>
        <button v-if="!account" type="button" class="mac-btn mac-btn--lg mac-btn--block" @click="editing = true">修改資料</button>
      </div>

      <form v-else class="aa-form" novalidate @submit.prevent="submit">
        <div v-if="target.state === 'rejected'" class="mac-callout mac-callout--error">
          <v-icon size="18">mdi-alert-circle-outline</v-icon><span>申請未通過{{ target.reason ? `：${target.reason}` : '' }}</span>
        </div>

        <div v-if="account" class="mac-form-group mac-form-pad aa-account">{{ account.name }}</div>
        <div v-else class="mac-form-group mac-form-pad aa-fields">
          <div v-for="field in FIELDS" :key="field.key">
            <label class="mac-sheet-label" :for="`aa-${field.key}`">{{ field.label }}</label>
            <input
              :id="`aa-${field.key}`" v-model="form[field.key]" class="mac-form-input aa-input" :class="{ 'is-error': errors[field.key] }"
              :type="field.type" :inputmode="field.inputmode" :autocomplete="field.autocomplete" :maxlength="field.max" @input="edited(field.key)"
            >
            <div v-if="errors[field.key]" class="aa-error">{{ errors[field.key] }}</div>
          </div>
        </div>

        <div v-if="error" class="mac-callout mac-callout--error aa-failed">
          <v-icon size="18">mdi-alert-circle-outline</v-icon><span>{{ error }}</span>
        </div>
        <a v-if="needBinding" class="mac-btn mac-btn--primary mac-btn--lg mac-btn--block" href="/?liff_path=line-binding">綁定 LINE</a>
        <button v-else type="submit" class="mac-btn mac-btn--primary mac-btn--lg mac-btn--block" :disabled="saving">
          {{ saving ? '送出中…' : account ? '申請加入' : target.state === 'pending' ? '儲存修改' : '送出申請' }}
        </button>
        <button v-if="editing" type="button" class="mac-btn mac-btn--lg mac-btn--block" :disabled="saving" @click="editing = false">取消</button>
      </form>
    </template>
  </div>
</template>

<script setup>
import { computed, nextTick, onMounted, reactive, ref } from 'vue';
import { useRoute } from 'vue-router';
import { getLiffProfileOrRelogin, initLiffAndEnsureLogin } from '@/utils/liffAuth';
import { accountApplyLoginRedirectUri, LIFF_IDS } from '@/utils/liffApps';
import { withBindingRetry } from '@/utils/lineBindingError';
import { applyCall, APPLY_KINDS, requestError } from '@/utils/accountRequest';

const FIELDS = [
  { key: 'name', label: '姓名', type: 'text', autocomplete: 'name', max: 40, empty: '請輸入姓名' },
  { key: 'phone', label: '手機號碼（登入帳號）', type: 'tel', inputmode: 'tel', autocomplete: 'tel-national', max: 20, empty: '請輸入手機號碼' },
  { key: 'email', label: 'Email', type: 'email', inputmode: 'email', autocomplete: 'email', max: 120, empty: '請輸入 Email' },
];
const STATE_TAG = {
  active: { label: '已開通', tag: 'mac-tag--green' }, pending: { label: '審核中', tag: 'mac-tag--orange' }, rejected: { label: '未通過', tag: 'mac-tag--red' },
};

const route = useRoute();
const loading = ref(true);
const message = ref(null); // { title, text, icon, color, retry }
const projects = ref([]);
const account = ref(null);
const target = ref(null);
const editing = ref(false);
const saving = ref(false);
const error = ref('');
const needBinding = ref(false);
const form = reactive({ name: '', phone: '', email: '' });
const errors = reactive({ name: '', phone: '', email: '' });

const view = computed(() => {
  if (loading.value) return 'loading';
  if (message.value) return 'message';
  if (!target.value) return 'choose';
  if (target.value.state === 'active') return 'active';
  return target.value.state === 'pending' && !editing.value ? 'pending' : 'form';
});
const summary = computed(() => {
  const f = target.value?.form || {};
  return [['姓名', f.name], ['手機', f.phone], ['Email', f.email]].filter(([, value]) => value);
});

function choose(project) {
  target.value = project;
  editing.value = false;
  error.value = '';
  needBinding.value = false;
  Object.assign(errors, { name: '', phone: '', email: '' });
  if (project?.form) Object.assign(form, { name: project.form.name, phone: project.form.phone, email: project.form.email });
}

function edited(key) {
  errors[key] = '';
  error.value = '';
  needBinding.value = false; // 改填其他手機號碼後可以再送出
}

const DISABLED = { title: '帳號已停用', text: '請聯絡管理員', icon: 'mdi-account-cancel-outline', color: '#d62d20' };
const query = () => ({ projectId: String(route.query.project || ''), kind: APPLY_KINDS[route.query.kind] ? String(route.query.kind) : '' });

async function load() {
  loading.value = true;
  message.value = null;
  try {
    const { projectId, kind } = query();
    const redirectUri = accountApplyLoginRedirectUri(window.location.origin, { projectId, kind: kind || 'inspection' });
    if (!await initLiffAndEnsureLogin(LIFF_IDS.lineBinding, { redirectUri })) return;
    if (!await getLiffProfileOrRelogin({ redirectUri })) return;
    const result = await withBindingRetry(() => applyCall('applyStart', { projectId, kind }));
    if (result.status === 'disabled') message.value = DISABLED;
    else if (!result.projects.length) message.value = { title: '找不到建案', text: '請先加入建案的 LINE 帳號好友，再重新開啟', icon: 'mdi-account-question-outline', color: '#8e8e93', retry: true };
    else {
      projects.value = result.projects;
      account.value = result.account;
      choose(result.projects.length === 1 ? result.projects[0] : null);
    }
  } catch (e) {
    console.error('[AccountApply]', e);
    message.value = { title: '暫時無法開啟', text: requestError(e).message, icon: 'mdi-wifi-alert', color: '#c27400', retry: true };
  }
  loading.value = false;
}

async function submit() {
  if (saving.value) return;
  error.value = '';
  needBinding.value = false;
  if (!account.value) {
    for (const field of FIELDS) errors[field.key] = form[field.key].trim() ? '' : field.empty;
    if (FIELDS.some(field => errors[field.key])) return;
  }
  saving.value = true;
  try {
    const { projectId, kind } = target.value;
    const result = await applyCall('applySubmit', { projectId, kind, ...(account.value ? {} : form) });
    choose(Object.assign(target.value, { state: result.state, form: result.form, reason: '' }));
    window.scrollTo(0, 0);
  } catch (e) {
    const info = requestError(e);
    if (info.details.field) errors[info.details.field] = info.message;
    else if (info.reason === 'disabled') message.value = DISABLED;
    else {
      error.value = info.message;
      needBinding.value = info.reason === 'has-account';
    }
  } finally {
    saving.value = false;
  }
}

// App.vue 會依 liff_path 再導到本頁一次，等它跑完再開始
onMounted(async () => { await nextTick(); load(); });
</script>

<style scoped>
.aa { min-height: 100dvh; padding: 64px 16px calc(32px + env(safe-area-inset-bottom, 0px)); font-size: 16px; }
.aa > * { max-width: 420px; margin-left: auto; margin-right: auto; }
.aa-center { display: grid; place-items: center; min-height: 40dvh; }
.aa-head { margin-bottom: 18px; text-align: center; overflow-wrap: anywhere; }
.aa-title { font-size: 22px; font-weight: 700; line-height: 1.3; }
.aa-project { margin-top: 4px; font-size: 17px; color: #48484a; }
.aa-text { margin-top: 4px; color: #6e6e73; overflow-wrap: anywhere; }
.aa-card { padding: 28px 18px 18px; border-radius: 14px; background: #fff; }
.aa-message { text-align: center; }
.aa-message .aa-title { margin-top: 10px; }
.aa-message .mac-btn { margin-top: 18px; }
.aa-summary { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 8px 16px; margin: 20px 0 0; padding-top: 16px; border-top: 1px solid #ececf0; text-align: left; }
.aa-summary dt { color: #6e6e73; }
.aa-summary dd { margin: 0; overflow-wrap: anywhere; }
.aa-form { display: flex; flex-direction: column; gap: 14px; }
.aa-fields { display: flex; flex-direction: column; gap: 14px; }
.aa .mac-sheet-label { display: block; font-size: 14px; }
.aa-input { width: 100%; height: 44px; font-size: 16px; }
.aa-input.is-error { border-color: #d62d20; }
.aa-error { margin-top: 5px; color: #b3261b; font-size: 14px; }
.aa-account { font-size: 18px; font-weight: 600; text-align: center; overflow-wrap: anywhere; }
.aa-option { width: 100%; min-height: 52px; border: 0; background: none; color: inherit; font: inherit; font-size: 16px; text-align: left; }
.aa-option .mac-form-row-title { overflow-wrap: anywhere; }
.aa .mac-callout { font-size: 15px; overflow-wrap: anywhere; }
.aa .mac-btn--lg { height: 46px; font-size: 16px; }
.aa .mac-link-btn { margin-top: 6px; min-height: 32px; font-size: 15px; }
</style>
