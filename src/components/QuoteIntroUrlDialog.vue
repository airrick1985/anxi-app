<template>
  <v-dialog v-model="show" max-width="500" persistent scrollable content-class="mac-dialog-fit">
    <v-card class="mac-sheet qiu">
      <div class="mac-sheet-head">
        <v-icon size="18">mdi-qrcode</v-icon>
        <span>建案簡介 QR Code</span>
        <button type="button" class="mac-sheet-close" title="關閉" aria-label="關閉" @click="close">
          <v-icon size="18">mdi-close</v-icon>
        </button>
      </div>

      <div class="mac-form qiu-body">
        <div class="mac-form-label qiu-first-label">網址</div>
        <div class="qiu-url" :class="{ 'is-error': !!urlError }">
          <input
            v-model="urlInput"
            class="qiu-url-input"
            type="url"
            inputmode="url"
            autocapitalize="off"
            autocorrect="off"
            spellcheck="false"
            placeholder="https://"
            aria-label="建案簡介網址"
            :disabled="loading"
          />
          <button v-if="urlInput" type="button" class="mac-icon-btn" title="清除" aria-label="清除" @click="urlInput = ''">
            <v-icon size="16">mdi-close-circle</v-icon>
          </button>
          <a v-if="validUrl" class="mac-icon-btn" :href="validUrl" target="_blank" rel="noopener" title="開啟網址" aria-label="開啟網址">
            <v-icon size="16">mdi-open-in-new</v-icon>
          </a>
        </div>
        <div v-if="urlError" class="qiu-error">{{ urlError }}</div>

        <div class="mac-form-label">
          預覽
          <span class="mac-spacer"></span>
          <template v-if="validUrl && !loading">
            <span v-if="qr.limited && label.fontRatio" class="mac-tag mac-tag--orange">已達可掃描上限</span>
            <span v-if="qr.verified" class="mac-tag mac-tag--green"><v-icon size="13">mdi-check</v-icon>可掃描</span>
            <span v-else-if="qr.settled" class="mac-tag mac-tag--red"><v-icon size="13">mdi-alert</v-icon>可能掃不到</span>
          </template>
        </div>
        <div class="mac-form-group">
          <QrLabelEditor
            ref="editorRef"
            v-model:label="label"
            :url="validUrl"
            :name="projectName"
            :loading="loading"
            :print-mm="PRINT_MM"
            @state="qr = $event"
            @error="urlError = $event"
          >
            <div v-if="validUrl && qr.image" class="qiu-print">
              <img :src="qr.image" class="qiu-print-qr" alt="列印大小" draggable="false" />
              <span>列印大小</span>
            </div>
          </QrLabelEditor>
        </div>
      </div>

      <div class="mac-sheet-foot">
        <span v-if="updatedInfo" class="mac-sheet-note qiu-updated">{{ updatedInfo }}</span>
        <span class="mac-spacer"></span>
        <button type="button" class="mac-btn" :disabled="saving" @click="close">取消</button>
        <button v-if="isRemoving" type="button" class="mac-btn mac-btn--danger-fill" :disabled="saving" @click="save">
          <v-progress-circular v-if="saving" indeterminate size="14" width="2" />移除
        </button>
        <button v-else type="button" class="mac-btn mac-btn--primary" :disabled="!canSave" @click="save">
          <v-progress-circular v-if="saving" indeterminate size="14" width="2" />儲存
        </button>
      </div>
    </v-card>
  </v-dialog>
</template>

<script setup>
/**
 * 報價單「建案簡介 QR Code」設定：網址＋中央文字（內容、大小）
 * 文字直接在預覽上改（QrLabelEditor）；預覽與列印用同一支程式繪製
 */
import { ref, computed, watch, onBeforeUnmount } from 'vue';
import { useToast } from 'vue-toastification';
import { useUserStore } from '@/store/user';
import { useProjectStore } from '@/store/projectStore';
import {
  normalizeIntroUrl,
  isValidIntroUrl,
  resolveQrLabel,
} from '@/utils/quoteQrCode';
import QrLabelEditor from '@/components/QrLabelEditor.vue';

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  projectId: { type: String, default: '' },
  projectName: { type: String, default: '' },
});
const emit = defineEmits(['update:modelValue', 'saved']);

const toast = useToast();
const userStore = useUserStore();
const projectStore = useProjectStore();

const PRINT_MM = 20; // 報價單上的 QR Code 邊長

const show = computed({
  get: () => props.modelValue,
  set: (v) => emit('update:modelValue', v),
});

const loading = ref(false);
const saving = ref(false);
const updatedInfo = ref('');
const urlInput = ref('');
const urlError = ref('');
const initial = ref({ url: '', label: '' });

// text 只在自訂時使用；fontRatio 為 null 表示自動大小
const label = ref({ custom: false, text: '', fontRatio: null });
const editorRef = ref(null);
const qr = ref({ image: '', limited: false, verified: false, settled: false });
const savedLabel = computed(() => ({
  text: label.value.custom ? label.value.text.trim() : null,
  fontRatio: label.value.fontRatio ? Math.round(label.value.fontRatio * 10000) / 10000 : null,
}));

const validUrl = computed(() => {
  const raw = urlInput.value.trim();
  return isValidIntroUrl(raw) ? normalizeIntroUrl(raw) : '';
});
const isDirty = computed(() =>
  (validUrl.value || urlInput.value.trim()) !== initial.value.url
  || JSON.stringify(savedLabel.value) !== initial.value.label
);
const isRemoving = computed(() => !loading.value && !urlInput.value.trim() && !!initial.value.url);
const canSave = computed(() => !loading.value && !saving.value && !!validUrl.value && isDirty.value);

// ---------- 載入 ----------
// 同步本地專案物件，讓列印對話框不必重新讀取即可反映最新設定
function syncLocalProject(url, labelData) {
  const project = projectStore.getProjectById(props.projectId);
  if (!project) return;
  project.quoteIntroUrl = url;
  if (labelData) project.quoteIntroQrLabel = labelData;
}

function formatUpdated(meta) {
  if (!meta?.updatedBy && !meta?.updatedAt) return '';
  const when = meta.updatedAt
    ? new Intl.DateTimeFormat('zh-TW', {
        timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
      }).format(new Date(meta.updatedAt))
    : '';
  return [meta.updatedBy, when].filter(Boolean).join('　');
}

// 開啟時直接讀 Firestore，避免本地快取過期
watch(show, async (visible) => {
  if (!visible) return;
  urlError.value = '';
  updatedInfo.value = '';
  loading.value = true;
  try {
    const data = await projectStore.fetchProjectSettings(props.projectId);
    const url = String(data?.quoteIntroUrl || '').trim();
    const saved = resolveQrLabel(data?.quoteIntroQrLabel, props.projectName);
    urlInput.value = url;
    label.value = { custom: saved.custom, text: saved.custom ? saved.text : '', fontRatio: saved.fontRatio };
    initial.value = { url: url ? normalizeIntroUrl(url) : '', label: JSON.stringify(savedLabel.value) };
    updatedInfo.value = formatUpdated(data?.quoteIntroUrlMeta);
    syncLocalProject(url, data?.quoteIntroQrLabel);
  } catch (e) {
    toast.error(`載入設定失敗：${e.message}`);
  } finally {
    loading.value = false;
  }
}, { immediate: true });

let urlTimer = null;
watch(urlInput, () => {
  if (loading.value) return;
  clearTimeout(urlTimer);
  urlError.value = '';
  urlTimer = setTimeout(() => {
    if (urlInput.value.trim() && !validUrl.value) urlError.value = '網址格式不正確';
  }, 500);
});

// ---------- 儲存 ----------
async function save() {
  if (saving.value) return;
  const raw = urlInput.value.trim();
  if (raw && !validUrl.value) {
    urlError.value = '網址格式不正確';
    return;
  }
  saving.value = true;
  try {
    if (validUrl.value) await editorRef.value?.settle(); // 確保存的是驗證後的大小
    const url = validUrl.value;
    const payload = {
      quoteIntroUrl: url,
      quoteIntroQrLabel: savedLabel.value,
      quoteIntroUrlMeta: { updatedBy: userStore.user?.name || '', updatedAt: new Date().toISOString() },
    };
    await projectStore.updateProjectSettings(props.projectId, payload);
    syncLocalProject(url, payload.quoteIntroQrLabel);
    toast.success(url ? '已儲存' : '已移除', { timeout: 1500 });
    emit('saved', url);
    show.value = false;
  } catch (e) {
    toast.error(`儲存失敗：${e.message}`);
  } finally {
    saving.value = false;
  }
}

function close() {
  show.value = false;
}

onBeforeUnmount(() => clearTimeout(urlTimer));
</script>

<style scoped>
.qiu { display: flex; flex-direction: column; }
.qiu-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 4px 16px 18px; }
.qiu-first-label { margin-top: 10px; }

.qiu-url {
  display: flex;
  align-items: center;
  gap: 2px;
  height: 36px;
  padding: 0 5px 0 10px;
  border: 1px solid rgba(0, 0, 0, 0.14);
  border-radius: 8px;
  background: #fff;
  transition: border-color 0.12s, box-shadow 0.12s;
}
.qiu-url:focus-within { border-color: #0071e3; box-shadow: 0 0 0 3px rgba(0, 113, 227, 0.22); }
.qiu-url.is-error { border-color: #d62d20; }
.qiu-url.is-error:focus-within { box-shadow: 0 0 0 3px rgba(214, 45, 32, 0.16); }
.qiu-url-input {
  flex: 1;
  min-width: 0;
  height: 100%;
  border: 0;
  outline: none;
  background: transparent;
  color: #1d1d1f;
  font: inherit;
  font-size: 14px;
}
.qiu-error { margin: 5px 4px 0; color: #d62d20; font-size: 12.5px; }
a.mac-icon-btn { text-decoration: none; }

.qiu-print { flex-shrink: 0; display: flex; flex-direction: column; align-items: center; gap: 5px; font-size: 11.5px; color: #6e6e73; }
.qiu-print-qr { width: 20mm; height: 20mm; display: block; box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.16); }
.qiu-updated { overflow-wrap: anywhere; }

@media (max-width: 600px) {
  .qiu-body { padding: 4px 12px 14px; }
  .qiu-url { height: 42px; }
  .qiu-url-input { font-size: 16px; }
}
</style>
