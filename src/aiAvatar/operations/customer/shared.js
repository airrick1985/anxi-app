// 簽約客戶與訊息操作的共用工具
import { careCall, newClientId, taipeiIso, uploadCareFile } from '@/components/customerCare/careApi';
import { sameValue, runRows } from '@/aiAvatar/registry';

export { careCall, newClientId, taipeiIso, sameValue, runRows };

/** 卡片上的附件欄位（只顯示檔名） */
export async function fileField(loadFile, id, key = 'file', label = '附件') {
  if (!id) return null;
  const file = await loadFile(id);
  return fixed(key, label, null, file.name);
}
/** 把對話中的附件存進客服檔案庫（與頁面上傳相同），回傳 assetId */
export const uploadAsset = async (projectId, loadFile, id) => (await uploadCareFile(projectId, await loadFile(id))).id;

export const STATUS_KEY = { 待處理: 'new', 處理中: 'doing', 等待中: 'waiting', 已完成: 'done' };
export const STATE_LABEL = { pending: '待移交', handed: '待接手', active: '客服負責' };

export const fail = message => { throw new Error(message); };
export const field = (key, label, before, after, type = 'text', extra = {}) => ({ key, label, before: before ?? null, after: after ?? null, type, ...extra });
export const fixed = (key, label, before, after, type = 'text') => field(key, label, before, after, type, { editable: false });
export const valueOf = (row, key) => row.fields.find(f => f.key === key)?.after;
export const beforeOf = (row, key) => row.fields.find(f => f.key === key)?.before;
export const has = (row, key) => row.fields.some(f => f.key === key);
export const changed = (row, key) => has(row, key) && !sameValue(beforeOf(row, key), valueOf(row, key));
export const required = (value, label) => (String(value ?? '').trim() || fail(`${label}不可空白`));

/** 「YYYY-MM-DD HH:mm」（台灣時間） */
export const localTime = iso => (iso ? new Date(iso).toLocaleString('sv-SE', { timeZone: 'Asia/Taipei' }).slice(0, 16) : null);
export const toIsoTime = value => (value ? taipeiIso(value.slice(0, 10), value.slice(11, 16)) : null);

export const unchanged = (current, expected) => { if (!sameValue(current, expected)) fail('資料已被其他人修改'); };

/** 復原：逐筆確認現況仍是改後的值才還原 */
export async function undoEach(items, fn) {
  const problems = [];
  for (const item of items || []) {
    try { await fn(item); } catch (e) { problems.push(`${item.title || item.unitId || ''} ${e?.message || '復原失敗'}`.trim()); }
  }
  return problems.length ? { ok: false, message: problems.join('；') } : { ok: true };
}

/** 逐筆執行並收集復原資料；fn 回傳 { text?, undo? } */
export async function apply(rows, fn, options) {
  const undo = [];
  const { applied, failed, done } = await runRows(rows, async (row) => {
    const result = await fn(row) || {};
    if (result.undo) undo.push({ title: row.title, ...result.undo });
    return result.text;
  }, options);
  return { applied, failed, done, ...(undo.length ? { undo } : {}) };
}

// ───────── 本案資料 ─────────

export async function overviewMap(projectId) {
  const data = await careCall('overview', projectId);
  return new Map(data.rows.map(r => [r.unitId, r]));
}

export function customerRow(map, unitId) {
  const id = String(unitId ?? '').trim();
  const row = map.get(id);
  if (!row) fail(`找不到戶別「${id}」`);
  if (!row.customer) fail(`${id} 目前不是已簽約的客戶`);
  return row;
}

export const unitTitle = r => `${r.unitId} ${r.buyerName || ''}`.trim();

/** 客服名單（含自己） */
export async function staffList(projectId) {
  const boot = await careCall('boot', projectId);
  const staff = [...boot.staff];
  if (!staff.some(s => s.userKey === boot.me.userKey)) staff.push({ userKey: boot.me.userKey, name: boot.me.name });
  const byName = (name) => {
    if (!name) return '';
    const found = staff.filter(s => s.name === name || s.userKey === name);
    if (found.length !== 1) fail(`「${name}」不是本案的客服人員；可指派：${staff.map(s => s.name).join('、')}`);
    return found[0].userKey;
  };
  return { boot, staff, byName, options: [{ title: '不指定', value: '' }, ...staff.map(s => ({ title: s.name, value: s.name }))] };
}
