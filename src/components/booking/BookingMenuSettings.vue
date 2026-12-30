<!-- 預約項目與方式：拖曳排序、展開後設定方式；新增／編輯視窗由批次及系統管理頁開啟 -->
<template>
  <div>
    <div class="bps-head">
      <span class="bps-title">預約項目與方式</span><span class="bps-grow" />
      <button type="button" class="mac-btn mac-btn--primary" @click="$emit('add-item')"><v-icon size="16">mdi-plus</v-icon>新增預約項目</button>
    </div>

    <div class="mac-form-group">
      <div v-if="!items.length" class="bps-off">尚未建立預約項目</div>
      <draggable v-else v-model="items" item-key="title" handle=".bms-drag" :animation="150">
        <template #item="{ element: item, index }">
          <section class="bms-item" :class="{ 'is-open': openTitle === item.title }" :data-item="item.title">
            <div class="bms-head">
              <v-icon size="18" class="bms-drag" title="拖曳排序">mdi-drag-vertical</v-icon>
              <button type="button" class="bms-toggle" :aria-expanded="openTitle === item.title" @click="openTitle = openTitle === item.title ? null : item.title">
                <v-icon size="18">{{ openTitle === item.title ? 'mdi-chevron-down' : 'mdi-chevron-right' }}</v-icon>
                <span class="bms-label">
                  <span class="bms-title">{{ item.title }}</span>
                  <span v-if="activeMethods(item).length" class="bms-count">{{ activeMethods(item).length }} 種方式</span>
                  <span v-else class="mac-tag mac-tag--orange">未設定方式</span>
                </span>
              </button>
              <button type="button" class="mac-icon-btn" title="改名" :aria-label="`${item.title} 改名`" @click="$emit('edit-item', item, index)"><v-icon size="18">mdi-pencil-outline</v-icon></button>
              <button type="button" class="mac-icon-btn mac-icon-btn--danger" title="刪除" :aria-label="`刪除 ${item.title}`" @click="$emit('delete-item', index)"><v-icon size="18">mdi-trash-can-outline</v-icon></button>
            </div>

            <div v-if="openTitle === item.title" class="bms-body">
              <draggable :model-value="activeMethods(item)" item-key="title" handle=".bms-method-drag" :animation="150" class="mac-form-group bms-methods"
                @update:model-value="reorderMethods(item, $event)">
                <template #item="{ element: method, index: methodIndex }">
                  <div class="bms-method" :data-method="method.title">
                    <v-icon size="18" class="bms-drag bms-method-drag" title="拖曳排序">mdi-drag-vertical</v-icon>
                    <div class="bms-method-main">
                      <span class="bms-method-title">{{ method.title }}</span>
                      <span v-if="method.triggerAuthFlow" class="mac-tag mac-tag--orange">需授權</span>
                      <small v-if="method.subOptions?.length">{{ method.subOptions.join('、') }}</small>
                    </div>
                    <button type="button" class="mac-btn mac-btn--sm" @click="$emit('method-fields', method, index, methodIndex)">額外欄位{{ method.customFields?.length ? ` ${method.customFields.length}` : '' }}</button>
                    <button type="button" class="mac-icon-btn" title="編輯" :aria-label="`編輯 ${method.title}`" @click="$emit('edit-method', index, method, methodIndex)"><v-icon size="18">mdi-pencil-outline</v-icon></button>
                    <button type="button" class="mac-icon-btn mac-icon-btn--danger" title="刪除" :aria-label="`刪除 ${method.title}`" @click="$emit('delete-method', index, methodIndex)"><v-icon size="18">mdi-trash-can-outline</v-icon></button>
                  </div>
                </template>
              </draggable>
              <button type="button" class="mac-btn" @click="$emit('add-method', index)"><v-icon size="16">mdi-plus</v-icon>新增方式</button>

              <details v-if="deletedMethods(item).length" class="bms-deleted">
                <summary>已刪除的方式（{{ deletedMethods(item).length }}）</summary>
                <div v-for="(method, i) in deletedMethods(item)" :key="`deleted-${method.title}`" class="bms-deleted-row">
                  <span class="bms-deleted-text">{{ method.title }}<small v-if="method.deletedAt">{{ dateText(method.deletedAt) }} 刪除</small></span>
                  <button type="button" class="mac-btn mac-btn--sm" @click="$emit('restore-method', index, i)">復原</button>
                  <button type="button" class="mac-btn mac-btn--sm mac-btn--danger" @click="$emit('purge-method', index, i)">永久刪除</button>
                </div>
              </details>
            </div>
          </section>
        </template>
      </draggable>
    </div>

    <details v-if="deleted.length" class="mac-form-group bms-deleted bms-deleted--items">
      <summary>已刪除的預約項目（{{ deleted.length }}）</summary>
      <div v-for="(item, i) in deleted" :key="`deleted-${item.title}`" class="bms-deleted-row">
        <span class="bms-deleted-text">{{ item.title }}<small>{{ item.methods?.length || 0 }} 種方式<template v-if="item.deletedAt">，{{ dateText(item.deletedAt) }} 刪除</template></small></span>
        <button type="button" class="mac-btn mac-btn--sm" @click="$emit('restore-item', i)">復原</button>
        <button type="button" class="mac-btn mac-btn--sm mac-btn--danger" @click="$emit('purge-item', i)">永久刪除</button>
      </div>
    </details>
  </div>
</template>

<script setup>
import draggable from 'vuedraggable';

const items = defineModel('items', { type: Array, required: true }); // 使用中的預約項目（排序後由外層併回已刪除的項目）
const openTitle = defineModel('openTitle', { type: String, default: null });
defineProps({ deleted: { type: Array, default: () => [] } });
defineEmits(['add-item', 'edit-item', 'delete-item', 'restore-item', 'purge-item', 'add-method', 'edit-method', 'method-fields', 'delete-method', 'restore-method', 'purge-method']);

// 事件帶的 methodIndex 是「未刪除」清單中的位置，還原與永久刪除則是「已刪除」清單中的位置
const activeMethods = item => (item.methods || []).filter(method => !method.deleted);
const deletedMethods = item => (item.methods || []).filter(method => method.deleted);
const reorderMethods = (item, list) => { item.methods = [...list, ...deletedMethods(item)]; };
const dateText = value => new Date(value).toLocaleDateString('zh-TW');
</script>

<style scoped>
.bms-item + .bms-item { border-top: 1px solid #ececf0; }
.bms-item.is-open { background: #fafafb; }
.bms-head { display: flex; align-items: center; gap: 4px; padding: 0 10px 0 6px; }
.bms-drag { flex-shrink: 0; color: #aeaeb2; cursor: grab; }
.bms-label { display: flex; align-items: center; flex-wrap: wrap; gap: 0 8px; min-width: 0; }
.bms-toggle { display: flex; align-items: center; gap: 8px; flex: 1; min-width: 0; min-height: 44px; padding: 6px 4px; text-align: left; cursor: pointer; }
.bms-toggle > .v-icon { flex-shrink: 0; color: #6e6e73; }
.bms-toggle:focus-visible { outline: 2px solid rgba(0, 113, 227, 0.5); outline-offset: -2px; border-radius: 6px; }
.bms-title { min-width: 0; font-size: 14px; font-weight: 600; line-height: 1.4; overflow-wrap: anywhere; }
.bms-count { color: #6e6e73; font-size: 12px; white-space: nowrap; }
.bms-body { display: grid; justify-items: start; gap: 10px; padding: 2px 14px 14px 34px; }
.bms-methods { width: 100%; }
.bms-methods:empty { display: none; }
.bms-method { display: flex; align-items: center; gap: 6px; min-height: 42px; padding: 6px 10px 6px 6px; background: #fff; }
.bms-method + .bms-method { border-top: 1px solid #ececf0; }
.bms-method-main { display: flex; align-items: center; flex-wrap: wrap; gap: 2px 8px; flex: 1; min-width: 0; }
.bms-method-title { font-size: 13.5px; font-weight: 500; overflow-wrap: anywhere; }
.bms-method-main small { flex-basis: 100%; color: #6e6e73; font-size: 12px; line-height: 1.45; overflow-wrap: anywhere; }
.bms-deleted { width: 100%; color: #6e6e73; font-size: 13px; }
.bms-deleted summary { padding: 6px 2px; cursor: pointer; }
.bms-deleted--items { margin-top: 12px; }
.bms-deleted--items summary { padding: 11px 14px; }
.bms-deleted--items .bms-deleted-row { padding: 7px 14px; }
.bms-deleted-row { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; padding: 7px 2px; border-top: 1px solid #ececf0; }
.bms-deleted-text { flex: 1; min-width: 120px; color: #1d1d1f; overflow-wrap: anywhere; }
.bms-deleted-text small { display: block; color: #6e6e73; font-size: 12px; }
@media (max-width: 600px) {
  .bms-body { padding: 2px 10px 12px; }
  .bms-method { flex-wrap: wrap; }
  .bms-method-main { flex-basis: calc(100% - 28px); }
  .bms-method .mac-btn { margin-left: 24px; margin-right: auto; }
  .mac-icon-btn { width: 36px; height: 36px; }
}
</style>
