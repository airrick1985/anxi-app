<!-- LINE 通知設定：每個預約項目一張卡（開關、通知時機、通知人員），改了立即儲存 -->
<template>
  <div class="mac-form bln">
    <div v-if="loading" class="bln-center"><v-progress-circular indeterminate size="28" width="3" color="grey" /></div>
    <div v-else-if="loadError" class="mac-callout mac-callout--error">
      <v-icon size="16">mdi-alert-circle-outline</v-icon><span class="bln-grow">{{ loadError }}</span>
      <button type="button" class="mac-btn mac-btn--sm" @click="load">重試</button>
    </div>
    <div v-else-if="!titles.length" class="bln-center mac-form-empty">尚未建立預約項目</div>
    <div v-else class="bln-grid">
      <section v-for="title in titles" :key="title" class="mac-form-group bln-card" :data-item="title">
        <label class="mac-form-row bln-head">
          <span class="mac-form-row-main bln-title">{{ title }}</span>
          <span v-if="itemOf(title).enabled && !itemOf(title).users.length" class="mac-tag mac-tag--orange">未選人員</span>
          <span v-else-if="itemOf(title).enabled && !itemOf(title).events.length" class="mac-tag mac-tag--orange">未選時機</span>
          <input type="checkbox" class="mac-switch" :checked="itemOf(title).enabled" :aria-label="`${title} LINE 通知`" @change="update(title, { enabled: $event.target.checked })">
        </label>
        <template v-if="itemOf(title).enabled">
          <div class="mac-form-pad">
            <div class="mac-sheet-label">通知時機</div>
            <div class="bln-events">
              <label v-for="event in NOTIFY_EVENTS" :key="event.key" class="bln-event">
                <input type="checkbox" class="mac-check" :checked="itemOf(title).events.includes(event.key)" @change="toggleEvent(title, event.key)">
                <span>{{ event.label }}</span>
              </label>
            </div>
          </div>
          <div class="mac-form-pad">
            <div class="mac-sheet-label">通知人員</div>
            <div class="bln-people">
              <span v-for="key in itemOf(title).users" :key="key" class="mac-token" :class="{ 'bln-token--warn': statusOf(key) }">
                {{ personOf(key).name }}<span v-if="statusOf(key)" class="bln-token-note">{{ statusOf(key) }}</span>
                <button type="button" class="mac-token-x" :aria-label="`移除 ${personOf(key).name}`" @click="update(title, { users: itemOf(title).users.filter(k => k !== key) })"><v-icon size="13">mdi-close</v-icon></button>
              </span>
              <button type="button" class="mac-btn mac-btn--sm" @click="openPicker(title)"><v-icon size="15">mdi-plus</v-icon><span>加入</span></button>
            </div>
          </div>
          <div class="mac-form-pad bln-foot">
            <button v-if="titles.length > 1" type="button" class="mac-btn mac-btn--sm" @click="openCopy(title)">複製到其他項目</button>
            <button type="button" class="mac-btn mac-btn--sm" @click="openTester(title)">測試</button>
          </div>
        </template>
      </section>
    </div>

    <v-dialog v-model="picker.show" max-width="420" scrollable content-class="mac-dialog-fit">
      <v-card class="mac-sheet">
        <div class="mac-sheet-head">
          <span>{{ picker.title }}通知人員</span>
          <button type="button" class="mac-sheet-close" title="關閉" @click="picker.show = false"><v-icon size="18">mdi-close</v-icon></button>
        </div>
        <div v-if="people.length > 8" class="bln-search">
          <v-text-field v-model="picker.keyword" variant="solo" flat density="compact" hide-details clearable placeholder="搜尋姓名" prepend-inner-icon="mdi-magnify" class="mac-vfield mac-vfield--search" />
        </div>
        <v-card-text class="bln-list">
          <div v-if="!people.length" class="bln-center mac-form-empty">這個建案沒有驗屋相關權限的人員</div>
          <div v-else-if="!pickerPeople.length" class="bln-center mac-form-empty">找不到人員</div>
          <label v-for="person in pickerPeople" :key="person.key" class="mac-form-row mac-form-link">
            <input v-model="picker.keys" type="checkbox" class="mac-check" :value="person.key">
            <span class="mac-form-row-main">{{ person.name }}</span>
            <span v-if="statusOf(person.key)" class="mac-tag mac-tag--orange">{{ statusOf(person.key) }}</span>
          </label>
        </v-card-text>
        <div class="mac-sheet-foot">
          <span class="mac-sheet-note">已選 {{ picker.keys.length }} 人</span><span class="mac-spacer" />
          <button type="button" class="mac-btn" @click="picker.show = false">取消</button>
          <button type="button" class="mac-btn mac-btn--primary" @click="applyPicker">完成</button>
        </div>
      </v-card>
    </v-dialog>

    <v-dialog v-model="copy.show" max-width="380" scrollable content-class="mac-dialog-fit">
      <v-card class="mac-sheet">
        <div class="mac-sheet-head">
          <span>將「{{ copy.from }}」的設定複製到</span>
          <button type="button" class="mac-sheet-close" title="關閉" @click="copy.show = false"><v-icon size="18">mdi-close</v-icon></button>
        </div>
        <v-card-text class="bln-list">
          <label v-for="title in titles.filter(t => t !== copy.from)" :key="title" class="mac-form-row mac-form-link">
            <input v-model="copy.targets" type="checkbox" class="mac-check" :value="title">
            <span class="mac-form-row-main">{{ title }}</span>
            <span v-if="itemOf(title).enabled" class="mac-tag">會覆蓋</span>
          </label>
        </v-card-text>
        <div class="mac-sheet-foot">
          <span class="mac-spacer" />
          <button type="button" class="mac-btn" @click="copy.show = false">取消</button>
          <button type="button" class="mac-btn mac-btn--primary" :disabled="!copy.targets.length" @click="applyCopy">複製</button>
        </div>
      </v-card>
    </v-dialog>

    <v-dialog v-model="tester.show" max-width="420" scrollable content-class="mac-dialog-fit" :persistent="tester.sending">
      <v-card class="mac-sheet bln-tester">
        <div class="mac-sheet-head">
          <span>發送「{{ tester.title }}」測試訊息</span>
          <button type="button" class="mac-sheet-close" title="關閉" :disabled="tester.sending" @click="tester.show = false"><v-icon size="18">mdi-close</v-icon></button>
        </div>
        <v-card-text class="bln-list">
          <label v-for="person in testPeople" :key="person.key" class="mac-form-row" :class="person.bound ? 'mac-form-link' : 'bln-disabled'">
            <input v-model="tester.keys" type="checkbox" class="mac-check" :value="person.key" :disabled="!person.bound || tester.sending">
            <span class="mac-form-row-main">{{ person.name }}<template v-if="person.key === self?.key">（自己）</template></span>
            <span v-if="tester.results[person.key]" class="mac-tag" :class="tester.results[person.key].ok ? 'mac-tag--green' : 'mac-tag--orange'">{{ tester.results[person.key].label }}</span>
            <span v-else-if="statusOf(person.key)" class="mac-tag mac-tag--orange">{{ statusOf(person.key) }}</span>
          </label>
        </v-card-text>
        <div class="mac-sheet-foot">
          <span class="mac-sheet-note">已選 {{ tester.keys.length }} 人</span><span class="mac-spacer" />
          <button type="button" class="mac-btn" :disabled="tester.sending" @click="tester.show = false">關閉</button>
          <button type="button" class="mac-btn mac-btn--primary" :disabled="!tester.keys.length || tester.sending" @click="sendTest">{{ tester.sending ? '發送中…' : '發送' }}</button>
        </div>
      </v-card>
    </v-dialog>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { defaultNotifyItem, NOTIFY_EVENTS, notifyCall, TEST_RESULTS } from '@/utils/bookingLineNotify';

const props = defineProps({
  projectId: { type: String, required: true },
  titles: { type: Array, default: () => [] }, // 使用中的預約項目名稱
});
const emit = defineEmits(['message']); // (文字, 顏色)

const loading = ref(true);
const loadError = ref('');
const items = ref({});
const people = ref([]);
const notFriends = ref(new Set());
const self = ref(null); // 目前登入的人，可能不在可選人員內
const picker = reactive({ show: false, title: '', keyword: '', keys: [] });
const copy = reactive({ show: false, from: '', targets: [] });
const tester = reactive({ show: false, title: '', keys: [], sending: false, results: {} });

const errorText = error => error?.message || '連線失敗，請再試一次';
const itemOf = title => items.value[title] || defaultNotifyItem();
const personOf = key => people.value.find(person => person.key === key) || (self.value?.key === key ? self.value : { key, name: key, bound: false });
const statusOf = key => (!personOf(key).bound ? '未綁定' : notFriends.value.has(key) ? '未加好友' : '');
const pickerPeople = computed(() => {
  const keyword = (picker.keyword || '').trim();
  return keyword ? people.value.filter(person => person.name.includes(keyword)) : people.value;
});

async function load() {
  loading.value = true;
  loadError.value = '';
  try {
    const result = await notifyCall('get', props.projectId);
    items.value = result.items || {};
    saved = structuredClone(result.items || {});
    people.value = result.people || [];
    self.value = result.self || null;
    // 好友狀態要逐一向 LINE 查詢，較慢，不擋畫面；查不到就不標示
    notifyCall('reach', props.projectId).then((reach) => { notFriends.value = new Set(reach.notFriends || []); }).catch(() => {});
  } catch (error) {
    loadError.value = errorText(error);
  } finally {
    loading.value = false;
  }
}
onMounted(load);

// 依序儲存：連續點選時合併成最後的內容；失敗時還原成最後一次存成功的樣子
let saved = {};
let running = false;
const dirty = new Set();
async function flush() {
  if (running) return;
  running = true;
  while (dirty.size) {
    const titles = [...dirty];
    dirty.clear();
    const payload = Object.fromEntries(titles.map(title => [title, JSON.parse(JSON.stringify(itemOf(title)))]));
    try {
      await notifyCall('save', props.projectId, { items: payload });
      Object.assign(saved, payload);
    } catch (error) {
      for (const title of titles) {
        dirty.delete(title);
        const { [title]: _failed, ...rest } = items.value;
        items.value = saved[title] ? { ...rest, [title]: structuredClone(saved[title]) } : rest;
      }
      emit('message', `儲存失敗：${errorText(error)}`, 'error');
    }
  }
  running = false;
}

function update(title, patch) {
  items.value = { ...items.value, [title]: { ...itemOf(title), ...patch } };
  dirty.add(title);
  flush();
}

function toggleEvent(title, key) {
  const { events } = itemOf(title);
  update(title, { events: NOTIFY_EVENTS.map(event => event.key).filter(k => (k === key ? !events.includes(k) : events.includes(k))) });
}

function openPicker(title) {
  Object.assign(picker, { show: true, title, keyword: '', keys: [...itemOf(title).users] });
}
function applyPicker() {
  update(picker.title, { users: [...picker.keys] });
  picker.show = false;
}

function openCopy(title) {
  Object.assign(copy, { show: true, from: title, targets: [] });
}
function applyCopy() {
  const source = itemOf(copy.from);
  for (const title of copy.targets) update(title, { enabled: true, events: [...source.events], users: [...source.users] });
  emit('message', `已複製到 ${copy.targets.length} 個項目`, 'success');
  copy.show = false;
}

// 測試：自己＋這個項目的通知人員，勾選後才發
const testPeople = computed(() => [...new Set([self.value?.key, ...itemOf(tester.title).users])].filter(Boolean).map(personOf));
function openTester(title) {
  Object.assign(tester, { show: true, title, keys: self.value?.bound ? [self.value.key] : [], results: {} });
}
async function sendTest() {
  const keys = [...tester.keys];
  tester.sending = true;
  tester.results = {};
  try {
    const { results = [] } = await notifyCall('test', props.projectId, { title: tester.title, keys });
    tester.results = Object.fromEntries(keys.map(key => [key, TEST_RESULTS[results.find(r => r.key === key)?.result] || TEST_RESULTS.failed]));
    const failed = keys.filter(key => !tester.results[key].ok);
    tester.keys = failed;
    if (failed.length) emit('message', `${failed.map(key => personOf(key).name).join('、')} 沒有收到測試訊息`, 'warning');
    else emit('message', `已發送測試訊息給 ${keys.map(key => personOf(key).name).join('、')}`, 'success');
  } catch (error) {
    emit('message', errorText(error), 'error');
  } finally {
    tester.sending = false;
  }
}
</script>

<style scoped>
.bln { margin: -4px; padding: 16px; border-radius: 12px; }
.bln-center { padding: 32px 16px; text-align: center; }
.bln-grow { flex: 1; min-width: 0; }
.bln-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 380px), 1fr)); gap: 14px; align-items: start; }
.bln-head { cursor: pointer; flex-wrap: nowrap; }
.bln-title { font-size: 15px; font-weight: 600; overflow-wrap: anywhere; }
.bln-card > .mac-form-row + .mac-form-pad { border-top: 1px solid #ececf0; }
.bln-events { display: flex; flex-wrap: wrap; gap: 8px 18px; }
.bln-event { display: inline-flex; align-items: center; gap: 6px; min-height: 26px; cursor: pointer; white-space: nowrap; }
.bln-people { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.bln-token--warn { background: rgba(255, 159, 10, 0.16); color: #7a4800; }
.bln-token-note { margin-left: 6px; font-size: 11px; font-weight: 600; }
.bln-foot { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; }
.bln-search { padding: 10px 14px 6px; }
.bln-list { padding: 0 !important; max-height: 56vh; }
.bln-list .mac-form-row { flex-wrap: nowrap; }
.bln-disabled { opacity: 0.6; }
@media (max-width: 600px) {
  .bln { padding: 12px; }
  .bln-event { min-height: 34px; font-size: 14px; }
  .bln-list .mac-form-row { font-size: 15px; }
}
</style>
