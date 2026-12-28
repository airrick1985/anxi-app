<!-- 帳號申請清單：人員管理的「申請」分頁與 LINE 審核頁共用 -->
<template>
  <div class="mac-list arl">
    <button v-for="item in items" :key="item.id" type="button" class="mac-list-row" @click="$emit('open', item)">
      <div class="mac-list-main">
        <div class="mac-list-line1">
          <span class="mac-list-title">{{ item.name }}</span>
          <span v-if="item.status !== 'pending'" class="mac-tag" :class="REQUEST_STATUS[item.status].tag">{{ REQUEST_STATUS[item.status].label }}</span>
          <span class="mac-tag">{{ item.kindLabel }}</span>
        </div>
        <div class="mac-list-meta">{{ item.projectName }}・{{ item.phone }}</div>
        <div class="mac-list-meta">{{ item.status === 'pending' ? `${requestTime(item.submittedAt)} 申請` : `${item.reviewerName} ${requestTime(item.reviewedAt)}` }}</div>
      </div>
      <v-icon size="18" color="#c7c7cc">mdi-chevron-right</v-icon>
    </button>
    <div v-if="!items.length" class="mac-list-empty">{{ emptyText }}</div>
  </div>
</template>

<script setup>
import { REQUEST_STATUS, requestTime } from '@/utils/accountRequest';

defineProps({ items: { type: Array, required: true }, emptyText: { type: String, default: '沒有待審核的申請' } });
defineEmits(['open']);
</script>

<style scoped>
.arl .mac-list-row { align-items: center; }
.arl .mac-list-title { flex: 0 1 auto; }
</style>
