<template>
  <div class="d-flex flex-column align-center justify-center w-100 h-100">
    <span>{{ params.displayName }}</span>
    <!-- AG Grid 表頭的欄位拖曳會對 touchstart 呼叫 preventDefault（連表頭內的 input 也會），
         觸控裝置因此收不到 click、開關點了沒反應；在這裡攔下事件，不讓它傳到表頭 -->
    <div
      v-if="!readonly"
      class="d-flex align-center mt-n2"
      @pointerdown.stop
      @mousedown.stop
      @touchstart.stop
      @touchend.stop
    >
      <span class="mr-1 text-caption">全選</span>
      <!-- indeterminate 雙向綁定：點擊時 Vuetify 會清掉，取消後要能設回 -->
      <v-switch
        v-model="checked"
        v-model:indeterminate="indeterminate"
        @update:modelValue="onToggle"
        color="success"
        hide-details
        density="compact"
      ></v-switch>
    </div>
  </div>
</template>

<script>
import { batchUpdateHouseholds } from '@/api';
import { SYNCED_EDIT_SOURCE, readStoredField, writeInChunks } from '@/utils/householdGridEdits';

export default {
  props: { params: { type: Object, required: true } },
  data() {
    return {
      checked: false,
      indeterminate: false,
    };
  },
  computed: {
    // 欄位設為不可編輯（欄位權限「僅檢視」）時不提供全選開關
    readonly() {
      return this.params.column?.getColDef?.().editable === false;
    },
  },
  methods: {
    async onToggle(newValue) {
      if (this.readonly) return;
      const { api, column, displayName } = this.params;
      const field = column.getColDef().field;
      const { notify, confirmBulkChange, writeWithUndo } = this.params.context || {};

      // 只寫入值真的會變的列（以畫面顯示的值判斷，與開關一致）
      const nodes = [];
      api.forEachNode(node => {
        if (!node.data?._docId) return;
        const isOn = api.getCellValue({ rowNode: node, colKey: column }) === true;
        if (isOn !== newValue) nodes.push(node);
      });
      if (nodes.length === 0) {
        this.updateHeaderState();
        return;
      }

      // 頁面有提供確認函式（戶別資料總表）才確認；取消時開關回到原狀態
      if (confirmBulkChange) {
        const ok = await confirmBulkChange({ columns: [{ headerName: displayName, count: nodes.length }] });
        if (!ok) {
          this.updateHeaderState();
          return;
        }
      }

      const updates = nodes.map(node => ({ docId: node.data._docId, data: { [field]: newValue } }));
      try {
        if (writeWithUndo) {
          // 寫入前的原始值（欄位不存在記為 FIELD_MISSING），成功後由頁面記成一步可還原
          const cells = nodes.map(node => ({
            docId: node.data._docId,
            field,
            colId: column.getColId(),
            headerName: displayName,
            unitId: node.data.unitId,
            before: readStoredField(node.data, field),
            after: newValue,
          }));
          await writeWithUndo(updates, cells);
        } else {
          // batchUpdateHouseholds 失敗時不會 throw，而是回傳 { status: 'error' }；writeInChunks 檢查後丟錯
          await writeInChunks(updates, batchUpdateHouseholds);
        }
        // 已寫入，同步畫面用專屬來源，總表的 onCellValueChanged 會略過不再寫入
        nodes.forEach(node => node.setDataValue(column, newValue, SYNCED_EDIT_SOURCE));
        notify?.(`已將 ${nodes.length} 戶的「${displayName}」全部${newValue ? '開啟' : '關閉'}`, 'success');
      } catch (e) {
        console.error('批次更新失敗', e);
        notify?.(`「${displayName}」全選更新失敗：${e.message}`, 'error');
      }
      this.updateHeaderState();
    },
    updateHeaderState() {
      const { api, column } = this.params;
      let trueCount = 0;
      let totalCount = 0;
      api.forEachNode(node => {
        if (node.data) {
          if (api.getCellValue({ rowNode: node, colKey: column }) === true) {
            trueCount++;
          }
          totalCount++;
        }
      });

      if (totalCount === 0) {
        this.checked = false;
        this.indeterminate = false;
      } else if (trueCount === totalCount) {
        this.checked = true;
        this.indeterminate = false;
      } else if (trueCount === 0) {
        this.checked = false;
        this.indeterminate = false;
      } else {
        this.checked = false;
        this.indeterminate = true;
      }
    },
  },
  mounted() {
    this.params.api.addEventListener('modelUpdated', this.updateHeaderState);
    this.updateHeaderState();
  },
  beforeUnmount() {
    this.params.api.removeEventListener('modelUpdated', this.updateHeaderState);
  }
};
</script>
