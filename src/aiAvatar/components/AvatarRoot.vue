<template>
  <AvatarFab v-if="!store.isOpen && !hideIcon" />
  <AvatarPanel v-if="store.isOpen" />
</template>

<script setup>
// AI 分身外殼：浮動圖示與面板。面板程式碼在第一次開啟時才下載
import { computed, defineAsyncComponent, onBeforeUnmount } from 'vue';
import { useRoute } from 'vue-router';
import { useUiStore } from '@/store/uiStore';
import { useAvatarStore } from '../store';
import AvatarFab from './AvatarFab.vue';

const AvatarPanel = defineAsyncComponent(() => import('./AvatarPanel.vue'));
const store = useAvatarStore();
const uiStore = useUiStore();
const route = useRoute();
const hideIcon = computed(() => uiStore.isParkingEditMode || !!route.meta.hideGlobalMenu);
onBeforeUnmount(() => store.close());
</script>
