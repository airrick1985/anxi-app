<!-- 預約頁附件對照表：每列一個檔案、每欄一個預約項目，勾選＝客戶看得到；所有操作立即生效 -->
<template>
  <div ref="rootEl" class="bat" :class="{ 'is-dragging': dragging }" @dragenter.prevent="dragging = true" @dragover.prevent="dragging = true"
    @dragleave="leaveDrag" @drop.prevent="dropFiles">
    <div class="bat-head">
      <span class="bat-title">附件</span>
      <span class="mac-page-count">{{ library.length }} 個檔案</span>
      <span class="bat-grow" />
      <span class="bat-note">變更立即生效</span>
      <button type="button" class="mac-btn mac-btn--primary" :disabled="uploading" @click="fileInput.click()">
        <v-progress-circular v-if="uploading" indeterminate size="14" width="2" /><v-icon v-else size="16">mdi-upload</v-icon>{{ uploading ? '上傳中' : '上傳檔案' }}
      </button>
      <input ref="fileInput" type="file" multiple hidden :accept="ATTACHMENT_ACCEPT" @change="pickFiles">
    </div>

    <div v-if="!library.length" class="mac-form-group bat-empty mac-form-empty">尚無附件，可將圖片或 PDF 拖到這裡</div>

    <!-- 手機：每個檔案一張卡，點項目名稱切換 -->
    <div v-else-if="narrow" class="bat-cards">
      <section v-for="file in library" :key="file.path" class="mac-form-group bat-card" :data-file="file.name">
        <div class="bat-card-head">
          <a :href="file.url" target="_blank" rel="noopener noreferrer" class="bat-file"><v-icon size="20" :color="fileTypeStyle(file).color">{{ iconOf(file) }}</v-icon><span>{{ file.name }}</span></a>
          <button type="button" class="mac-icon-btn" :aria-label="`編輯 ${file.name}`" @click="openEditor(file)"><v-icon size="18">mdi-pencil-outline</v-icon></button>
          <button type="button" class="mac-icon-btn mac-icon-btn--danger" :aria-label="`刪除 ${file.name}`" @click="removing = file"><v-icon size="18">mdi-trash-can-outline</v-icon></button>
        </div>
        <div class="bat-pills">
          <button v-for="item in items" :key="item.title" type="button" class="bat-pill" :class="{ 'is-on': isShown(item.title, file.path) }"
            :aria-pressed="isShown(item.title, file.path)" @click="toggle(item.title, file.path, !isShown(item.title, file.path))">
            <v-icon size="15">{{ isShown(item.title, file.path) ? 'mdi-check' : 'mdi-plus' }}</v-icon>{{ item.title }}
          </button>
        </div>
      </section>
    </div>

    <div v-else class="mac-form-group bat-scroll">
      <table class="bat-table">
        <thead>
          <tr>
            <th scope="col" class="bat-col-file">檔案</th>
            <th v-for="item in items" :key="item.title" scope="col" class="bat-col-item">
              <span class="bat-item-name">{{ item.title }}</span>
              <span class="bat-item-count" :class="{ 'is-zero': !countOf(item.title) }">{{ countOf(item.title) }} 個<v-icon v-if="item.hidden" size="13" title="此項目目前對客戶隱藏">mdi-eye-off-outline</v-icon></span>
            </th>
            <th scope="col" class="bat-col-actions"><span class="bat-sr">操作</span></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="file in library" :key="file.path" :data-file="file.name">
            <th scope="row" class="bat-col-file">
              <span class="bat-file-cell">
                <a :href="file.url" target="_blank" rel="noopener noreferrer" class="bat-file"><v-icon size="20" :color="fileTypeStyle(file).color">{{ iconOf(file) }}</v-icon><span>{{ file.name }}</span></a>
                <span v-if="!usedBy(file.path).length" class="mac-tag">未使用</span>
              </span>
            </th>
            <td v-for="item in items" :key="item.title" class="bat-col-item">
              <label class="bat-check" :title="`${item.title}：${file.name}`">
                <input type="checkbox" class="mac-check" :checked="isShown(item.title, file.path)" :aria-label="`${item.title} 顯示 ${file.name}`"
                  @change="toggle(item.title, file.path, $event.target.checked)">
              </label>
            </td>
            <td class="bat-col-actions">
              <button type="button" class="mac-icon-btn" title="改名或更換檔案" :aria-label="`編輯 ${file.name}`" @click="openEditor(file)"><v-icon size="18">mdi-pencil-outline</v-icon></button>
              <button type="button" class="mac-icon-btn mac-icon-btn--danger" title="刪除" :aria-label="`刪除 ${file.name}`" @click="removing = file"><v-icon size="18">mdi-trash-can-outline</v-icon></button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- 編輯：改名、上傳新檔覆蓋 -->
    <v-dialog v-model="editor.show" max-width="460" :persistent="editor.saving" content-class="mac-dialog-fit">
      <v-card class="mac-sheet">
        <div class="mac-sheet-head">
          <span>編輯附件</span>
          <button type="button" class="mac-sheet-close" title="關閉" :disabled="editor.saving" @click="editor.show = false"><v-icon size="18">mdi-close</v-icon></button>
        </div>
        <div class="mac-sheet-section">
          <div class="mac-sheet-label">檔名</div>
          <div class="bat-name-row">
            <input v-model="editor.base" type="text" class="mac-form-input" aria-label="檔名" :disabled="editor.saving" @keydown.enter="submitOnEnter">
            <span v-if="editorExt" class="bat-ext">{{ editorExt }}</span>
          </div>
          <div v-if="editorError" class="bat-error">{{ editorError }}</div>
        </div>
        <div class="mac-sheet-section">
          <div class="mac-sheet-label">檔案</div>
          <div class="bat-replace">
            <div class="bat-replace-name" :class="{ 'is-old': editor.file }">{{ editor.item?.name }}</div>
            <div v-if="editor.file" class="bat-replace-name"><v-icon size="16">mdi-arrow-right</v-icon>{{ editor.file.name }}<span class="bat-size">{{ formatFileSize(editor.file.size) }}</span></div>
            <div class="bat-replace-actions">
              <button type="button" class="mac-btn mac-btn--sm" :disabled="editor.saving" @click="replaceInput.click()"><v-icon size="15">mdi-swap-horizontal</v-icon>{{ editor.file ? '重選' : '上傳新檔覆蓋' }}</button>
              <button v-if="editor.file" type="button" class="mac-btn mac-btn--sm" :disabled="editor.saving" @click="editor.file = null">不更換</button>
              <button v-if="editor.file && splitName(editor.file.name).base !== editor.base" type="button" class="mac-link-btn" :disabled="editor.saving" @click="editor.base = splitName(editor.file.name).base">使用新檔名</button>
            </div>
            <input ref="replaceInput" type="file" hidden :accept="ATTACHMENT_ACCEPT" @change="pickReplacement">
          </div>
        </div>
        <div class="mac-sheet-foot">
          <span class="mac-spacer" />
          <button type="button" class="mac-btn" :disabled="editor.saving" @click="editor.show = false">取消</button>
          <button type="button" class="mac-btn mac-btn--primary" :disabled="editor.saving || !!editorError || !editorChanged" @click="saveEditor">
            <v-progress-circular v-if="editor.saving" indeterminate size="14" width="2" />{{ editor.saving ? '儲存中' : '儲存' }}
          </button>
        </div>
      </v-card>
    </v-dialog>

    <!-- 上傳時同名 -->
    <v-dialog :model-value="!!conflict" max-width="420" persistent content-class="mac-dialog-fit">
      <v-card v-if="conflict" class="mac-sheet">
        <div class="mac-sheet-head"><span>已有同名附件</span></div>
        <div class="mac-sheet-section"><div v-for="name in conflict.names" :key="name" class="bat-conflict">{{ name }}</div></div>
        <div class="mac-sheet-foot">
          <button type="button" class="mac-btn" @click="conflict.resolve('cancel')">取消</button><span class="mac-spacer" />
          <button type="button" class="mac-btn" @click="conflict.resolve('keep')">保留兩份</button>
          <button type="button" class="mac-btn mac-btn--primary" @click="conflict.resolve('replace')">覆蓋</button>
        </div>
      </v-card>
    </v-dialog>

    <v-dialog :model-value="!!removing" max-width="400" :persistent="deleting" content-class="mac-dialog-fit" @update:model-value="removing = null">
      <v-card v-if="removing" class="mac-sheet">
        <div class="mac-sheet-head"><span>刪除附件</span></div>
        <div class="mac-sheet-section">
          <div class="bat-conflict">{{ removing.name }}</div>
          <div class="mac-sheet-note">{{ usedBy(removing.path).length ? `「${usedBy(removing.path).join('」「')}」將不再顯示，且無法復原` : '刪除後無法復原' }}</div>
        </div>
        <div class="mac-sheet-foot">
          <span class="mac-spacer" />
          <button type="button" class="mac-btn" :disabled="deleting" @click="removing = null">取消</button>
          <button type="button" class="mac-btn mac-btn--danger-fill" :disabled="deleting" @click="confirmRemove">{{ deleting ? '刪除中' : '刪除' }}</button>
        </div>
      </v-card>
    </v-dialog>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, shallowRef } from 'vue';
import { fileTypeStyle, formatFileSize, isImageAttachment } from '@/utils/attachmentFile';
import { ATTACHMENT_ACCEPT, attachmentState, nameError, splitName, uniqueName } from '@/utils/bookingAttachments';
import { deleteBookingAttachment, editBookingAttachment, showBookingAttachment, uploadBookingAttachments } from '@/services/bookingAttachmentService';

const props = defineProps({
  projectId: { type: String, required: true },
  settings: { type: Object, required: true }, // attachmentLibrary、pageSettingsByItem
  items: { type: Array, default: () => [] }, // 使用中的預約項目 [{ title, hidden }]
});
const emit = defineEmits(['change', 'message']); // change：最新的附件狀態；message：(文字, 顏色)

// 可用寬度放不下整張表時改用卡片（左側選單會佔掉寬度，不能只看螢幕）；桌機項目太多時表格可橫向捲動
const rootEl = ref(null);
const width = ref(1000);
const narrow = computed(() => width.value < Math.min(860, 300 + 84 * props.items.length));
const observer = new ResizeObserver(([entry]) => { width.value = entry.contentRect.width; });
onMounted(() => observer.observe(rootEl.value));
onBeforeUnmount(() => observer.disconnect());

const state = computed(() => attachmentState(props.settings));
const library = computed(() => state.value.library);
const iconOf = file => (isImageAttachment(file) || /\.tiff?$/i.test(file.name) ? 'mdi-file-image-outline' : fileTypeStyle(file).icon);

// 勾選先顯示在畫面上，依序寫入；寫完或失敗就回到資料庫的內容
const pending = reactive(new Map());
let queue = Promise.resolve();
let toggles = 0;
const isShown = (title, path) => pending.get(`${title}\n${path}`)?.on ?? !!state.value.shown[title]?.includes(path);
const usedBy = path => props.items.filter(item => isShown(item.title, path)).map(item => item.title);
const countOf = title => library.value.filter(file => isShown(title, file.path)).length;

function toggle(title, path, on) {
  const key = `${title}\n${path}`;
  const id = ++toggles;
  pending.set(key, { id, on });
  queue = queue.then(async () => {
    try {
      emit('change', await showBookingAttachment(props.projectId, { title, path, on, page: props.settings.pageSettingsByItem?.[title] }));
    } catch (error) {
      emit('message', `儲存失敗：${error.message}`, 'error');
    } finally {
      if (pending.get(key)?.id === id) pending.delete(key); // 同一格又被點過就等最後一次
    }
  });
}

// ---- 上傳 ----
const fileInput = ref(null);
const uploading = ref(false);
const dragging = ref(false);
const conflict = shallowRef(null);

const pickFiles = (event) => { upload([...event.target.files]); event.target.value = ''; };
const leaveDrag = (event) => { if (!event.currentTarget.contains(event.relatedTarget)) dragging.value = false; };
const dropFiles = (event) => { dragging.value = false; upload([...event.dataTransfer.files]); };
const isAccepted = file => file.type.startsWith('image/') || file.type === 'application/pdf' || /\.pdf$/i.test(file.name);

const askConflict = names => new Promise((resolve) => {
  conflict.value = { names, resolve: (choice) => { conflict.value = null; resolve(choice); } };
});

async function upload(picked) {
  if (uploading.value) return;
  const accepted = picked.filter(isAccepted);
  if (accepted.length < picked.length) emit('message', '只能上傳圖片或 PDF', 'warning');
  if (!accepted.length) return;

  const existing = name => library.value.find(file => file.name === name);
  const same = accepted.filter(file => existing(file.name));
  const choice = same.length ? await askConflict(same.map(file => file.name)) : 'keep';
  if (choice === 'cancel') return;

  uploading.value = true;
  const failed = [];
  let done = 0;
  try {
    const overwrite = choice === 'replace' ? same : [];
    for (const file of overwrite) {
      try {
        emit('change', await editBookingAttachment(props.projectId, existing(file.name), { file }));
        done += 1;
      } catch (error) {
        failed.push({ name: file.name, message: error.message });
      }
    }
    const names = library.value.map(file => file.name);
    const fresh = accepted.filter(file => !overwrite.includes(file)).map((file) => {
      const name = uniqueName(names, file.name);
      names.push(name);
      return { file, name };
    });
    if (fresh.length) {
      const result = await uploadBookingAttachments(props.projectId, fresh);
      if (result.state) emit('change', result.state);
      done += result.added.length;
      failed.push(...result.failed);
    }
    if (failed.length) emit('message', `上傳失敗：${failed.map(item => `${item.name}（${item.message}）`).join('、')}`, 'error');
    else emit('message', `已上傳 ${done} 個檔案`, 'success');
  } catch (error) {
    emit('message', `上傳失敗：${error.message}`, 'error');
  } finally {
    uploading.value = false;
  }
}

// ---- 編輯 ----
const replaceInput = ref(null);
const editor = reactive({ show: false, item: null, base: '', file: null, saving: false });
const editorExt = computed(() => splitName(editor.file ? editor.file.name : editor.item?.name).ext);
const editorName = computed(() => `${(editor.base || '').trim()}${editorExt.value}`);
const editorError = computed(() => (editor.item ? (editor.base || '').trim() ? nameError(library.value, editorName.value, editor.item.path) : '請輸入檔名' : ''));
const editorChanged = computed(() => !!editor.file || editorName.value !== editor.item?.name);

const openEditor = item => Object.assign(editor, { show: true, item, base: splitName(item.name).base, file: null, saving: false });
function pickReplacement(event) {
  const [file] = event.target.files;
  event.target.value = '';
  if (!file) return;
  if (isAccepted(file)) editor.file = file;
  else emit('message', '只能上傳圖片或 PDF', 'warning');
}
const submitOnEnter = (event) => { if (!event.isComposing && !editor.saving && !editorError.value && editorChanged.value) saveEditor(); };
async function saveEditor() {
  editor.saving = true;
  try {
    emit('change', await editBookingAttachment(props.projectId, editor.item, { name: editorName.value, file: editor.file }));
    emit('message', editor.file ? '已覆蓋檔案' : '已改名', 'success');
    editor.show = false;
  } catch (error) {
    emit('message', `儲存失敗：${error.message}`, 'error');
  } finally {
    editor.saving = false;
  }
}

// ---- 刪除 ----
const removing = shallowRef(null);
const deleting = ref(false);
async function confirmRemove() {
  deleting.value = true;
  try {
    emit('change', await deleteBookingAttachment(props.projectId, removing.value.path));
    emit('message', '已刪除', 'success');
    removing.value = null;
  } catch (error) {
    emit('message', `刪除失敗：${error.message}`, 'error');
  } finally {
    deleting.value = false;
  }
}
</script>

<style scoped>
.bat { border-radius: 10px; }
.bat.is-dragging { outline: 2px dashed #0071e3; outline-offset: 6px; }
.bat-head { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin-bottom: 10px; }
.bat-title { font-size: 15px; font-weight: 600; }
.bat-grow { flex: 1; }
.bat-note { color: #6e6e73; font-size: 12px; }
.bat-empty { padding: 40px 16px; text-align: center; }
.bat-scroll { overflow-x: auto; }
.bat-table { width: 100%; border-collapse: collapse; font-size: 13px; }
.bat-table th, .bat-table td { padding: 0 8px; text-align: center; font-weight: 400; }
.bat-table thead th { padding: 8px; background: #fafafb; color: #1d1d1f; vertical-align: bottom; }
.bat-table tbody tr { border-top: 1px solid #ececf0; }
.bat-table tbody tr:hover { background: rgba(0, 113, 227, 0.04); }
.bat-table .bat-col-file { min-width: 220px; padding-left: 14px; text-align: left; }
.bat-table thead .bat-col-file { font-size: 12px; font-weight: 600; color: #6e6e73; }
.bat-table .bat-col-item { width: 118px; min-width: 84px; border-left: 1px solid #f2f2f5; }
.bat-item-name { display: block; font-weight: 600; line-height: 1.35; overflow-wrap: anywhere; }
.bat-item-count { display: inline-flex; align-items: center; gap: 3px; margin-top: 2px; font-size: 11.5px; color: #0058b0; }
.bat-item-count.is-zero { color: #6e6e73; }
.bat-table .bat-col-actions { width: 76px; white-space: nowrap; }
.bat-file-cell { display: flex; align-items: center; gap: 8px; min-height: 42px; padding: 6px 0; }
.bat-file { display: inline-flex; align-items: center; gap: 8px; min-width: 0; color: #1d1d1f; font-weight: 500; line-height: 1.4; text-decoration: none; }
.bat-file > span { overflow-wrap: anywhere; }
.bat-file:hover > span { text-decoration: underline; }
.bat-check { display: grid; place-content: center; min-height: 42px; cursor: pointer; }
.bat-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }

.bat-cards { display: grid; gap: 10px; }
.bat-card { padding: 10px 12px 12px; }
.bat-card-head { display: flex; align-items: flex-start; gap: 4px; }
.bat-card-head .bat-file { flex: 1; min-height: 32px; font-size: 14px; }
.bat-card-head .mac-icon-btn { width: 34px; height: 34px; }
.bat-pills { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.bat-pill { display: inline-flex; align-items: center; gap: 4px; min-height: 34px; padding: 4px 12px 4px 8px; border: 1px solid rgba(0, 0, 0, 0.14); border-radius: 17px; background: #fff; color: #48484a; font-size: 13.5px; text-align: left; cursor: pointer; }
.bat-pill.is-on { border-color: #0071e3; background: #0071e3; color: #fff; font-weight: 600; }

.bat-name-row { display: flex; align-items: center; gap: 6px; }
.bat-name-row .mac-form-input { height: 32px; font-size: 14px; }
.bat-ext { color: #6e6e73; font-size: 14px; }
.bat-error { margin-top: 6px; color: #b3261b; font-size: 12.5px; }
.bat-replace { display: grid; gap: 6px; font-size: 13.5px; }
.bat-replace-name { display: flex; align-items: center; gap: 6px; overflow-wrap: anywhere; }
.bat-replace-name.is-old { color: #6e6e73; text-decoration: line-through; }
.bat-size { flex-shrink: 0; color: #6e6e73; font-size: 12px; }
.bat-replace-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin-top: 2px; }
.bat-conflict { font-size: 14px; font-weight: 500; line-height: 1.6; overflow-wrap: anywhere; }
@media (max-width: 600px) {
  .bat-name-row .mac-form-input { height: 38px; font-size: 16px; }
}
</style>
