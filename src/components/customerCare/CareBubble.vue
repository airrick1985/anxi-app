<!-- 對話中的一則訊息 -->
<template>
  <div v-if="message.dir === 'sys'" class="cb-sys">{{ message.body.text }}・{{ clockTime(message.at) }}</div>
  <div v-else class="cb" :class="[`is-${message.dir}`, { 'is-grouped': grouped }]">
    <div class="cb-wrap">
      <div v-if="!grouped && message.dir === 'out' && (showName || message.kind === 'notice')" class="cb-name">{{ message.byName }}</div>
      <div class="cb-line">
        <div class="cb-content">
          <div v-if="message.type === 'unsent'" class="cb-box cb-muted">已收回訊息</div>
          <div v-else-if="message.type === 'text'" class="cb-box cb-text"><template v-for="(part, i) in parts" :key="i"><a v-if="part.href" :href="part.href" target="_blank" rel="noopener noreferrer">{{ part.text }}</a><template v-else>{{ part.text }}</template></template></div>
          <div v-else-if="message.type === 'notice'" class="cb-box cb-notice">
            <span class="cb-kicker"><v-icon size="14">mdi-bullhorn-outline</v-icon>{{ message.body.title || '通知' }}</span>
            <span v-if="message.body.text" class="cb-text">{{ message.body.text }}</span>
            <span v-if="message.body.payment" class="cb-pay">
              <span>戶別<b>{{ message.body.unitId }}</b></span><span>期別<b>{{ message.body.payment.period }}</b></span>
              <span v-if="message.body.payment.amount">金額<b>{{ money(message.body.payment.amount) }}</b></span><span v-if="message.body.payment.dueDate">繳款日<b>{{ message.body.payment.dueDate }}</b></span>
            </span>
          </div>
          <button v-else-if="message.type === 'image'" type="button" class="cb-image" aria-label="放大圖片" @click="$emit('image')">
            <img :src="message.asset?.previewUrl || message.asset?.url || message.localUrl" :alt="message.body.name || '圖片'" loading="lazy" />
          </button>
          <video v-else-if="message.type === 'video' && message.asset" class="cb-video" :src="message.asset.url" :poster="message.asset.previewUrl || undefined" controls playsinline preload="metadata"></video>
          <audio v-else-if="message.type === 'audio' && message.asset" class="cb-audio" :src="message.asset.url" controls preload="metadata"></audio>
          <a v-else-if="message.type === 'location'" class="cb-box cb-file" :href="`https://maps.google.com/?q=${message.body.lat},${message.body.lng}`" target="_blank" rel="noopener noreferrer"><v-icon size="26" color="#e0352b">mdi-map-marker</v-icon><span><b>{{ message.body.title || '位置' }}</b><small>{{ message.body.address }}</small></span></a>
          <img v-else-if="message.type === 'sticker'" class="cb-sticker" :src="`https://stickershop.line-scdn.net/stickershop/v1/sticker/${message.body.stickerId}/android/sticker.png`" :alt="message.body.keywords?.[0] || '貼圖'" loading="lazy" />
          <component :is="message.asset ? 'a' : 'div'" v-else class="cb-box cb-file" :href="message.asset?.url" target="_blank" rel="noopener noreferrer">
            <v-icon size="28" :color="fileIcon.color">{{ fileIcon.icon }}</v-icon>
            <span><b>{{ message.asset?.name || message.body.name || '檔案' }}</b><small>{{ message.body.note || (message.asset ? fileSize(message.asset.size) : '') }}<template v-if="message.dir === 'out' && message.asset && message.type === 'file'">・{{ message.asset.openCount ? `已開啟 ${message.asset.openCount} 次` : '未開啟' }}</template></small></span>
          </component>
          <div v-if="message.body.proof" class="cb-proof">
            <span><v-icon size="15">mdi-cash-check</v-icon>{{ message.body.proof.unitId }} {{ message.body.proof.period }} 匯款證明</span>
            <button type="button" class="mac-btn mac-btn--sm" @click="$emit('paid')">標記已繳</button>
          </div>
        </div>
        <span v-if="last || message.status !== 'sent'" class="cb-meta">
          <v-icon v-if="message.status === 'sending'" size="13" class="cb-spin">mdi-loading</v-icon><template v-else-if="message.status !== 'failed'">{{ clockTime(message.at) }}</template>
        </span>
      </div>
      <div v-if="message.status === 'failed'" class="cb-failed">
        <span><v-icon size="15">mdi-alert-circle</v-icon>{{ message.error || '發送失敗' }}</span>
        <button v-if="message.kind !== 'notice'" type="button" class="mac-btn mac-btn--sm" @click="$emit('retry')"><v-icon size="14">mdi-refresh</v-icon>重送</button>
        <button v-if="message.clientId" type="button" class="mac-btn mac-btn--sm" @click="$emit('discard')">移除</button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { clockTime, fileSize, money } from './careApi';

const props = defineProps({ message: { type: Object, required: true }, grouped: Boolean, last: Boolean, showName: Boolean });
defineEmits(['retry', 'discard', 'image', 'paid']);

/** 網址可以點；其他內容一律當純文字 */
const parts = computed(() => String(props.message.body.text || '').split(/(https?:\/\/[^\s<>"']+)/).filter(Boolean).map(text => ({ text, href: /^https?:\/\//.test(text) ? text : null })));
const fileIcon = computed(() => {
  const name = String(props.message.asset?.name || props.message.body.name || '').toLowerCase();
  if (name.endsWith('.pdf')) return { icon: 'mdi-file-pdf-box', color: '#d62d20' };
  if (/\.(xlsx?|csv)$/.test(name)) return { icon: 'mdi-file-excel-box', color: '#1f7a36' };
  if (/\.docx?$/.test(name)) return { icon: 'mdi-file-word-box', color: '#0058b0' };
  return { icon: 'mdi-file-document-outline', color: '#6e6e73' };
});
</script>

<style scoped>
.cb { display: flex; margin-top: 10px; }
.cb.is-grouped { margin-top: 3px; }
.cb.is-out { justify-content: flex-end; }
.cb-wrap { max-width: min(78%, 560px); }
.cb-line { display: flex; align-items: flex-end; gap: 6px; }
.is-out .cb-line { flex-direction: row-reverse; }
.cb-content { min-width: 0; display: flex; flex-direction: column; gap: 5px; }
.is-out .cb-content { align-items: flex-end; }
.cb-name { margin: 0 4px 2px; color: #8e8e93; font-size: 12px; text-align: right; }
.cb-box { padding: 8px 13px; border-radius: 18px; background: #fff; color: #1d1d1f; font-size: 15.5px; line-height: 1.45; }
.is-out .cb-box { background: #0a7cff; color: #fff; }
.is-in:not(.is-grouped) .cb-box { border-top-left-radius: 5px; }
.is-out:not(.is-grouped) .cb-box { border-top-right-radius: 5px; }
.cb-text { white-space: pre-wrap; overflow-wrap: anywhere; }
.cb-text a { color: inherit; text-decoration: underline; text-underline-offset: 2px; }
.is-in .cb-text a { color: #0066cc; }
.cb-muted, .is-out .cb-muted { background: rgba(255, 255, 255, 0.55); color: #8e8e93; font-size: 14px; }
.is-out .cb-notice { display: flex; flex-direction: column; gap: 6px; min-width: 200px; border-radius: 14px; background: #fff; color: #1d1d1f; box-shadow: inset 0 0 0 1px rgba(10, 124, 255, 0.25); }
.cb-kicker { display: flex; align-items: center; gap: 5px; color: #0066cc; font-size: 13px; font-weight: 600; }
.cb-pay { display: grid; gap: 2px; padding-top: 6px; border-top: 1px solid #ececf0; font-size: 13.5px; }
.cb-pay span { display: flex; justify-content: space-between; gap: 16px; color: #6e6e73; }
.cb-pay b { color: #1d1d1f; font-weight: 600; text-align: right; overflow-wrap: anywhere; }
.cb-image { display: block; padding: 0; border: 0; border-radius: 14px; overflow: hidden; background: #dcdde2; cursor: zoom-in; }
.cb-image img { display: block; max-width: min(62vw, 280px); max-height: 340px; min-width: 90px; min-height: 60px; object-fit: cover; }
.cb-video { display: block; max-width: min(66vw, 320px); max-height: 360px; border-radius: 14px; background: #000; }
.cb-audio { width: min(66vw, 280px); }
.cb-sticker { width: 120px; height: 120px; object-fit: contain; }
.cb-file, .is-out .cb-file { display: flex; align-items: center; gap: 10px; min-width: 180px; padding: 11px 14px; border-radius: 14px; background: #fff; color: #1d1d1f; text-decoration: none; }
.cb-file .v-icon { flex-shrink: 0; }
.cb-file b { display: block; font-size: 14.5px; font-weight: 600; line-height: 1.35; overflow-wrap: anywhere; }
.cb-file small { color: #6e6e73; font-size: 12px; }
.cb-proof { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px 12px; padding: 7px 8px 7px 11px; border-radius: 12px; background: #fff; font-size: 13.5px; font-weight: 500; }
.cb-proof span { display: inline-flex; align-items: center; gap: 5px; overflow-wrap: anywhere; }
.cb-proof .v-icon { color: #1f7a36; }
.cb-meta { flex-shrink: 0; min-width: 14px; padding-bottom: 2px; color: #7c7c82; font-size: 11.5px; font-variant-numeric: tabular-nums; }
.cb-spin { animation: cb-spin 1s linear infinite; }
@keyframes cb-spin { to { transform: rotate(360deg); } }
.cb-failed { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 6px; margin-top: 4px; }
.cb-failed span { display: inline-flex; align-items: center; gap: 3px; color: #b3261b; font-size: 13px; font-weight: 500; overflow-wrap: anywhere; }
.cb-sys { margin: 12px 8px; color: #7c7c82; font-size: 12.5px; text-align: center; overflow-wrap: anywhere; }
</style>
