<template>
  <v-dialog :model-value="modelValue" max-width="460px" persistent @update:model-value="$emit('update:modelValue', $event)">
    <v-card>
      <v-card-title class="bg-warning text-white d-flex align-center">
        <v-icon start>mdi-calendar-alert</v-icon>
        {{ title }}
      </v-card-title>
      <v-card-text class="pt-4">
        <div class="text-subtitle-1 font-weight-bold mb-2">{{ batchLabel }}</div>
        <v-list density="compact" class="pa-0">
          <v-list-item v-for="issue in issues" :key="issue.key" class="px-0">
            <template #prepend>
              <v-icon :color="issue.color">{{ ISSUE_ICONS[issue.key] || 'mdi-alert-outline' }}</v-icon>
            </template>
            <v-list-item-title class="font-weight-bold text-wrap">{{ issue.text }}</v-list-item-title>
            <div v-if="issue.items.length" class="d-flex flex-wrap ga-1 mt-1">
              <v-chip v-for="name in issue.items" :key="name" size="small" label variant="tonal" :color="issue.color">
                {{ name }}
              </v-chip>
            </div>
          </v-list-item>
        </v-list>
      </v-card-text>
      <v-card-actions class="bg-grey-lighten-5">
        <v-spacer></v-spacer>
        <template v-if="mode === 'info'">
          <v-btn variant="text" @click="close">關閉</v-btn>
          <v-btn color="primary" variant="flat" prepend-icon="mdi-pencil" @click="$emit('edit')">前往設定</v-btn>
        </template>
        <template v-else>
          <v-btn variant="text" @click="close">{{ mode === 'save' ? '回去設定' : '取消' }}</v-btn>
          <v-btn color="warning" variant="flat" @click="$emit('confirm')">
            {{ mode === 'save' ? '仍要儲存' : '仍要開放' }}
          </v-btn>
        </template>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script setup>
import { computed } from 'vue';

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  // info：列表點開查看；save：儲存批次前確認；open：手動開放前確認
  mode: { type: String, default: 'info' },
  batchLabel: { type: String, default: '' },
  issues: { type: Array, default: () => [] },
});
const emit = defineEmits(['update:modelValue', 'confirm', 'edit']);

const ISSUE_ICONS = {
  empty: 'mdi-calendar-remove-outline',
  none: 'mdi-calendar-question',
  full: 'mdi-calendar-check-outline',
  past: 'mdi-calendar-clock-outline',
  noUnits: 'mdi-home-alert-outline',
};

const title = computed(() => ({
  save: '儲存前確認名額',
  open: '開放前確認名額',
}[props.mode] || '名額提醒'));

const close = () => emit('update:modelValue', false);
</script>
