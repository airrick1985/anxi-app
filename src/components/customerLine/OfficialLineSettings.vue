<!-- 銷控系統後台設定「官方 LINE」：本案給客戶加入的官方帳號 -->
<template>
  <div class="ols">
    <h2 class="ols-title">官方 LINE</h2>

    <div v-if="error" class="mac-callout mac-callout--error">
      <v-icon size="18">mdi-alert-circle-outline</v-icon><span class="ols-fill">{{ error }}</span>
      <button type="button" class="mac-btn mac-btn--sm" @click="load">重試</button>
    </div>
    <v-skeleton-loader v-else-if="!data" type="article" />

    <template v-else>
      <template v-if="account">
        <div class="ols-main">
          <v-avatar size="48" color="#e9e9ee"><v-img v-if="account.pictureUrl" :src="account.pictureUrl" alt="" /><v-icon v-else size="26" color="#06c755">mdi-chat</v-icon></v-avatar>
          <div class="ols-info">
            <div class="ols-name">{{ account.displayName }}</div>
            <div class="ols-sub">{{ account.basicId }}</div>
          </div>
        </div>
        <div class="mac-callout ols-notice" :class="notice.type && `mac-callout--${notice.type}`"><v-icon size="18">{{ notice.icon }}</v-icon><span>{{ notice.text }}</span></div>
        <dl class="ols-facts">
          <div><dt>已綁定</dt><dd>{{ account.boundCount }} 戶</dd></div>
          <div><dt>本月訊息</dt><dd>{{ quotaText }}</dd></div>
        </dl>
        <div class="ols-actions">
          <button type="button" class="mac-btn" :class="{ 'mac-btn--primary': !connected }" :disabled="busy" @click="connect">連線並測試</button>
          <button type="button" class="mac-btn" :disabled="busy" @click="overviewOpen = true">綁定總覽</button>
          <button type="button" class="mac-btn" :disabled="busy" @click="toggleForm">更換金鑰</button>
          <button type="button" class="mac-btn mac-btn--danger" :disabled="busy" @click="remove">移除</button>
        </div>
      </template>

      <form v-if="formOpen || !account" class="ols-form" @submit.prevent="save()">
        <div class="mac-form-group">
          <label class="mac-form-row"><span class="mac-form-row-label">Channel Secret</span><input v-model.trim="form.channelSecret" type="password" autocomplete="off" class="mac-form-input" /></label>
          <label class="mac-form-row"><span class="mac-form-row-label">Access Token</span><input v-model.trim="form.accessToken" type="password" autocomplete="off" class="mac-form-input" /></label>
        </div>
        <div class="ols-actions ols-actions--end">
          <button v-if="account" type="button" class="mac-btn" @click="toggleForm">取消</button>
          <button type="submit" class="mac-btn mac-btn--primary" :disabled="busy || !canSave">儲存</button>
        </div>
      </form>
    </template>

    <LineBindingOverview v-if="overviewOpen" v-model:show="overviewOpen" :project-id="projectId" />
  </div>
</template>

<script setup>
import { computed, defineAsyncComponent, reactive, ref, watch } from 'vue';
import { useToast } from 'vue-toastification';
import { staffBindingCall, bindingErrorText } from '@/utils/customerLineBinding';

const LineBindingOverview = defineAsyncComponent(() => import('./LineBindingOverview.vue'));

const props = defineProps({ projectId: { type: String, required: true } });
const toast = useToast();

const data = ref(null); // { account, webhookUrl, webhook, quota, test }
const error = ref('');
const busy = ref(false);
const formOpen = ref(false);
const overviewOpen = ref(false);
const form = reactive({ channelSecret: '', accessToken: '' });

const account = computed(() => data.value?.account || null);
// 第一次設定兩個都要；之後可只換其中一個
const canSave = computed(() => (account.value ? !!(form.channelSecret || form.accessToken) : !!(form.channelSecret && form.accessToken)));
const connected = computed(() => data.value?.webhook?.endpoint === data.value?.webhookUrl && data.value?.webhook?.active === true);

const notice = computed(() => {
  const { webhook, webhookUrl, test } = data.value;
  if (test && !test.success) {
    const reason = test.statusCode === 401 ? 'Channel Secret 不正確' : test.reason || test.detail || test.statusCode;
    return { type: 'error', icon: 'mdi-alert-circle-outline', text: `測試失敗：${reason}` };
  }
  if (webhook?.error) return { type: 'error', icon: 'mdi-alert-circle-outline', text: webhook.error };
  const warning = text => ({ type: 'warning', icon: 'mdi-alert-outline', text });
  if (!webhook?.endpoint) return warning('尚未連線');
  if (webhook.endpoint !== webhookUrl) return warning('目前連到其他系統，連線後原本的串接會停止');
  if (!webhook.active) return warning('請到 LINE Developers 開啟「Use webhook」');
  return { type: '', icon: 'mdi-check-circle-outline', text: test ? '測試成功' : '已連線' };
});
const quotaText = computed(() => {
  const q = data.value.quota;
  if (!q || q.error) return '—';
  return `${q.used ?? '—'}／${q.type === 'none' ? '無上限' : q.limit ?? '—'} 則`;
});

const call = (action, payload) => staffBindingCall(action, props.projectId, payload);

async function load() {
  error.value = '';
  data.value = null;
  const projectId = props.projectId;
  try {
    const result = await call('account');
    if (projectId === props.projectId) data.value = result;
  } catch (e) { error.value = bindingErrorText(e); }
}
watch(() => props.projectId, load, { immediate: true });

function resetForm() {
  formOpen.value = false;
  Object.assign(form, { channelSecret: '', accessToken: '' });
}
function toggleForm() {
  const open = !formOpen.value;
  resetForm();
  formOpen.value = open;
}

async function run(task) {
  busy.value = true;
  try { await task(); } catch (e) { toast.error(bindingErrorText(e)); } finally { busy.value = false; }
}

function save(replace = false) {
  return run(async () => {
    const result = await call('accountSave', { ...form, replace });
    if (result.needConfirm) {
      if (confirm(`換成「${result.displayName}」？\n已綁定的 ${result.boundCount} 戶要重新綁定。`)) await save(true);
      return;
    }
    data.value = result;
    resetForm();
    toast.success('已儲存');
  });
}

const connect = () => run(async () => { data.value = await call('accountConnect'); });

function remove() {
  const bound = account.value.boundCount ? `\n已綁定的 ${account.value.boundCount} 戶會失效。` : '';
  if (!confirm(`移除「${account.value.displayName}」？${bound}`)) return;
  run(async () => {
    data.value = await call('accountRemove');
    resetForm();
    toast.success('已移除');
  });
}
</script>

<style scoped>
.ols { max-width: 640px; font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Helvetica Neue", "PingFang TC", "Noto Sans TC", sans-serif; color: #1d1d1f; }
.ols-title { margin: 0 0 16px; font-size: 20px; font-weight: 700; }
.ols-fill { flex: 1; }
.ols-main { display: flex; align-items: center; gap: 12px; }
.ols-info { min-width: 0; overflow-wrap: anywhere; }
.ols-name { font-size: 17px; font-weight: 700; }
.ols-sub { color: #6e6e73; font-size: 14px; }
.ols-notice { margin-top: 14px; }
.ols-facts { display: grid; gap: 6px; margin: 14px 0 0; font-size: 15px; }
.ols-facts > div { display: flex; gap: 12px; }
.ols-facts dt { flex: 0 0 68px; color: #6e6e73; }
.ols-facts dd { margin: 0; }
.ols-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 16px; }
.ols-actions--end { justify-content: flex-end; margin-top: 12px; }
.ols-main ~ .ols-form { margin-top: 20px; }
.ols-form .mac-form-row-label { width: 120px; }
.ols-form .mac-form-row > .mac-form-input { max-width: none; }
@media (max-width: 600px) { .ols-form .mac-form-row-label { width: 100%; } }
</style>
