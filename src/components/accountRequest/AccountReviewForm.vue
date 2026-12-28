<!-- 帳號申請審核：申請資料、權限勾選、核准／退回（人員管理與 LINE 審核頁共用） -->
<template>
  <div class="arf">
    <div v-if="loading" class="mac-list-loading"><v-progress-circular indeterminate size="24" width="2" color="grey" /></div>
    <div v-else-if="loadError" class="arf-body mac-form">
      <div class="mac-callout mac-callout--error"><v-icon size="16">mdi-alert-circle-outline</v-icon><span>{{ loadError }}</span></div>
    </div>

    <!-- 已由其他人處理，或從「已處理」開啟 -->
    <div v-else-if="request.status !== 'pending'" class="arf-body mac-form">
      <div class="mac-form-group">
        <div class="mac-form-row"><span class="mac-form-row-label">結果</span><span class="mac-tag" :class="REQUEST_STATUS[request.status].tag">{{ REQUEST_STATUS[request.status].label }}</span></div>
        <div v-for="row in doneRows" :key="row[0]" class="mac-form-row"><span class="mac-form-row-label">{{ row[0] }}</span><span class="arf-value">{{ row[1] }}</span></div>
      </div>
    </div>

    <template v-else>
      <div class="arf-body arf-grid mac-form">
        <div class="arf-side">
          <div class="mac-form-label arf-first">申請資料</div>
          <div class="mac-form-group">
            <div class="mac-form-row"><span class="mac-form-row-label">建案</span><span class="arf-value">{{ request.projectName }}</span><span class="mac-tag">{{ request.kindLabel }}</span></div>
            <div class="mac-form-row"><span class="mac-form-row-label">LINE</span><span class="arf-value">{{ request.lineName || '—' }}</span></div>
            <div class="mac-form-row"><span class="mac-form-row-label">申請時間</span><span class="arf-value">{{ requestTime(request.submittedAt) }}</span></div>
            <template v-if="detail.joining">
              <div class="mac-form-row"><span class="mac-form-row-label">姓名</span><span class="arf-value">{{ request.name }}</span><span class="mac-tag mac-tag--blue">已有帳號</span></div>
              <div class="mac-form-row"><span class="mac-form-row-label">手機</span><span class="arf-value">{{ request.phone }}</span></div>
            </template>
          </div>
          <div v-if="!detail.joining" class="mac-form-group mac-form-pad arf-fields">
            <div v-for="field in FIELDS" :key="field.key">
              <label class="mac-sheet-label" :for="`arf-${field.key}`">{{ field.label }}</label>
              <input :id="`arf-${field.key}`" v-model="form[field.key]" class="mac-form-input arf-input" :class="{ 'is-error': fieldErrors[field.key] }" :type="field.type" :maxlength="field.max" @input="fieldErrors[field.key] = ''">
              <div v-if="fieldErrors[field.key]" class="arf-error">{{ fieldErrors[field.key] }}</div>
            </div>
          </div>
          <div v-if="blocked" class="mac-callout mac-callout--warning arf-gap"><v-icon size="16">mdi-alert-outline</v-icon><span>{{ blocked }}</span></div>
        </div>

        <div class="arf-main">
          <div class="mac-form-label arf-first"><span>權限</span><span v-if="systems.length" class="mac-filter-count">{{ systems.length }}</span></div>
          <v-autocomplete
            v-if="detail.references.length"
            :model-value="reference" :items="detail.references" item-title="name" item-value="key" :item-props="r => ({ title: r.name, subtitle: r.companyName || undefined })" :filter-keys="['title', 'raw.companyName']" variant="solo" flat density="compact" hide-details clearable
            class="mac-vfield arf-reference" prepend-inner-icon="mdi-account-multiple-check-outline" placeholder="比照同建案人員" no-data-text="找不到人員"
            :menu-props="{ contentClass: 'mac-menu' }" @update:model-value="applyReference"
          />
          <div v-if="skipped.length" class="mac-callout mac-callout--warning arf-reference"><v-icon size="16">mdi-alert-outline</v-icon><span>名額已滿，未帶入：{{ skipped.join('、') }}</span></div>
          <div class="mac-form-group">
            <div v-for="group in groups" :key="group.id" class="arf-group">
              <div class="arf-cat" :style="{ color: group.tone }"><v-icon size="14">{{ group.icon }}</v-icon>{{ group.label }}</div>
              <div class="arf-perms">
                <label v-for="f in group.functions" :key="f.name" class="arf-perm" :class="{ 'is-disabled': f.locked }" :title="f.description || undefined">
                  <input type="checkbox" class="mac-check" :checked="f.owned || systems.includes(f.name)" :disabled="f.locked || saving" @change="toggle(f.name, $event.target.checked)">
                  <span class="arf-perm-text">{{ f.name }}<small v-if="f.owned">已有</small><small v-else-if="f.limit" :class="{ 'is-full': f.full }">名額 {{ f.used }}/{{ f.limit }}</small></span>
                </label>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div v-if="error" class="arf-notice"><div class="mac-callout mac-callout--error"><v-icon size="16">mdi-alert-circle-outline</v-icon><span>{{ error }}</span></div></div>
      <div v-if="rejecting" class="arf-foot mac-sheet-foot">
        <input ref="reasonInput" v-model="reason" class="mac-form-input arf-reason" type="text" maxlength="200" placeholder="原因（可不填）" aria-label="退回原因" @keydown.enter="reject">
        <button type="button" class="mac-btn mac-btn--lg" :disabled="saving" @click="rejecting = false">取消</button>
        <button type="button" class="mac-btn mac-btn--danger-fill mac-btn--lg" :disabled="saving" @click="reject">{{ saving ? '處理中…' : '確認退回' }}</button>
      </div>
      <div v-else class="arf-foot mac-sheet-foot">
        <button type="button" class="mac-btn mac-btn--danger mac-btn--lg" :disabled="saving" @click="startReject">退回</button>
        <span class="mac-spacer"></span>
        <button v-if="changed" type="button" class="mac-btn mac-btn--lg" :disabled="saving" @click="load">重新載入</button>
        <button type="button" class="mac-btn mac-btn--primary mac-btn--lg" :disabled="saving || changed || !systems.length || detail.accountDisabled" @click="approve">{{ saving ? '處理中…' : '核准' }}</button>
      </div>
    </template>
  </div>
</template>

<script setup>
import { computed, nextTick, reactive, ref, watch } from 'vue';
import { useToast } from 'vue-toastification';
import { groupPermissions } from '@/constants/permissionCategories';
import { APPLY_KINDS, REQUEST_STATUS, requestError, requestTime, reviewCall } from '@/utils/accountRequest';

const props = defineProps({ requestId: { type: String, required: true } });
const emit = defineEmits(['done']); // 'approved' | 'rejected'
const toast = useToast();

const FIELDS = [
  { key: 'name', label: '姓名', type: 'text', max: 40, empty: '請輸入姓名' },
  { key: 'phone', label: '手機號碼（登入帳號）', type: 'tel', max: 20, empty: '請輸入手機號碼' },
  { key: 'email', label: 'Email', type: 'email', max: 120, empty: '請輸入 Email' },
  { key: 'companyName', label: '公司', type: 'text', max: 80 },
];

const loading = ref(true);
const loadError = ref('');
const detail = ref(null);
const request = computed(() => detail.value.request);
const form = reactive({ name: '', phone: '', email: '', companyName: '' });
const fieldErrors = reactive({ name: '', phone: '', email: '' });
const systems = ref([]); // 本次要給的權限，不含已有的
const reference = ref(null);
const skipped = ref([]);
const saving = ref(false);
const error = ref('');
const changed = ref(false);
const rejecting = ref(false);
const reason = ref('');
const reasonInput = ref(null);

const functions = computed(() => detail.value.functions.map((f) => {
  const owned = detail.value.current.includes(f.name);
  const full = f.limit > 0 && f.used >= f.limit;
  return { ...f, owned, full, locked: owned || full };
}));
const groups = computed(() => {
  const byName = new Map(functions.value.map(f => [f.name, f]));
  return groupPermissions([...byName.keys()].sort((a, b) => a.localeCompare(b, 'zh-Hant')), APPLY_KINDS[request.value.kind].category)
    .map(g => ({ ...g, functions: g.items.map(name => byName.get(name)) }));
});
const blocked = computed(() => {
  if (detail.value.accountDisabled) return '申請人的帳號已停用';
  if (detail.value.phoneTaken && form.phone === request.value.phone) return '此手機號碼已有帳號，請申請人先綁定 LINE 再申請';
  return '';
});
const doneRows = computed(() => {
  const r = request.value;
  return [['建案', r.projectName], ['姓名', r.name], ['手機', r.phone], ['Email', r.email], ['審核', `${r.reviewerName} ${requestTime(r.reviewedAt)}`], ['權限', r.systems.join('、')], ['原因', r.reason]].filter(([, value]) => value);
});

async function load() {
  loading.value = true;
  loadError.value = '';
  try {
    detail.value = await reviewCall('detail', { id: props.requestId });
    const { name, phone, email } = request.value;
    Object.assign(form, { name, phone, email, companyName: '' });
    Object.assign(fieldErrors, { name: '', phone: '', email: '' });
    systems.value = [];
    reference.value = null;
    skipped.value = [];
    error.value = '';
    changed.value = false;
    rejecting.value = false;
    reason.value = '';
  } catch (e) {
    loadError.value = requestError(e).message;
  }
  loading.value = false;
}
watch(() => props.requestId, load, { immediate: true });

function toggle(name, checked) {
  systems.value = checked ? [...new Set([...systems.value, name])] : systems.value.filter(s => s !== name);
}

/** 比照某人：整組換成對方的權限（只含審核人能給的），之後仍可增減 */
function applyReference(key) {
  reference.value = key;
  skipped.value = [];
  const person = detail.value.references.find(r => r.key === key);
  if (!person) return;
  const wanted = functions.value.filter(f => person.systems.includes(f.name) && !f.owned);
  systems.value = wanted.filter(f => !f.full).map(f => f.name);
  skipped.value = wanted.filter(f => f.full).map(f => f.name);
}

async function run(action, payload) {
  if (saving.value) return null;
  saving.value = true;
  error.value = '';
  try {
    return await reviewCall(action, { id: props.requestId, version: request.value.version, ...payload });
  } catch (e) {
    const info = requestError(e);
    if (info.details.field && info.details.field in fieldErrors) fieldErrors[info.details.field] = info.message;
    else error.value = info.message;
    changed.value = ['changed', 'reviewed', 'quota'].includes(info.reason);
    return null;
  } finally {
    saving.value = false;
  }
}

function report(text, missing) {
  const failed = missing.filter(Boolean);
  if (failed.length) toast.warning(`${text}，但${failed.join('、')}未送達，請自行告知申請人`, { timeout: 10000 });
  else toast.success(text);
}

async function approve() {
  if (!detail.value.joining) {
    for (const field of FIELDS) if (field.empty) fieldErrors[field.key] = form[field.key].trim() ? '' : field.empty;
    if (Object.values(fieldErrors).some(Boolean)) return;
  }
  const result = await run('approve', { ...form, systems: systems.value });
  if (!result) return;
  report(`已核准 ${result.name}`, [!result.joining && !result.emailSent && '開通信', !result.lineSent && 'LINE 通知']);
  emit('done', 'approved');
}

async function startReject() {
  rejecting.value = true;
  error.value = '';
  await nextTick();
  reasonInput.value?.focus();
}
async function reject(event) {
  if (event?.isComposing) return; // 注音選字的 Enter
  const result = await run('reject', { reason: reason.value });
  if (!result) return;
  report(`已退回 ${result.name} 的申請`, [!result.lineSent && 'LINE 通知']);
  emit('done', 'rejected');
}
</script>

<style scoped>
.arf { display: flex; flex-direction: column; flex: 1 1 auto; min-height: 0; }
.arf-body { flex: 1 1 auto; min-height: 0; padding: 14px 16px 18px; overflow-y: auto; }
.arf-grid { display: grid; grid-template-columns: 320px minmax(0, 1fr); gap: 18px; align-items: start; }
.arf-first { margin-top: 0; }
.arf-gap, .arf-side .mac-form-group + .mac-form-group { margin-top: 12px; }
.arf .mac-form-row-label { width: 68px; color: #6e6e73; }
.arf-value { flex: 1 1 auto; min-width: 0; overflow-wrap: anywhere; }
.arf-fields { display: flex; flex-direction: column; gap: 10px; }
.arf-fields .mac-sheet-label { display: block; margin-bottom: 4px; }
.arf-input { width: 100%; height: 32px; }
.arf-input.is-error { border-color: #d62d20; }
.arf-error { margin-top: 4px; color: #b3261b; font-size: 12.5px; }
.arf-reference { margin-bottom: 10px; }
.arf-group { padding: 10px 12px; }
.arf-group + .arf-group { border-top: 1px solid #ececf0; }
.arf-cat { display: flex; align-items: center; gap: 4px; margin-bottom: 4px; font-size: 12px; font-weight: 600; }
.arf-cat .v-icon { color: inherit; }
.arf-perms { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 0 10px; }
.arf-perm { display: flex; align-items: flex-start; gap: 8px; padding: 6px 4px; border-radius: 6px; line-height: 1.35; cursor: pointer; }
.arf-perm:hover:not(.is-disabled) { background: rgba(0, 0, 0, 0.04); }
.arf-perm.is-disabled { color: #8e8e93; cursor: default; }
.arf-perm .mac-check { flex-shrink: 0; margin-top: 1px; }
.arf-perm .mac-check:disabled { opacity: 0.45; }
.arf-perm-text { display: flex; flex-direction: column; min-width: 0; overflow-wrap: anywhere; }
.arf-perm small { font-size: 11.5px; color: #6e6e73; }
.arf-perm small.is-full { color: #c2410c; font-weight: 600; }
.arf-notice { padding: 0 16px 12px; background: #f5f5f7; }
.arf-foot { flex-shrink: 0; }
.arf-reason { flex: 1 1 180px; height: 36px; }

@media (max-width: 760px) {
  .arf-body { padding: 14px 12px 20px; font-size: 15px; }
  .arf-grid { display: block; }
  .arf-main { margin-top: 18px; }
  .arf .mac-form-row { min-height: 46px; font-size: 15px; }
  .arf .mac-form-label, .arf .mac-sheet-label { font-size: 13.5px; }
  .arf-input { height: 42px; font-size: 16px; }
  .arf-error, .arf .mac-callout { font-size: 14px; }
  .arf-perms { grid-template-columns: minmax(0, 1fr); }
  .arf-perm { min-height: 44px; align-items: center; padding: 4px; }
  .arf-perm .mac-check { width: 20px; height: 20px; margin-top: 0; border-radius: 5px; }
  .arf-cat, .arf-perm small { font-size: 13px; }
  .arf-foot { padding-bottom: calc(12px + env(safe-area-inset-bottom, 0px)); }
  .arf-foot .mac-btn { height: 44px; font-size: 16px; }
  .arf-reason { flex-basis: 100%; height: 42px; font-size: 16px; }
  .arf-reason ~ .mac-btn { flex: 1 1 0; }
}
</style>
