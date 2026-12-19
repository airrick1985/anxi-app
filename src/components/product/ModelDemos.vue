<template>
  <div class="demos">
    <div class="demos__grid">
      <div v-for="demo in demos" :key="demo.scene" class="demo">
        <a
          class="demo__link"
          :href="`/model.html?scene=${demo.scene}${demo.night ? '&time=night' : ''}`"
          target="_blank"
          rel="noopener"
          :aria-label="`開啟${demo.name}${demo.night ? '夜景' : '日景'}試用（另開分頁）`"
        >
          <div class="demo__preview">
            <img :src="demo.dayImage" width="640" height="790" loading="lazy" alt="" />
            <img :src="demo.nightImage" width="640" height="790" loading="lazy" alt="" :class="{ visible: demo.night }" />
          </div>
          <div class="demo__caption">
            <strong>{{ demo.name }}</strong>
            <span>開啟試用 <v-icon size="17">mdi-arrow-top-right</v-icon></span>
          </div>
        </a>
        <button
          type="button"
          class="demo__toggle"
          :aria-label="`${demo.name}切換至${demo.night ? '日景' : '夜景'}`"
          @click="demo.night = !demo.night"
        >
          <v-icon size="17">{{ demo.night ? 'mdi-weather-sunny' : 'mdi-weather-night' }}</v-icon>
          {{ demo.night ? '看日景' : '看夜景' }}
        </button>
      </div>
    </div>
    <p class="demos__note">免登入，點選模型即可在新分頁操作。</p>
    <a class="demos__line" :href="LINE_URL" target="_blank" rel="noopener">
      <v-icon size="18">mdi-chat-outline</v-icon> 報價請加 LINE 聯繫客服
    </a>
  </div>
</template>

<script setup>
import { ref } from 'vue';
import { LINE_URL } from '@/constants/productModules';
import garden from '@/assets/landing/models/garden.webp';
import gardenNight from '@/assets/landing/models/garden-night.webp';
import water from '@/assets/landing/models/water.webp';
import waterNight from '@/assets/landing/models/water-night.webp';

const demos = ref([
  { scene: 'garden', name: '庭院模型', dayImage: garden, nightImage: gardenNight, night: false },
  { scene: 'water', name: '水景模型', dayImage: water, nightImage: waterNight, night: true },
]);
</script>

<style scoped>
.demos { text-align: center; }
.demos__grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: clamp(10px, 1.5vw, 20px); }
.demo { position: relative; border-radius: 20px; background: #101e36; box-shadow: 0 10px 24px #12264412; }
.demo__link { display: block; color: white; text-decoration: none; border-radius: inherit; overflow: hidden; }
.demo__preview { display: grid; position: relative; }
.demo__preview img { grid-area: 1 / 1; width: 100%; height: auto; }
.demo__preview img + img { opacity: 0; transition: opacity .55s; }
.demo__preview img.visible { opacity: 1; }
.demo__preview::after { content: ''; position: absolute; inset: 78% 0 0; background: linear-gradient(transparent, #101e36); }
.demo__caption {
  display: flex; align-items: center; justify-content: space-between; position: relative;
  padding: 0 7% 18px; margin-top: -4%; line-height: 1.55;
}
.demo__caption strong { font-size: 18px; }
.demo__caption span { display: inline-flex; align-items: center; gap: 4px; color: #c7deff; font-size: 14px; }
.demo__link:hover .demo__caption span { text-decoration: underline; }
.demo__toggle {
  position: absolute; top: 10px; right: 10px; display: flex; align-items: center; gap: 4px;
  background: #fffffff2; color: #122644; font-size: 13px; font-weight: 600;
  padding: 0 12px; min-height: 36px; border-radius: 30px; box-shadow: 0 2px 10px #0b152a19;
}
.demo__toggle:hover { background: white; color: #1f4fd1; }
.demos__note { margin: 18px 0 10px; font-size: 14px; color: #53627a; }
.demos__line {
  display: inline-flex; min-height: 44px; align-items: center; justify-content: center; gap: 8px;
  padding: 0 24px; color: white; background: #087346; font-weight: 600; border-radius: 24px; text-decoration: none;
}
.demos__line:hover { background: #055837; }
.demos :focus-visible { outline: 3px solid #2f6bff; outline-offset: 3px; }
@media (max-width: 530px) {
  .demo { border-radius: 14px; }
  .demo__caption { flex-direction: column; padding-bottom: 12px; gap: 3px; }
  .demo__caption strong { font-size: 16px; }
  .demo__toggle { top: 6px; right: 6px; padding: 0 8px; font-size: 12px; }
}
@media (prefers-reduced-motion: reduce) {
  .demo__preview img + img { transition: none; }
}
</style>
