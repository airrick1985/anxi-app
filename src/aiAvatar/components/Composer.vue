<template>
  <div class="cp">
    <div class="cp__inner">
      <div v-if="notice" class="cp__notice" role="alert">
        <span>{{ notice }}</span>
        <button v-if="!store.quotaExhausted" type="button" aria-label="關閉提示" @click="store.error = ''; fileError = ''"><v-icon icon="mdi-close" size="14" /></button>
      </div>

      <div class="cp__tags">
        <v-menu location="top start" :offset="4">
          <template #activator="{ props: menu }">
            <button v-bind="menu" type="button" class="cp__tag" :class="{ 'cp__tag--warn': store.projectMismatch }" aria-label="切換建案">
              <v-icon :icon="store.projectMismatch ? 'mdi-alert' : 'mdi-office-building-outline'" size="13" />{{ store.projectName || '全部建案' }}{{ store.projectMismatch ? '（非目前畫面）' : '' }}<v-icon icon="mdi-menu-up" size="14" />
            </button>
          </template>
          <v-list density="compact" class="cp__menu">
            <v-list-item v-if="store.manualProjectId !== null" title="跟隨目前畫面" prepend-icon="mdi-monitor" @click="store.manualProjectId = null" />
            <v-list-item title="全部建案" :active="!store.projectId" @click="store.manualProjectId = ''" />
            <v-list-item v-for="p in store.avatarProjects" :key="p.id" :title="p.name" :active="store.projectId === p.id" @click="store.manualProjectId = p.id" />
          </v-list>
        </v-menu>
        <span v-if="store.contextLabel" class="cp__tag cp__tag--context">
          <v-icon icon="mdi-target" size="13" />{{ store.contextLabel }}
          <button v-if="store.focus" type="button" aria-label="移除指定對象" @click="store.focus = null"><v-icon icon="mdi-close" size="12" /></button>
        </span>
      </div>

      <div v-if="files.length || reading" class="cp__files">
        <span v-for="f in files" :key="f.id" class="cp__file">
          <v-icon :icon="icons[f.kind]" size="14" />{{ f.name }}
          <button type="button" :aria-label="`移除 ${f.name}`" @click="remove(f)"><v-icon icon="mdi-close" size="13" /></button>
        </span>
        <span v-if="reading" class="cp__file"><v-progress-circular indeterminate size="12" width="2" />讀取中</span>
      </div>

      <div class="cp__box">
        <textarea
          ref="input" v-model="text" rows="1" class="cp__input" aria-label="訊息"
          :placeholder="listening ? '聆聽中…' : '輸入訊息'" :disabled="store.quotaExhausted"
          @keydown.enter="onEnter" @input="grow"
        />
        <div class="cp__bar">
          <button type="button" class="cp__btn" aria-label="加入附件" title="加入附件" :disabled="store.quotaExhausted || files.length >= MAX_FILES" @click="picker.click()"><v-icon icon="mdi-paperclip" size="19" /></button>
          <input ref="picker" type="file" hidden multiple :accept="ACCEPT" @change="onPick">
          <button v-if="Recognition" type="button" class="cp__btn" :class="{ 'is-on': listening }" :aria-label="listening ? '停止語音輸入' : '語音輸入'" :aria-pressed="listening" title="語音輸入" :disabled="store.quotaExhausted" @click="toggleVoice">
            <v-icon :icon="listening ? 'mdi-microphone' : 'mdi-microphone-outline'" size="19" />
          </button>
          <span class="cp__spacer" />
          <button v-if="store.busy" type="button" class="cp__send cp__send--stop" aria-label="停止" title="停止" @click="store.stop()"><v-icon icon="mdi-stop" size="18" /></button>
          <button v-else type="button" class="cp__send" aria-label="送出" title="送出" :disabled="!canSend" @click="submit"><v-icon icon="mdi-arrow-up" size="18" /></button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { useAvatarStore } from '../store';
import { ACCEPT, MAX_FILES, MAX_TOTAL_CHARS, readAttachment } from '../attachments';

const store = useAvatarStore();
const text = ref('');
const files = ref([]);
const reading = ref(0);
const fileError = ref('');
const input = ref(null);
const picker = ref(null);
const icons = { image: 'mdi-image-outline', pdf: 'mdi-file-pdf-box', sheet: 'mdi-file-table-outline' };

const notice = computed(() => (store.quotaExhausted ? '本建案的 AI 額度已用完' : fileError.value || store.error));
const canSend = computed(() => !store.quotaExhausted && !reading.value && (!!text.value.trim() || files.value.length > 0));

function grow() {
  const el = input.value;
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
}
watch(text, () => nextTick(grow));

function onEnter(e) {
  // 注音／倉頡選字中的 Enter 交給輸入法
  if (e.shiftKey || e.isComposing || e.keyCode === 229) return;
  e.preventDefault();
  submit();
}
async function submit() {
  if (!canSend.value || store.busy) return;
  stopVoice();
  const draft = text.value; const attached = files.value;
  text.value = ''; files.value = []; fileError.value = '';
  if (!await store.send(draft, { attachments: attached })) {
    // 沒送出去：還給使用者重送
    if (!text.value) text.value = draft;
    if (!files.value.length) files.value = attached;
  }
}

async function addFiles(list) {
  fileError.value = '';
  if (store.quotaExhausted) return;
  for (const file of list) {
    if (files.value.length + reading.value >= MAX_FILES) { fileError.value = `一次最多 ${MAX_FILES} 個檔案`; break; }
    reading.value += 1;
    try {
      const item = await readAttachment(file);
      if (files.value.reduce((sum, f) => sum + f.size, item.size) > MAX_TOTAL_CHARS) throw new Error('附件總量過大，請分次傳送');
      files.value = [...files.value, item];
    } catch (e) { fileError.value = e.message || '無法讀取檔案'; } finally { reading.value -= 1; }
  }
}
function onPick(e) { addFiles([...e.target.files]); e.target.value = ''; }
const remove = f => { files.value = files.value.filter(x => x !== f); };

// ---- 語音輸入 ----
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
const listening = ref(false);
let recognizer = null;
function stopVoice() {
  if (!recognizer) return;
  recognizer.onresult = null;
  recognizer.stop();
  recognizer = null;
  listening.value = false;
}
function toggleVoice() {
  if (listening.value) return stopVoice();
  const base = text.value;
  const r = new Recognition();
  r.lang = 'zh-TW'; r.interimResults = true; r.continuous = true;
  r.onresult = e => { text.value = base + Array.from(e.results, x => x[0].transcript).join(''); };
  r.onerror = e => { if (e.error === 'not-allowed') fileError.value = '未允許使用麥克風'; };
  r.onend = () => { if (recognizer === r) { recognizer = null; listening.value = false; } };
  try { r.start(); recognizer = r; listening.value = true; } catch { listening.value = false; }
}
onBeforeUnmount(stopVoice);

defineExpose({ addFiles, focus: () => input.value?.focus() });
</script>

<style scoped>
.cp { padding: 6px 10px 10px; background: #f5f5f7; }
.cp__inner { max-width: 820px; margin: 0 auto; display: flex; flex-direction: column; gap: 6px; }
.cp__notice { display: flex; align-items: flex-start; gap: 8px; padding: 6px 10px; border-radius: 8px; background: #fdecea; color: #a41b11; font-size: 12.5px; line-height: 1.5; }
.cp__notice span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.cp__notice button, .cp__file button, .cp__tag button { display: inline-flex; flex: 0 0 auto; padding: 1px; border: 0; border-radius: 4px; background: transparent; color: inherit; cursor: pointer; }
.cp__tags, .cp__files { display: flex; flex-wrap: wrap; gap: 6px; }
.cp__tag, .cp__file { display: inline-flex; align-items: center; gap: 4px; max-width: 100%; min-height: 24px; padding: 2px 8px; border: 0; border-radius: 999px; background: #e8e8ed; color: #3a3a3f; font: inherit; font-size: 12px; line-height: 1.4; text-align: left; overflow-wrap: anywhere; }
button.cp__tag { cursor: pointer; }
.cp__tag--context { background: #e3f0fd; color: #0058b0; }
.cp__tag--warn { background: #ffe2b0; color: #7a3f00; font-weight: 700; box-shadow: inset 0 0 0 1px #e08a00; }
.cp__file { border-radius: 7px; background: #fff; box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.14); }
.cp__box { display: flex; flex-direction: column; border: 1px solid rgba(0, 0, 0, 0.14); border-radius: 14px; background: #fff; }
.cp__box:focus-within { border-color: #0071e3; box-shadow: 0 0 0 3px rgba(0, 113, 227, 0.18); }
.cp__input { width: 100%; min-height: 38px; max-height: 160px; padding: 9px 12px 2px; border: 0; outline: none; resize: none; background: transparent; color: #1d1d1f; font: inherit; font-size: 14px; line-height: 1.5; }
.cp__bar { display: flex; align-items: center; gap: 2px; padding: 4px 6px 6px; }
.cp__spacer { flex: 1; }
.cp__btn, .cp__send { display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; border: 0; border-radius: 50%; background: transparent; color: #6e6e73; cursor: pointer; }
.cp__btn:hover:not(:disabled) { background: rgba(0, 0, 0, 0.06); }
.cp__btn.is-on { background: #fde7e5; color: #d62d20; }
.cp__send { background: #0a6fdc; color: #fff; }
.cp__send--stop { background: #1d1d1f; }
.cp__btn:disabled, .cp__send:disabled { opacity: 0.35; cursor: default; }
.cp__btn:focus-visible, .cp__send:focus-visible { outline: 2px solid rgba(0, 113, 227, 0.5); outline-offset: 2px; }
.cp__menu { max-height: 320px; }
@media (max-width: 599.98px) { .cp__input { font-size: 16px; } }
</style>
