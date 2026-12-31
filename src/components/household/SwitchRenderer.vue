<template>
  <div class="d-flex justify-center align-center w-100 h-100" @click.stop>
    <v-switch
      :model-value="params.value"
      :disabled="readonly"
      @update:modelValue="toggleValue"
      color="success"
      inset
      hide-details
      density="compact"
    ></v-switch>
  </div>
</template>

<script>
export default {
  gridCellType: 'switch', // 表格（components/macGrid）看到這個標記就用自己的輕量開關，不掛這個元件
  props: { params: { type: Object, required: true } },
  computed: {
    // 欄位設為不可編輯（欄位權限「僅檢視」）時只顯示狀態；setValue 不受 editable 限制，要在這裡擋
    readonly() {
      return this.params.colDef?.editable === false;
    },
  },
  methods: {
    // 當 switch 被點擊時，直接更新表格的資料
    toggleValue(newValue) {
      if (this.readonly) return;
      // 呼叫表格的 API 來設定新值，這會觸發 onCellValueChanged
      this.params.setValue(newValue);
    },
  },
};
</script>
