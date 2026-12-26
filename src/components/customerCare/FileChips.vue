<template>
  <div v-if="files?.length" class="fc"><a v-for="f in files" :key="f.id" :href="f.url" target="_blank" rel="noopener" :class="{ 'is-image': f.kind === 'image' }"><img v-if="f.kind === 'image'" :src="f.previewUrl || f.url" :alt="f.name" loading="lazy" /><template v-else><v-icon size="18">mdi-file-document-outline</v-icon>{{ f.name }}</template></a></div>
</template>
<script setup>
defineProps({ files: { type: Array, default: () => [] } });
</script>
<style scoped>
.fc { display: flex; flex-wrap: wrap; gap: 7px; margin-top: 8px; }
.fc a { display: inline-flex; align-items: center; gap: 5px; min-height: 34px; padding: 5px 11px; border-radius: 9px; background: #f1f1f4; color: #1d1d1f; font-size: 13.5px; text-decoration: none; overflow-wrap: anywhere; }
.fc a.is-image { padding: 0; }
.fc img { width: 76px; height: 76px; border-radius: 9px; object-fit: cover; }
</style>
