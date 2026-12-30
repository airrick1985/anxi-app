<!-- 驗屋報告上傳：依左側選單的 section 只顯示一塊（上傳頁、上傳須知、未上傳提醒、提醒信、未下載通知、管理員設定） -->
<template>
  <div>
    <template v-if="section === 'report-page'">
      <div class="bps-head"><span class="bps-title">上傳頁</span></div>
      <div class="mac-form-group bps-gap">
        <label class="mac-form-row mac-form-link"><span class="bps-row-text">客戶可上傳驗屋報告<small>預約頁顯示「上傳驗屋報告」按鈕</small></span><input v-model="settings.showReportUploadButton" type="checkbox" class="mac-switch" aria-label="客戶可上傳驗屋報告"></label>
      </div>
      <div class="bps-group-label">身分驗證欄位</div>
      <div class="mac-form-group bps-gap">
        <label class="mac-form-row"><span class="mac-form-row-label">欄位名稱</span><input v-model="intro.idFieldLabel" type="text" class="mac-form-input bps-wide" placeholder="身分證或驗證碼"></label>
        <label class="mac-form-row"><span class="mac-form-row-label">提示文字</span><input v-model="intro.idFieldPlaceholder" type="text" class="mac-form-input bps-wide" placeholder="例如：請輸入買方身分證字號"></label>
      </div>
      <div class="bps-editor-head"><span>上傳頁說明</span></div>
      <RichTextEditor v-model="intro.body" class="bps-editor bps-editor--fill" style="--bps-used: 640px" />
    </template>

    <template v-else-if="section === 'report-alert'">
      <div class="bps-head">
        <span class="bps-title">上傳須知</span><span class="bps-grow" />
        <button v-if="intro.alert.show" type="button" class="mac-btn" @click="$emit('preview-alert')"><v-icon size="16">mdi-eye-outline</v-icon>預覽</button>
        <label class="bps-switch">顯示<input v-model="intro.alert.show" type="checkbox" class="mac-switch" aria-label="顯示上傳須知"></label>
      </div>
      <template v-if="intro.alert.show">
        <div class="mac-form-group bps-gap">
          <label class="mac-form-row"><span class="mac-form-row-label">標題</span><input v-model="intro.alert.title" type="text" class="mac-form-input bps-wide"></label>
          <div class="mac-form-row"><span class="mac-form-row-label">圖示</span>
            <select v-model="intro.alert.type" class="mac-form-input mac-form-select brs-select" aria-label="圖示"><option v-for="o in ALERT_TYPES" :key="o.value" :value="o.value">{{ o.label }}</option></select>
          </div>
          <div class="mac-form-row"><span class="mac-form-row-label">顏色</span>
            <span class="brs-dot" :style="{ background: ALERT_COLORS.find(o => o.value === intro.alert.color)?.dot }" />
            <select v-model="intro.alert.color" class="mac-form-input mac-form-select brs-select" aria-label="顏色"><option v-for="o in ALERT_COLORS" :key="o.value" :value="o.value">{{ o.label }}</option></select>
          </div>
        </div>
        <div class="bps-editor-head"><span>內容</span></div>
        <RichTextEditor v-model="intro.alert.text" class="bps-editor bps-editor--fill" style="--bps-used: 530px" />
      </template>
      <div v-else class="mac-form-group bps-off">上傳頁不顯示須知</div>
    </template>

    <template v-else-if="section === 'report-reminder'">
      <div class="bps-head">
        <span class="bps-title">未上傳提醒</span><span class="bps-grow" />
        <button type="button" class="mac-btn" :disabled="reminderRunning" @click="$emit('run-reminder')"><v-icon size="16">mdi-send-outline</v-icon>{{ reminderRunning ? '發送中…' : '手動提醒' }}</button>
      </div>
      <div class="mac-form-group bps-gap">
        <label class="mac-form-row mac-form-link"><span class="bps-row-text">每日自動提醒</span>
          <input v-if="report.uploadReminderSchedule.enabled" v-model="report.uploadReminderSchedule.time" type="time" class="mac-form-input brs-time" aria-label="每日提醒時間" @click.stop>
          <input v-model="report.uploadReminderSchedule.enabled" type="checkbox" class="mac-switch" aria-label="每日自動提醒">
        </label>
        <div class="mac-form-pad">
          <div class="mac-sheet-label">驗屋後第幾天提醒</div>
          <div class="bps-chips">
            <button v-for="day in dayOptions" :key="day" type="button" class="bps-chip brs-day" :class="{ 'is-active': days.includes(day) }" :aria-pressed="days.includes(day)" @click="toggleDay(day)">{{ day }}</button>
            <span class="brs-add"><input v-model="newDay" type="number" min="1" max="365" inputmode="numeric" class="mac-form-input" placeholder="其他天數" aria-label="其他天數" @keydown.enter.prevent="addDay"><button type="button" class="mac-btn" :disabled="!validDay" @click="addDay">加入</button></span>
          </div>
        </div>
        <div class="mac-form-pad">
          <div class="mac-sheet-label">通知方式</div>
          <div class="brs-checks">
            <label><input v-model="report.uploadReminderMethods" type="checkbox" class="mac-check" value="EMAIL">Email</label>
            <label><input v-model="report.uploadReminderMethods" type="checkbox" class="mac-check" value="LINE">LINE（尚未開放）</label>
          </div>
        </div>
      </div>
      <div class="bps-group-label">提醒對象</div>
      <div class="mac-form-group">
        <div v-if="!items.length" class="bps-off">尚未建立預約項目</div>
        <div v-for="item in items" :key="item.title" class="mac-form-row brs-target" :data-item="item.title">
          <span class="brs-target-title">{{ item.title }}</span>
          <div v-if="activeMethods(item).length" class="brs-checks">
            <label v-for="method in activeMethods(item)" :key="method.title">
              <input type="checkbox" class="mac-check" :checked="reminderMethods(item.title).includes(method.title)" @change="toggleReminder(item.title, method.title)">{{ method.title }}
            </label>
          </div>
          <span v-else class="mac-form-empty">未設定方式</span>
        </div>
      </div>
      <div class="bps-note">沒有勾選方式的項目不發提醒</div>
    </template>

    <template v-else-if="section === 'report-email'">
      <div class="bps-head">
        <span class="bps-title">提醒信內容</span><span class="bps-grow" />
        <button type="button" class="mac-btn" @click="$emit('preview-email')"><v-icon size="16">mdi-eye-outline</v-icon>預覽</button>
      </div>
      <div class="bps-editor-head"><span>主旨</span><button type="button" class="mac-link-btn" @click="$emit('apply-template', 'uploadReminderEmailSubject')">套用範本</button></div>
      <input v-model="report.uploadReminderEmail.subject" type="text" class="mac-form-input brs-subject" aria-label="主旨">
      <div class="brs-stack">
        <div>
          <div class="bps-editor-head"><span>內文</span><button type="button" class="mac-link-btn" @click="$emit('apply-template', 'uploadReminderEmailBody')">套用範本</button></div>
          <RichTextEditor v-model="report.uploadReminderEmail.body" class="bps-editor bps-editor--half" style="--bps-used: 525px" :placeholders="placeholders" />
        </div>
        <div>
          <div class="bps-editor-head"><span>提醒事項</span><button type="button" class="mac-link-btn" @click="$emit('apply-template', 'uploadReminderEmailReminder')">套用範本</button></div>
          <RichTextEditor v-model="report.uploadReminderEmail.reminder" class="bps-editor bps-editor--half" style="--bps-used: 525px" :placeholders="placeholders" />
        </div>
      </div>
    </template>

    <template v-else-if="section === 'report-download'">
      <div class="bps-head">
        <span class="bps-title">未下載通知</span><span class="bps-grow" />
        <button v-if="isAdmin" type="button" class="mac-btn" :disabled="testRunning" @click="$emit('test-not-downloaded')">{{ testRunning ? '測試中…' : '測試（只發給管理員）' }}</button>
        <button type="button" class="mac-btn" :disabled="recipientsLoading" @click="$emit('notify-line')"><v-icon size="16">mdi-send-outline</v-icon>手動通知</button>
      </div>
      <div class="mac-form-group">
        <div v-for="day in WEEK_DAYS" :key="day.key" class="mac-form-row brs-week">
          <label class="bps-row-text"><input v-model="report.notDownloadedReminderSchedule[day.key].enabled" type="checkbox" class="mac-check">{{ day.label }}</label>
          <select v-model="report.notDownloadedReminderSchedule[day.key].time" class="mac-form-input mac-form-select brs-time" :aria-label="`${day.label} 通知時間`" :disabled="!report.notDownloadedReminderSchedule[day.key].enabled">
            <option v-for="time in timesOf(report.notDownloadedReminderSchedule[day.key].time)" :key="time" :value="time">{{ time }}</option>
          </select>
        </div>
      </div>
      <div class="bps-note">有報告還沒下載時，以 LINE 通知有權限的同仁</div>
    </template>

    <template v-else-if="section === 'report-admin'">
      <div class="bps-head"><span class="bps-title">管理員設定</span><span class="mac-tag">僅管理員可見</span></div>
      <div class="mac-form-group">
        <label v-for="field in ADMIN_FIELDS" :key="field.key" class="brs-admin">
          <span>{{ field.label }}<small v-if="field.hint">{{ field.hint }}</small></span>
          <input type="text" class="mac-form-input" :aria-label="field.label" :placeholder="field.placeholder" :value="field.get()" @input="field.set($event.target.value)">
        </label>
      </div>
    </template>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue';
import RichTextEditor from '@/components/RichTextEditor.vue';

const settings = defineModel('settings', { type: Object, required: true });
const props = defineProps({
  section: { type: String, required: true },
  items: { type: Array, default: () => [] }, // 使用中的預約項目
  placeholders: { type: Array, default: () => [] },
  isAdmin: { type: Boolean, default: false },
  reminderRunning: { type: Boolean, default: false },
  testRunning: { type: Boolean, default: false },
  recipientsLoading: { type: Boolean, default: false },
});
defineEmits(['apply-template', 'preview-alert', 'preview-email', 'run-reminder', 'notify-line', 'test-not-downloaded']);

const intro = computed(() => settings.value.reportUploadIntro);
const report = computed(() => settings.value.reportSettings);

const ALERT_TYPES = [
  { value: 'info', label: '說明' }, { value: 'success', label: '完成' }, { value: 'warning', label: '注意' }, { value: 'error', label: '警告' },
];
const ALERT_COLORS = [
  { value: 'primary', label: '主色', dot: 'rgb(var(--v-theme-primary))' }, { value: 'info', label: '淺藍', dot: 'rgb(var(--v-theme-info))' },
  { value: 'success', label: '綠', dot: 'rgb(var(--v-theme-success))' }, { value: 'warning', label: '橘', dot: 'rgb(var(--v-theme-warning))' },
  { value: 'error', label: '深紅', dot: 'rgb(var(--v-theme-error))' }, { value: 'red', label: '紅', dot: '#f44336' }, { value: 'blue', label: '藍', dot: '#2196f3' },
];
const WEEK_DAYS = [
  { key: 'monday', label: '星期一' }, { key: 'tuesday', label: '星期二' }, { key: 'wednesday', label: '星期三' }, { key: 'thursday', label: '星期四' },
  { key: 'friday', label: '星期五' }, { key: 'saturday', label: '星期六' }, { key: 'sunday', label: '星期日' },
];
// 08:00～18:00 每半小時；已儲存的其他時間也要列出來
const TIMES = Array.from({ length: 21 }, (_, i) => `${String(8 + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);
const timesOf = current => (!current || TIMES.includes(current) ? TIMES : [current, ...TIMES]);

const ADMIN_FIELDS = [
  { key: 'uploadUrl', label: '驗屋報告上傳網址', get: () => report.value.uploadReminderEmail.uploadUrl, set: (v) => { report.value.uploadReminderEmail.uploadUrl = v; } },
  { key: 'folder', label: '驗屋報告雲端資料夾', get: () => report.value.reportDataFolderUrl, set: (v) => { report.value.reportDataFolderUrl = v; } },
  { key: 'token', label: 'LINE 驗屋小助理密鑰名稱', hint: 'Secret Manager 中的名稱', placeholder: '例如：FUYU141_LINE_TOKEN', get: () => settings.value.lineChannelAccessTokenSecretName, set: (v) => { settings.value.lineChannelAccessTokenSecretName = v; } },
  { key: 'template', label: '驗屋報告模板', hint: 'Google Slides 網址，須含佔位符', get: () => settings.value.inspectionReportTemplateUrl, set: (v) => { settings.value.inspectionReportTemplateUrl = v; } },
];

// ── 提醒天數（舊資料可能是手動輸入的文字，統一成數字）──
const days = computed(() => (report.value.uploadReminderDays || []).map(Number).filter(day => day > 0));
const dayOptions = computed(() => [...new Set([7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, ...days.value])].sort((a, b) => a - b));
const newDay = ref('');
const validDay = computed(() => Number.isInteger(Number(newDay.value)) && Number(newDay.value) >= 1 && Number(newDay.value) <= 365);
const setDays = (list) => { report.value.uploadReminderDays = [...new Set(list)].sort((a, b) => a - b); };
const toggleDay = day => setDays(days.value.includes(day) ? days.value.filter(d => d !== day) : [...days.value, day]);
function addDay() {
  if (!validDay.value) return;
  setDays([...days.value, Number(newDay.value)]);
  newDay.value = '';
}

// ── 提醒對象：[{ bookingType, methods }]，沒有勾選方式的項目不留條目 ──
const activeMethods = item => (item.methods || []).filter(method => !method.deleted);
const reminderMethods = title => report.value.uploadReminderConditions?.find(c => c.bookingType === title)?.methods || [];
function toggleReminder(title, method) {
  const current = reminderMethods(title);
  const methods = current.includes(method) ? current.filter(m => m !== method) : [...current, method];
  const conditions = report.value.uploadReminderConditions || [];
  const exists = conditions.some(c => c.bookingType === title);
  report.value.uploadReminderConditions = (exists ? conditions.map(c => (c.bookingType === title ? { ...c, methods } : c)) : [...conditions, { bookingType: title, methods }]).filter(c => c.methods?.length);
}
</script>

<style scoped>
.brs-select.mac-form-input { flex: none; width: 160px; height: 32px; margin-left: 0; font-size: 14px; }
.brs-dot { flex-shrink: 0; width: 14px; height: 14px; border-radius: 50%; }
.brs-time.mac-form-input { flex: none; width: 136px; height: 32px; font-size: 14px; }
.brs-day { justify-content: center; min-width: 44px; padding: 4px 8px; }
.brs-add { display: inline-flex; align-items: center; gap: 6px; }
.brs-add .mac-form-input { flex: none; width: 96px; height: 30px; }
.brs-checks { display: flex; flex-wrap: wrap; gap: 6px 20px; }
.brs-checks label { display: inline-flex; align-items: center; gap: 7px; min-height: 28px; font-size: 13.5px; cursor: pointer; }
.brs-target { align-items: flex-start; padding-top: 9px; padding-bottom: 9px; }
.brs-target-title { flex: 0 0 200px; padding-top: 4px; font-size: 13.5px; font-weight: 600; line-height: 1.4; overflow-wrap: anywhere; }
.brs-target .mac-form-empty { padding-top: 4px; }
.brs-subject.mac-form-input { width: 100%; height: 34px; margin-bottom: 8px; font-size: 14px; }
.brs-stack { display: grid; gap: 8px; }
.brs-week { min-height: 46px; }
.brs-week .bps-row-text { flex: 0 0 110px; display: inline-flex; align-items: center; gap: 9px; cursor: pointer; }
.brs-week .mac-form-input:disabled { opacity: 0.45; }
.brs-admin { display: grid; grid-template-columns: 210px minmax(0, 1fr); align-items: center; gap: 8px 12px; padding: 10px 14px; font-size: 13.5px; }
.brs-admin + .brs-admin { border-top: 1px solid #ececf0; }
.brs-admin small { display: block; color: #6e6e73; font-size: 12px; }
.brs-admin .mac-form-input { width: 100%; height: 32px; font-size: 14px; }
@media (max-width: 600px) {
  .brs-select.mac-form-input { flex: 1; height: 38px; font-size: 16px; }
  .brs-time.mac-form-input, .brs-add .mac-form-input, .brs-subject.mac-form-input { height: 38px; font-size: 16px; }
  .brs-week, .mac-form-link { flex-wrap: nowrap; }
  .brs-target { display: block; }
  .brs-target-title { display: block; padding: 0 0 6px; }
  .brs-checks label { min-height: 36px; font-size: 14.5px; }
  .brs-admin { grid-template-columns: minmax(0, 1fr); }
  .brs-admin .mac-form-input { height: 38px; font-size: 16px; }
}
</style>
