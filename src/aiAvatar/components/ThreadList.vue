<template>
  <nav class="tl" aria-label="對話紀錄">
    <div class="tl__top">
      <button type="button" class="mac-btn mac-btn--block mac-btn--lg" @click="pick(null)"><v-icon icon="mdi-plus" size="16" />新對話</button>
    </div>
    <div class="tl__list">
      <div v-if="!store.threads.length" class="tl__empty">{{ store.threadsLoaded ? '沒有對話' : '載入中' }}</div>
      <section v-for="group in groups" :key="group.label">
        <h3 class="tl__label">{{ group.label }}</h3>
        <div v-for="t in group.items" :key="t.id" class="tl__row" :class="{ 'is-active': t.id === store.threadId }">
          <form v-if="editing === t.id" class="tl__edit" @submit.prevent="saveRename(t)">
            <input ref="renameInput" v-model="draft" class="tl__input" maxlength="60" aria-label="對話名稱" @keydown.esc="editing = null" @keydown.enter="e => (e.isComposing || e.keyCode === 229) && e.preventDefault()">
            <button type="submit" class="tl__act" aria-label="儲存名稱"><v-icon icon="mdi-check" size="17" /></button>
            <button type="button" class="tl__act" aria-label="取消改名" @click="editing = null"><v-icon icon="mdi-close" size="17" /></button>
          </form>
          <div v-else-if="deleting === t.id" class="tl__edit">
            <span class="tl__confirm">刪除這個對話？</span>
            <button type="button" class="mac-btn mac-btn--danger-fill" @click="remove(t)">刪除</button>
            <button type="button" class="mac-btn" @click="deleting = null">取消</button>
          </div>
          <template v-else>
            <button type="button" class="tl__item" :aria-current="t.id === store.threadId || undefined" @click="pick(t.id)">{{ t.title }}</button>
            <button type="button" class="tl__act tl__act--hover" :aria-label="`改名：${t.title}`" title="改名" @click="startRename(t)"><v-icon icon="mdi-pencil-outline" size="15" /></button>
            <button type="button" class="tl__act tl__act--hover" :aria-label="`刪除：${t.title}`" title="刪除" @click="deleting = t.id; editing = null"><v-icon icon="mdi-trash-can-outline" size="15" /></button>
          </template>
        </div>
      </section>
    </div>
  </nav>
</template>

<script setup>
import { computed, nextTick, ref } from 'vue';
import { useAvatarStore } from '../store';

const emit = defineEmits(['picked']);
const store = useAvatarStore();
const editing = ref(null);
const deleting = ref(null);
const draft = ref('');
const renameInput = ref(null);

const groups = computed(() => {
  const start = new Date(); start.setHours(0, 0, 0, 0);
  const today = start.getTime();
  const yesterday = new Date(today - 1).setHours(0, 0, 0, 0);
  const out = [{ label: '今天', items: [] }, { label: '昨天', items: [] }, { label: '更早', items: [] }];
  for (const t of store.threads) {
    const at = t.updatedAt ? Date.parse(t.updatedAt) : Date.now();
    out[at >= today ? 0 : at >= yesterday ? 1 : 2].items.push(t);
  }
  return out.filter(g => g.items.length);
});

function pick(id) {
  if (id) store.openThread(id); else store.newThread();
  emit('picked');
}
async function startRename(t) {
  editing.value = t.id; deleting.value = null; draft.value = t.title;
  await nextTick();
  renameInput.value?.[0]?.select();
}
async function saveRename(t) {
  const title = draft.value.trim();
  editing.value = null;
  if (!title || title === t.title) return;
  try { await store.renameThread(t.id, title); } catch (e) { store.error = e.message; }
}
async function remove(t) {
  deleting.value = null;
  try { await store.deleteThread(t.id); } catch (e) { store.error = e.message; }
}
</script>

<style scoped>
.tl { display: flex; flex-direction: column; height: 100%; min-height: 0; background: #ececef; }
.tl__top { padding: 10px; }
.tl__list { flex: 1; min-height: 0; overflow-y: auto; padding: 0 6px 12px; }
.tl__empty { padding: 16px; text-align: center; font-size: 12.5px; color: #6e6e73; }
.tl__label { margin: 12px 8px 4px; font-size: 11.5px; font-weight: 600; color: #6e6e73; }
.tl__row { display: flex; align-items: center; gap: 2px; border-radius: 8px; padding-right: 2px; }
.tl__row:hover { background: rgba(0, 0, 0, 0.05); }
.tl__row.is-active { background: rgba(0, 0, 0, 0.09); }
.tl__item { flex: 1; min-width: 0; padding: 8px; border: 0; background: transparent; color: inherit; font: inherit; font-size: 13px; line-height: 1.4; text-align: left; overflow-wrap: anywhere; cursor: pointer; }
.tl__act { display: inline-flex; flex: 0 0 auto; align-items: center; justify-content: center; width: 28px; height: 28px; border: 0; border-radius: 6px; background: transparent; color: #6e6e73; cursor: pointer; }
.tl__act:hover { background: rgba(0, 0, 0, 0.08); color: #1d1d1f; }
@media (hover: hover) {
  .tl__act--hover { opacity: 0; }
  .tl__row:hover .tl__act--hover, .tl__row:focus-within .tl__act--hover { opacity: 1; }
}
.tl__edit { display: flex; flex: 1; flex-wrap: wrap; align-items: center; gap: 4px; padding: 4px; }
.tl__input { flex: 1; min-width: 0; height: 30px; padding: 0 8px; border: 1px solid #0071e3; border-radius: 6px; background: #fff; font: inherit; font-size: 13px; }
.tl__confirm { flex: 1 0 100%; font-size: 12.5px; }
</style>
