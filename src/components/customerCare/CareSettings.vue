<!-- 本案設定：我的通知、繳款提醒、匯款資訊、AI、LINE 選單 -->
<template>
  <CareSheet title="設定" :width="600" full @close="$emit('close')">
    <div v-if="error" class="mac-callout mac-callout--error cs-error">{{ error }}</div>
    <div v-else-if="!s" class="mac-list-loading"><v-progress-circular indeterminate size="24" width="3" color="#0071e3" /></div>
    <div v-else class="st">
      <template v-if="care.boot.value.lineReady">
        <h3>LINE 用量</h3>
        <div class="st-card"><LineQuota wide /></div>
      </template>
      <h3>繳款提醒</h3>
      <div class="st-card">
        <label class="st-row"><span>到期前自動提醒</span><input v-model="s.reminder.enabled" type="checkbox" class="mac-switch" /></label>
        <template v-if="s.reminder.enabled">
          <div class="st-row st-wrap"><span>到期前</span><span class="st-days"><button v-for="d in dayOptions" :key="d" type="button" :class="{ 'is-active': s.reminder.offsetDays.includes(d) }" @click="toggleDay(d)">{{ d ? `${d} 天` : '當天' }}</button></span></div>
          <label class="st-row"><span>時間</span><select class="care-select" v-model.number="s.reminder.sendHour"><option v-for="h in 14" :key="h" :value="h + 7">{{ String(h + 7).padStart(2, '0') }}:00</option></select></label>
          <label class="st-row"><span>未綁定改發簡訊</span><input v-model="s.reminder.sms" type="checkbox" class="mac-switch" /></label>
          <label class="st-block"><span>內容（選填）</span><textarea v-model="s.reminder.body" rows="3" maxlength="500" placeholder="{姓名} 您好，提醒您近期有一筆款項即將到期。"></textarea></label>
        </template>
      </div>
      <h3>匯款資訊</h3>
      <div class="st-card"><label class="st-block"><textarea v-model="s.bankInfo" rows="4" maxlength="500" aria-label="匯款資訊" placeholder="銀行、戶名、帳號"></textarea></label></div>
      <h3>AI 助理</h3>
      <div class="st-card"><label class="st-row"><span>使用</span><select class="care-select" v-model="s.aiAgentId"><option :value="null">自動</option><option v-for="a in s.agents" :key="a.id" :value="a.id">{{ a.name }}</option></select></label></div>
      <template v-if="care.boot.value.lineReady">
        <h3>LINE 選單</h3>
        <div class="st-card"><div class="st-row"><span>已綁定客戶顯示「我的家」選單</span><v-progress-circular v-if="menuBusy" indeterminate size="20" width="2" color="#0071e3" /><input v-else type="checkbox" class="mac-switch" :checked="s.menuOn" aria-label="LINE 選單" @click.prevent="toggleMenu" /></div><canvas ref="canvas" width="2500" height="843" class="st-menu"></canvas></div>
      </template>
    </div>
    <template v-if="s" #foot><span class="mac-spacer"></span><button type="button" class="mac-btn" @click="$emit('close')">取消</button><button type="button" class="mac-btn mac-btn--primary" :disabled="saving || (s.reminder.enabled && !s.reminder.offsetDays.length)" @click="save">儲存</button></template>
  </CareSheet>
</template>

<script setup>
import { computed, nextTick, onMounted, ref } from 'vue';
import { useToast } from './careToast';
import CareSheet from './CareSheet.vue';
import LineQuota from './LineQuota.vue';
import { useCare } from './useCare';
import { careErrorText } from './careApi';
import { drawCareMenu } from './menuImage';

const emit = defineEmits(['close']);
const care = useCare();
const toast = useToast();
const s = ref(null);
const error = ref('');
const saving = ref(false);
const menuBusy = ref(false);
const canvas = ref(null);
onMounted(async () => {
  try { s.value = (await care.call('settings')).settings; } catch (e) { error.value = careErrorText(e); return; }
  await nextTick();
  if (canvas.value) drawCareMenu(canvas.value);
});
const dayOptions = computed(() => [...new Set([14, 7, 3, 1, 0, ...s.value.reminder.offsetDays])].sort((a, b) => b - a));
function toggleDay(d) { const list = s.value.reminder.offsetDays; s.value.reminder.offsetDays = list.includes(d) ? list.filter(x => x !== d) : [...list, d]; }
async function save() {
  saving.value = true;
  try { await care.call('settingsSave', { reminder: s.value.reminder, bankInfo: s.value.bankInfo, aiAgentId: s.value.aiAgentId || '' }); toast.success('已儲存'); emit('close'); } catch (e) { toast.error(careErrorText(e)); } finally { saving.value = false; }
}
async function toggleMenu() {
  const on = !s.value.menuOn;
  if (!window.confirm(on ? '已綁定客戶的 LINE 會改顯示這個選單，確定開啟？' : '關閉後恢復官方帳號原本的選單，確定關閉？')) return;
  menuBusy.value = true;
  try {
    const { settings } = await care.call('menu', { on, image: on ? canvas.value.toDataURL('image/jpeg', 0.85) : undefined });
    s.value.menuOn = settings.menuOn;
    toast.success(on ? '已開啟' : '已關閉');
  } catch (e) { toast.error(careErrorText(e)); } finally { menuBusy.value = false; }
}
</script>

<style scoped>
.cs-error { margin: 16px; }
.st { min-height: 100%; padding: 6px 16px 24px; background: #f5f5f7; }
.st h3 { margin: 18px 4px 7px; color: #6e6e73; font-size: 13px; font-weight: 600; }
.st-card { overflow: hidden; border-radius: 12px; background: #fff; box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.08); }
.st-row { display: flex; align-items: center; justify-content: space-between; gap: 14px; min-height: 48px; padding: 8px 14px; }
.st-row + .st-row, .st-row + .st-block { border-top: 1px solid #f0f0f3; }
.st-row select { max-width: 62%; height: 34px; padding: 0 8px; border: 1px solid #d8d8dd; border-radius: 8px; background: #fff; color: #1d1d1f; font: inherit; }
.st-days { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 6px; }
.st-days button { height: 32px; padding: 0 12px; border: 0; border-radius: 16px; background: #eeeef1; color: #3a3a3c; font: inherit; font-weight: 500; cursor: pointer; }
.st-days .is-active { background: #0071e3; color: #fff; }
.st-block { display: block; padding: 11px 14px 13px; }
.st-block > span { display: block; margin-bottom: 6px; }
.st-block textarea { display: block; width: 100%; padding: 9px 12px; border: 1px solid #d8d8dd; border-radius: 9px; background: #fff; color: #1d1d1f; font: inherit; font-size: 16px; line-height: 1.5; resize: vertical; }
.st-menu { display: block; width: calc(100% - 28px); height: auto; margin: 2px 14px 14px; border-radius: 9px; box-shadow: 0 0 0 1px #e2e2e7; }
</style>
