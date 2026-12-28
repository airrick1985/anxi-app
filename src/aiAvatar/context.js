// AI 分身：目前畫面脈絡。頁面在 setup 呼叫 useAiContext，讓使用者可以直接說「把這戶改成小訂」。
//   useAiContext(() => ({ projectId, page: '銷控系統', details: { 目前戶別: 'A-3', 篩選: 'A 棟' } }));
// - 回傳 null 代表目前沒有要提供的內容；後掛載的（例如開啟的戶別視窗）優先，卸載時自動移除
// - details 只放畫面上看得到的重點（中文鍵），不要放整份清單
import { computed, onActivated, onBeforeUnmount, onDeactivated, shallowReactive } from 'vue';

const providers = shallowReactive([]);

export function useAiContext(getter) {
  const entry = { getter };
  const add = () => { if (!providers.includes(entry)) providers.push(entry); };
  const remove = () => { const i = providers.indexOf(entry); if (i >= 0) providers.splice(i, 1); };
  add();
  onActivated(add);
  onDeactivated(remove);
  onBeforeUnmount(remove);
}

function read(entry) {
  try { return entry.getter() || null; } catch { return null; }
}

/** 由下而上合併：最上層的 projectId／page 優先，details 全部合併 */
export const screenContext = computed(() => {
  const layers = providers.map(read).filter(Boolean);
  if (!layers.length) return null;
  const pick = key => [...layers].reverse().find(l => l[key])?.[key] || null;
  return { projectId: pick('projectId'), page: pick('page'), details: Object.assign({}, ...layers.map(l => l.details || {})) };
});
