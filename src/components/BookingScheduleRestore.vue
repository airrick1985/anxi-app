<template>
  <v-snackbar v-model="snack.show" :timeout="10000" :color="snack.color">
    {{ snack.text }}
    <template #actions>
      <v-btn variant="outlined" size="small" prepend-icon="mdi-undo" @click="onUndo">復原</v-btn>
    </template>
  </v-snackbar>

  <BookingChangeNotifyDialog
    v-model="dialog.show"
    title="還原預約日期時段"
    verb="還原"
    :project-id="target?.projectId || ''"
    :groups="dialog.groups"
    :saving="dialog.saving"
    :block-message="dialog.blockMessage"
    :error-message="dialog.errorMessage"
    @submit="onSubmit"
  />
</template>

<script setup>
/**
 * 還原預約改期：確認修改前後並選擇是否通知後送出
 * target：{ appointmentId, projectId, householdDocId, unitId, bookingType, bookerName, bookerEmail, date, timeSlot, entry }
 *   date／timeSlot＝目前的日期時段；entry＝要還原的那筆改期紀錄
 * open(target)：開啟確認視窗；offer(message, target)：儲存後的提示列，附「復原」鈕
 * restored 事件：{ appointmentId, message: { text, color } }，資料已寫入，父層只需重新整理
 */
import { reactive, ref } from 'vue';
import { restoreAppointmentSchedule } from '@/api';
import { useUserStore } from '@/store/user';
import BookingChangeNotifyDialog from '@/components/BookingChangeNotifyDialog.vue';
import { isForceableBookingError } from '@/utils/bookingChanges';
import { scheduleRestoreChanges } from '@/utils/bookingScheduleHistory';

const emit = defineEmits(['restored']);
const userStore = useUserStore();

const target = ref(null);
const snack = reactive({ show: false, text: '', color: 'success' });
const dialog = reactive({ show: false, saving: false, groups: [], blockMessage: '', errorMessage: '' });
let undoTarget = null;

function offer(message, undo) {
  undoTarget = undo;
  Object.assign(snack, { show: true, text: message?.text || '儲存成功', color: message?.color || 'success' });
}

function onUndo() {
  snack.show = false;
  if (undoTarget) open(undoTarget);
}

function open(t) {
  target.value = t;
  Object.assign(dialog, {
    show: true, saving: false, blockMessage: '', errorMessage: '',
    groups: [{
      appointmentId: t.appointmentId,
      title: `${t.unitId}・${t.bookingType}`,
      bookerName: t.bookerName || '',
      bookerEmail: t.bookerEmail || '',
      changes: scheduleRestoreChanges(t.entry, t),
    }],
  });
}

async function onSubmit({ notifyById, force }) {
  const t = target.value;
  if (!t || dialog.saving) return;
  const notify = notifyById?.[t.appointmentId] || null;
  Object.assign(dialog, { saving: true, blockMessage: '', errorMessage: '' });
  try {
    const result = await restoreAppointmentSchedule({
      appointmentId: t.appointmentId, householdDocId: t.householdDocId, historyId: t.entry.id,
      modifiedByName: userStore.user?.name || '', force, notify,
    });
    dialog.show = false;
    let message = { text: '已還原預約日期時段', color: 'success' };
    if (result?.notify?.error) message = { text: '已還原，但修改通知寄送失敗', color: 'warning' };
    else if (notify && result?.notify?.sent) message = { text: '已還原並寄出修改通知', color: 'success' };
    emit('restored', { appointmentId: t.appointmentId, message });
  } catch (error) {
    const msg = error.message || '還原失敗';
    if (!force && isForceableBookingError(msg)) dialog.blockMessage = msg.replace(/^SLOT_FULL:\s*/, '');
    else dialog.errorMessage = `還原失敗：${msg}`;
  } finally {
    dialog.saving = false;
  }
}

defineExpose({ open, offer });
</script>
