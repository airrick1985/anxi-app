<!-- 未綁定的對話：選擇這位客戶的戶別，產生綁定連結放進輸入框，由客服確認後送出 -->
<template>
  <CareSheet title="傳綁定連結" :width="440" height="min(80vh, 620px)" @close="$emit('close')">
    <label class="bl-search"><v-icon size="18" color="#8e8e93">mdi-magnify</v-icon><input v-model.trim="keyword" type="search" placeholder="戶別、姓名、電話" aria-label="搜尋未綁定的客戶" /></label>
    <button v-for="r in list" :key="r.unitId" type="button" class="bl-row" :disabled="!!busy" @click="pick(r)"><b>{{ r.unitId }}</b><span>{{ r.buyerName }}</span><v-progress-circular v-if="busy === r.unitId" indeterminate size="18" width="2" color="#0071e3" /><v-icon v-else size="20" color="#c7c7cc">mdi-chevron-right</v-icon></button>
    <div v-if="!list.length" class="mac-list-empty">沒有未綁定的客戶</div>
  </CareSheet>
</template>

<script setup>
import { computed, ref } from 'vue';
import { staffBindingCall } from '@/utils/customerLineBinding';
import CareSheet from './CareSheet.vue';
import { useToast } from './careToast';
import { useCare } from './useCare';
import { careErrorText } from './careApi';

const emit = defineEmits(['close', 'pick']);
const care = useCare();
const toast = useToast();
const keyword = ref('');
const busy = ref('');
const list = computed(() => care.customers.value.filter(r => r.line === 'none' && (!keyword.value || `${r.unitId} ${r.buyerName} ${r.buyerPhone}`.toUpperCase().includes(keyword.value.toUpperCase()))));
async function pick(r) {
  busy.value = r.unitId;
  try {
    const { invites, skipped } = await staffBindingCall('createInvites', care.projectId, { unitIds: [r.unitId] });
    if (!invites.length) throw new Error(skipped[0]?.reason || '無法產生連結');
    emit('pick', `您好，請點選以下連結，完成 ${r.unitId} 的綁定：\n${invites[0].url}`);
  } catch (e) { toast.error(careErrorText(e)); } finally { busy.value = ''; }
}
</script>

<style scoped>
.bl-search { position: sticky; top: 0; z-index: 1; display: flex; align-items: center; gap: 7px; height: 58px; padding: 0 16px; background: #fff; border-bottom: 1px solid #ececf0; }
.bl-search input { flex: 1 1 auto; min-width: 0; height: 40px; border: 0; outline: 0; background: transparent; font: inherit; font-size: 16px; }
.bl-row { display: flex; align-items: center; gap: 12px; width: 100%; min-height: 48px; padding: 7px 14px 7px 16px; border: 0; border-bottom: 1px solid #f0f0f3; background: #fff; color: #1d1d1f; font: inherit; text-align: left; cursor: pointer; }
.bl-row:hover { background: #f7f7f9; }
.bl-row b { min-width: 64px; } .bl-row span { flex: 1 1 auto; min-width: 0; overflow-wrap: anywhere; }
</style>
