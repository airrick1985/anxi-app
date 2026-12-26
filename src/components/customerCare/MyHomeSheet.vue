<!-- 客戶自助頁的填寫視窗：匯款證明、提出問題、補充說明 -->
<template>
  <v-dialog :model-value="true" fullscreen transition="dialog-bottom-transition" persistent>
    <div class="ms">
      <header><button type="button" :disabled="saving" @click="$emit('close')">取消</button><b>{{ title }}</b><button type="button" class="ms-send" :disabled="!ready || saving" @click="send">{{ saving ? '傳送中' : '送出' }}</button></header>
      <div class="ms-body">
        <template v-if="mode === 'case'">
          <div class="ms-types"><button v-for="t in types" :key="t" type="button" :class="{ 'is-active': type === t }" @click="type = t">{{ t }}</button></div>
          <input v-model="caseTitle" maxlength="80" placeholder="標題" aria-label="標題" />
        </template>
        <textarea v-if="mode !== 'proof'" v-model="text" rows="6" maxlength="2000" placeholder="說明" aria-label="說明"></textarea>
        <div v-for="f in files" :key="f.key" class="ms-file"><img v-if="f.preview" :src="f.preview" :alt="f.name" /><v-icon v-else size="30" color="#6e6e73">mdi-file-document-outline</v-icon><span>{{ f.name }}<small v-if="!f.id">上傳中</small></span><button type="button" aria-label="移除" @click="files = files.filter(x => x.key !== f.key)"><v-icon size="22">mdi-close</v-icon></button></div>
        <button v-if="files.length < max" type="button" class="ms-add" @click="input.click()"><v-icon size="26">{{ mode === 'proof' ? 'mdi-image-plus-outline' : 'mdi-paperclip' }}</v-icon>{{ mode === 'proof' ? '選擇照片' : '加入照片或檔案' }}</button>
        <input ref="input" type="file" :accept="mode === 'proof' ? 'image/*,application/pdf' : undefined" :multiple="max > 1" hidden @change="pick" />
        <p v-if="error" class="ms-error" role="alert">{{ error }}</p>
      </div>
    </div>
  </v-dialog>
</template>

<script setup>
import { computed, onBeforeUnmount, ref } from 'vue';
import { careErrorText, newClientId } from './careApi';

const props = defineProps({ mode: { type: String, required: true }, title: { type: String, default: '' }, types: { type: Array, default: () => [] }, submit: { type: Function, required: true }, upload: { type: Function, required: true } });
const emit = defineEmits(['close']);
const clientId = newClientId(); // 重按送出不會重複建立
const max = props.mode === 'proof' ? 1 : 5;
const type = ref('其他');
const caseTitle = ref('');
const text = ref('');
const files = ref([]);
const input = ref(null);
const saving = ref(false);
const error = ref('');
const urls = [];
const ready = computed(() => files.value.every(f => f.id) && (props.mode === 'proof' ? files.value.length === 1 : props.mode === 'case' ? !!caseTitle.value.trim() : !!(text.value.trim() || files.value.length)));
async function pick(e) {
  const list = [...e.target.files].slice(0, max - files.value.length).map((file) => {
    const preview = /^image\//.test(file.type) ? URL.createObjectURL(file) : null;
    if (preview) urls.push(preview);
    return { key: newClientId(), name: file.name, file, preview };
  });
  e.target.value = '';
  error.value = '';
  files.value = [...files.value, ...list];
  await Promise.all(list.map(async (f) => {
    try { const { id } = await props.upload(f.file); files.value = files.value.map(x => (x.key === f.key ? { ...x, id } : x)); } catch (err) { error.value = careErrorText(err); files.value = files.value.filter(x => x.key !== f.key); }
  }));
}
async function send() {
  saving.value = true;
  error.value = '';
  try { await props.submit({ title: caseTitle.value, type: type.value, text: text.value, assetIds: files.value.map(f => f.id), clientId }); emit('close'); } catch (e) { error.value = careErrorText(e); } finally { saving.value = false; }
}
onBeforeUnmount(() => urls.forEach(u => URL.revokeObjectURL(u)));
</script>

<style scoped>
.ms { display: flex; flex-direction: column; height: 100%; background: #f2f2f7; color: #1d1d1f; font-family: -apple-system, BlinkMacSystemFont, "PingFang TC", "Noto Sans TC", sans-serif; font-size: 17px; }
.ms button { font: inherit; }
.ms header { flex-shrink: 0; display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 8px; min-height: 58px; padding: 6px 8px; background: #fff; border-bottom: 1px solid #e2e2e7; text-align: center; }
.ms header button { min-width: 72px; min-height: 44px; padding: 0 10px; border: 0; background: transparent; color: #0066cc; }
.ms header .ms-send { font-weight: 700; } .ms header button:disabled { color: #aeaeb2; }
.ms-body { flex: 1 1 auto; display: flex; flex-direction: column; gap: 14px; width: 100%; max-width: 560px; margin: 0 auto; padding: 16px 14px 40px; overflow-y: auto; }
.ms-body input, .ms-body textarea { width: 100%; padding: 13px 15px; border: 1px solid #dcdce1; border-radius: 13px; background: #fff; color: inherit; font: inherit; line-height: 1.5; }
.ms-types { display: flex; flex-wrap: wrap; gap: 8px; }
.ms-types button { min-height: 44px; padding: 0 17px; border: 0; border-radius: 22px; background: #fff; color: #1d1d1f; }
.ms-types .is-active { background: #0071e3; color: #fff; font-weight: 600; }
.ms-file { display: flex; align-items: center; gap: 12px; padding: 10px; border-radius: 13px; background: #fff; }
.ms-file img { width: 72px; height: 72px; border-radius: 9px; object-fit: cover; }
.ms-file span { flex: 1 1 auto; min-width: 0; overflow-wrap: anywhere; } .ms-file small { display: block; color: #6e6e73; }
.ms-file button { display: grid; place-items: center; width: 44px; height: 44px; border: 0; background: transparent; color: #6e6e73; }
.ms-add { display: flex; align-items: center; justify-content: center; gap: 9px; min-height: 64px; border: 1.5px dashed #b9b9c0; border-radius: 13px; background: transparent; color: #0066cc; font-weight: 600; }
.ms-error { margin: 0; color: #b3261b; font-weight: 600; }
</style>
