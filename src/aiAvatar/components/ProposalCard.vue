<template>
  <article class="pc" :class="{ 'pc--off': state === 'cancelled' || card.undone }">
    <header class="pc__head">
      <div class="pc__title">{{ card.label }}<small v-if="card.projectName">{{ card.projectName }}</small></div>
      <span v-if="card.ui?.preview?.irreversible || card.irreversible" class="pc__tag pc__tag--danger">無法復原</span>
      <span class="pc__tag" :class="`pc__tag--${badge.tone}`">{{ badge.text }}</span>
    </header>

    <div v-if="state === 'preparing'" class="pc__busy" role="status"><v-progress-circular indeterminate size="16" width="2" />準備預覽中</div>
    <div v-else-if="card.prepareError" class="pc__notice pc__notice--danger">{{ card.prepareError }}</div>

    <template v-else-if="rows.length">
      <ul v-if="card.ui.preview.warnings?.length && !card.result" class="pc__warnings">
        <li v-for="(w, i) in card.ui.preview.warnings" :key="i"><v-icon icon="mdi-alert-outline" size="15" />{{ w }}</li>
      </ul>

      <!-- 結束後只列結果，不重複整張內容 -->
      <template v-if="!card.result">
        <div v-if="canToggleFields && editing" class="pc__tools">
          <label><input v-model="changedOnly" type="checkbox">只看有變更的欄位</label>
        </div>

        <!-- 單筆：逐欄 改前 → 改後 -->
        <div v-if="rows.length === 1" class="pc__single">
          <div class="pc__rowtitle">{{ rows[0].title }}<small v-if="rows[0].subtitle">{{ rows[0].subtitle }}</small></div>
          <div v-if="rows[0].blocked" class="pc__blocked">{{ rows[0].blocked }}</div>
          <dl>
            <template v-for="f in fieldsOf(rows[0])" :key="f.key">
              <dt>{{ f.label }}<b v-if="f.required" aria-label="必填">*</b></dt>
              <dd>
                <template v-if="!same(f.before, f.after)">
                  <span class="pc__before">{{ show(f, f.before) }}</span><span class="pc__arrow" aria-label="改為">→</span>
                </template>
                <FieldEditor :field="f" :editable="isEditable(rows[0], f)" />
              </dd>
            </template>
          </dl>
        </div>

        <!-- 批次：表格 -->
        <div v-else class="pc__scroll">
          <table>
            <thead>
              <tr>
                <th class="pc__first">
                  <label><input type="checkbox" :checked="allSelected" :indeterminate="someSelected" :disabled="!editing" aria-label="全選" @change="selectAll($event.target.checked)">項目</label>
                </th>
                <th v-for="c in columns" :key="c.key">{{ c.label }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="r in rows" :key="r.key" :class="{ 'is-off': !r.selected }">
                <th scope="row" class="pc__first">
                  <label><input v-model="r.selected" type="checkbox" :disabled="!editing || !!r.blocked" :aria-label="`選取 ${r.title}`"><span>{{ r.title }}<small v-if="r.subtitle">{{ r.subtitle }}</small></span></label>
                  <div v-if="r.blocked" class="pc__blocked">{{ r.blocked }}</div>
                </th>
                <td v-for="c in columns" :key="c.key">
                  <div class="pc__cell">
                    <template v-for="f in [cell(r, c.key)]" :key="c.key">
                      <template v-if="f">
                        <template v-if="!same(f.before, f.after)"><span class="pc__before">{{ show(f, f.before) }}</span><span class="pc__arrow" aria-label="改為">→</span></template>
                        <FieldEditor :field="f" :editable="isEditable(r, f)" />
                      </template>
                    </template>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>
    </template>

    <!-- 結果 -->
    <div v-if="card.result" class="pc__result">
      <ul v-if="card.result.failed?.length" class="pc__list pc__list--failed">
        <li v-for="(t, i) in card.result.failed" :key="`f${i}`"><v-icon icon="mdi-close-circle" size="15" />{{ t }}</li>
      </ul>
      <ul v-if="card.result.applied?.length" class="pc__list">
        <li v-for="(t, i) in card.result.applied" :key="`a${i}`"><v-icon :icon="card.undone ? 'mdi-undo-variant' : 'mdi-check-circle'" size="15" />{{ t }}</li>
      </ul>
    </div>
    <div v-if="card.ui?.interrupted" class="pc__notice">執行中斷，請自行確認資料是否已變更。</div>
    <div v-if="card.ui?.error && !card.prepareError" class="pc__notice pc__notice--danger" role="alert">{{ card.ui.error }}</div>
    <div v-if="card.ui?.screenStale" class="pc__notice pc__stale" role="status">
      <span>左側畫面還是舊資料</span>
      <button type="button" class="mac-btn" :disabled="refreshing" @click="refreshPage">更新畫面</button>
    </div>
    <div v-if="card.ui?.busy && state !== 'preparing'" class="pc__busy" role="status"><v-progress-circular indeterminate size="16" width="2" />{{ card.ui.busy }}</div>

    <footer v-if="state === 'pending' && !card.ui?.busy" class="pc__foot">
      <div v-if="missing.length" class="pc__missing">請填寫：{{ missing.slice(0, 3).join('、') }}<template v-if="missing.length > 3"> 等 {{ missing.length }} 項</template></div>
      <form v-if="askPassword" class="pc__password" @submit.prevent="submitPassword">
        <input ref="passwordEl" v-model="password" type="password" class="pc__input" autocomplete="off" placeholder="登入密碼" aria-label="登入密碼" @keydown.esc="closePassword">
        <button type="button" class="mac-btn mac-btn--lg" @click="closePassword">返回</button>
        <button type="submit" class="mac-btn mac-btn--primary mac-btn--lg" :disabled="!password">確認執行</button>
        <div v-if="passwordError" class="pc__error" role="alert">{{ passwordError }}</div>
      </form>
      <div v-else class="pc__actions">
        <span class="pc__count">將修改 {{ selected.length }} 筆</span>
        <button type="button" class="mac-btn mac-btn--lg" @click="cancel">取消</button>
        <button type="button" class="mac-btn mac-btn--primary mac-btn--lg" :disabled="!selected.length || missing.length > 0" @click="submit">確認</button>
      </div>
    </footer>
    <footer v-else-if="state === 'expired'" class="pc__foot">
      <div class="pc__actions">
        <span class="pc__count">已超過確認時間</span>
        <button type="button" class="mac-btn mac-btn--lg" @click="cancel">取消</button>
        <button type="button" class="mac-btn mac-btn--primary mac-btn--lg" @click="store.renew(message)">重新準備</button>
      </div>
    </footer>
    <footer v-else-if="card.result && (canUndo || followUp)" class="pc__foot">
      <div class="pc__actions">
        <span class="pc__count" />
        <button v-if="followUp" type="button" class="mac-btn mac-btn--lg" @click="openNotify"><v-icon icon="mdi-bell-ring-outline" size="15" />銷控通知</button>
        <button v-if="canUndo" type="button" class="mac-btn mac-btn--lg" :disabled="!!card.ui?.busy" @click="store.undo(message)"><v-icon icon="mdi-undo-variant" size="15" />復原</button>
      </div>
    </footer>

    <SalesStatusNotifyDialog
      v-if="notify"
      :show="true" :project-id="notify.projectId" :project-name="notify.projectName" :unit-id="notify.unitId"
      :old-status="notify.oldStatus" :new-status="notify.newStatus" :trigger-type="notify.triggerType || 'update'"
      :operator-name="notify.operatorName" :recipients="notify.recipients || []"
      @update:show="value => { if (!value) nextNotify() }"
    />
  </article>
</template>

<script setup>
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { useUserStore } from '@/store/user';
import { useAvatarStore } from '../store';
import { displayValue as show, sameValue as same } from '../registry';
import FieldEditor from './FieldEditor.vue';

const SalesStatusNotifyDialog = defineAsyncComponent(() => import('@/components/SalesStatusNotifyDialog.vue'));

const props = defineProps({ message: { type: Object, required: true } });
const store = useAvatarStore();
const userStore = useUserStore();
const card = computed(() => props.message.payload);

const now = ref(Date.now());
let timer = null;
onMounted(() => {
  timer = setInterval(() => { now.value = Date.now(); }, 10000);
  // 重開舊對話時，待確認的卡片要重新讀現況
  if (card.value.status === 'pending' && !card.value.prepareError && !card.value.ui?.preview && !card.value.ui?.busy && !expired.value) store.prepare(props.message);
});
onBeforeUnmount(() => clearInterval(timer));
const expired = computed(() => !!card.value.expiresAt && Date.parse(card.value.expiresAt) < now.value);

const state = computed(() => {
  const c = card.value;
  if (c.result) return 'done';
  if (c.prepareError || c.status === 'cancelled') return 'cancelled';
  if (c.ui?.interrupted) return 'interrupted';
  if (c.status === 'done') return 'done';
  if (c.ui?.busy === '準備預覽') return 'preparing';
  if (c.ui?.busy || c.status === 'executing') return 'running';
  if (expired.value) return 'expired';
  return c.ui?.preview ? 'pending' : 'idle';
});
const badge = computed(() => {
  const c = card.value;
  if (c.undone) return { text: '已復原', tone: 'muted' };
  if (c.result) return { success: { text: '成功', tone: 'ok' }, partial: { text: '部分成功', tone: 'warn' }, failed: { text: '失敗', tone: 'danger' } }[c.result.status] || { text: '已執行', tone: 'ok' };
  if (c.prepareError) return { text: '無法建立', tone: 'danger' };
  return {
    cancelled: { text: '已取消', tone: 'muted' }, interrupted: { text: '中斷', tone: 'warn' }, done: { text: '已執行', tone: 'ok' },
    preparing: { text: '準備中', tone: 'muted' }, running: { text: '執行中', tone: 'info' }, expired: { text: '已逾時', tone: 'warn' },
    pending: { text: '待確認', tone: 'info' }, idle: { text: '待確認', tone: 'info' },
  }[state.value];
});

const rows = computed(() => card.value.ui?.preview?.rows || []);
const editing = computed(() => state.value === 'pending');
const selected = computed(() => store.selectedRows(card.value));
const missing = computed(() => store.missingFields(card.value));
const selectable = computed(() => rows.value.filter(r => !r.blocked));
const allSelected = computed(() => selectable.value.length > 0 && selectable.value.every(r => r.selected));
const someSelected = computed(() => !allSelected.value && selectable.value.some(r => r.selected));
const selectAll = on => selectable.value.forEach(r => { r.selected = on; });
const FILE_TYPES = ['attachment', 'file', 'image']; // 附件欄位只顯示檔名
const isEditable = (row, field) => editing.value && !row.blocked && field.editable !== false && !FILE_TYPES.includes(field.type);

const changedOnly = ref(true);
const allColumns = computed(() => {
  const map = new Map();
  for (const r of rows.value) for (const f of r.fields || []) if (!map.has(f.key)) map.set(f.key, { key: f.key, label: f.label });
  return [...map.values()];
});
const cell = (row, key) => (row.fields || []).find(f => f.key === key);
const isEmpty = v => v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length);
// 必填未填的欄位即使沒變更也要看得到
const relevant = f => !!f && (!same(f.before, f.after) || (f.required && isEmpty(f.after)));
const changedKeys = computed(() => new Set(allColumns.value.filter(c => rows.value.some(r => relevant(cell(r, c.key)))).map(c => c.key)));
const canToggleFields = computed(() => changedKeys.value.size > 0 && changedKeys.value.size < allColumns.value.length);
const columns = computed(() => (changedOnly.value && canToggleFields.value ? allColumns.value.filter(c => changedKeys.value.has(c.key)) : allColumns.value));
const fieldsOf = row => (changedOnly.value && canToggleFields.value ? (row.fields || []).filter(f => changedKeys.value.has(f.key)) : row.fields || []);

// ---- 確認／密碼 ----
const askPassword = ref(false);
const password = ref('');
const passwordError = ref('');
const passwordEl = ref(null);
async function openPassword() {
  askPassword.value = true;
  await nextTick();
  passwordEl.value?.focus();
}
function closePassword() { askPassword.value = false; password.value = ''; passwordError.value = ''; }
async function run(secret) {
  const r = await store.confirm(props.message, { password: secret });
  if (r.ok) {
    closePassword();
    if (followUp.value) openNotify();
  } else if (String(r.reason || '').startsWith('password-')) {
    passwordError.value = r.reason === 'password-missing' ? '' : r.message;
    openPassword();
  } else closePassword();
}
function submit() {
  if (store.needsPassword(card.value)) openPassword();
  else run('');
}
function submitPassword() {
  const secret = password.value;
  password.value = ''; passwordError.value = '';
  if (secret) run(secret);
}
function cancel() { closePassword(); store.cancel(props.message).catch(() => {}); }

const refreshing = ref(false);
async function refreshPage() {
  refreshing.value = true;
  try { await store.syncScreen(props.message, { force: true }); } finally { refreshing.value = false; }
}

// ---- 復原與後續 ----
const canUndo = computed(() => !!card.value.result?.canUndo && !card.value.undone);
// followUp 可能是一筆、多筆陣列，或 { type, items }
const notifyList = computed(() => {
  const f = card.value.result?.followUp;
  if (!f || card.value.undone) return [];
  const list = Array.isArray(f) ? f : f.items?.length ? f.items.map(item => ({ ...f, items: undefined, ...item })) : [f];
  return list.filter(x => x?.type === 'salesStatusNotify');
});
const followUp = computed(() => notifyList.value.length > 0);
const notifyIndex = ref(-1);
const notify = computed(() => {
  const item = notifyList.value[notifyIndex.value];
  if (!item) return null;
  return { projectId: card.value.projectId, projectName: card.value.projectName, operatorName: userStore.user?.name || '', ...item };
});
function openNotify() { notifyIndex.value = 0; }
// 多戶依序開啟
function nextNotify() {
  const next = notifyIndex.value + 1;
  notifyIndex.value = -1;
  if (next < notifyList.value.length) setTimeout(() => { notifyIndex.value = next; }, 250);
}
</script>

<style scoped>
.pc { min-width: 0; overflow: hidden; border-radius: 12px; background: #fff; box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.14), 0 2px 8px rgba(0, 0, 0, 0.07); font-size: 13px; }
.pc__head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 9px 12px; background: #f6f6f8; border-bottom: 1px solid rgba(0, 0, 0, 0.08); }
.pc__title { flex: 1; min-width: 0; font-size: 13.5px; font-weight: 700; overflow-wrap: anywhere; }
.pc__title small { margin-left: 8px; font-size: 12px; font-weight: 500; color: #6e6e73; }
.pc--off .pc__title { color: #6e6e73; }
.pc__tag { padding: 2px 8px; border-radius: 999px; font-size: 11.5px; font-weight: 600; white-space: nowrap; background: #ececf0; color: #55555a; }
.pc__tag--info { background: #e3f0fd; color: #0058b0; }
.pc__tag--ok { background: #e2f5e5; color: #0d6b1f; }
.pc__tag--warn { background: #fff1d6; color: #8a5200; }
.pc__tag--danger { background: #fde7e5; color: #b3211a; }
.pc__busy { display: flex; align-items: center; gap: 8px; padding: 10px 12px; color: #6e6e73; }
.pc__notice { padding: 9px 12px; background: #fff8ec; color: #8a5200; overflow-wrap: anywhere; }
.pc__notice--danger { background: #fdecea; color: #a41b11; }
.pc__stale { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
.pc__warnings { margin: 0; padding: 8px 12px; list-style: none; background: #fff8ec; color: #8a5200; }
.pc__warnings li, .pc__list li { display: flex; align-items: flex-start; gap: 6px; padding: 1px 0; overflow-wrap: anywhere; }
.pc__warnings .v-icon, .pc__list .v-icon { flex: 0 0 auto; margin-top: 2px; }
.pc__tools { padding: 8px 12px 0; font-size: 12px; color: #6e6e73; }
.pc__tools label { display: inline-flex; align-items: center; gap: 6px; cursor: pointer; }
.pc__single { padding: 10px 12px; }
.pc__rowtitle { font-size: 14px; font-weight: 700; overflow-wrap: anywhere; }
.pc__rowtitle small { margin-left: 8px; font-size: 12px; font-weight: 400; color: #6e6e73; }
dl { display: grid; grid-template-columns: minmax(64px, max-content) minmax(0, 1fr); gap: 0 12px; margin: 6px 0 0; }
dt, dd { margin: 0; padding: 6px 0; border-top: 1px solid #f0f0f3; }
dt { max-width: 120px; color: #6e6e73; overflow-wrap: anywhere; }
dt b { margin-left: 2px; color: #d62d20; }
dd { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-width: 0; }
.pc__before { color: #6e6e73; overflow-wrap: anywhere; }
.pc__arrow { color: #a1a1a6; }
.pc__blocked { margin-top: 2px; font-size: 12px; font-weight: 500; color: #b3211a; white-space: normal; }
.pc__scroll { max-height: 360px; overflow: auto; margin-top: 8px; border-top: 1px solid #f0f0f3; }
table { width: 100%; border-collapse: separate; border-spacing: 0; }
th, td { padding: 6px 10px; border-bottom: 1px solid #f0f0f3; text-align: left; vertical-align: top; white-space: nowrap; }
thead th { position: sticky; top: 0; z-index: 2; background: #fafafc; color: #6e6e73; font-size: 12px; font-weight: 600; }
.pc__first { position: sticky; left: 0; z-index: 1; background: #fff; box-shadow: 1px 0 0 #ececf0; }
thead .pc__first { z-index: 3; background: #fafafc; }
.pc__first label { display: flex; align-items: flex-start; gap: 7px; min-height: 24px; align-items: center; }
.pc__first small { display: block; font-size: 11.5px; font-weight: 400; color: #6e6e73; }
.pc__first .pc__blocked { max-width: 200px; }
tr.is-off td { opacity: 0.45; }
/* 依內容寬度，長文字到 240px 換行 */
.pc__cell { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; width: max-content; max-width: 240px; white-space: normal; overflow-wrap: anywhere; }
.pc__result { max-height: 280px; overflow-y: auto; }
.pc__list { margin: 0; padding: 8px 12px; list-style: none; }
.pc__list .v-icon { color: #008a17; }
.pc__list--failed { color: #a41b11; }
.pc__list--failed .v-icon { color: #d62d20; }
.pc__foot { padding: 9px 12px; background: #f6f6f8; border-top: 1px solid rgba(0, 0, 0, 0.08); }
.pc__missing { margin-bottom: 6px; font-size: 12px; color: #b3211a; overflow-wrap: anywhere; }
.pc__actions, .pc__password { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 8px; }
.pc__count { flex: 1; min-width: max-content; font-size: 12.5px; color: #6e6e73; }
.pc__input { flex: 1 1 140px; min-width: 0; height: 36px; padding: 0 10px; border: 1px solid rgba(0, 0, 0, 0.18); border-radius: 8px; background: #fff; font: inherit; font-size: 14px; }
.pc__input:focus { outline: none; border-color: #0071e3; box-shadow: 0 0 0 3px rgba(0, 113, 227, 0.22); }
.pc__error { flex: 1 0 100%; text-align: right; font-size: 12.5px; color: #b3211a; }
input[type="checkbox"] { width: 15px; height: 15px; flex: 0 0 auto; accent-color: #0071e3; }
@media (max-width: 599.98px) { .pc__input { font-size: 16px; } }
</style>
