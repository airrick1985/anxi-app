// 戶別資料總表：修改、新增、銷控同步、自訂欄位、欄位權限、客戶回傳、驗屋報告
import { Timestamp, deleteField } from 'firebase/firestore';
import {
  batchUpdateHouseholds, deprecateInspectionReport, getHouseholdColumnAccess, manageFieldDefinition, markInspectionReportDownloaded,
  saveHouseholdColumnAccess, syncInspectionFromSales, updateHouseholdData, uploadInspectionHouseholds,
} from '@/api';
import { buildHouseholdFields, findHousehold, looseUnitKey, readFieldValue } from '@/utils/householdFields';
import { accessLevel, buildAccessEntry, isAccessExempt, levelsFromEntry, sameAccessEntry } from '@/utils/householdColumnAccess';
import {
  FIELD_MISSING, WRITE_CHUNK, buildUndoUpdates, normalizeDateValue, readStoredField, sameStoredValue, splitUndoCells, writeInChunks,
} from '@/utils/householdGridEdits';
import { coerceCellForField, customFieldKey, parseBooleanInput, parseNumberInput } from '@/utils/customFields';
import { parseSalespersonsInput } from '@/utils/salespersonUtils';
import { SETTLE_CALC_FIELDS } from '@/utils/settleCalcColumns';
import { sameValue, runRows } from '../../registry';
import { assertOk, loadByProject, loadDoc, localDate, toDay } from './common';

const PARAM_KEYS = { handedOver: '交屋' };

export async function loadContext(projectId, projectName, user) {
  const [project, defs, permission] = await Promise.all([
    loadDoc('projects', projectId),
    loadByProject('projectFieldDefinitions', projectId),
    loadDoc('userPermissions', user.key),
  ]);
  const customDefs = defs.filter(d => d.collectionName === 'households').sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const fields = buildHouseholdFields(project || {}, customDefs, projectName);
  const permissions = permission?.permissions || {};
  const mine = permissions[projectId] || Object.values(permissions).find(p => p.projectName === projectName);
  const entry = isAccessExempt({ roles: user.roles || [], systems: mine?.systems || [] }) ? null : project?.householdColumnAccess?.[user.key] || null;
  const level = key => (entry ? accessLevel(entry, key) : 'edit');
  return { project: project || {}, customDefs, fields, level, systems: mine?.systems || [] };
}

const findField = (ctx, name) => ctx.fields.find(f => f.key === name) || ctx.fields.find(f => f.label === String(name).trim());

function assertWritable(ctx, f) {
  if (!f.editable) throw new Error(`「${f.label}」是系統帶出的欄位，不能修改`);
  if (ctx.level(f.key) !== 'edit') throw new Error(`您沒有修改「${f.label}」欄位的權限`);
}

/** 一筆參數 → [{ f, raw }] */
function itemValues(ctx, item) {
  const pairs = Object.entries(item)
    .filter(([k]) => !['unitId', 'fields', 'building'].includes(k))
    .map(([k, raw]) => [PARAM_KEYS[k] || k, raw]);
  for (const extra of item.fields || []) pairs.push([extra.name, extra.value ?? null]);
  return pairs.filter(([, raw]) => raw !== undefined).map(([name, raw]) => {
    const f = findField(ctx, name);
    if (!f) throw new Error(`沒有「${name}」這個戶別欄位`);
    assertWritable(ctx, f);
    return { f, raw };
  });
}

/** 使用者／Excel 給的值 → 卡片上的值（清空＝null） */
function coerce(f, raw) {
  const empty = raw === null || raw === undefined || (typeof raw === 'string' && !raw.trim());
  const bad = () => { throw new Error(`「${f.label}」的值「${raw}」無法判讀`); };
  if (f.custom) {
    if (empty) return f.type === 'bool' ? false : null;
    const r = coerceCellForField(f.def, { v: raw, w: typeof raw === 'string' ? raw : undefined });
    if (r.empty) return null;
    if (!r.ok) bad();
    if (f.type === 'select' && !f.options.includes(r.value)) throw new Error(`「${f.label}」只能是：${f.options.join('、')}`);
    return r.value;
  }
  if (empty) return f.type === 'bool' ? false : null;
  if (f.type === 'bool') { const r = parseBooleanInput(raw); if (!r.ok) bad(); return r.value; }
  if (f.type === 'number') { const r = parseNumberInput(raw); if (!r.ok) bad(); return r.value; }
  if (f.type === 'date') { const d = normalizeDateValue(raw); if (!d) bad(); return toDay(d); }
  if (f.type === 'people') return parseSalespersonsInput(raw).join('、') || null;
  if (f.type === 'select' && !f.options.includes(String(raw).trim())) throw new Error(`「${f.label}」只能是：${f.options.join('、')}`);
  const text = String(raw).trim();
  // Excel 會把手機號碼當數字而吃掉開頭的 0
  return f.type === 'phone' && /^9\d{8}$/.test(text) ? `0${text}` : text;
}

/** 卡片上的值 → 寫入 Firestore 的值 */
function toStored(f, value, toTime = d => Timestamp.fromDate(d)) {
  if (f.type === 'bool') return value === true;
  if (f.type === 'people') return parseSalespersonsInput(value);
  if (f.type === 'date') return value ? toTime(localDate(value)) : null;
  if (f.type === 'number') return value === null || value === '' ? null : Number(value);
  return value ?? '';
}

const cardType = f => ({ bool: 'boolean', date: 'date', number: 'number', select: 'select' }[f.type] || 'text');
const cardField = (f, before, after) => ({
  key: f.key, label: f.label, before, after, type: cardType(f),
  ...(f.type === 'select' ? { options: [{ title: '（清空）', value: null }, ...f.options] } : {}),
});

/** dot path → 巢狀物件（set merge 不會解析 'a.b'） */
function nest(target, path, value) {
  const keys = path.split('.');
  const last = keys.pop();
  keys.reduce((o, k) => (o[k] ||= {}), target)[last] = value;
}

// ── 復原：原始值需可 JSON 序列化 ──
const encode = v => {
  if (v === FIELD_MISSING) return { m: 1 };
  if (v?.toDate) return { d: v.toDate().getTime() };
  if (v instanceof Date) return { d: v.getTime() };
  return { v };
};
const decode = e => (e.m ? FIELD_MISSING : e.d !== undefined ? new Date(e.d) : e.v);

async function undoCells({ undo, projectId }) {
  const cells = undo.cells.map(c => ({ ...c, before: decode(c.before), after: decode(c.after) }));
  const docs = new Map((await loadByProject('households', projectId)).map(h => [h._docId, h]));
  const { restorable, changed } = splitUndoCells(cells, docs);
  if (!restorable.length) return { ok: false, message: '這些欄位之後已被修改，沒有復原' };
  const updates = buildUndoUpdates(restorable, { toTimestamp: d => Timestamp.fromDate(d), deleteValue: deleteField() });
  await writeInChunks(updates, batchUpdateHouseholds);
  const skipped = [...new Set(changed.map(c => c.unitId))];
  return { ok: true, message: skipped.length ? `${skipped.join('、')} 之後已被修改的欄位沒有復原` : undefined };
}

const updateHousehold = {
  async prepare({ items, projectId, projectName, user }) {
    const ctx = await loadContext(projectId, projectName, user);
    const households = await loadByProject('households', projectId);
    const byUnit = new Map();
    const missing = [];
    for (const item of items) {
      const h = findHousehold(households, item.unitId);
      if (!h) { missing.push(item.unitId); continue; }
      const values = byUnit.get(h) || new Map();
      for (const { f, raw } of itemValues(ctx, item)) values.set(f, raw);
      byUnit.set(h, values);
    }
    if (missing.length) throw new Error(`戶別資料總表沒有這些戶號：${missing.join('、')}（要新增請用新增戶別）`);
    const rows = [];
    for (const [h, values] of byUnit) {
      const fields = [...values].map(([f, raw]) => cardField(f, readFieldValue(f, h, toDay), coerce(f, raw)))
        .filter(c => !sameValue(c.before, c.after));
      if (!fields.length) continue;
      rows.push({ key: h._docId, title: h.unitId, subtitle: ctx.level('buyerName') !== 'hidden' ? h.buyerName || '' : '', fields });
    }
    if (!rows.length) throw new Error('內容與目前資料相同，沒有需要修改的欄位');
    const warnings = ['會同步更新建案的 Google Sheet'];
    if (byUnit.size > rows.length) warnings.push(`${byUnit.size - rows.length} 戶內容相同已略過`);
    if (rows.some(r => r.fields.some(f => f.key === 'showInMenu'))) warnings.push('預約系統開關會影響客戶能否預約該戶');
    return { rows, warnings };
  },

  async execute({ rows, projectId, projectName, user, onProgress }) {
    const ctx = await loadContext(projectId, projectName, user);
    const docs = new Map((await loadByProject('households', projectId)).map(h => [h._docId, h]));
    const ready = [];
    const checked = await runRows(rows, row => {
      const h = docs.get(row.key);
      if (!h) throw new Error('找不到此戶別');
      const data = {};
      const cells = [];
      for (const card of row.fields) {
        const f = findField(ctx, card.key);
        if (!f) throw new Error(`欄位「${card.label}」已不存在`);
        assertWritable(ctx, f);
        if (!sameValue(readFieldValue(f, h, toDay), card.before)) throw new Error(`「${f.label}」已被其他人修改`);
        const value = toStored(f, coerce(f, card.after));
        data[f.key] = value;
        cells.push({ docId: row.key, unitId: h.unitId, field: f.key, before: encode(readStoredField(h, f.key)), after: encode(value) });
      }
      ready.push({ row, data, cells });
    });
    // runRows 只做檢查；實際寫入分批
    const applied = []; const cells = []; const failed = [...checked.failed];
    for (let i = 0; i < ready.length; i += WRITE_CHUNK) {
      const chunk = ready.slice(i, i + WRITE_CHUNK);
      onProgress?.(`${Math.min(i + WRITE_CHUNK, ready.length)} / ${ready.length}`);
      const res = await batchUpdateHouseholds(chunk.map(r => ({ docId: r.row.key, data: r.data })));
      for (const r of chunk) {
        if (res?.status === 'success') {
          applied.push(checked.applied[checked.done.findIndex(d => d.row === r.row)]);
          cells.push(...r.cells);
        } else failed.push(`${r.row.title}：${res?.message || '寫入失敗'}`);
      }
    }
    return { applied, failed, ...(cells.length ? { undo: { cells } } : {}) };
  },

  undo: undoCells,
};

const addHousehold = {
  async prepare({ items, projectId, projectName, user }) {
    const ctx = await loadContext(projectId, projectName, user);
    const households = await loadByProject('households', projectId);
    const seen = new Set();
    const rows = items.map(item => {
      const unitId = String(item.unitId).trim();
      if (!unitId || unitId.includes('/')) throw new Error(`戶號「${item.unitId}」不可用`);
      const exists = findHousehold(households, unitId);
      if (exists) throw new Error(`戶號 ${unitId} 已經存在（${exists.unitId}），請改用修改戶別資料`);
      if (seen.has(looseUnitKey(unitId))) throw new Error(`戶號 ${unitId} 重複`);
      seen.add(looseUnitKey(unitId));
      const fields = itemValues(ctx, item).map(({ f, raw }) => cardField(f, null, coerce(f, raw)));
      return {
        key: unitId, title: unitId,
        fields: [{ key: 'building', label: '棟別', before: null, after: item.building || null, type: 'text' }, ...fields],
      };
    });
    return { rows, warnings: ['新增後會同步到建案的 Google Sheet', '新增的戶別無法由這裡復原'], irreversible: true };
  },

  async execute({ rows, projectId, projectName, user }) {
    const ctx = await loadContext(projectId, projectName, user);
    const households = await loadByProject('households', projectId);
    const payload = []; const added = [];
    const checked = await runRows(rows, row => {
      if (findHousehold(households, row.key)) throw new Error('戶號已經存在');
      const data = { unitId: row.key };
      for (const card of row.fields) {
        if (card.key === 'building') { if (card.after) data.building = String(card.after).trim(); continue; }
        const f = findField(ctx, card.key);
        assertWritable(ctx, f);
        const value = coerce(f, card.after);
        // 雲端函式只收 JSON：日期傳 ISO 字串
        if (value !== null) nest(data, f.key, toStored(f, value, d => d.toISOString()));
      }
      payload.push(data); added.push(row);
    });
    if (!payload.length) return { applied: [], failed: checked.failed };
    const res = await uploadInspectionHouseholds(projectId, payload);
    if (res?.status !== 'success') return { applied: [], failed: [...checked.failed, ...added.map(r => `${r.title}：${res?.message || '新增失敗'}`)] };
    return { applied: added.map(r => `新增戶別 ${r.title}`), failed: checked.failed };
  },
};

const syncFromSales = {
  async prepare({ items, projectId, projectName, user }) {
    const ctx = await loadContext(projectId, projectName, user);
    const preview = await syncInspectionFromSales({ userKey: user.key, projectId, action: 'preview' });
    const labelOf = new Map((preview.fields || []).map(f => [f.key, f.label]));
    const wantedUnits = items.every(i => i.unitId) ? new Set(items.map(i => looseUnitKey(i.unitId))) : null;
    const columns = new Set(items.flatMap(i => i.columns || []));
    const includeNew = items.some(i => i.includeNew);
    const includeClear = items.some(i => i.includeClear);
    const locked = new Set();
    const usable = key => {
      if (columns.size && !columns.has(labelOf.get(key))) return false;
      if (ctx.level(key) === 'edit') return true;
      locked.add(labelOf.get(key) || key);
      return false;
    };
    const wanted = u => !wantedUnits || wantedUnits.has(looseUnitKey(u.unitId));
    const show = v => (Array.isArray(v) ? v.join('、') : v ?? null);
    const rows = [];
    for (const u of (preview.units || []).filter(wanted)) {
      const diffs = u.diffs.filter(d => (includeClear || !d.clear) && usable(d.field));
      if (!diffs.length) continue;
      rows.push({
        key: u.key, title: u.unitId,
        fields: diffs.map(d => ({ key: d.field, label: labelOf.get(d.field) || d.field, before: show(d.before), after: show(d.after), type: 'text', editable: false })),
        data: { changes: diffs.map(d => ({ key: u.key, field: d.field, rev: d.rev })) },
      });
    }
    const additions = includeNew ? (preview.additions || []).filter(wanted) : [];
    for (const a of additions) {
      const values = a.values.filter(v => usable(v.field));
      rows.push({
        key: `new:${a.key}`, title: `${a.unitId}（新增）`,
        fields: values.map(v => ({ key: v.field, label: labelOf.get(v.field) || v.field, before: null, after: show(v.after), type: 'text', editable: false })),
        data: { addition: a.key, unitId: a.unitId, addFields: values.map(v => v.field) },
      });
    }
    if (!rows.length) throw new Error('沒有需要同步的差異');
    const warnings = ['會同步更新建案的 Google Sheet'];
    if (additions.length) warnings.push('新增的戶別無法復原');
    if (includeClear) warnings.push('銷控沒有買方的戶別，驗屋買方資料會被清空');
    if (locked.size) warnings.push(`您沒有修改權限的欄位不同步：${[...locked].join('、')}`);
    return { rows, warnings };
  },

  async execute({ rows, projectId, user }) {
    const before = new Map((await loadByProject('households', projectId)).map(h => [h._docId, h]));
    const changes = rows.flatMap(r => r.data.changes || []);
    const additions = rows.filter(r => r.data.addition).map(r => r.data.addition);
    const addFields = [...new Set(rows.flatMap(r => r.data.addFields || []))];
    const result = await syncInspectionFromSales({ userKey: user.key, projectId, action: 'apply', changes, additions, addFields });
    const after = new Map((await loadByProject('households', projectId)).map(h => [h._docId, h]));
    const applied = []; const failed = []; const cells = [];
    for (const row of rows) {
      if (row.data.addition) {
        applied.push(`新增戶別 ${row.data.unitId}`);
        continue;
      }
      const done = row.data.changes.filter(c => !sameStoredValue(readStoredField(before.get(c.key), c.field), readStoredField(after.get(c.key), c.field)));
      if (!done.length) { failed.push(`${row.title}：資料已變動，未同步`); continue; }
      applied.push(`${row.title}：同步 ${row.fields.filter(f => done.some(c => c.field === f.key)).map(f => f.label).join('、')}`);
      for (const c of done) {
        cells.push({ docId: c.key, unitId: row.title, field: c.field, before: encode(readStoredField(before.get(c.key), c.field)), after: encode(readStoredField(after.get(c.key), c.field)) });
      }
    }
    if (result?.staleCount) failed.push(`${result.staleCount} 個欄位在預覽後又變動，未同步`);
    return { applied, failed, ...(cells.length ? { undo: { cells } } : {}) };
  },

  undo: undoCells,
};

// ───────── 自訂欄位 ─────────

const TYPE_BY_TITLE = { 開關: 'checkbox', 文字: 'text', 下拉: 'select', 數字: 'number', '％': 'percent' };
const TITLE_BY_TYPE = Object.fromEntries(Object.entries(TYPE_BY_TITLE).map(([k, v]) => [v, k]));

const loadCustomDefs = async projectId => (await loadByProject('projectFieldDefinitions', projectId)).filter(d => d.collectionName === 'households');
const defState = d => ({
  fieldName: d.fieldName, fieldType: d.fieldType || 'text', options: d.options || [], decimals: d.decimals || 0, unit: d.unit || '',
});
const splitOptions = v => [...new Set((Array.isArray(v) ? v : String(v || '').split(/[,，、\n]+/)).map(x => String(x).trim()).filter(Boolean))];
const DEF_FIELDS = [['fieldName', '欄位名稱', 'text'], ['fieldType', '格式', 'select'], ['options', '下拉選項', 'textarea'], ['decimals', '小數位數', 'number'], ['unit', '單位', 'text']];
const defCardValue = (state, key) => {
  if (!state) return null;
  if (key === 'fieldType') return TITLE_BY_TYPE[state.fieldType] || '文字';
  if (key === 'options') return state.options.join('、') || null;
  if (key === 'decimals') return state.decimals;
  return state[key] || null;
};
const defCardFields = (before, after) => DEF_FIELDS.map(([key, label, type]) => ({
  key, label, type, before: defCardValue(before, key), after: defCardValue(after, key),
  ...(key === 'fieldType' ? { options: Object.keys(TYPE_BY_TITLE) } : {}),
}));

function defFromRow(row) {
  const get = key => row.fields.find(f => f.key === key)?.after;
  const next = {
    fieldName: String(get('fieldName') || '').trim(), fieldType: TYPE_BY_TITLE[get('fieldType')] || 'text',
    options: splitOptions(get('options')), decimals: Number(get('decimals')) || 0, unit: String(get('unit') || '').trim(),
  };
  if (!next.fieldName) throw new Error('缺少欄位名稱');
  if (next.fieldType === 'select' && !next.options.length) throw new Error('下拉欄位需要選項');
  return next;
}

const customField = {
  async prepare({ items, projectId, projectName, user }) {
    const ctx = await loadContext(projectId, projectName, user);
    const defs = await loadCustomDefs(projectId);
    const names = new Set(ctx.fields.map(f => f.label));
    const rows = items.map(item => {
      const existing = defs.find(d => d.fieldName === item.fieldName);
      if (item.action === '修改' && !existing) throw new Error(`沒有「${item.fieldName}」這個自訂欄位`);
      if (existing && ctx.level(customFieldKey(existing)) !== 'edit') throw new Error(`您沒有修改「${item.fieldName}」欄位的權限`);
      const before = item.action === '修改' ? defState(existing) : null;
      const newName = String(item.newName || item.fieldName).trim();
      if (newName !== before?.fieldName && names.has(newName)) throw new Error(`已經有「${newName}」這個欄位`);
      names.add(newName);
      const base = before || { fieldType: 'text', options: [], decimals: 0, unit: '' };
      const after = {
        fieldName: newName,
        fieldType: item.fieldType ? TYPE_BY_TITLE[item.fieldType] : base.fieldType,
        options: item.options ? splitOptions(item.options) : base.options,
        decimals: item.decimals ?? base.decimals,
        unit: item.unit ?? base.unit,
      };
      const fields = defCardFields(before, after);
      defFromRow({ fields });
      return { key: existing?._docId || `new:${newName}`, title: `${item.action}自訂欄位「${item.fieldName}」`, fields, data: { id: existing?._docId || null, before } };
    });
    return { rows };
  },

  async execute({ rows, projectId }) {
    const undo = [];
    const { applied, failed } = await runRows(rows, async row => {
      const next = defFromRow(row);
      const defs = await loadCustomDefs(projectId);
      if (!row.data.id) {
        if (defs.some(d => d.fieldName === next.fieldName)) throw new Error('已經有同名欄位');
        const res = await manageFieldDefinition({ action: 'create', projectId, collectionName: 'households', fields: [next] });
        undo.push({ id: res.created[0].id, after: next, before: null });
        return `新增自訂欄位「${next.fieldName}」`;
      }
      const current = defs.find(d => d._docId === row.data.id);
      if (!current || JSON.stringify(defState(current)) !== JSON.stringify(row.data.before)) throw new Error('欄位設定已被其他人修改');
      await manageFieldDefinition({ action: 'update', projectId, collectionName: 'households', id: row.data.id, field: next });
      undo.push({ id: row.data.id, after: next, before: row.data.before });
      return `修改自訂欄位「${row.data.before.fieldName}」`;
    });
    return { applied, failed, ...(undo.length ? { undo: { defs: undo } } : {}) };
  },

  async undo({ undo, projectId }) {
    const defs = await loadCustomDefs(projectId);
    for (const u of undo.defs) {
      const current = defs.find(d => d._docId === u.id);
      if (!current || JSON.stringify(defState(current)) !== JSON.stringify(u.after)) return { ok: false, message: `「${u.after.fieldName}」之後已被修改，沒有復原` };
    }
    for (const u of undo.defs) {
      await manageFieldDefinition(u.before
        ? { action: 'update', projectId, collectionName: 'households', id: u.id, field: u.before }
        : { action: 'delete', projectId, collectionName: 'households', id: u.id });
    }
    return { ok: true };
  },
};

const deleteCustomField = {
  async prepare({ items, projectId, projectName, user }) {
    const ctx = await loadContext(projectId, projectName, user);
    const defs = await loadCustomDefs(projectId);
    const rows = items.map(item => {
      const def = defs.find(d => d.fieldName === item.fieldName);
      if (!def) throw new Error(`沒有「${item.fieldName}」這個自訂欄位`);
      if (ctx.level(customFieldKey(def)) !== 'edit') throw new Error(`您沒有修改「${item.fieldName}」欄位的權限`);
      return { key: def._docId, title: `刪除自訂欄位「${def.fieldName}」`, fields: defCardFields(defState(def), null).map(f => ({ ...f, editable: false })), data: { name: def.fieldName } };
    });
    return { rows, warnings: ['總表會看不到這個欄位，各戶資料保留'] };
  },

  async execute({ rows, projectId }) {
    const undo = [];
    const { applied, failed } = await runRows(rows, async row => {
      const current = (await loadCustomDefs(projectId)).find(d => d._docId === row.key);
      if (!current) throw new Error('欄位已不存在');
      await manageFieldDefinition({ action: 'delete', projectId, collectionName: 'households', id: row.key });
      undo.push({ ...defState(current), fieldKey: customFieldKey(current) });
      return `刪除自訂欄位「${current.fieldName}」`;
    });
    return { applied, failed, ...(undo.length ? { undo: { defs: undo } } : {}) };
  },

  async undo({ undo, projectId }) {
    const names = new Set((await loadCustomDefs(projectId)).map(d => d.fieldName));
    const clash = undo.defs.find(d => names.has(d.fieldName));
    if (clash) return { ok: false, message: `已經有同名欄位「${clash.fieldName}」` };
    await manageFieldDefinition({ action: 'create', projectId, collectionName: 'households', fields: undo.defs });
    return { ok: true, message: '欄位已重建（排在最後）' };
  },
};

// ───────── 欄位權限 ─────────

export const columnList = ctx => [
  ...ctx.fields.map(f => ({ key: f.key, label: f.label, canEdit: f.editable && !f.gridReadonly, locked: f.key === 'unitId' })),
  ...SETTLE_CALC_FIELDS.map(f => ({ key: f.key, label: f.label, canEdit: false, locked: false })),
];

const columnAccess = {
  async prepare({ items, projectId, projectName, user }) {
    const ctx = await loadContext(projectId, projectName, user);
    const columns = columnList(ctx);
    const data = await getHouseholdColumnAccess({ userKey: user.key, projectId });
    const labels = entry => ({ hidden: entry?.hidden || [], readonly: entry?.readonly || [] });
    const names = keys => keys.map(k => columns.find(c => c.key === k)?.label || k).join('、') || null;
    const columnOf = name => {
      const col = columns.find(c => c.label === String(name).trim() || c.key === name);
      if (!col) throw new Error(`沒有「${name}」這個欄位`);
      return col;
    };
    const rows = items.map(item => {
      const hits = data.members.filter(m => m.name === item.userName);
      if (hits.length !== 1) {
        throw new Error(hits.length ? `有多位「${item.userName}」，請到總表的欄位權限視窗設定` : `可設定的人員中沒有「${item.userName}」：${data.members.map(m => m.name).join('、')}`);
      }
      const target = hits[0];
      const before = data.access?.[target.userKey] || null;
      const levels = levelsFromEntry(item.resetAll ? null : before, columns);
      for (const n of item.editable || []) levels[columnOf(n).key] = 'edit';
      for (const n of item.readonly || []) levels[columnOf(n).key] = 'read';
      for (const n of item.hidden || []) {
        const col = columnOf(n);
        if (col.locked) throw new Error(`「${col.label}」不可隱藏`);
        levels[col.key] = 'hidden';
      }
      const after = buildAccessEntry(levels, columns);
      const [b, a] = [labels(before), labels(after)];
      return {
        key: target.userKey, title: target.name,
        fields: [
          { key: 'hidden', label: '隱藏欄位', type: 'textarea', editable: false, before: names(b.hidden), after: names(a.hidden) },
          { key: 'readonly', label: '僅檢視欄位', type: 'textarea', editable: false, before: names(b.readonly), after: names(a.readonly) },
        ],
        data: { before, after },
      };
    });
    if (rows.every(r => sameAccessEntry(r.data.before, r.data.after))) throw new Error('欄位權限與目前相同');
    return { rows };
  },

  async execute({ rows, projectId, user }) {
    const current = await getHouseholdColumnAccess({ userKey: user.key, projectId });
    const entries = [];
    const { applied, failed } = await runRows(rows, row => {
      if (!sameAccessEntry(current.access?.[row.key] || null, row.data.before)) throw new Error('設定已被其他人修改');
      entries.push({ targetUserKey: row.key, access: row.data.after, before: row.data.before });
      return `${row.title}：欄位權限已更新`;
    });
    if (!entries.length) return { applied: [], failed };
    await saveHouseholdColumnAccess({ userKey: user.key, projectId, entries: entries.map(({ targetUserKey, access }) => ({ targetUserKey, access })) });
    return { applied, failed, undo: { entries } };
  },

  async undo({ undo, projectId, user }) {
    const current = await getHouseholdColumnAccess({ userKey: user.key, projectId });
    if (undo.entries.some(e => !sameAccessEntry(current.access?.[e.targetUserKey] || null, e.access))) return { ok: false, message: '設定之後已被修改，沒有復原' };
    await saveHouseholdColumnAccess({ userKey: user.key, projectId, entries: undo.entries.map(e => ({ targetUserKey: e.targetUserKey, access: e.before })) });
    return { ok: true };
  },
};

// ───────── 客戶回傳訊息 ─────────

async function findUnit(projectId, unitId) {
  const h = findHousehold(await loadByProject('households', projectId), unitId);
  if (!h) throw new Error(`戶別資料總表沒有 ${unitId}`);
  return h;
}

const messagesOf = h => (Array.isArray(h.customerMessages) ? h.customerMessages : []);
const stateOf = m => (!m ? '已移除' : m.isDeleted ? '已刪除' : '未刪除');

const customerMessage = {
  async prepare({ items, projectId, projectName, user }) {
    const ctx = await loadContext(projectId, projectName, user);
    if (ctx.level('customerMessages') !== 'edit') throw new Error('您沒有修改「客戶回傳」欄位的權限');
    const rows = [];
    for (const item of items) {
      const h = await findUnit(projectId, item.unitId);
      const message = messagesOf(h).find(m => m.id === item.messageId);
      if (!message) throw new Error(`${h.unitId} 沒有這則訊息`);
      if (item.action === '刪除' && message.isDeleted) throw new Error('這則訊息已經刪除');
      if (item.action === '復原' && !message.isDeleted) throw new Error('這則訊息沒有被刪除');
      const after = { 刪除: '已刪除', 復原: '未刪除', 永久刪除: '已移除' }[item.action];
      rows.push({
        key: `${h._docId}:${message.id}`, title: h.unitId, subtitle: message.functionName || '客戶回傳',
        fields: [{ key: 'state', label: '訊息', type: 'text', editable: false, before: stateOf(message), after }],
        data: { docId: h._docId, messageId: message.id, action: item.action },
      });
    }
    const purge = items.some(i => i.action === '永久刪除');
    return { rows, ...(purge ? { highRisk: true, irreversible: true, warnings: ['永久刪除後無法找回訊息'] } : {}) };
  },

  async execute({ rows, projectId }) {
    const undo = [];
    const { applied, failed } = await runRows(rows, async row => {
      const { docId, messageId, action } = row.data;
      const h = await loadDoc('households', docId);
      if (!h || h.projectId !== projectId) throw new Error('找不到此戶別');
      const list = messagesOf(h);
      const message = list.find(m => m.id === messageId);
      if (stateOf(message) !== row.fields[0].before) throw new Error('訊息已被其他人處理');
      const { isDeleted, deletedAt, ...rest } = message;
      const next = action === '永久刪除'
        ? list.filter(m => m.id !== messageId)
        : list.map(m => (m.id !== messageId ? m : action === '刪除' ? { ...rest, isDeleted: true, deletedAt: { seconds: Math.floor(Date.now() / 1000), nanoseconds: 0 } } : rest));
      assertOk(await updateHouseholdData(docId, { customerMessages: next }));
      if (action !== '永久刪除') undo.push({ docId, messageId, action, deletedAt: deletedAt || null });
      return `${row.title}：${action}客戶回傳訊息`;
    });
    return { applied, failed, ...(undo.length ? { undo: { messages: undo } } : {}) };
  },

  async undo({ undo }) {
    for (const u of undo.messages) {
      const h = await loadDoc('households', u.docId);
      const list = messagesOf(h || {});
      const message = list.find(m => m.id === u.messageId);
      if (!message || Boolean(message.isDeleted) !== (u.action === '刪除')) return { ok: false, message: '訊息之後已被處理，沒有復原' };
      const { isDeleted, deletedAt, ...rest } = message;
      const restored = u.action === '刪除' ? rest : { ...rest, isDeleted: true, deletedAt: u.deletedAt };
      assertOk(await updateHouseholdData(u.docId, { customerMessages: list.map(m => (m.id === u.messageId ? restored : m)) }));
    }
    return { ok: true };
  },
};

// ───────── 驗屋報告 ─────────

const reportsOf = h => (Array.isArray(h.inspectionReportUrl) ? h.inspectionReportUrl : []).filter(r => r?.url);

function reportOperation({ label, run, after, warnings }) {
  return {
    async prepare({ items, projectId, projectName, user }) {
      const ctx = await loadContext(projectId, projectName, user);
      if (ctx.level('inspectionReportUrl') !== 'edit') throw new Error('您沒有操作「驗屋報告」欄位的權限');
      const households = await loadByProject('households', projectId);
      const rows = items.map(item => {
        const h = findHousehold(households, item.unitId);
        if (!h) throw new Error(`戶別資料總表沒有 ${item.unitId}`);
        const reports = reportsOf(h).filter(r => !item.fileName || String(r.name || '').includes(item.fileName));
        if (reports.length !== 1) {
          throw new Error(reports.length ? `${h.unitId} 有多份報告，請指定檔名：${reports.map(r => r.name).join('、')}` : `${h.unitId} 沒有符合的驗屋報告`);
        }
        return {
          key: `${h._docId}:${reports[0].url}`, title: h.unitId, subtitle: reports[0].name,
          fields: [{ key: 'report', label: '驗屋報告', type: 'text', editable: false, before: reports[0].name, after: after(reports[0].name) }],
          data: { docId: h._docId, url: reports[0].url },
        };
      });
      return { rows, warnings, irreversible: true };
    },

    async execute({ rows, projectId, user, onProgress }) {
      const { applied, failed } = await runRows(rows, async row => {
        const h = await loadDoc('households', row.data.docId);
        if (!h || !reportsOf(h).some(r => r.url === row.data.url)) throw new Error('報告已變動');
        const url = /^https?:\/\//i.test(row.data.url) ? row.data.url : `https://${row.data.url}`;
        assertOk(await run({ projectId, unitId: row.data.docId, fileUrl: url, operatorName: user.name }), `${label}失敗`);
        return `${row.title}：${label} ${row.subtitle}`;
      }, { onProgress });
      return { applied, failed };
    },
  };
}

export default {
  'inspection.update_household': updateHousehold,
  'inspection.add_household': addHousehold,
  'inspection.sync_from_sales': syncFromSales,
  'inspection.custom_field': customField,
  'inspection.delete_custom_field': deleteCustomField,
  'inspection.column_access': columnAccess,
  'inspection.customer_message': customerMessage,
  'inspection.mark_report_downloaded': reportOperation({
    label: '標記已下載', run: data => markInspectionReportDownloaded(data), after: name => `(已下載)${name}`, warnings: ['雲端硬碟上的檔名也會加註', '無法復原'],
  }),
  'inspection.deprecate_report': reportOperation({
    label: '作廢', run: data => deprecateInspectionReport(data), after: () => '作廢並移除', warnings: ['雲端硬碟的檔案與資料夾會改名作廢', '無法復原'],
  }),
};
