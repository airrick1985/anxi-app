<!-- 附件：選擇後立即上傳 -->
<template>
  <div class="ar" @dragover.prevent @drop.prevent="add([...$event.dataTransfer.files])">
    <div v-for="f in modelValue" :key="f.key" class="ar-file"><v-progress-circular v-if="!f.id" indeterminate size="16" width="2" /><img v-else-if="f.kind === 'image'" :src="f.previewUrl || f.url" :alt="f.name" /><v-icon v-else size="18">mdi-file-document-outline</v-icon><span>{{ f.name }}</span><button type="button" aria-label="移除" @click="$emit('update:modelValue', modelValue.filter(x => x.key !== f.key))"><v-icon size="16">mdi-close</v-icon></button></div>
    <button v-if="modelValue.length < max" type="button" class="mac-btn ar-add" @click="input.click()"><v-icon size="17">mdi-paperclip</v-icon>附件</button>
    <input ref="input" type="file" :accept="accept" multiple hidden @change="add([...$event.target.files]); $event.target.value = ''" />
  </div>
</template>
<script setup>
import { ref } from 'vue';
import { useToast } from './careToast';
import { careErrorText, newClientId, uploadCareFile } from './careApi';
import { useCare } from './useCare';

const props = defineProps({ modelValue: { type: Array, default: () => [] }, max: { type: Number, default: 5 }, accept: { type: String, default: '' }, upload: { type: Function, default: null } });
const emit = defineEmits(['update:modelValue']);
const care = useCare();
const toast = useToast();
const input = ref(null);
let current = props.modelValue;
const set = (list) => { current = list; emit('update:modelValue', list); };
async function add(list) {
  current = props.modelValue;
  const picked = list.slice(0, props.max - current.length).map(file => ({ key: newClientId(), name: file.name, file }));
  set([...current, ...picked]);
  await Promise.all(picked.map(async (p) => {
    try {
      const asset = await (props.upload ? props.upload(p.file) : uploadCareFile(care.projectId, p.file));
      set(current.map(x => (x.key === p.key ? { ...asset, key: p.key } : x)));
    } catch (e) { toast.error(careErrorText(e)); set(current.filter(x => x.key !== p.key)); }
  }));
}
defineExpose({ add });
</script>
<style scoped>
.ar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.ar-file { display: inline-flex; align-items: center; gap: 7px; max-width: 100%; min-height: 38px; padding: 4px 5px 4px 9px; border-radius: 9px; background: #f1f1f4; font-size: 13.5px; }
.ar-file img { width: 30px; height: 30px; margin-left: -4px; border-radius: 6px; object-fit: cover; }
.ar-file span { overflow-wrap: anywhere; }
.ar-file button { display: grid; place-items: center; width: 28px; height: 28px; flex-shrink: 0; border: 0; border-radius: 50%; background: transparent; color: #6e6e73; cursor: pointer; }
.ar-add { height: 36px; }
</style>
