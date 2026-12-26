<template>
  <div>
    <div class="d-flex align-center flex-wrap ga-2 mb-2">
      <v-btn v-if="canEdit" size="small" color="primary" variant="tonal" prepend-icon="mdi-upload"
        :loading="busy" @click="inputRef?.click()">上傳圖檔</v-btn>
      <span v-if="busy" class="text-caption text-grey-darken-1">{{ progress.done }} / {{ progress.total }}</span>
      <v-spacer />
      <template v-if="images.length">
        <v-chip size="small" variant="tonal">預設勾選 {{ defaultCount }} / {{ images.length }}</v-chip>
        <template v-if="canEdit">
          <v-btn size="small" variant="text" @click="setAllDefault(true)">全選</v-btn>
          <v-btn size="small" variant="text" @click="setAllDefault(false)">全不選</v-btn>
        </template>
      </template>
    </div>
    <input ref="inputRef" type="file" multiple hidden :accept="DRAWING_ACCEPT" @change="onPick" />
    <input ref="replaceInputRef" type="file" hidden :accept="DRAWING_ACCEPT" @change="onPickReplace" />

    <div v-file-drop="dropConfig" class="dw-zone" :class="{ 'dw-zone--empty': !images.length }">
      <div v-if="!images.length" class="dw-empty">
        <v-icon size="32" color="grey">mdi-image-plus-outline</v-icon>
        <div class="mt-1">{{ canEdit ? '拖曳圖檔或 PDF 到這裡' : '尚未上傳圖面' }}</div>
      </div>
      <draggable v-else v-model="images" item-key="id" handle=".dw-thumb" class="dw-grid" :disabled="!canEdit">
        <template #item="{ element: img, index }">
          <div class="dw-card">
            <div class="dw-thumb" :class="{ 'dw-thumb--drag': canEdit }">
              <img :src="img.previewUrl" :style="rotateStyle(img)" :alt="img.name" draggable="false"
                @click="openViewer(index)" />
              <span v-if="img.kind === 'pdf'" class="dw-badge">PDF {{ img.pageCount || '' }} 頁</span>
              <v-btn class="dw-view" icon size="x-small" color="white" variant="elevated" title="檢視"
                @pointerdown.stop @mousedown.stop @touchstart.stop @click="openViewer(index)">
                <v-icon size="18">mdi-magnify-plus-outline</v-icon>
              </v-btn>
              <v-btn v-if="canEdit" class="dw-replace" size="small" color="white" variant="elevated"
                prepend-icon="mdi-file-replace-outline" :loading="replacingId === img.id" :disabled="busy"
                @pointerdown.stop @mousedown.stop @touchstart.stop @click="pickReplace(img)">更換</v-btn>
            </div>
            <v-text-field v-model="img.name" density="compact" variant="outlined" hide-details
              class="mt-2" :disabled="!canEdit" />
            <v-text-field v-if="img.kind === 'pdf'" :model-value="img.pageRange || ''" placeholder="頁碼 如 1-3"
              density="compact" variant="outlined" hide-details class="mt-1" :disabled="!canEdit"
              :error="!pageRangeHasPages(img.pageRange, img.pageCount)"
              @update:model-value="img.pageRange = ($event || '').trim() || null" />
            <div class="d-flex align-center mt-1">
              <v-checkbox :model-value="img.defaultSelected !== false" label="預設勾選" color="primary"
                density="compact" hide-details :disabled="!canEdit"
                @update:model-value="img.defaultSelected = $event === true" />
              <v-spacer />
              <template v-if="canEdit">
                <v-btn icon size="x-small" variant="text" title="旋轉 90°" @click="rotate(img)">
                  <v-icon>mdi-rotate-right</v-icon>
                </v-btn>
                <v-btn icon size="x-small" variant="text" color="error" title="移除"
                  :disabled="replacingId === img.id" @click="images.splice(index, 1)">
                  <v-icon>mdi-delete-outline</v-icon>
                </v-btn>
              </template>
            </div>
          </div>
        </template>
      </draggable>
    </div>

    <AttachmentViewer v-model="viewer.show" :items="viewerItems" :start-index="viewer.index" />

    <v-dialog :model-value="!!sameName" max-width="420" @update:model-value="!$event && answerSameName(null)">
      <v-card v-if="sameName">
        <v-card-title class="text-subtitle-1">{{ sameName.items.length }} 個圖面已存在</v-card-title>
        <v-card-text class="dw-same">
          <div v-for="s in sameName.items" :key="s.id" class="dw-same-row">
            <img :src="s.previewUrl" alt="" />
            <span>{{ s.fileName }}<template v-if="s.name !== s.fileName"> → {{ s.name }}</template></span>
          </div>
        </v-card-text>
        <v-card-actions>
          <v-btn variant="text" @click="answerSameName(null)">取消</v-btn>
          <v-spacer />
          <v-btn variant="text" @click="answerSameName('add')">另外新增</v-btn>
          <v-btn color="primary" variant="flat" @click="answerSameName('overwrite')">覆蓋</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>

<script setup>
import { ref, computed, reactive } from 'vue';
import { useToast } from 'vue-toastification';
import draggable from 'vuedraggable';
import { uploadContractDrawingFile } from '@/api';
import AttachmentViewer from '@/components/subscription/AttachmentViewer.vue';
import {
  DRAWING_ACCEPT, prepareDrawingFile, buildDrawingImage, newDrawingImageId,
  replaceDrawingFile, findSameNameDrawing, findDrawingForFile, pageRangeHasPages,
  toDrawingViewerItems,
} from '@/utils/contractDrawings';

const props = defineProps({
  page: { type: Object, required: true },      // 範本的圖面頁（就地編輯 page.options.images）
  projectId: { type: String, required: true },
  canEdit: Boolean,
});

const emit = defineEmits(['uploaded']);   // (paths[])：本次上傳到 Storage 的檔案路徑，供儲存時清掉沒用到的

const toast = useToast();
const inputRef = ref(null);
const replaceInputRef = ref(null);
const replacingId = ref(null);   // 正在更換圖檔的圖面 id
let pickingId = null;            // 選檔視窗是為哪一張開的
const sameName = ref(null);      // 同名確認視窗：{ items, resolve }
const busy = ref(false);
const progress = reactive({ done: 0, total: 0 });

const images = computed({
  get: () => (Array.isArray(props.page.options?.images) ? props.page.options.images : []),
  set: (list) => {
    if (!props.page.options) props.page.options = {};
    props.page.options.images = list;
  },
});

const viewer = reactive({ show: false, index: 0 });
const viewerItems = computed(() => toDrawingViewerItems(images.value));
function openViewer(index) {
  viewer.index = index;
  viewer.show = true;
}

const defaultCount = computed(() => images.value.filter(i => i.defaultSelected !== false).length);

const dropConfig = computed(() => ((props.canEdit && !busy.value) ? { onFiles: addFiles, multiple: true } : false));

function rotateStyle(img) {
  const r = ((Math.round(Number(img.rotation) || 0) % 360) + 360) % 360;
  return r ? { transform: `rotate(${r}deg)` } : null;
}

function rotate(img) {
  img.rotation = (((Number(img.rotation) || 0) + 90) % 360 + 360) % 360;
}

function setAllDefault(on) {
  images.value.forEach((img) => { img.defaultSelected = on; });
}

function onPick(e) {
  const files = Array.from(e.target.files || []);
  e.target.value = '';
  addFiles(files);
}

async function addFiles(files) {
  const list = Array.from(files || []);
  if (!list.length || busy.value || sameName.value || !props.canEdit) return;
  const matched = new Set();
  const items = [];
  list.forEach((file) => {
    const img = findDrawingForFile(images.value, file, matched);
    if (!img) return;
    matched.add(img.id);
    items.push({ id: img.id, name: img.name, fileName: file.name.replace(/\.[a-z0-9]+$/i, ''), previewUrl: img.previewUrl });
  });
  const mode = items.length ? await new Promise((resolve) => { sameName.value = { items, resolve }; }) : 'add';
  if (mode) await uploadFiles(list, { overwrite: mode === 'overwrite' });
}

function answerSameName(mode) {
  const pending = sameName.value;
  sameName.value = null;
  pending?.resolve(mode);
}

function pickReplace(img) {
  pickingId = img.id;
  replaceInputRef.value?.click();
}

function onPickReplace(e) {
  const files = Array.from(e.target.files || []);
  e.target.value = '';
  if (files.length && !busy.value && props.canEdit) uploadFiles(files.slice(0, 1), { targetId: pickingId });
}

/**
 * 逐檔轉檔、上傳並寫進範本。
 * targetId：指定更換哪一張；overwrite：同名的就地更換，其餘新增。
 */
async function uploadFiles(files, { overwrite = false, targetId = null } = {}) {
  busy.value = true;
  replacingId.value = targetId;
  progress.done = 0;
  progress.total = files.length;
  const failed = [];
  const replaced = new Set();
  let added = 0;
  for (const file of files) {
    try {
      const prepared = await prepareDrawingFile(file);
      for (const item of prepared) {
        // 檔案一律存成新路徑：還沒按「儲存設定」前，已存的範本仍用舊檔
        const id = newDrawingImageId();
        const [main, preview] = await Promise.all([
          uploadContractDrawingFile(props.projectId, `${id}.${item.ext}`, item.blob),
          uploadContractDrawingFile(props.projectId, `${id}_preview.jpg`, item.previewBlob),
        ]);
        const uploaded = {
          id, path: main.path, url: main.url, previewPath: preview.path, previewUrl: preview.url,
        };
        // 上傳期間順序可能變動，寫入前才找對象
        let target = null;
        if (targetId) target = images.value.find(i => i.id === targetId && !replaced.has(i.id));
        else if (overwrite) target = findSameNameDrawing(images.value, item.name, replaced);
        if (target) {
          replaceDrawingFile(target, item, uploaded);
          replaced.add(target.id);
        } else {
          images.value = [...images.value, buildDrawingImage(item, uploaded)];
          replaced.add(id);   // 同批新增的不互相覆蓋
          added += 1;
        }
        emit('uploaded', [main.path, preview.path]);
      }
    } catch (e) {
      console.error('圖面上傳失敗:', file.name, e);
      failed.push(`${file.name}（${e?.message || '上傳失敗'}）`);
    }
    progress.done += 1;
  }
  busy.value = false;
  replacingId.value = null;
  if (failed.length) toast.warning(`未上傳：${failed.join('、')}`, { timeout: 8000 });
  const swapped = replaced.size - added;
  const done = [swapped && `更換 ${swapped} 張`, added && `加入 ${added} 張`].filter(Boolean).join('、');
  if (done) toast.success(`已${done}，記得按「儲存設定」`);
}
</script>

<style scoped>
.dw-zone {
  border: 1px dashed #c9c9cf;
  border-radius: 10px;
  padding: 10px;
}
.dw-zone--empty { padding: 28px 10px; }
.dw-empty {
  text-align: center;
  color: #888;
  font-size: 13px;
}
.dw-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));
  gap: 10px;
}
.dw-card {
  border: 1px solid #e3e3e8;
  border-radius: 10px;
  padding: 8px;
  background: #fff;
}
.dw-thumb {
  position: relative;
  aspect-ratio: 1 / 1;
  display: flex;
  align-items: center;
  justify-content: center;
  background: #f4f4f6;
  border-radius: 8px;
  overflow: hidden;
}
.dw-thumb--drag { cursor: grab; }
.dw-thumb img {
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
  user-select: none;
}
.dw-thumb img { cursor: zoom-in; }
.dw-view {
  position: absolute;
  left: 6px;
  bottom: 6px;
}
.dw-replace {
  position: absolute;
  right: 6px;
  bottom: 6px;
}
.dw-same {
  max-height: 50vh;
  overflow-y: auto;
}
.dw-same-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 4px 0;
  font-size: 14px;
  overflow-wrap: anywhere;
}
.dw-same-row img {
  flex: none;
  width: 44px;
  height: 44px;
  object-fit: contain;
  background: #f4f4f6;
  border-radius: 6px;
}
.dw-badge {
  position: absolute;
  left: 6px;
  top: 6px;
  padding: 1px 6px;
  border-radius: 6px;
  background: rgba(198, 40, 40, 0.92);
  color: #fff;
  font-size: 11px;
  line-height: 1.5;
}
</style>
