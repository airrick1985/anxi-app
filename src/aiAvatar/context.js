// AI 分身：目前畫面脈絡。頁面在 setup 呼叫 useAiContext，讓使用者可以直接說「把這戶改成小訂」。
//   useAiContext(() => ({ projectId, page: '銷控系統', details: { 目前戶別: 'A-3', 篩選: 'A 棟' } }));
// - 回傳 null 代表目前沒有要提供的內容；後掛載的（例如開啟的戶別視窗）優先，卸載時自動移除
// - details 只放畫面上看得到的重點（中文鍵），不要放整份清單
// 沒有即時監聽的頁面要提供 refresh，AI 寫入後左側畫面才會是最新的：
//   useAiContext(getter, { refresh: () => loadData({ silent: true }), dirty: () => hasUnsavedChanges.value });
// - refresh 要安靜地重新取得資料：不顯示整頁載入中、不捲回頂端、不關閉開著的視窗
// - dirty 為 true 時不自動重新載入，改由使用者按「更新畫面」，避免蓋掉還沒儲存的內容
// - 開著的表單用 mergeForm 逐欄更新；refresh 回傳 false 代表有欄位衝突，按「更新畫面」時帶 force
import { computed, onActivated, onBeforeUnmount, onDeactivated, shallowReactive } from 'vue';

const providers = shallowReactive([]);

export function useAiContext(getter, { refresh = null, dirty = null } = {}) {
  const entry = { getter, refresh, dirty };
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

/**
 * AI 寫入後更新目前畫面。
 * @returns {Promise<'fresh'|'stale'>} stale：有未儲存的內容或更新失敗，畫面仍是舊資料
 */
export async function refreshScreen({ projectId = null, force = false } = {}) {
  const targets = providers.filter(e => e.refresh && (!projectId || !read(e)?.projectId || read(e).projectId === projectId));
  const results = await Promise.all(targets.map(async e => {
    if (!force && e.dirty?.()) return false;
    try { return (await e.refresh({ force })) !== false; } catch (err) { console.warn('[aiAvatar] 更新畫面失敗', err); return false; }
  }));
  return results.every(Boolean) ? 'fresh' : 'stale';
}

const json = value => JSON.stringify(value ?? null);
const isPlain = v => Array.isArray(v) || (v && Object.getPrototypeOf(v) === Object.prototype);
export const cloneForm = value => JSON.parse(JSON.stringify(value ?? {}));

/**
 * 開著的表單逐欄套用最新資料：使用者沒動過的欄位直接換新，改過的保留。
 * @param form 表單（reactive 物件）  @param base 載入時的 cloneForm  @param latest 最新資料
 * @returns {boolean} false：有欄位兩邊都改了（保留使用者的值），force 時改用最新值
 */
export function mergeForm(form, base, latest, force = false) {
  let clean = true;
  for (const key of new Set([...Object.keys(base), ...Object.keys(latest)])) {
    const before = json(base[key]);
    const next = json(latest[key]);
    if (before === next) continue;
    const mine = json(form[key]);
    if (force || mine === before) form[key] = latest[key];
    else if (mine !== next) { clean = false; continue; }
    if (latest[key] === undefined) delete base[key];
    else base[key] = isPlain(latest[key]) ? JSON.parse(next) : latest[key]; // 陣列與物件另存一份，避免跟表單共用
  }
  return clean;
}

/** 記住表單載入時的內容，之後用來判斷有沒有還沒儲存的修改 */
export function formSnapshot(source) {
  let base = null;
  const serialize = () => JSON.stringify(source() ?? null);
  return {
    mark: () => { base = serialize(); },
    clear: () => { base = null; },
    changed: () => base !== null && serialize() !== base,
  };
}
