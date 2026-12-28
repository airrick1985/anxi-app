<template>
  <div>
    <div class="avk__bar">
      <input v-model.trim="keyword" class="mac-form-input avk__find" placeholder="標題、分類" aria-label="篩選">
      <button type="button" class="mac-btn" @click="openTest"><v-icon size="16">mdi-magnify</v-icon>搜尋測試</button>
      <button type="button" class="mac-btn mac-btn--primary" @click="edit()"><v-icon size="16">mdi-plus</v-icon>新增</button>
    </div>

    <div class="mac-list">
      <div v-for="k in shown" :key="k.id" class="mac-list-row avk__row">
        <input type="checkbox" class="mac-switch" :checked="k.enabled" :aria-label="`啟用 ${k.title}`" @change="toggle(k, $event.target.checked)">
        <button type="button" class="avk__main" :class="{ 'is-off': !k.enabled }" @click="edit(k)">
          <span class="avk__title">{{ k.title }}<span v-if="k.category" class="mac-tag mac-tag--blue">{{ k.category }}</span></span>
          <span class="avk__meta">{{ scope(k) }}</span>
          <span class="avk__meta">{{ [k.updatedBy, dateTime(k.updatedAt)].filter(Boolean).join('・') }}</span>
        </button>
        <button type="button" class="mac-icon-btn mac-icon-btn--danger" :aria-label="`刪除 ${k.title}`" @click="removing = k"><v-icon size="17">mdi-trash-can-outline</v-icon></button>
      </div>
    </div>
    <div v-if="loading" class="text-center pa-4"><v-progress-circular indeterminate size="24" /></div>
    <div v-else-if="!shown.length" class="avk__empty">沒有資料</div>

    <v-dialog :model-value="!!form" max-width="760" scrollable persistent content-class="mac-dialog-fit">
      <v-card v-if="form" class="mac-sheet">
        <div class="mac-sheet-head">
          <span>{{ form.id ? '編輯' : '新增' }}公司知識</span>
          <button type="button" class="mac-sheet-close" aria-label="關閉" @click="form = null"><v-icon size="18">mdi-close</v-icon></button>
        </div>
        <v-card-text class="pa-0">
          <div class="mac-sheet-section">
            <div class="mac-sheet-label">標題</div>
            <input v-model="form.title" class="mac-form-input avk__full" maxlength="100" aria-label="標題">
            <div class="mac-sheet-label mt-3">分類</div>
            <input v-model="form.category" class="mac-form-input avk__full" maxlength="40" list="avk-categories" aria-label="分類">
            <datalist id="avk-categories"><option v-for="c in categories" :key="c" :value="c" /></datalist>
            <div class="mac-sheet-label mt-3">適用建案</div>
            <v-select v-model="form.projectIds" :items="meta?.projects || []" item-title="name" item-value="id" multiple chips closable-chips variant="solo" flat density="compact" class="mac-vfield" :menu-props="{ contentClass: 'mac-menu' }" placeholder="全部" hide-details />
            <div class="mac-sheet-label mt-3">適用角色</div>
            <v-select v-model="form.roles" :items="meta?.roles || []" multiple chips closable-chips variant="solo" flat density="compact" class="mac-vfield" :menu-props="{ contentClass: 'mac-menu' }" placeholder="全部" hide-details />
            <div class="mac-sheet-label mt-3">內容<span class="avk__count">{{ form.content.length.toLocaleString() }}</span></div>
            <textarea v-model="form.content" class="mac-form-textarea" rows="12" maxlength="100000" aria-label="內容"></textarea>
          </div>
        </v-card-text>
        <div class="mac-sheet-foot">
          <label class="avk__enabled"><input v-model="form.enabled" type="checkbox" class="mac-check">啟用</label>
          <span class="mac-spacer"></span>
          <button type="button" class="mac-btn" @click="form = null">取消</button>
          <button type="button" class="mac-btn mac-btn--primary" :disabled="saving || !form.title.trim() || !form.content.trim()" @click="save">儲存</button>
        </div>
      </v-card>
    </v-dialog>

    <v-dialog :model-value="!!removing" max-width="360" @update:model-value="removing = null">
      <v-card v-if="removing" class="mac-sheet">
        <div class="mac-sheet-head">刪除資料</div>
        <div class="mac-sheet-section avk__confirm">{{ removing.title }}</div>
        <div class="mac-sheet-foot">
          <span class="mac-spacer"></span>
          <button type="button" class="mac-btn" @click="removing = null">取消</button>
          <button type="button" class="mac-btn mac-btn--danger-fill" :disabled="saving" @click="remove">刪除</button>
        </div>
      </v-card>
    </v-dialog>

    <v-dialog v-model="testing" max-width="720" scrollable content-class="mac-dialog-fit">
      <v-card class="mac-sheet">
        <div class="mac-sheet-head">
          <span>搜尋測試</span>
          <button type="button" class="mac-sheet-close" aria-label="關閉" @click="testing = false"><v-icon size="18">mdi-close</v-icon></button>
        </div>
        <v-card-text class="pa-0">
          <form class="mac-sheet-section avk__test" @submit.prevent="runTest">
            <input v-model.trim="test.query" class="mac-form-input avk__query" placeholder="問題" aria-label="問題">
            <select v-model="test.projectId" class="mac-form-input mac-form-select" aria-label="建案">
              <option value="">不指定建案</option>
              <option v-for="p in meta?.projects || []" :key="p.id" :value="p.id">{{ p.name }}</option>
            </select>
            <select v-model="test.role" class="mac-form-input mac-form-select" aria-label="角色">
              <option value="">無角色</option>
              <option v-for="r in meta?.roles || []" :key="r" :value="r">{{ r }}</option>
            </select>
            <button type="submit" class="mac-btn mac-btn--primary" :disabled="!test.query">搜尋</button>
          </form>
          <div v-if="hits" class="mac-sheet-section">
            <div v-if="!hits.length" class="avk__empty">沒有符合的資料</div>
            <div v-for="(h, i) in hits" :key="i" class="avk__hit">
              <div class="avk__title">{{ i + 1 }}. {{ h.title }}<span v-if="h.category" class="mac-tag mac-tag--blue">{{ h.category }}</span></div>
              <div class="avk__snippet">{{ h.content.slice(0, 160) }}</div>
            </div>
          </div>
        </v-card-text>
      </v-card>
    </v-dialog>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { dateTime, useAvatarAdmin } from './useAvatarAdmin';

const { meta, run, loadMeta } = useAvatarAdmin();
const entries = ref([]);
const loading = ref(false);
const saving = ref(false);
const keyword = ref('');
const form = ref(null);
const removing = ref(null);
const testing = ref(false);
const test = reactive({ query: '', projectId: '', role: '' });
const hits = ref(null);

const shown = computed(() => {
  const k = keyword.value.toLowerCase();
  return entries.value.filter(e => !k || `${e.title} ${e.category}`.toLowerCase().includes(k));
});
const categories = computed(() => [...new Set(entries.value.map(e => e.category).filter(Boolean))]);

const scope = k => {
  const names = k.projectIds.map(id => meta.value?.projects.find(p => p.id === id)?.name || id);
  return `${names.join('、') || '全部建案'}・${k.roles.join('、') || '全部角色'}`;
};

async function load() {
  loading.value = true;
  const r = await run('listKnowledge');
  if (r) entries.value = r.entries;
  loading.value = false;
}

async function edit(k) {
  if (!k) { form.value = { title: '', category: '', content: '', projectIds: [], roles: [], enabled: true }; return; }
  const r = await run('getKnowledge', { id: k.id });
  if (!r) return;
  const { id, title, category, content, projectIds, roles, enabled } = r.entry;
  form.value = { id, title, category, content, projectIds: [...projectIds], roles: [...roles], enabled };
}

async function save() {
  saving.value = true;
  const ok = await run('saveKnowledge', { entry: form.value }, '已儲存');
  saving.value = false;
  if (ok) { form.value = null; load(); }
}

async function toggle(k, enabled) {
  await run('saveKnowledge', { entry: { id: k.id, enabled } }, enabled ? '已啟用' : '已停用');
  load();
}

async function remove() {
  saving.value = true;
  const ok = await run('deleteKnowledge', { id: removing.value.id }, '已刪除');
  saving.value = false;
  if (ok) { removing.value = null; load(); }
}

function openTest() { hits.value = null; testing.value = true; }

async function runTest() {
  const r = await run('testKnowledge', { query: test.query, projectId: test.projectId, roles: test.role ? [test.role] : [] });
  if (r) hits.value = r.hits;
}

onMounted(() => { loadMeta(); load(); });
</script>

<style scoped>
.avk__bar { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 12px; }
.avk__find { flex: 1 1 160px; max-width: 280px; margin-right: auto; }
.avk__row { align-items: center; gap: 12px; }
.avk__main { flex: 1; min-width: 0; border: 0; background: none; text-align: left; cursor: pointer; font: inherit; color: inherit; }
.avk__main.is-off { opacity: 0.5; }
.avk__title { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; font-weight: 600; font-size: 14px; overflow-wrap: anywhere; }
.avk__meta { display: block; font-size: 12px; color: #6e6e73; overflow-wrap: anywhere; }
.avk__empty { text-align: center; color: #8e8e93; padding: 24px; }
.avk__full { width: 100%; height: 34px; flex: none; }
.avk__count { float: right; font-weight: 400; }
.avk__enabled { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; }
.avk__confirm { font-size: 14px; overflow-wrap: anywhere; }
.avk__test { display: flex; flex-wrap: wrap; gap: 8px; }
.avk__query { flex: 1 1 100%; height: 32px; }
.avk__test select { flex: 1 1 130px; height: 30px; }
.avk__hit { padding: 8px 0; border-bottom: 1px solid #ececf0; }
.avk__snippet { font-size: 12.5px; color: #6e6e73; white-space: pre-wrap; overflow-wrap: anywhere; }
@media (max-width: 600px) { .avk__find, .avk__query, .avk__test select, .avk__full { font-size: 16px; } }
</style>
