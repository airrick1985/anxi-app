/**
 * 交屋結算表格的個人欄位：順序、顯示、凍結、欄寬，存到帳號（每人、每建案、每張表各一份）
 * 做法同戶別資料總表（utils/householdColumnAccess.js），另外多記欄寬。
 */
import { onBeforeUnmount, ref } from 'vue';
import { useUserStore } from '@/store/user';
import {
  LOCKED_KEYS, buildColumnState, extractColumnPrefs, parseColumnPrefs, sortByPinned,
} from '@/utils/householdColumnAccess';

const SAVE_DELAY_MS = 800;
// 只記使用者自己調整的（拖表頭、拉欄寬、右鍵選單）；程式套用、欄位定義更新不記
const USER_LAYOUT_SOURCES = new Set(['uiColumnMoved', 'uiColumnDragged', 'uiColumnResized', 'autosizeColumns', 'contextMenu', 'columnMenu']);

const parse = (raw) => {
  const base = parseColumnPrefs(raw);
  const widths = {};
  for (const [key, w] of Object.entries(raw?.widths || {})) {
    if (Number.isFinite(w) && w > 0) widths[key] = Math.round(w);
  }
  if (!base && Object.keys(widths).length === 0) return null;
  return { order: base?.order || [], hidden: base?.hidden || [], pinned: base?.pinned || {}, widths };
};

/**
 * @param {object} o
 * @param {() => string} o.storageKey 偏好的儲存 key；空字串＝不儲存
 * @param {() => {key, label, defaultPinned, defaultWidth}[]} o.columns 目前表格的欄位（預設順序）
 */
export function useBoardColumnPrefs({ storageKey, columns }) {
  const userStore = useUserStore();
  let api = null;
  let prefs = null;
  let saveTimer = null;
  // 畫面太窄時 AG Grid 會自動取消凍結，凍結以偏好為準，不能把「被取消」存起來
  const autoUnpinned = new Set();

  const isOpen = ref(false);
  const items = ref([]); // 「欄位」清單：[{ colId, label, hide, pinned, locked }]

  const apply = () => {
    if (!api || api.isDestroyed()) return;
    const defaults = new Map(columns().map(c => [c.key, c.defaultWidth]));
    const state = buildColumnState(columns(), prefs).map((s) => {
      const width = prefs?.widths?.[s.colId] ?? defaults.get(s.colId);
      return width ? { ...s, width } : s;
    });
    api.applyColumnState({ state, applyOrder: true });
  };

  const save = () => {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (storageKey()) userStore.updateUserPreferences({ [storageKey()]: prefs });
  };
  const commit = (next) => {
    const parsed = parse(next);
    if (JSON.stringify(parsed) === JSON.stringify(prefs)) return;
    prefs = parsed;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, SAVE_DELAY_MS);
  };

  const readState = () => {
    const intended = new Map(buildColumnState(columns(), prefs).map(s => [s.colId, s.pinned]));
    return api.getColumnState().map(s => (autoUnpinned.has(s.colId) && !s.pinned ? { ...s, pinned: intended.get(s.colId) || null } : s));
  };
  const refreshItems = () => {
    if (!api) return;
    const labels = new Map(columns().map(c => [c.key, c.label]));
    items.value = sortByPinned(readState().filter(s => labels.has(s.colId))).map(s => ({
      colId: s.colId,
      label: labels.get(s.colId),
      hide: !!s.hide,
      pinned: s.pinned === true ? 'left' : (s.pinned || null),
      locked: LOCKED_KEYS.includes(s.colId),
    }));
  };

  const onGridReady = (gridApi) => {
    api = gridApi;
    prefs = parse(userStore.currentUserPreferences[storageKey()]);
    apply();
  };
  const onLayoutChanged = (event) => {
    if (event.type === 'columnPinned') {
      const ids = (event.columns || []).map(c => c.getColId());
      if (event.source === 'viewportSizeFeature' && !event.pinned) ids.forEach(id => autoUnpinned.add(id));
      else ids.forEach(id => autoUnpinned.delete(id));
    }
    if (!api || !USER_LAYOUT_SOURCES.has(event.source) || event.finished === false) return;
    const widths = { ...(prefs?.widths || {}) };
    if (event.type === 'columnResized') {
      for (const c of event.columns || []) widths[c.getColId()] = c.getActualWidth();
    }
    commit({ ...(extractColumnPrefs(readState(), columns()) || {}), widths });
    if (isOpen.value) refreshItems();
  };

  const open = () => {
    refreshItems();
    isOpen.value = true;
  };
  const applyItems = (list) => {
    if (!api) return;
    const state = list.map(i => ({ colId: i.colId, hide: !!i.hide && !i.locked, pinned: i.pinned || null }));
    api.applyColumnState({ state, applyOrder: true });
    // 以清單為準：窄螢幕凍結不了的欄位，設定仍照使用者選的存
    commit({ ...(extractColumnPrefs(state, columns()) || {}), widths: prefs?.widths });
    refreshItems();
  };
  const reset = () => {
    prefs = null;
    apply();
    refreshItems();
    save();
  };

  onBeforeUnmount(() => { if (saveTimer) save(); });

  return { isOpen, items, apply, open, applyItems, reset, onGridReady, onLayoutChanged };
}
