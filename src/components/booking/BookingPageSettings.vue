<!-- 預約頁面設定：上方選預約項目，左側選區塊，右側只顯示該區塊；附件與欄位標籤為全建案共用 -->
<template>
  <div class="mac-form bps" @keydown.enter="blockSubmit">
    <header class="bps-bar">
      <div class="bps-items">
        <button v-for="item in items" :key="item.title" type="button" class="bps-item" :class="{ 'is-active': !isShared && item.title === itemTitle }"
          :aria-pressed="!isShared && item.title === itemTitle" @click="selectItem(item.title)">
          {{ item.title }}<v-icon v-if="item.hidden" size="15" title="已對客戶隱藏">mdi-eye-off-outline</v-icon>
        </button>
        <span v-if="!items.length" class="mac-form-empty">尚未建立預約項目，請先到「預約選單與人員」新增</span>
      </div>
      <label v-if="page && !isShared" class="bps-visible">
        <span>客戶可見</span>
        <v-tooltip text="批次到開放時間會自動開啟；手動切換立即生效" location="bottom" open-on-click>
          <template #activator="{ props: tip }"><v-icon v-bind="tip" size="16" @click.prevent>mdi-information-outline</v-icon></template>
        </v-tooltip>
        <input type="checkbox" class="mac-switch" aria-label="客戶可見" :checked="page.visibleToCustomer !== false" :disabled="visibilitySaving"
          @change="$emit('toggle-visibility', itemTitle, $event.target.checked)">
      </label>
    </header>

    <div class="bps-body">
      <nav class="bps-nav" aria-label="設定區塊">
        <template v-for="group in navGroups" :key="group.label">
          <div class="bps-nav-label">{{ group.label }}</div>
          <button v-for="entry in group.entries" :key="entry.id" type="button" class="bps-nav-item" :class="{ 'is-active': section === entry.id }"
            :aria-current="section === entry.id ? 'true' : undefined" @click="openSection(entry.id)">
            <v-icon size="18">{{ entry.icon }}</v-icon><span class="bps-nav-text">{{ entry.label }}</span>
            <span v-if="entry.badge" class="bps-badge">{{ entry.badge }}</span>
          </button>
        </template>
      </nav>

      <!-- 手機：左側選單改為下拉 -->
      <select class="mac-form-input mac-form-select bps-select" aria-label="設定區塊" :value="section" @change="openSection($event.target.value)">
        <optgroup v-for="group in navGroups" :key="group.label" :label="group.label">
          <option v-for="entry in group.entries" :key="entry.id" :value="entry.id">{{ entry.label }}{{ entry.badge ? `（${entry.badge}）` : '' }}</option>
        </optgroup>
      </select>

      <main ref="mainEl" class="bps-main">
        <BookingAttachmentTable v-if="section === 'files'" :project-id="projectId" :settings="settings" :items="items"
          @change="$emit('attachments-change', $event)" @message="(...args) => $emit('message', ...args)" />

        <template v-else-if="section === 'labels'">
          <div class="bps-head">
            <span class="bps-title">欄位標籤</span><span class="bps-grow" />
            <button type="button" class="mac-btn" :disabled="!customizedLabels" @click="clearLabels">全部恢復預設</button>
          </div>
          <div v-if="settings.fieldLabels" class="bps-columns">
            <div v-for="group in BOOKING_FIELD_LABEL_GROUPS" :key="group.group" class="mac-form-group">
              <div class="bps-label-row bps-label-head"><span>{{ group.group }}</span><span>自訂名稱</span><span>提示文字</span></div>
              <div v-for="f in group.fields" :key="f.key" class="bps-label-row">
                <span>{{ f.defaultLabel }}</span>
                <input v-model="settings.fieldLabels[f.key].label" type="text" class="mac-form-input" placeholder="沿用預設" :aria-label="`${f.defaultLabel} 自訂名稱`">
                <input v-model="settings.fieldLabels[f.key].hint" type="text" class="mac-form-input" placeholder="不顯示" :aria-label="`${f.defaultLabel} 提示文字`">
              </div>
            </div>
          </div>
        </template>

        <!-- 換項目時重建編輯器，避免「復原」退回上一個項目的文字 -->
        <div v-else-if="page" :key="itemTitle">
          <template v-if="section === 'basic'">
            <div class="bps-head"><span class="bps-title">標題與聯絡資訊</span></div>
            <div class="mac-form-group">
              <label class="mac-form-row"><span class="mac-form-row-label">頁面大標題</span><input v-model="page.pageTitle" type="text" class="mac-form-input bps-wide"></label>
              <label class="mac-form-row"><span class="mac-form-row-label">聯絡單位</span><input v-model="page.intro.contact.name" type="text" class="mac-form-input bps-wide"></label>
              <label class="mac-form-row"><span class="mac-form-row-label">聯絡電話</span><input v-model="page.intro.contact.phone" type="tel" class="mac-form-input bps-wide"></label>
            </div>
            <div class="bps-foot-note">聯絡單位與電話會顯示在預約頁與通知 Email</div>
          </template>

          <template v-else-if="section === 'alert'">
            <div class="bps-head">
              <span class="bps-title">預約說明</span><span class="bps-grow" />
              <label class="bps-switch">顯示<input type="checkbox" class="mac-switch" aria-label="顯示預約說明" :checked="page.intro.alert.show" @change="setAlertShow($event.target.checked)"></label>
            </div>
            <template v-if="page.intro.alert.show">
              <div class="mac-form-group bps-gap">
                <label class="mac-form-row"><span class="mac-form-row-label">標題</span><input v-model="page.intro.alert.title" type="text" class="mac-form-input bps-wide"></label>
                <label class="mac-form-row mac-form-link"><span class="mac-form-row-main">須勾選「我已閱讀」才可開始預約</span><input v-model="page.intro.alert.showConfirmation" type="checkbox" class="mac-switch"></label>
              </div>
              <div class="bps-editor-head"><span>內容</span><button type="button" class="mac-link-btn" @click="$emit('apply-template', 'alertText')">套用範本</button></div>
              <RichTextEditor v-model="page.intro.alert.text" class="bps-editor bps-editor--fill" />
            </template>
            <div v-else class="mac-form-group bps-off">客戶頁不顯示預約說明</div>
          </template>

          <template v-else-if="section === 'text'">
            <div class="bps-head"><span class="bps-title">頁面文字</span></div>
            <div class="bps-columns">
              <div v-for="field in TEXT_FIELDS" :key="field.key">
                <div class="bps-editor-head"><span>{{ field.label }}</span><small>{{ field.place }}</small><button type="button" class="mac-link-btn" @click="$emit('apply-template', field.key)">套用範本</button></div>
                <RichTextEditor v-model="page.intro[field.key]" class="bps-editor bps-editor--half" />
              </div>
            </div>
          </template>

          <template v-else-if="section === 'reminder'">
            <div class="bps-head">
              <span class="bps-title">日期提醒</span><span class="bps-grow" />
              <label class="bps-switch">顯示<input v-model="page.intro.datePickerReminder.show" type="checkbox" class="mac-switch" aria-label="顯示日期提醒"></label>
            </div>
            <template v-if="page.intro.datePickerReminder.show">
              <div class="bps-editor-head"><span>內容</span><small>步驟二選日期的上方</small></div>
              <RichTextEditor v-model="page.intro.datePickerReminder.content" class="bps-editor bps-editor--fill" />
            </template>
            <div v-else class="mac-form-group bps-off">客戶頁不顯示日期提醒</div>
          </template>

          <template v-else-if="section === 'faq'">
            <div class="bps-head">
              <span class="bps-title">常見問答</span><span class="mac-page-count">{{ page.intro.faq.length }} 題</span><span class="bps-grow" />
              <button type="button" class="mac-btn mac-btn--primary" @click="addFaq"><v-icon size="16">mdi-plus</v-icon>新增問答</button>
            </div>
            <div class="mac-form-group">
              <div v-if="!page.intro.faq.length" class="bps-off">尚無問答</div>
              <div v-for="(item, index) in page.intro.faq" :key="index" class="bps-faq" :class="{ 'is-open': openFaq === index }">
                <div class="bps-faq-head">
                  <button type="button" class="bps-faq-toggle" :aria-expanded="openFaq === index" @click="openFaq = openFaq === index ? -1 : index">
                    <v-icon size="18">{{ openFaq === index ? 'mdi-chevron-down' : 'mdi-chevron-right' }}</v-icon>
                    <span class="bps-faq-no">Q{{ index + 1 }}</span>
                    <span class="bps-faq-text" :class="{ 'mac-form-empty': !plainText(item.q) }">{{ plainText(item.q) || '未填問題' }}</span>
                  </button>
                  <button type="button" class="mac-icon-btn mac-icon-btn--danger" title="刪除" :aria-label="`刪除 Q${index + 1}`" @click="removeFaq(index)"><v-icon size="18">mdi-trash-can-outline</v-icon></button>
                </div>
                <div v-if="openFaq === index" class="bps-columns bps-faq-edit">
                  <div><div class="bps-editor-head"><span>問題</span></div><RichTextEditor v-model="item.q" class="bps-editor bps-editor--faq" /></div>
                  <div><div class="bps-editor-head"><span>回答</span></div><RichTextEditor v-model="item.a" class="bps-editor bps-editor--faq" /></div>
                </div>
              </div>
            </div>
          </template>
        </div>
      </main>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, ref, watch } from 'vue';
import RichTextEditor from '@/components/RichTextEditor.vue';
import BookingAttachmentTable from '@/components/booking/BookingAttachmentTable.vue';
import { BOOKING_FIELD_LABEL_GROUPS, ensureFieldLabelsShape } from '@/utils/bookingFieldLabels';

// settings 就是批次及系統管理頁的 projectSettings，直接修改，由該頁的「儲存設定」寫入
const settings = defineModel('settings', { type: Object, required: true });
const itemTitle = defineModel('itemTitle', { type: String, default: '' });
const props = defineProps({
  projectId: { type: String, required: true },
  items: { type: Array, default: () => [] }, // 使用中的預約項目 [{ title, hidden }]
  visibilitySaving: { type: Boolean, default: false },
});
defineEmits(['toggle-visibility', 'apply-template', 'attachments-change', 'message']);

const SHARED = ['files', 'labels'];
const TEXT_FIELDS = [
  { key: 'greeting', label: '招呼語', place: '標題下方' },
  { key: 'body', label: '內文說明', place: '招呼語下方' },
  { key: 'footer', label: '頁尾文字', place: '聯絡資訊上方' },
  { key: 'closingText', label: '結束語', place: '預約成功頁' },
];

const section = ref('basic');
const mainEl = ref(null);
const isShared = computed(() => SHARED.includes(section.value));
const page = computed(() => {
  const found = settings.value.pageSettingsByItem?.[itemTitle.value];
  return found?.intro && props.items.some(item => item.title === itemTitle.value) ? found : null;
});
const customizedLabels = computed(() => Object.values(settings.value.fieldLabels || {}).filter(label => label?.label?.trim() || label?.hint?.trim()).length);

const navGroups = computed(() => {
  const groups = [];
  if (page.value) {
    const { alert, datePickerReminder, faq } = page.value.intro;
    groups.push({ label: itemTitle.value, entries: [
      { id: 'basic', label: '標題與聯絡資訊', icon: 'mdi-card-text-outline' },
      { id: 'alert', label: '預約說明', icon: 'mdi-file-document-outline', badge: alert.show ? '' : '關' },
      { id: 'text', label: '頁面文字', icon: 'mdi-format-text' },
      { id: 'reminder', label: '日期提醒', icon: 'mdi-calendar-alert-outline', badge: datePickerReminder.show ? '' : '關' },
      { id: 'faq', label: '常見問答', icon: 'mdi-help-circle-outline', badge: String(faq.length) },
    ] });
  }
  groups.push({ label: '全建案共用', entries: [
    { id: 'files', label: '附件', icon: 'mdi-paperclip', badge: String(settings.value.attachmentLibrary?.length || 0) },
    { id: 'labels', label: '欄位標籤', icon: 'mdi-form-textbox', badge: customizedLabels.value ? String(customizedLabels.value) : '' },
  ] });
  return groups;
});

// 從共用區塊點預約項目時，回到上次看的項目區塊
let lastItemSection = 'basic';
function openSection(id) {
  section.value = id;
  if (!SHARED.includes(id)) lastItemSection = id;
}
function selectItem(title) {
  itemTitle.value = title;
  if (isShared.value) section.value = lastItemSection;
}
watch(() => props.items, (items) => {
  if (!items.length) { if (!isShared.value) section.value = 'files'; return; }
  if (!items.some(item => item.title === itemTitle.value)) itemTitle.value = items[0].title;
}, { immediate: true });

function setAlertShow(show) {
  page.value.intro.alert.show = show;
  if (!show) page.value.intro.alert.showConfirmation = false;
}

const openFaq = ref(-1);
watch([itemTitle, section], () => { openFaq.value = -1; });
function addFaq() {
  page.value.intro.faq.push({ q: '', a: '' });
  openFaq.value = page.value.intro.faq.length - 1;
  nextTick(() => mainEl.value?.querySelector('.bps-faq.is-open')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
}
function removeFaq(index) {
  page.value.intro.faq.splice(index, 1);
  openFaq.value = -1;
}
const plainText = html => (new DOMParser().parseFromString(String(html || ''), 'text/html').body.textContent || '').trim();

function clearLabels() {
  settings.value.fieldLabels = ensureFieldLabelsShape();
}

// 外層是表單，輸入框按 Enter 不可送出（會重新載入頁面）
function blockSubmit(event) {
  if (event.target.tagName === 'INPUT') event.preventDefault();
}
</script>

<style scoped>
.bps { padding: 12px; border-radius: 12px; }
.bps-bar { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px 16px; min-height: 36px; margin-bottom: 12px; }
.bps-items { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.bps-item { display: inline-flex; align-items: center; gap: 5px; min-height: 34px; padding: 5px 16px; border: 1px solid rgba(0, 0, 0, 0.14); border-radius: 17px; background: #fff; font-size: 14px; font-weight: 500; line-height: 1.35; text-align: left; cursor: pointer; }
.bps-item:hover { background: #f7f7f9; }
.bps-item.is-active { border-color: #0071e3; background: #0071e3; color: #fff; font-weight: 600; }
.bps-visible, .bps-switch { display: inline-flex; align-items: center; gap: 8px; min-height: 32px; font-size: 13.5px; font-weight: 500; cursor: pointer; }
.bps-visible .v-icon { color: #6e6e73; }

.bps-body { display: grid; grid-template-columns: 196px minmax(0, 1fr); gap: 16px; align-items: start; }
.bps-nav { position: sticky; top: 0; display: grid; gap: 2px; }
.bps-nav-label { padding: 4px 10px; font-size: 11.5px; font-weight: 600; color: #6e6e73; overflow-wrap: anywhere; }
.bps-nav-item + .bps-nav-label { margin-top: 10px; padding-top: 12px; border-top: 1px solid rgba(0, 0, 0, 0.08); }
.bps-nav-item { display: flex; align-items: center; gap: 8px; min-height: 34px; padding: 5px 10px; border-radius: 8px; font-size: 13.5px; font-weight: 500; text-align: left; cursor: pointer; }
.bps-nav-item .v-icon { color: #6e6e73; }
.bps-nav-item:hover { background: rgba(0, 0, 0, 0.05); }
.bps-nav-item.is-active { background: #0071e3; color: #fff; }
.bps-nav-item.is-active .v-icon { color: #fff; }
.bps-nav-text { flex: 1; min-width: 0; white-space: nowrap; }
.bps-badge { color: #6e6e73; font-size: 12px; font-weight: 600; }
.bps-nav-item.is-active .bps-badge { color: #fff; }
.bps-item:focus-visible, .bps-nav-item:focus-visible, .bps-faq-toggle:focus-visible { outline: 2px solid rgba(0, 113, 227, 0.5); outline-offset: 2px; }

.bps-select { display: none; }
.bps-main { min-width: 0; }
.bps-head { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; min-height: 32px; margin-bottom: 10px; }
.bps-title { font-size: 15px; font-weight: 600; }
.bps-grow { flex: 1; }
.bps-gap { margin-bottom: 10px; }
.bps-wide.mac-form-input { max-width: 560px; height: 32px; margin-left: 0; font-size: 14px; }
.bps-foot-note { margin: 8px 4px 0; color: #6e6e73; font-size: 12px; }
.bps-off { padding: 28px 16px; color: #6e6e73; text-align: center; }
.bps-columns { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 420px), 1fr)); gap: 12px 16px; align-items: start; }

.bps-editor-head { display: flex; align-items: center; gap: 8px; min-height: 28px; padding: 0 2px; font-size: 13px; font-weight: 600; }
.bps-editor-head small { color: #6e6e73; font-size: 12px; font-weight: 400; }
.bps-editor-head .mac-link-btn { margin-left: auto; }
.bps-editor { overflow: hidden; border-color: rgba(0, 0, 0, 0.14); border-radius: 8px; background: #fff; font-size: 14px; }
.bps-editor :deep(.toolbar) { padding: 2px 4px; border-bottom-color: rgba(0, 0, 0, 0.08); background: #fafafb; box-shadow: none; }
.bps-editor :deep(.toolbar .v-btn--icon) { width: 32px; height: 32px; }
.bps-editor :deep(.ProseMirror) { min-height: 96px; overflow-y: auto; }
.bps-editor--fill :deep(.ProseMirror) { min-height: 200px; }

.bps-label-row { display: grid; grid-template-columns: minmax(90px, 0.9fr) minmax(0, 1.1fr) minmax(0, 1.1fr); gap: 8px; align-items: center; min-height: 42px; padding: 5px 14px; }
.bps-label-row + .bps-label-row { border-top: 1px solid #ececf0; }
.bps-label-row .mac-form-input { width: 100%; height: 30px; }
.bps-label-head { min-height: 32px; background: #fafafb; color: #6e6e73; font-size: 12px; font-weight: 600; }

.bps-faq + .bps-faq { border-top: 1px solid #ececf0; }
.bps-faq.is-open { background: #fafafb; }
.bps-faq-head { display: flex; align-items: center; gap: 6px; padding-right: 10px; }
.bps-faq-toggle { display: flex; align-items: flex-start; gap: 8px; flex: 1; min-width: 0; min-height: 42px; padding: 11px 6px 11px 12px; text-align: left; cursor: pointer; }
.bps-faq-toggle .v-icon { flex-shrink: 0; color: #6e6e73; }
.bps-faq-no { flex-shrink: 0; min-width: 26px; color: #6e6e73; font-weight: 600; }
.bps-faq-text { min-width: 0; font-size: 13.5px; font-weight: 500; line-height: 1.45; overflow-wrap: anywhere; }
.bps-faq-edit { padding: 0 14px 14px; }

/* 桌機：文字太長時在編輯器內捲動，整頁不必往下滑 */
@media (min-width: 900px) {
  .bps-editor--fill :deep(.ProseMirror) { height: max(200px, calc(100vh - 615px)); }
  .bps-editor--half :deep(.ProseMirror) { height: max(96px, calc((100vh - 620px) / 2)); }
  .bps-editor--faq :deep(.ProseMirror) { max-height: 240px; }
}
@media (max-width: 899.98px) {
  .bps-body { grid-template-columns: minmax(0, 1fr); gap: 12px; }
  .bps-nav { position: static; display: flex; flex-wrap: wrap; gap: 6px; }
  .bps-nav-label { width: 100%; padding: 0 2px; }
  .bps-nav-item + .bps-nav-label { margin-top: 2px; padding-top: 8px; }
  .bps-nav-item { gap: 6px; padding: 5px 10px; background: rgba(0, 0, 0, 0.05); }
}
@media (max-width: 600px) {
  .bps { padding: 10px; }
  .bps-nav { display: none; }
  .bps-select { display: block; width: 100%; height: 40px; font-size: 16px; font-weight: 600; }
  .bps-title { font-size: 16px; }
  .bps-wide.mac-form-input, .bps-label-row .mac-form-input { height: 38px; font-size: 16px; }
  .bps-label-row { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); padding: 8px 12px; }
  .bps-label-row > span:first-child { grid-column: 1 / -1; }
  .bps-label-head > span:not(:first-child) { display: none; }
}
</style>
