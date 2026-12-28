<!-- 申請連結：各建案、各功能的專屬連結與 QR Code，貼到該 LINE 帳號的選單；系統管理員可連接銷控、客服的 LINE 帳號 -->
<template>
  <v-dialog :model-value="modelValue" max-width="480" persistent @update:model-value="$emit('update:modelValue', $event)">
    <v-card class="mac-sheet">
      <div class="mac-sheet-head">
        <span>申請連結</span>
        <button type="button" class="mac-sheet-close" title="關閉" @click="$emit('update:modelValue', false)"><v-icon size="18">mdi-close</v-icon></button>
      </div>
      <div class="mac-form ald-body">
        <div v-if="loading" class="mac-list-loading"><v-progress-circular indeterminate size="24" width="2" color="grey" /></div>
        <template v-else-if="project">
          <v-autocomplete
            v-model="projectId" :items="data.projects" item-title="name" item-value="id" variant="solo" flat density="compact" hide-details
            class="mac-vfield" no-data-text="找不到建案" :menu-props="{ contentClass: 'mac-menu' }"
          />
          <div class="mac-form-seg mac-form-seg--block ald-gap">
            <button v-for="k in project.kinds" :key="k.kind" type="button" class="mac-form-seg-btn" :class="{ 'is-active': kind === k.kind }" @click="kind = k.kind">{{ k.label }}</button>
          </div>
          <div class="mac-form-group ald-gap ald-qr">
            <QrLabelEditor
              ref="editor" :label="withText ? label : NO_TEXT" :url="current.url" :name="project.name" :readonly="!withText" :size="216" color="#000000"
              :alt="`${project.name} ${current.label} 申請 QR Code`" @update:label="withText && (label = $event)" @cleared="clearText" @state="qr = $event"
            >
              <template #bar>
                <label class="mac-form-row ald-text">
                  <span class="mac-form-row-main">文字</span>
                  <span v-if="qr.settled && !qr.verified" class="mac-tag mac-tag--red">可能掃不到</span>
                  <span v-else-if="withText && label.fontRatio && qr.limited" class="mac-tag mac-tag--orange">已達可掃描上限</span>
                  <input v-model="withText" type="checkbox" class="mac-switch" aria-label="顯示文字">
                </label>
              </template>
            </QrLabelEditor>
            <div class="ald-link">
              <div class="ald-url">{{ current.url }}</div>
              <div class="ald-actions">
                <button type="button" class="mac-btn mac-btn--primary" @click="copy"><v-icon size="16">mdi-content-copy</v-icon><span>{{ copied ? '已複製' : '複製連結' }}</span></button>
                <button type="button" class="mac-btn" :disabled="!qr.image" @click="download"><v-icon size="16">mdi-download</v-icon><span>QR Code</span></button>
              </div>
            </div>
          </div>
          <div class="mac-form-group ald-gap">
            <div class="mac-form-row ald-account">
              <span class="mac-form-row-main">LINE 帳號<span v-if="current.accountName" class="ald-name">{{ current.accountName }}</span></span>
              <span class="mac-tag" :class="current.connected ? 'mac-tag--green' : ''">{{ current.connected ? '已連接' : '未連接' }}</span>
              <template v-if="data.canConnect && kind !== 'inspection'">
                <button type="button" class="mac-btn mac-btn--sm" :disabled="saving" @click="editing = !editing">{{ current.connected ? '更換' : '連接' }}</button>
                <button v-if="current.connected" type="button" class="mac-btn mac-btn--sm mac-btn--danger" :disabled="saving" @click="removing ? save({ remove: true }) : (removing = true)">{{ removing ? '確認移除' : '移除' }}</button>
              </template>
            </div>
            <form v-if="editing" class="mac-form-row" @submit.prevent="save({ accessToken: token })">
              <input v-model="token" class="mac-form-input ald-token" type="password" autocomplete="off" placeholder="Channel access token" aria-label="Channel access token">
              <button type="submit" class="mac-btn mac-btn--primary" :disabled="saving || !token.trim()">{{ saving ? '連接中…' : '連接' }}</button>
            </form>
          </div>
        </template>
        <div v-if="error" class="mac-callout mac-callout--error ald-gap"><v-icon size="16">mdi-alert-circle-outline</v-icon><span>{{ error }}</span></div>
      </div>
    </v-card>
  </v-dialog>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import QrLabelEditor from '@/components/QrLabelEditor.vue';
import { requestError, reviewCall } from '@/utils/accountRequest';

const props = defineProps({ modelValue: { type: Boolean, default: false } });
defineEmits(['update:modelValue']);

const loading = ref(false);
const data = ref(null);
const projectId = ref(null);
const kind = ref('inspection');
const NO_TEXT = { custom: true, text: '', fontRatio: null };
const editor = ref(null);
const withText = ref(true);
const label = ref({ custom: false, text: '', fontRatio: null });
const qr = ref({ image: '', limited: false, verified: false, settled: false });
const copied = ref(false);
const editing = ref(false);
const removing = ref(false);
const token = ref('');
const saving = ref(false);
const error = ref('');
const project = computed(() => data.value?.projects.find(p => p.id === projectId.value) || data.value?.projects[0] || null);
const current = computed(() => project.value?.kinds.find(k => k.kind === kind.value) || null);

watch(() => props.modelValue, async (open) => {
  if (!open) return;
  loading.value = !data.value;
  try {
    data.value = await reviewCall('links');
    projectId.value ||= (data.value.projects.find(p => p.kinds.some(k => k.connected)) || data.value.projects[0]).id;
  } catch (e) { error.value = requestError(e).message; }
  loading.value = false;
});
watch([projectId, kind, () => props.modelValue], () => { editing.value = false; removing.value = false; token.value = ''; error.value = ''; });
// 換建案或功能：自訂文字改回建案名稱，避免貼到別的建案；大小與是否顯示文字沿用
watch(() => current.value?.url, () => {
  copied.value = false;
  label.value = { custom: false, text: '', fontRatio: label.value.fontRatio };
});

function clearText() {
  withText.value = false;
  label.value = { custom: false, text: '', fontRatio: null };
}

async function download() {
  const name = `${project.value.name}_${current.value.label}_帳號申請.png`;
  const href = await editor.value.settle();
  if (href) Object.assign(document.createElement('a'), { href, download: name }).click();
}

async function copy() {
  try {
    await navigator.clipboard.writeText(current.value.url);
    copied.value = true;
    setTimeout(() => { copied.value = false; }, 2000);
  } catch { error.value = '無法複製，請長按連結自行複製'; }
}

async function save(payload) {
  saving.value = true;
  error.value = '';
  try {
    data.value = await reviewCall('setAccount', { projectId: project.value.id, kind: kind.value, ...payload });
    editing.value = false;
    removing.value = false;
    token.value = '';
  } catch (e) { error.value = requestError(e).message; }
  saving.value = false;
}
</script>

<style scoped>
.ald-body { padding: 14px 16px 18px; overflow-y: auto; }
.ald-gap { margin-top: 12px; }
.ald-qr :deep(.qle-preview) { padding: 14px; }
.ald-text { border-top: 1px solid #ececf0; cursor: pointer; }
.ald-link { display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 12px 14px 14px; border-top: 1px solid #ececf0; }
.ald-url { width: 100%; color: #6e6e73; font-size: 12.5px; text-align: center; overflow-wrap: anywhere; user-select: all; }
.ald-actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
.ald-account { flex-wrap: wrap; }
.ald-name { display: block; color: #6e6e73; font-size: 12.5px; overflow-wrap: anywhere; }
.mac-form-row > .ald-token { max-width: none; height: 32px; margin-left: 0; font-size: 16px; }
</style>
