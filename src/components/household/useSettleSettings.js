/**
 * 交屋結算看板共用：設定（projects/{id}.handoverSettlement）、交屋預約項目、每戶計算結果
 * 設定分段寫入（handoverSettlement.loan／tax／statement），寫入後通知總表更新建案設定，
 * 其他分頁與總表的稅額欄會跟著更新。
 */
import { computed } from 'vue';
import { updateProjectSettings } from '@/api';
import { useUserStore } from '@/store/user';
import { buildSettleUnits, handoverBookingType, resolveSettleSettings } from '@/utils/handoverSettlement';

export function useSettleSettings(props, emit) {
  const userStore = useUserStore();
  const settings = computed(() => resolveSettleSettings(props.projectConfig?.handoverSettlement, props.projectName));
  const bookingType = computed(() => handoverBookingType(props.projectConfig));
  const units = computed(() => buildSettleUnits(props.households, settings.value, { bookingType: bookingType.value }));

  /** 寫入一段設定；成功回傳 true */
  const saveSection = async (section, value, okText = '') => {
    const payload = { ...value, updatedAt: new Date(), updatedBy: userStore.user?.name || '' };
    const res = await updateProjectSettings(props.projectId, { [`handoverSettlement.${section}`]: payload });
    if (res?.status !== 'success') {
      emit('notify', `儲存失敗：${res?.message || '未知錯誤'}`, 'error');
      return false;
    }
    emit('update:settlement', section, payload);
    if (okText) emit('notify', okText, 'success');
    return true;
  };

  /** 表格列：戶別原值＋計算結果（_u） */
  const toRow = (u) => ({ ...u.household, _docId: u.docId, unitId: u.unitId, _name: u.name, _u: u });

  return { settings, bookingType, units, saveSection, toRow };
}
