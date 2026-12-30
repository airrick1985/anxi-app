<!-- LOGO：預約頁顯示的圖片與尺寸；授權書的 LOGO 也用這張 -->
<template>
  <div>
    <div class="bps-head">
      <span class="bps-title">LOGO</span><span class="bps-grow" />
      <button type="button" class="mac-btn mac-btn--primary" @click="fileInput.click()"><v-icon size="16">mdi-upload</v-icon>{{ settings.logoUrl ? '更換圖片' : '上傳圖片' }}</button>
      <input ref="fileInput" type="file" accept="image/*" hidden aria-label="選擇 LOGO 圖片" @change="pick">
    </div>
    <div class="mac-form-group">
      <div class="bls-preview">
        <img v-if="settings.logoUrl" :src="settings.logoUrl" :class="['bls-img', `bls-img--${settings.logoSize || 'medium'}`]" alt="LOGO 預覽">
        <span v-else class="mac-form-empty">尚未上傳 LOGO</span>
      </div>
      <div class="mac-form-row bls-size">
        <span class="bps-row-text">顯示尺寸</span>
        <div class="mac-form-seg" role="group" aria-label="顯示尺寸">
          <button v-for="size in SIZES" :key="size.value" type="button" class="mac-form-seg-btn" :class="{ 'is-active': (settings.logoSize || 'medium') === size.value }"
            :aria-pressed="(settings.logoSize || 'medium') === size.value" @click="settings.logoSize = size.value">{{ size.label }}</button>
        </div>
      </div>
    </div>
    <div class="bps-note">建議 1800×500px，1MB 以內</div>
  </div>
</template>

<script setup>
import { ref } from 'vue';

const settings = defineModel('settings', { type: Object, required: true });
const emit = defineEmits(['upload']);
const fileInput = ref(null);
const SIZES = [
  { value: 'small', label: '小' }, { value: 'medium', label: '中' }, { value: 'large', label: '大' },
  { value: 'xlarge', label: '特大' }, { value: 'xxlarge', label: '超大' },
];
function pick(event) {
  emit('upload', event);
  event.target.value = ''; // 可再選同一個檔案
}
</script>

<style scoped>
.bls-preview { display: flex; align-items: center; justify-content: center; min-height: 180px; padding: 16px; background: #fff; }
/* 與預約頁相同的高度與寬度上限 */
.bls-img { width: auto; object-fit: contain; }
.bls-img--small { height: 40px; max-width: min(220px, 60vw); }
.bls-img--medium { height: 56px; max-width: min(300px, 75vw); }
.bls-img--large { height: 80px; max-width: min(400px, 90vw); }
.bls-img--xlarge { height: 110px; max-width: min(520px, 92vw); }
.bls-img--xxlarge { height: 140px; max-width: min(640px, 94vw); }
.bls-size { border-top: 1px solid #ececf0; }
@media (max-width: 600px) {
  .bls-img { max-width: 100% !important; height: auto; }
  .bls-img--small { max-height: 40px; } .bls-img--medium { max-height: 56px; } .bls-img--large { max-height: 80px; } .bls-img--xlarge { max-height: 110px; } .bls-img--xxlarge { max-height: 140px; }
  .bls-size .bps-row-text { flex-basis: 100%; }
  .bls-size .mac-form-seg { display: flex; width: 100%; }
  .bls-size .mac-form-seg-btn { flex: 1; min-width: 0; height: 32px; padding: 0 4px; }
}
</style>
