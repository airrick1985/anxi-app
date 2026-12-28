<template>
  <div>
    <FilterBar :filters="filters" :projects="meta?.projects" :loading="loading" @search="load()" />

    <div class="mac-list">
      <button v-for="t in items" :key="t.id" type="button" class="mac-list-row avt__row" @click="open(t)">
        <span class="mac-list-main">
          <span class="avt__title">{{ t.title }}<span v-if="t.deleted" class="mac-tag mac-tag--red">本人已移除</span></span>
          <span class="avt__meta">{{ [t.userName, t.projectName, `${t.messageCount} 則`, dateTime(t.updatedAt)].filter(Boolean).join('・') }}</span>
        </span>
        <v-icon size="18" class="avt__go">mdi-chevron-right</v-icon>
      </button>
    </div>
    <div v-if="loading" class="text-center pa-4"><v-progress-circular indeterminate size="24" /></div>
    <div v-else-if="!items.length" class="avt__empty">{{ cursor ? '這一段沒有符合的對話' : '沒有對話' }}</div>
    <div v-if="cursor && !loading" class="text-center pa-3"><button type="button" class="mac-btn" @click="load(true)">載入更多</button></div>

    <v-dialog v-model="visible" max-width="860" scrollable content-class="mac-dialog-fit">
      <v-card class="mac-sheet">
        <div class="mac-sheet-head">
          <span class="avt__head">{{ current?.title }}<span class="avt__meta">{{ [current?.userName, current?.projectName].filter(Boolean).join('・') }}</span></span>
          <span v-if="current?.deleted" class="mac-tag mac-tag--red">本人已移除</span>
          <button type="button" class="mac-sheet-close" aria-label="關閉" @click="visible = false"><v-icon size="18">mdi-close</v-icon></button>
        </div>
        <v-card-text class="avt__body">
          <div v-if="messages === null" class="text-center pa-6"><v-progress-circular indeterminate size="24" /></div>
          <MessageList v-else :messages="messages" />
        </v-card-text>
      </v-card>
    </v-dialog>
  </div>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import FilterBar from './FilterBar.vue';
import MessageList from './MessageList.vue';
import { dateTime, useAvatarAdmin, useCursorList } from './useAvatarAdmin';

const { meta, run, loadMeta } = useAvatarAdmin();
const { filters, items, cursor, loading, load } = useCursorList('listThreads', 'threads', { person: '', projectId: '', from: '', to: '', keyword: '' });

const visible = ref(false);
const current = ref(null);
const messages = ref(null);

async function open(t) {
  current.value = t;
  messages.value = null;
  visible.value = true;
  const r = await run('getThread', { threadId: t.id });
  if (current.value?.id !== t.id) return;
  if (r) messages.value = r.messages;
  else visible.value = false;
}

onMounted(() => { loadMeta(); load(); });
</script>

<style scoped>
.avt__row { align-items: center; text-align: left; cursor: pointer; }
.avt__title { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; font-weight: 600; font-size: 14px; overflow-wrap: anywhere; }
.avt__meta { display: block; font-size: 12px; font-weight: 400; color: #6e6e73; }
.avt__go { color: #c7c7cc; margin-left: auto; }
.avt__empty { text-align: center; color: #8e8e93; padding: 24px; }
.avt__head { min-width: 0; overflow-wrap: anywhere; padding: 6px 0; }
.avt__body { background: #f5f5f7; padding: 14px !important; min-height: 200px; }
</style>
