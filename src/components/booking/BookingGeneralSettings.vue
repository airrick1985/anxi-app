<!-- 一般與狀態：總開關（立即生效）、定時開關、預約網址、客戶驗證 -->
<template>
  <div>
    <div class="bps-head"><span class="bps-title">一般與狀態</span></div>

    <div class="mac-form-group bps-gap">
      <label class="mac-form-row mac-form-link">
        <span class="bps-row-text">預約系統</span>
        <span class="mac-tag" :class="settings.isPublished ? 'mac-tag--green' : 'mac-tag--orange'">{{ settings.isPublished ? '啟用中' : '已關閉' }}</span>
        <input type="checkbox" class="mac-switch" aria-label="預約系統" :checked="settings.isPublished" :disabled="systemSaving" @change="toggleSystem">
      </label>
      <label class="mac-form-row" :class="{ 'mac-form-link': settings.isPublished }">
        <span class="bps-row-text">定時開關<small v-if="!settings.isPublished">預約系統開啟後才可設定</small></span>
        <input v-model="settings.enableScheduledPublish" type="checkbox" class="mac-switch" aria-label="定時開關" :disabled="!settings.isPublished">
      </label>
      <template v-if="settings.enableScheduledPublish">
        <div v-for="field in SCHEDULE" :key="field.key" class="mac-form-row">
          <span class="bps-row-text">{{ field.label }}</span>
          <span v-if="field.key === 'publishEndTime' && endsBeforeStart" class="mac-tag mac-tag--orange">早於開啟時間</span>
          <span class="bgs-when">
            <MacDateInput class="mac-form-input bgs-date" :model-value="formatDateIso(settings[field.key])" :aria-label="field.label" @update:model-value="setDate(field, $event)" />
            <input type="time" class="mac-form-input bgs-time" :aria-label="`${field.label}的時間`" :value="timeOf(field.key)" :disabled="!settings[field.key]" @change="setTime(field.key, $event.target.value)">
          </span>
        </div>
      </template>
    </div>

    <div class="mac-form-group bps-gap">
      <div class="mac-form-row">
        <span class="mac-form-row-label bgs-url-label">預約網址</span>
        <input type="text" class="mac-form-input bps-wide" readonly aria-label="預約網址" :value="bookingUrl" @focus="$event.target.select()">
        <button type="button" class="mac-btn" @click="$emit('show-qr')"><v-icon size="16">mdi-qrcode</v-icon>QR Code</button>
      </div>
    </div>

    <div class="mac-form-group">
      <label class="mac-form-row mac-form-link">
        <span class="bps-row-text">客戶需輸入驗證碼<small>身分證、手機末碼等，須與產權人相符</small></span>
        <input v-model="settings.validateId" type="checkbox" class="mac-switch" aria-label="客戶需輸入驗證碼" true-value="ON" false-value="OFF">
      </label>
      <label v-if="isAdmin" class="mac-form-row mac-form-link">
        <span class="bps-row-text">檢查重複預約<small>同一戶、同一項目已有有效預約時不可再約</small></span>
        <span class="mac-tag">管理員</span>
        <input v-model="settings.checkDuplicate" type="checkbox" class="mac-switch" aria-label="檢查重複預約" true-value="ON" false-value="OFF">
      </label>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import MacDateInput from '@/components/MacDateInput.vue';
import { formatDateIso, toDateOrNull } from '@/utils/dateInput';

// settings 就是批次及系統管理頁的 projectSettings，直接修改，由該頁的「儲存設定」寫入
const settings = defineModel('settings', { type: Object, required: true });
defineProps({
  bookingUrl: { type: String, default: '' },
  isAdmin: { type: Boolean, default: false },
  systemSaving: { type: Boolean, default: false },
});
const emit = defineEmits(['toggle-system', 'show-qr']);

const SCHEDULE = [
  { key: 'publishStartTime', label: '自動開啟', time: '00:00' },
  { key: 'publishEndTime', label: '自動關閉', time: '23:59' },
];

// 總開關由外層確認後才改；取消或失敗時勾選要退回原狀
function toggleSystem(event) {
  const open = event.target.checked;
  event.target.checked = settings.value.isPublished === true;
  emit('toggle-system', open);
}

const timeOf = (key) => {
  const date = toDateOrNull(settings.value[key]);
  return date ? `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}` : '';
};
function setDate(field, iso) {
  settings.value[field.key] = iso ? new Date(`${iso}T${timeOf(field.key) || field.time}:00`) : null;
}
function setTime(key, time) {
  if (time) settings.value[key] = new Date(`${formatDateIso(settings.value[key])}T${time}:00`);
}
const endsBeforeStart = computed(() => {
  const start = toDateOrNull(settings.value.publishStartTime);
  const end = toDateOrNull(settings.value.publishEndTime);
  return !!start && !!end && end <= start;
});
</script>

<style scoped>
.bgs-url-label { width: auto; }
.bgs-when { display: inline-flex; gap: 6px; }
.bgs-date.mac-form-input { width: 146px; flex: none; padding: 0; }
.bgs-time.mac-form-input { width: 136px; flex: none; }
.bgs-date.mac-form-input, .bgs-time.mac-form-input { height: 32px; font-size: 14px; }
@media (max-width: 600px) {
  .bgs-when { width: 100%; }
  .bgs-date.mac-form-input, .bgs-time.mac-form-input { flex: 1; height: 38px; font-size: 16px; }
  .mac-form-link { flex-wrap: nowrap; }
}
</style>
