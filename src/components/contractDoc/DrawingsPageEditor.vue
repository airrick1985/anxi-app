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

    <div v-file-drop="dropConfig" class="dw-zone" :class="{ 'dw-zone--empty': !images.length }">
      <div v-if="!images.length" class="dw-empty">
        <v-icon size="32" color="grey">mdi-image-plus-outline</v-icon>
        <div class="mt-1">{{ canEdit ? '拖曳圖檔或 PDF 到這裡' : '尚未上傳圖面' }}</div>
      </div>
      <draggable v-else v-model="images" item-key="id" handle=".dw-thumb" class="dw-grid" :disabled="!canEdit">
        <template #item="{ element: img, index }">
          <div class="dw-card">
            <div class="dw-thumb" :class="{ 'dw-thumb--drag': canEdit }">
              <img :src="img.previewUrl" :style="rotateStyle(img)" :alt="img.name" draggable="false" />
              <span v-if="img.kind === 'pdf'" class="dw-badge">PDF {{ img.pageCount || '' }} 頁</span>
            </div>
            <v-text-field v-model="img.name" density="compact" variant="outlined" hide-details
              class="mt-2" :disabled="!canEdit" />
            <v-text-field v-if="img.kind === 'pdf'" :model-value="img.pageRange || ''" placeholder="頁碼 如 1-3"
              density="compact" variant="outlined" hide-details class="mt-1" :disabled="!canEdit"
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
                <v-btn icon size="x-small" variant="text" color="error" title="移除" @click="images.splice(index, 1)">
                  <v-icon>mdi-delete-outline</v-icon>
                </v-btn>
              </template>
            </div>
          </div>
        </template>
      </draggable>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, reactive } from 'vue';
import { useToast } from 'vue-toastification';
import draggable from 'vuedraggable';
import { uploadContractDrawingFile } from '@/api';
import {
  DRAWING_ACCEPT, prepareDrawingFile, buildDrawingImage, newDrawingImageId,
} from '@/utils/contractDrawings';

const props = defineProps({
  page: { type: Object, required: true },      // 範本的圖面頁（就地編輯 page.options.images）
  projectId: { type: String, required: true },
  canEdit: Boolean,
});

const emit = defineEmits(['uploaded']);   // (paths[])：本次上傳到 Storage 的檔案路徑，供儲存時清掉沒用到的

const toast = useToast();
const inputRef = ref(null);
const busy = ref(false);
const progress = reactive({ done: 0, total: 0 });

const images = computed({
  get: () => (Array.isArray(props.page.options?.images) ? props.page.options.images : []),
  set: (list) => {
    if (!props.page.options) props.page.options = {};
    props.page.options.images = list;
  },
});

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
  if (!list.length || busy.value || !props.canEdit) return;
  busy.value = true;
  progress.done = 0;
  progress.total = list.length;
  const failed = [];
  const added = [];
  for (const file of list) {
    try {
      const prepared = await prepareDrawingFile(file);
      for (const item of prepared) {
        const id = newDrawingImageId();
        const [main, preview] = await Promise.all([
          uploadContractDrawingFile(props.projectId, `${id}.${item.ext}`, item.blob),
          uploadContractDrawingFile(props.projectId, `${id}_preview.jpg`, item.previewBlob),
        ]);
        emit('uploaded', [main.path, preview.path]);
        added.push(buildDrawingImage(item, {
          id, path: main.path, url: main.url, previewPath: preview.path, previewUrl: preview.url,
        }));
      }
    } catch (e) {
      console.error('圖面上傳失敗:', file.name, e);
      failed.push(`${file.name}（${e?.message || '上傳失敗'}）`);
    }
    progress.done += 1;
  }
  if (added.length) images.value = [...images.value, ...added];
  busy.value = false;
  if (failed.length) toast.warning(`未加入：${failed.join('、')}`, { timeout: 8000 });
  else if (added.length) toast.success(`已加入 ${added.length} 張，記得按「儲存設定」`);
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
