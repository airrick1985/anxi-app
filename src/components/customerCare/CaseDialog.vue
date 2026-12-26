<!-- 服務案件：新增、處理進度、回覆客戶 -->
<template>
  <CareSheet :title="item ? `#${item.no} ${item.title}` : caseId ? '案件' : '新增案件'" :width="600" full :persistent="dirty" @close="$emit('close')">
    <div v-if="error" class="mac-callout mac-callout--error cd-error"><v-icon size="18">mdi-alert-circle-outline</v-icon>{{ error }}</div>
    <div v-if="caseId && !item && !error" class="mac-list-loading"><v-progress-circular indeterminate size="24" width="3" color="#0071e3" /></div>

    <div v-if="!caseId" class="cd-form">
      <label v-if="!unitId"><span>戶別</span><v-autocomplete v-model="form.unitId" :items="unitOptions" class="mac-vfield" variant="solo" flat density="compact" hide-details placeholder="選擇戶別" /></label>
      <label><span>標題</span><input v-model="form.title" class="cd-input" maxlength="80" /></label>
      <label><span>類型</span><span class="cd-chips"><button v-for="t in care.boot.value.caseTypes" :key="t" type="button" :class="{ 'is-active': form.type === t }" @click="form.type = t">{{ t }}</button></span></label>
      <label><span>內容</span><textarea v-model="form.text" class="cd-input" rows="4" maxlength="3000"></textarea></label>
      <div class="cd-two"><label><span>負責</span><select v-model="form.assigneeKey" class="care-select cd-input"><option value="">不指定</option><option v-for="s in care.assignees.value" :key="s.userKey" :value="s.userKey">{{ s.name }}</option></select></label><label><span>期限</span><MacDateInput v-model="form.dueDate" aria-label="期限" /></label></div>
      <AttachRow v-model="files" />
    </div>

    <template v-else-if="item">
      <div class="cd-meta">
        <button type="button" class="mac-link-btn" @click="care.openUnit(item.unitId)">{{ item.unitId }} {{ care.customerMap.value.get(item.unitId)?.buyerName }}</button><span class="mac-tag">{{ item.type }}</span><span v-if="item.source === 'customer'" class="mac-tag mac-tag--blue">客戶提出</span>
        <select :value="item.assigneeKey || ''" class="care-select cd-mini" aria-label="負責人" @change="update({ assigneeKey: $event.target.value })"><option value="">未指派</option><option v-for="s in care.assignees.value" :key="s.userKey" :value="s.userKey">{{ s.name }}</option></select>
      </div>
      <div class="cd-status"><button v-for="(label, key) in care.boot.value.caseStatus" :key="key" type="button" :class="{ 'is-active': status === key }" @click="status = key">{{ label }}</button></div>
      <div class="cd-line">
        <div class="cd-entry"><div class="cd-entry-head"><b>{{ item.source === 'customer' ? '客戶' : item.createdByName }}</b><time>{{ fullTime(item.createdAt) }}</time></div><p v-if="item.text">{{ item.text }}</p><FileChips :files="item.files" /></div>
        <div v-for="(u, i) in item.updates" :key="i" class="cd-entry" :class="{ 'is-public': u.public }">
          <div class="cd-entry-head"><b>{{ u.byName }}</b><span class="mac-tag" :class="{ 'mac-tag--green': u.public }">{{ u.public ? '客戶看得到' : '內部' }}</span><time>{{ fullTime(u.at) }}</time></div>
          <p v-if="u.status">改為「{{ u.statusLabel }}」</p><p v-if="u.text">{{ u.text }}</p><FileChips :files="u.files" />
        </div>
      </div>
      <div class="cd-reply">
        <div class="mac-form-seg"><button type="button" class="mac-form-seg-btn" :class="{ 'is-active': isPublic }" @click="isPublic = true">回覆客戶</button><button type="button" class="mac-form-seg-btn" :class="{ 'is-active': !isPublic }" @click="isPublic = false">內部紀錄</button></div>
        <textarea v-model="text" class="cd-input" rows="3" maxlength="3000" :placeholder="isPublic ? '客戶會看到這段內容' : '客戶看不到'"></textarea>
        <AttachRow v-model="files" />
        <label v-if="isPublic" class="cd-check"><input v-model="notify" type="checkbox" class="mac-check" />用官方 LINE 通知客戶（1 則）</label>
      </div>
    </template>
    <template #foot><span class="mac-spacer"></span><button type="button" class="mac-btn" @click="$emit('close')">取消</button><button type="button" class="mac-btn mac-btn--primary" :disabled="!canSave || saving" @click="save"><v-progress-circular v-if="saving" indeterminate size="14" width="2" />{{ caseId ? '更新' : '建立' }}</button></template>
  </CareSheet>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { useToast } from './careToast';
import MacDateInput from '@/components/MacDateInput.vue';
import CareSheet from './CareSheet.vue';
import AttachRow from './AttachRow.vue';
import FileChips from './FileChips.vue';
import { useCare } from './useCare';
import { careErrorText, fullTime } from './careApi';

const props = defineProps({ caseId: { type: String, default: '' }, unitId: { type: String, default: '' } });
const emit = defineEmits(['close', 'changed']);
const care = useCare();
const toast = useToast();
const item = ref(null);
const error = ref('');
const saving = ref(false);
const files = ref([]);
const form = reactive({ unitId: props.unitId || null, title: '', text: '', type: '其他', assigneeKey: care.customerMap.value.get(props.unitId)?.assigneeKey || '', dueDate: '' });
const status = ref('');
const text = ref('');
const isPublic = ref(true);
const notify = ref(true);
const unitOptions = computed(() => care.customers.value.map(r => ({ value: r.unitId, title: `${r.unitId} ${r.buyerName}` })));
const dirty = computed(() => !!(text.value.trim() || files.value.length || (!props.caseId && (form.title || form.text))));
const canSave = computed(() => (props.caseId ? !!item.value && (dirty.value || status.value !== item.value.status) : !!form.unitId && !!form.title.trim()) && files.value.every(f => f.id));
const apply = (c) => { item.value = c; status.value = c.status; };
onMounted(async () => { if (!props.caseId) return; try { apply(await care.call('case', { id: props.caseId })); } catch (e) { error.value = careErrorText(e); } });

async function update(payload) {
  try { apply(await care.call('caseUpdate', { id: props.caseId, ...payload })); emit('changed'); return true; } catch (e) { toast.error(careErrorText(e)); return false; }
}
async function save() {
  saving.value = true;
  const assetIds = files.value.map(f => f.id);
  try {
    if (!props.caseId) {
      await care.call('caseCreate', { ...form, assetIds });
      toast.success('已建立');
    } else {
      const r = await care.call('caseUpdate', { id: props.caseId, text: text.value, status: status.value, assetIds, public: isPublic.value, notify: isPublic.value && notify.value });
      if (r.notifyError) toast.warning(`已更新，但沒有通知到客戶：${r.notifyError}`); else toast.success('已更新');
    }
    emit('changed');
    care.loadOverview();
    emit('close');
  } catch (e) { toast.error(careErrorText(e)); } finally { saving.value = false; }
}
</script>

<style scoped>
.cd-error { margin: 14px; }
.cd-form { display: flex; flex-direction: column; gap: 14px; padding: 16px; }
.cd-form label > span:first-child { display: block; margin: 0 0 5px 2px; color: #6e6e73; font-size: 13px; font-weight: 600; }
.cd-input { width: 100%; min-height: 40px; padding: 8px 12px; border: 1px solid #d8d8dd; border-radius: 9px; background: #fff; color: #1d1d1f; font: inherit; font-size: 16px; line-height: 1.45; }
.cd-input:focus { border-color: #0071e3; outline: 2px solid rgba(0, 113, 227, 0.2); }
textarea.cd-input { display: block; resize: vertical; }
.cd-chips, .cd-status { display: flex; flex-wrap: wrap; gap: 6px; }
.cd-chips button, .cd-status button { height: 34px; padding: 0 13px; border: 0; border-radius: 17px; background: #eeeef1; color: #3a3a3c; font: inherit; font-weight: 500; cursor: pointer; }
.cd-chips .is-active, .cd-status .is-active { background: #0071e3; color: #fff; }
.cd-two { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.cd-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 12px 16px 4px; }
.cd-meta .mac-link-btn { padding: 0; font-size: 15px; font-weight: 600; }
.cd-mini { height: 32px; margin-left: auto; padding: 0 8px; border: 1px solid #d8d8dd; border-radius: 8px; background: #fff; font: inherit; }
.cd-status { padding: 10px 16px 14px; }
.cd-line { display: flex; flex-direction: column; gap: 10px; padding: 14px 16px; background: #f5f5f7; }
.cd-entry { padding: 10px 14px 11px; border-radius: 12px; background: #fff; }
.cd-entry-head { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; }
.cd-entry-head time { margin-left: auto; color: #8e8e93; font-size: 12.5px; }
.cd-entry p { margin: 5px 0 0; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; }
.cd-reply { display: flex; flex-direction: column; align-items: flex-start; gap: 10px; padding: 14px 16px 18px; }
.cd-check { display: flex; align-items: center; gap: 8px; min-height: 32px; cursor: pointer; }
</style>
