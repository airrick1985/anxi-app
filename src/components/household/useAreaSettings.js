/**
 * 面積找補設定（projects/{id}.areaSettlement）：表格與單據共用
 * 寫入後以 update:area-settings 通知總表更新建案設定，結算單與總表的計算欄會一起重算。
 */
import { computed, ref, watch } from 'vue';
import { updateProjectSettings } from '@/api';
import { useUserStore } from '@/store/user';
import { buildAreaUnits, resolveAreaSettings } from '@/utils/areaSettlement';

export function useAreaSettings(props, emit) {
  const userStore = useUserStore();
  const saved = ref({ ...(props.projectConfig?.areaSettlement || {}) });
  watch(() => props.projectConfig?.areaSettlement, (v) => { saved.value = { ...(v || {}) }; });
  const settings = computed(() => resolveAreaSettings(saved.value, props.projectName));
  const defaultTitle = computed(() => resolveAreaSettings({}, props.projectName).displayTitle);
  const units = computed(() => buildAreaUnits(props.households, settings.value));

  const persistSettings = async (patch) => {
    const prev = saved.value;
    const next = { ...prev, ...patch };
    saved.value = next;
    const payload = { ...next, updatedAt: new Date(), updatedBy: userStore.user?.name || '' };
    const res = await updateProjectSettings(props.projectId, { areaSettlement: payload });
    if (res?.status !== 'success') {
      saved.value = prev;
      emit('notify', `儲存失敗：${res?.message || '未知錯誤'}`, 'error');
      return false;
    }
    emit('update:area-settings', payload);
    return true;
  };
  const saveSettings = async (patch) => {
    if (await persistSettings(patch)) emit('notify', '已儲存面積找補設定', 'success');
  };

  return { settings, savedSettings: saved, defaultTitle, units, persistSettings, saveSettings };
}
