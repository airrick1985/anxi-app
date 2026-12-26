<!-- 對話輸入列：附件（相簿、拍照、檔案）、範本、繳款通知、AI、送出；草稿在離開後保留 -->
<template>
  <div class="cm" :class="{ 'is-drop': dragging }" @dragover.prevent="dragging = true" @dragleave.prevent="dragging = false" @drop.prevent="onDrop">
    <div v-if="files.length" class="cm-files">
      <div v-for="(f, i) in files" :key="f.id" class="cm-file" :class="{ 'is-image': f.url }">
        <img v-if="f.url" :src="f.url" :alt="f.file.name" /><template v-else><v-icon size="22" color="#6e6e73">mdi-file-document-outline</v-icon><span>{{ f.file.name }}</span></template>
        <button type="button" aria-label="移除" @click="removeFile(i)"><v-icon size="15">mdi-close</v-icon></button>
      </div>
    </div>
    <div class="cm-row">
      <button type="button" class="cm-btn cm-plus" :class="{ 'is-open': plusOpen }" aria-label="附件與範本" @click="plusOpen = !plusOpen"><v-icon size="25">mdi-plus</v-icon></button>
      <div class="cm-input">
        <textarea ref="area" v-model="text" rows="1" :placeholder="mobile ? '輸入訊息' : '輸入訊息，Enter 送出'" :maxlength="5000" enterkeyhint="enter" @input="grow" @keydown="onKey" @paste="onPaste" @focus="onFocus"></textarea>
        <v-menu content-class="mac-menu" location="top end" :offset="8">
          <template #activator="{ props: menu }"><button type="button" class="cm-ai" aria-label="AI" :disabled="thinking" v-bind="menu"><v-progress-circular v-if="thinking" indeterminate size="18" width="2" color="#7b46d1" /><v-icon v-else size="21">mdi-creation-outline</v-icon></button></template>
          <v-card><v-list density="compact">
            <v-list-item prepend-icon="mdi-message-reply-text-outline" title="建議回覆" @click="assist('suggest')" />
            <v-list-item prepend-icon="mdi-auto-fix" title="潤飾文字" :disabled="!text.trim()" @click="assist('polish')" />
            <v-list-item v-if="undo !== null" prepend-icon="mdi-undo" title="還原" @click="restore" />
          </v-list></v-card>
        </v-menu>
      </div>
      <button type="button" class="cm-btn cm-send" aria-label="送出" :disabled="!canSend" @pointerdown.prevent @click="submit"><v-icon size="22">mdi-arrow-up</v-icon></button>
    </div>
    <div v-if="plusOpen" class="cm-panel">
      <button v-for="a in actions" :key="a.id" type="button" class="cm-action" @click="a.run"><span><v-icon size="26">{{ a.icon }}</v-icon></span>{{ a.label }}</button>
    </div>
    <input ref="albumInput" type="file" accept="image/*,video/mp4" multiple hidden @change="onPick" />
    <input ref="cameraInput" type="file" accept="image/*" capture="environment" hidden @change="onPick" />
    <input ref="fileInput" type="file" multiple hidden @change="onPick" />
    <TemplatePicker v-if="templatesOpen" :unit-id="unitIds[0] || ''" @close="templatesOpen = false" @pick="insert" />
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useToast } from './careToast';
import TemplatePicker from './TemplatePicker.vue';
import { useCare } from './useCare';
import { careErrorText, MAX_FILE_MB, newClientId } from './careApi';

const props = defineProps({ threadId: { type: String, required: true }, unitIds: { type: Array, default: () => [] }, mobile: Boolean });
const emit = defineEmits(['send', 'focus']);
const care = useCare();
const toast = useToast();

// 草稿只存在這個分頁：公用電腦關閉後不留下對話內容
const DRAFT_KEY = `care-draft:${care.projectId}:${props.threadId}`;
const readDraft = () => { try { return sessionStorage.getItem(DRAFT_KEY) || ''; } catch { return ''; } };
const text = ref(readDraft());
watch(text, (v) => { try { if (v) sessionStorage.setItem(DRAFT_KEY, v); else sessionStorage.removeItem(DRAFT_KEY); } catch { /* 無法保存草稿時不影響輸入 */ } });

const area = ref(null);
const files = ref([]);
const plusOpen = ref(false);
const templatesOpen = ref(false);
const dragging = ref(false);
const thinking = ref(false);
const undo = ref(null);
const albumInput = ref(null);
const cameraInput = ref(null);
const fileInput = ref(null);
const canSend = computed(() => !!text.value.trim() || files.value.length > 0);

function grow() {
  const el = area.value;
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = `${Math.min(el.scrollHeight, props.mobile ? 132 : 200)}px`;
}
onMounted(() => { grow(); if (!props.mobile) area.value?.focus(); });
function setText(value) { text.value = value; nextTick(() => { grow(); area.value?.focus(); }); }
function insert(value) {
  templatesOpen.value = false;
  plusOpen.value = false;
  setText(text.value.trim() ? `${text.value.replace(/\s+$/, '')}\n${value}` : value);
}
function onFocus() { plusOpen.value = false; emit('focus'); }
function onKey(e) {
  // 注音等輸入法選字時按 Enter 不能送出；手機的 Enter 是換行
  if (e.key !== 'Enter' || e.shiftKey || props.mobile || e.isComposing || e.keyCode === 229) return;
  e.preventDefault();
  submit();
}

// ───── 附件 ─────
function addFiles(list) {
  for (const file of list) {
    if (files.value.length >= 10) { toast.warning('一次最多 10 個檔案'); break; }
    if (file.size > MAX_FILE_MB * 1024 * 1024 * (/^image\//.test(file.type) ? 2 : 1)) { toast.warning(`${file.name} 超過 ${MAX_FILE_MB}MB`); continue; }
    const kind = /^image\//.test(file.type) ? 'image' : file.type === 'video/mp4' ? 'video' : 'file';
    files.value.push({ id: newClientId(), file, kind, url: kind === 'image' ? URL.createObjectURL(file) : null });
  }
  plusOpen.value = false;
}
function removeFile(i) { const [f] = files.value.splice(i, 1); if (f.url) URL.revokeObjectURL(f.url); }
function onPick(e) { addFiles([...e.target.files]); e.target.value = ''; }
function onDrop(e) { dragging.value = false; addFiles([...e.dataTransfer.files]); }
function onPaste(e) { const list = [...(e.clipboardData?.files || [])]; if (list.length) { e.preventDefault(); addFiles(list); } }
onBeforeUnmount(() => files.value.forEach(f => f.url && URL.revokeObjectURL(f.url)));

const actions = computed(() => [
  { id: 'album', label: props.mobile ? '相簿' : '圖片', icon: 'mdi-image-outline', run: () => albumInput.value.click() },
  ...(props.mobile ? [{ id: 'camera', label: '拍照', icon: 'mdi-camera-outline', run: () => cameraInput.value.click() }] : []),
  { id: 'file', label: '檔案', icon: 'mdi-paperclip', run: () => fileInput.value.click() },
  { id: 'template', label: '範本', icon: 'mdi-text-box-outline', run: () => { templatesOpen.value = true; } },
  ...(props.unitIds.length ? [{ id: 'pay', label: '繳款通知', icon: 'mdi-cash-clock', run: () => { plusOpen.value = false; care.openNotice({ type: 'payment', unitIds: props.unitIds }); } }] : []),
]);

function submit() {
  if (!canSend.value) return;
  emit('send', { text: text.value.trim(), files: files.value.map(({ file, kind }) => ({ file, kind })) });
  files.value.forEach(f => f.url && URL.revokeObjectURL(f.url));
  files.value = [];
  text.value = '';
  undo.value = null;
  plusOpen.value = false;
  nextTick(grow);
  area.value?.focus({ preventScroll: true }); // 連續輸入時鍵盤不收起
}

// ───── AI：結果放進輸入框，由客服確認後自己送出 ─────
async function assist(mode) {
  thinking.value = true;
  const before = text.value;
  try {
    const r = await care.call('assist', { mode, threadId: props.threadId, text: before });
    undo.value = before;
    setText(r.text);
  } catch (e) { toast.error(careErrorText(e)); } finally { thinking.value = false; }
}
function restore() { setText(undo.value); undo.value = null; }
defineExpose({ insert });
</script>

<style scoped>
.cm { position: relative; flex-shrink: 0; padding: 8px 12px calc(8px + env(safe-area-inset-bottom, 0px)); background: #fff; border-top: 1px solid rgba(0, 0, 0, 0.09); }
.cm.is-drop { box-shadow: inset 0 0 0 2px #0071e3; background: #f0f7ff; }
.cm-row { display: flex; align-items: flex-end; gap: 8px; }
.cm-btn { flex-shrink: 0; display: grid; place-items: center; width: 40px; height: 40px; border: 0; border-radius: 50%; cursor: pointer; -webkit-tap-highlight-color: transparent; }
.cm-plus { background: #eeeef1; color: #3a3a3c; }
.cm-plus .v-icon { transition: transform .18s; }
.cm-plus.is-open .v-icon { transform: rotate(45deg); }
.cm-send { background: #0a7cff; color: #fff; transition: background-color .15s, transform .1s; }
.cm-send:active:not(:disabled) { transform: scale(0.92); }
.cm-send:disabled { background: #d8d8dd; cursor: default; }
.cm-input { flex: 1 1 auto; display: flex; align-items: flex-end; min-width: 0; border-radius: 20px; background: #f1f1f4; }
.cm-input:focus-within { box-shadow: inset 0 0 0 1.5px rgba(0, 113, 227, 0.5); background: #fff; }
/* 字級 16px：iPhone 點選輸入框時才不會自動放大畫面 */
.cm-input textarea { flex: 1 1 auto; min-width: 0; min-height: 40px; padding: 8px 4px 8px 15px; border: 0; outline: 0; background: transparent; color: #1d1d1f; font: inherit; font-size: 16px; line-height: 24px; resize: none; }
.cm-ai { flex-shrink: 0; display: grid; place-items: center; width: 40px; height: 40px; border: 0; background: transparent; color: #7b46d1; cursor: pointer; }
.cm-files { display: flex; gap: 8px; padding: 2px 0 9px; overflow-x: auto; }
.cm-file { position: relative; flex-shrink: 0; display: flex; align-items: center; gap: 6px; max-width: 220px; min-height: 64px; padding: 8px 30px 8px 10px; border-radius: 11px; background: #f1f1f4; font-size: 13px; line-height: 1.3; }
.cm-file span { overflow-wrap: anywhere; }
.cm-file.is-image { padding: 0; }
.cm-file img { width: 64px; height: 64px; border-radius: 11px; object-fit: cover; }
.cm-file button { position: absolute; top: 3px; right: 3px; display: grid; place-items: center; width: 24px; height: 24px; border: 0; border-radius: 50%; background: rgba(0, 0, 0, 0.6); color: #fff; cursor: pointer; }
.cm-panel { display: grid; grid-template-columns: repeat(auto-fit, minmax(66px, 1fr)); gap: 6px; max-width: 480px; padding: 14px 0 6px; }
.cm-action { display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 0; border: 0; background: transparent; color: #3a3a3c; font: inherit; font-size: 12.5px; cursor: pointer; }
.cm-action span { display: grid; place-items: center; width: 56px; height: 56px; border-radius: 16px; background: #f1f1f4; color: #0066cc; }
.cm-action:active span { background: #e2e2e7; }
</style>
