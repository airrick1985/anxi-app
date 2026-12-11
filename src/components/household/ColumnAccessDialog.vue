<template>
  <!-- 戶別資料總表欄位權限：具「戶別資料總表管理」者逐人設定各欄位 可編輯／僅檢視／隱藏 -->
  <v-dialog :model-value="modelValue" max-width="860" scrollable persistent content-class="mac-dialog-fit" @keydown.esc="close">
    <v-card class="mac-sheet hca">
      <div class="mac-sheet-head">
        <v-icon size="18">mdi-table-lock</v-icon>
        <span>欄位權限</span>
        <button type="button" class="mac-sheet-close" title="關閉" @click="close"><v-icon size="18">mdi-close</v-icon></button>
      </div>

      <div v-if="loading" class="mac-list-loading">載入中…</div>
      <div v-else-if="loadError" class="hca-state">
        <div class="mac-callout mac-callout--error">{{ loadError }}</div>
        <button type="button" class="mac-btn" @click="load">重試</button>
      </div>
      <div v-else-if="members.length === 0" class="mac-list-empty">沒有可設定的人員</div>

      <div v-else class="mac-form hca-body">
        <!-- 人員：桌機左側清單、手機下拉 -->
        <div class="hca-members">
          <button
            v-for="m in members"
            :key="m.userKey"
            type="button"
            class="hca-member"
            :class="{ 'is-active': m.userKey === selectedKey }"
            @click="selectedKey = m.userKey"
          >
            <span class="hca-member-name">{{ m.name }}</span>
            <span v-if="isDirty(m.userKey)" class="hca-dot" title="尚未儲存"></span>
            <span v-else-if="restrictedCount(m.userKey)" class="mac-tag mac-tag--orange">{{ restrictedCount(m.userKey) }}</span>
          </button>
        </div>
        <select v-model="selectedKey" class="mac-form-input mac-form-select hca-member-select" aria-label="人員">
          <option v-for="m in members" :key="m.userKey" :value="m.userKey">
            {{ m.name }}{{ isDirty(m.userKey) ? '（未儲存）' : restrictedCount(m.userKey) ? `（${restrictedCount(m.userKey)}）` : '' }}
          </option>
        </select>

        <div v-if="selectedKey" class="hca-columns">
          <div class="hca-tools">
            <select class="mac-form-input mac-form-select" aria-label="複製自" :value="''" @change="copyFrom($event)">
              <option value="" disabled>複製自…</option>
              <option v-for="m in copySources" :key="m.userKey" :value="m.userKey">{{ m.name }}</option>
            </select>
            <span class="mac-spacer"></span>
            <button type="button" class="mac-btn mac-btn--sm" @click="setAll(null, ACCESS_EDIT)">全部可編輯</button>
            <button type="button" class="mac-btn mac-btn--sm" @click="setAll(null, ACCESS_READ)">全部僅檢視</button>
          </div>

          <template v-for="g in groups" :key="g.key">
            <div class="mac-form-label">
              <span>{{ g.label }}</span>
              <span class="mac-spacer"></span>
              <select class="mac-form-input mac-form-select hca-group-select" :aria-label="`${g.label}整組設為`" :value="''" @change="setGroup(g, $event)">
                <option value="" disabled>整組設為…</option>
                <option :value="ACCESS_EDIT">可編輯</option>
                <option :value="ACCESS_READ">僅檢視</option>
                <option :value="ACCESS_HIDDEN">隱藏</option>
              </select>
            </div>
            <div class="mac-form-group">
              <div v-for="col in g.items" :key="col.key" class="mac-form-row hca-row">
                <span class="mac-form-row-main hca-col-name">{{ col.label }}</span>
                <span v-if="col.locked" class="hca-fixed">固定顯示</span>
                <div v-else class="mac-form-seg" role="radiogroup" :aria-label="col.label">
                  <button
                    v-for="opt in optionsOf(col)"
                    :key="opt.value"
                    type="button"
                    role="radio"
                    class="mac-form-seg-btn"
                    :class="{ 'is-active': draft[col.key] === opt.value, [`hca-seg--${opt.value}`]: draft[col.key] === opt.value }"
                    :aria-checked="draft[col.key] === opt.value"
                    @click="setLevel(col.key, opt.value)"
                  >{{ opt.label }}</button>
                </div>
              </div>
            </div>
          </template>
        </div>
      </div>

      <div class="mac-sheet-foot">
        <span v-if="saveError" class="hca-save-error">{{ saveError }}</span>
        <span class="mac-spacer"></span>
        <button type="button" class="mac-btn" :disabled="saving" @click="close">{{ dirtyKeys.length ? '取消' : '關閉' }}</button>
        <button type="button" class="mac-btn mac-btn--primary" :disabled="saving || dirtyKeys.length === 0" @click="save">
          {{ saving ? '儲存中…' : '儲存' }}
        </button>
      </div>
    </v-card>
  </v-dialog>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { getHouseholdColumnAccess, saveHouseholdColumnAccess } from '@/api';
import {
  ACCESS_EDIT, ACCESS_READ, ACCESS_HIDDEN, buildAccessEntry, levelsFromEntry, parseAccessEntry, sameAccessEntry,
} from '@/utils/householdColumnAccess';

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  projectId: { type: String, required: true },
  userKey: { type: String, required: true },
  // [{ key, label, items: [{ key, label, canEdit, locked }] }]
  groups: { type: Array, default: () => [] },
});
const emit = defineEmits(['update:modelValue', 'saved']);

const OPTIONS = [
  { value: ACCESS_EDIT, label: '可編輯' },
  { value: ACCESS_READ, label: '僅檢視' },
  { value: ACCESS_HIDDEN, label: '隱藏' },
];
// 本來就不能編輯的欄位只有 僅檢視／隱藏
const optionsOf = (col) => (col.canEdit ? OPTIONS : OPTIONS.filter(o => o.value !== ACCESS_EDIT));

const loading = ref(false);
const loadError = ref('');
const saving = ref(false);
const saveError = ref('');
const members = ref([]);
const savedAccess = ref({}); // userKey → { readonly, hidden }
const drafts = ref({}); // userKey → { colKey: level }（點到的人才建立）
const selectedKey = ref('');

const columns = computed(() => props.groups.flatMap(g => g.items));
const draft = computed(() => drafts.value[selectedKey.value] || {});
const copySources = computed(() => members.value.filter(m => m.userKey !== selectedKey.value));

const ensureDraft = (userKey) => {
  if (!userKey || drafts.value[userKey]) return;
  drafts.value = { ...drafts.value, [userKey]: levelsFromEntry(savedAccess.value[userKey], columns.value) };
};
watch(selectedKey, ensureDraft);

const entryOf = (userKey) => (drafts.value[userKey] ? buildAccessEntry(drafts.value[userKey], columns.value) : null);
const isDirty = (userKey) => !!drafts.value[userKey] && !sameAccessEntry(entryOf(userKey), currentSaved(userKey));
const dirtyKeys = computed(() => members.value.map(m => m.userKey).filter(isDirty));

// 已儲存的設定只看目前還存在的欄位（已刪除的自訂欄位不算差異）
function currentSaved(userKey) {
  return buildAccessEntry(levelsFromEntry(savedAccess.value[userKey], columns.value), columns.value);
}

const restrictedCount = (userKey) => {
  const entry = drafts.value[userKey] ? entryOf(userKey) : currentSaved(userKey);
  const parsed = parseAccessEntry(entry);
  return parsed.readonly.size + parsed.hidden.size;
};

const updateDraft = (patch) => {
  drafts.value = { ...drafts.value, [selectedKey.value]: { ...draft.value, ...patch } };
};
const setLevel = (key, level) => updateDraft({ [key]: level });

const levelFor = (col, level) => {
  if (col.locked) return null;
  if (level === ACCESS_EDIT && !col.canEdit) return ACCESS_READ;
  return level;
};
const setAll = (group, level) => {
  const patch = {};
  for (const col of (group ? group.items : columns.value)) {
    const next = levelFor(col, level);
    if (next) patch[col.key] = next;
  }
  updateDraft(patch);
};
const setGroup = (group, event) => {
  setAll(group, event.target.value);
  event.target.value = '';
};
const copyFrom = (event) => {
  const sourceKey = event.target.value;
  event.target.value = '';
  if (!sourceKey) return;
  const source = drafts.value[sourceKey] || levelsFromEntry(savedAccess.value[sourceKey], columns.value);
  updateDraft({ ...source });
};

async function load() {
  loading.value = true;
  loadError.value = '';
  saveError.value = '';
  drafts.value = {};
  try {
    const result = await getHouseholdColumnAccess({ userKey: props.userKey, projectId: props.projectId });
    members.value = Array.isArray(result?.members) ? result.members : [];
    savedAccess.value = result?.access || {};
    const keep = members.value.some(m => m.userKey === selectedKey.value);
    selectedKey.value = keep ? selectedKey.value : (members.value[0]?.userKey || '');
    ensureDraft(selectedKey.value);
  } catch (e) {
    loadError.value = e?.message || '載入失敗';
  } finally {
    loading.value = false;
  }
}

watch(() => props.modelValue, (open) => { if (open) load(); }, { immediate: true });

const close = () => {
  if (saving.value) return;
  emit('update:modelValue', false);
};

async function save() {
  if (saving.value || dirtyKeys.value.length === 0) return;
  saving.value = true;
  saveError.value = '';
  try {
    const entries = dirtyKeys.value.map(targetUserKey => ({ targetUserKey, access: entryOf(targetUserKey) }));
    const result = await saveHouseholdColumnAccess({ userKey: props.userKey, projectId: props.projectId, entries });
    savedAccess.value = result?.access || {};
    emit('saved', savedAccess.value);
    emit('update:modelValue', false);
  } catch (e) {
    saveError.value = e?.message || '儲存失敗';
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.hca-body {
  display: grid;
  grid-template-columns: 200px minmax(0, 1fr);
  height: min(70vh, 680px);
  min-height: 0;
}
.hca-state { display: flex; flex-direction: column; align-items: flex-start; gap: 10px; padding: 16px; }
.hca-members {
  overflow-y: auto;
  padding: 8px;
  background: #ececf0;
  border-right: 1px solid rgba(0, 0, 0, 0.08);
}
.hca-member {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  min-height: 32px;
  padding: 5px 10px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: #1d1d1f;
  font-family: inherit;
  font-size: 13px;
  text-align: left;
  cursor: pointer;
}
.hca-member:hover { background: rgba(0, 0, 0, 0.05); }
.hca-member.is-active { background: #0071e3; color: #fff; }
.hca-member-name { flex: 1 1 auto; min-width: 0; overflow-wrap: anywhere; }
.hca-dot { width: 8px; height: 8px; flex-shrink: 0; border-radius: 50%; background: #ff9f0a; }
.hca-member.is-active .mac-tag { --mac-tag-bg: rgba(255, 255, 255, 0.25); --mac-tag-color: #fff; }
.hca-member-select { display: none; }

.hca-columns { overflow-y: auto; padding: 12px 16px 16px; }
.hca-tools { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.hca-tools .mac-form-select, .hca-group-select { flex: 0 0 auto; width: auto; max-width: 180px; }
.hca-group-select { height: 24px; font-size: 12px; font-weight: 400; }
.hca-row { min-height: 40px; }
.hca-col-name { font-weight: 500; overflow-wrap: anywhere; }
.hca-fixed { color: #8e8e93; font-size: 12px; white-space: nowrap; }
.mac-form-seg { flex-shrink: 0; }
.mac-form-seg-btn.hca-seg--read { color: #b86a00; }
.mac-form-seg-btn.hca-seg--hidden { color: #b3261b; }
.hca-save-error { color: #b3261b; font-size: 12.5px; overflow-wrap: anywhere; }

@media (max-width: 700px) {
  .hca-body { display: flex; flex-direction: column; height: min(74vh, 680px); }
  .hca-members { display: none; }
  .hca-member-select { display: block; flex: 0 0 auto; width: auto; margin: 12px 12px 0; }
  .hca-columns { flex: 1 1 auto; min-height: 0; padding: 10px 12px 14px; }
  .hca-row { flex-wrap: nowrap; }
  .mac-form-seg-btn { padding: 0 8px; }
}
</style>
