<template>
  <div v-if="!form" class="text-center pa-6"><v-progress-circular indeterminate size="26" /></div>
  <div v-else class="mac-form avs">
    <div class="mac-form-label">基本</div>
    <div class="mac-form-group">
      <label class="mac-form-row">
        <span class="mac-form-row-label">專用模型</span>
        <select v-model="form.profileId" class="mac-form-input mac-form-select">
          <option :value="null">沿用建案／全域預設</option>
          <option v-for="p in meta.profiles" :key="p.id" :value="p.id" :disabled="!p.enabled">{{ p.label }}</option>
        </select>
      </label>
      <label class="mac-form-row">
        <span class="mac-form-row-label">批次門檻</span>
        <span class="mac-form-input mac-form-unit avs__num"><input v-model.number="form.batchThreshold" type="number" min="1" max="200">筆</span>
      </label>
      <label class="mac-form-row">
        <span class="mac-form-row-label">最多步驟</span>
        <span class="mac-form-input mac-form-unit avs__num"><input v-model.number="form.maxRounds" type="number" min="4" max="30">步</span>
      </label>
      <label class="mac-form-row">
        <span class="mac-form-row-label avs__wide">舊銷控 AI 助理</span>
        <input v-model="form.legacySalesAi" type="checkbox" class="mac-switch avs__switch" aria-label="舊銷控 AI 助理">
      </label>
      <div class="mac-form-row">
        <span class="mac-form-row-label avs__wide">上傳文件歸屬{{ tagNote }}</span>
        <button type="button" class="mac-btn avs__switch" :disabled="tagging" @click="tagFiles">{{ tagging ? '登記中…' : '登記舊文件' }}</button>
      </div>
    </div>

    <div class="mac-form-label">語氣</div>
    <textarea v-model="form.style" class="mac-form-textarea" rows="3" maxlength="2000" aria-label="語氣"></textarea>
    <div class="mac-form-label">補充規則</div>
    <textarea v-model="form.extraRules" class="mac-form-textarea" rows="5" maxlength="4000" aria-label="補充規則"></textarea>

    <div class="mac-form-label">
      快捷問題<span class="mac-spacer"></span>
      <button type="button" class="mac-btn mac-btn--sm" :disabled="form.quickPrompts.length >= 8" @click="form.quickPrompts.push({ label: '', text: '' })">新增</button>
    </div>
    <div class="mac-form-group">
      <div v-for="(q, i) in form.quickPrompts" :key="i" class="avs__prompt">
        <input v-model="q.label" class="mac-form-input avs__plabel" maxlength="20" placeholder="名稱" aria-label="名稱">
        <input v-model="q.text" class="mac-form-input avs__ptext" maxlength="300" placeholder="問題內容" aria-label="問題內容">
        <button type="button" class="mac-icon-btn mac-icon-btn--danger" aria-label="移除" @click="form.quickPrompts.splice(i, 1)"><v-icon size="17">mdi-close</v-icon></button>
      </div>
      <div v-if="!form.quickPrompts.length" class="mac-form-pad mac-form-empty">沒有快捷問題</div>
    </div>

    <template v-for="section in sections" :key="section.key">
      <div class="mac-form-label">
        {{ section.title }}<span class="mac-spacer"></span>
        <span>啟用 {{ section.total - form[section.key].length }}／{{ section.total }}</span>
      </div>
      <div class="mac-form-group">
        <details v-for="g in section.groups" :key="g.domain">
          <summary class="mac-form-row avs__summary">
            <span class="mac-form-row-main mac-form-row-title">{{ g.label }}</span>
            <span class="avs__count">{{ g.items.filter(i => !form[section.key].includes(i.id)).length }}／{{ g.items.length }}</span>
          </summary>
          <label v-for="item in g.items" :key="item.id" class="mac-form-row avs__item">
            <input type="checkbox" class="mac-check" :checked="!form[section.key].includes(item.id)" @change="setEnabled(section.key, item.id, $event.target.checked)">
            <span class="mac-form-row-main">{{ item.label }}</span>
            <span v-if="item.risk === 'high'" class="mac-tag mac-tag--orange">高風險</span>
          </label>
        </details>
        <div v-if="!section.total" class="mac-form-pad mac-form-empty">尚無項目</div>
      </div>
    </template>

    <div class="avs__save">
      <button type="button" class="mac-btn mac-btn--lg" :disabled="!dirty || saving" @click="reset">還原</button>
      <button type="button" class="mac-btn mac-btn--lg mac-btn--primary" :disabled="!dirty || saving" @click="save">儲存</button>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { useAvatarAdmin } from './useAvatarAdmin';

const { meta, run, loadMeta } = useAvatarAdmin();
const form = ref(null);
const saving = ref(false);
const original = ref('');

const dirty = computed(() => !!form.value && JSON.stringify(form.value) !== original.value);

function reset() {
  if (!meta.value) return;
  form.value = JSON.parse(JSON.stringify(meta.value.settings));
  original.value = JSON.stringify(form.value);
}

const grouped = list => Object.values((list || []).reduce((acc, i) => {
  (acc[i.domain] ||= { domain: i.domain, label: i.domainLabel, items: [] }).items.push(i);
  return acc;
}, {}));

const sections = computed(() => [
  { key: 'disabledTools', title: '查詢工具', list: meta.value?.tools },
  { key: 'disabledOperations', title: '修改操作', list: meta.value?.operations },
].map(s => ({ ...s, groups: grouped(s.list), total: s.list?.length || 0 })));

function setEnabled(key, id, enabled) {
  form.value[key] = enabled ? form.value[key].filter(x => x !== id) : [...form.value[key], id];
}

async function save() {
  saving.value = true;
  const r = await run('saveSettings', { settings: form.value }, '已儲存');
  saving.value = false;
  if (!r) return;
  meta.value = { ...meta.value, settings: r.settings };
  reset();
}

const tagging = ref(false);
const tagNote = ref('');
async function tagFiles() {
  tagging.value = true;
  let tagged = 0;
  for (;;) {
    const r = await run('tagFiles');
    if (!r) break;
    tagged += r.tagged;
    tagNote.value = `（已登記 ${tagged} 份${r.conflicts.length ? `，${r.conflicts.length} 份跨建案未登記` : ''}${r.failed ? `，${r.failed} 份讀取失敗` : ''}）`;
    if (!r.remaining || !r.tagged) break;
  }
  tagging.value = false;
}

onMounted(async () => { await loadMeta(true); reset(); });
</script>

<style scoped>
.avs { border-radius: 10px; padding: 0 12px 12px; }
.avs__num { flex: 0 0 110px; margin-left: auto; }
.avs__wide { width: auto; flex: 1; }
.avs__switch { margin-left: auto; }
.avs__prompt { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; padding: 8px 10px; border-bottom: 1px solid #ececf0; }
.avs__plabel { flex: 0 1 130px; min-height: 30px; }
.avs__ptext { flex: 1 1 200px; min-height: 30px; }
.avs__summary { cursor: pointer; border-top: 1px solid #ececf0; }
.avs__summary::before { content: '›'; color: #8e8e93; font-size: 16px; transition: transform 0.12s; }
details[open] > .avs__summary::before { transform: rotate(90deg); }
.avs__count { color: #6e6e73; font-variant-numeric: tabular-nums; }
.avs__item { padding-left: 34px; flex-wrap: nowrap; min-height: 36px; }
.avs__save { position: sticky; bottom: 0; display: flex; justify-content: flex-end; gap: 8px; margin-top: 14px; padding: 10px 0; background: #f5f5f7; }
@media (max-width: 600px) {
  .mac-form-input, .mac-form-textarea, .mac-form-unit input { font-size: 16px; }
  .avs__ptext { order: 3; flex-basis: 100%; }
  .avs__plabel { flex: 1; }
}
</style>
