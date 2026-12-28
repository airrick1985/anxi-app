// 驗屋分類項目、棟戶別、面積找補與交屋結算設定
import {
  addBuildingToProject, addUnitToBuilding, deleteBuildingFromProject, deleteInspectionOption, deleteUnitFromBuilding,
  fetchBuildingsForProject, fetchUnitsForBuilding, saveInspectionOption, updateBuildingInProject, updateProjectSettings, updateUnitInBuilding,
} from '@/api';
import { DEFAULT_AREA_SETTINGS, resolveAreaSettings } from '@/utils/areaSettlement';
import { LOAN_BASES, ROUNDINGS, TAX_TYPES, newPeriodId, resolveSettleSettings } from '@/utils/handoverSettlement';
import { runRows, sameValue } from '../../registry';
import { assertOk, loadByProject, loadDoc } from './common';

// ───────── 分類項目 ─────────

const TYPES = { 檢查階段: 'phase', 區域: 'area', 工程種類: 'category', 狀態: 'status', 缺失等級: 'level', 進度: 'progress', 快速回覆: 'quickReply' };
const optionData = o => ({ type: o.type, value: o.value, parentValue: o.parentValue || null, order: Number.isFinite(o.order) ? o.order : 100, color: o.color || null, icon: o.icon || null });
const OPTION_FIELDS = [['value', '名稱', 'text'], ['parentValue', '所屬工程種類', 'text'], ['order', '排序', 'number'], ['color', '顏色', 'text'], ['icon', '圖示', 'text']];
const optionFields = (before, after) => OPTION_FIELDS.map(([key, label, type]) => ({
  key, label, type, before: before?.[key] ?? null, after: after?.[key] ?? null, ...(key === 'parentValue' || !after ? { editable: false } : {}),
}));

function findOptions(options, item) {
  const type = TYPES[item.type];
  return options.filter(o => o.type === type && o.value === item.name && (item.parentValue === undefined || (o.parentValue || null) === (item.parentValue || null)));
}

const saveOption = {
  async prepare({ items, projectId }) {
    const options = await loadByProject('inspectionOptions', projectId);
    const warnings = [];
    const rows = items.map((item, i) => {
      const hits = findOptions(options, item);
      if (hits.length > 1) throw new Error(`「${item.name}」在多個工程種類底下，請指定所屬工程種類`);
      const existing = hits[0];
      if (!existing && item.newName) throw new Error(`沒有「${item.name}」這個${item.type}`);
      const parent = existing ? existing.parentValue || null : item.parentValue || null;
      if (parent && !options.some(o => o.type === 'category' && !o.parentValue && o.value === parent) && !items.some(x => x.type === '工程種類' && !x.parentValue && x.name === parent)) {
        throw new Error(`沒有「${parent}」這個工程種類`);
      }
      const before = existing ? optionData(existing) : null;
      const after = optionData({
        ...(before || { type: TYPES[item.type], order: 100 }),
        value: String(item.newName || item.name).trim(), parentValue: parent,
        ...Object.fromEntries(['order', 'color', 'icon'].filter(k => item[k] !== undefined).map(k => [k, item[k]])),
      });
      if (before && JSON.stringify(before) === JSON.stringify(after)) throw new Error(`「${item.name}」沒有要修改的內容`);
      if (before && after.type === 'category' && !parent && after.value !== before.value) warnings.push(`「${before.value}」改名後，底下的細項不會跟著移過去`);
      return {
        key: existing?._docId || `new:${i}`, title: `${existing ? '修改' : '新增'}${item.type}「${item.name}」`,
        fields: optionFields(before, after), data: { id: existing?._docId || null, type: after.type, before },
      };
    });
    if (items.some(i => i.newName)) warnings.push('已記錄的驗屋資料仍保留原名稱');
    return { rows, warnings };
  },

  async execute({ rows, projectId, onProgress }) {
    const undo = [];
    const { applied, failed } = await runRows(rows, async row => {
      const values = Object.fromEntries(row.fields.map(f => [f.key, f.after]));
      const data = optionData({ ...values, type: row.data.type, order: Number(values.order) });
      data.value = String(data.value || '').trim();
      if (!data.value) throw new Error('缺少名稱');
      if (row.data.id) {
        const current = await loadDoc('inspectionOptions', row.data.id);
        if (!current || JSON.stringify(optionData(current)) !== JSON.stringify(row.data.before)) throw new Error('項目已被其他人修改');
      }
      const res = assertOk(await saveInspectionOption({ projectId, optionData: data, ...(row.data.id ? { optionId: row.data.id } : {}) }));
      undo.push({ id: res.id || row.data.id, before: row.data.before, after: data });
      return `${row.data.id ? '修改' : '新增'} ${data.value}`;
    }, { onProgress });
    return { applied, failed, ...(undo.length ? { undo: { options: undo } } : {}) };
  },

  async undo({ undo, projectId }) {
    for (const u of [...undo.options].reverse()) {
      const current = await loadDoc('inspectionOptions', u.id);
      if (!current || JSON.stringify(optionData(current)) !== JSON.stringify(u.after)) return { ok: false, message: `「${u.after.value}」之後已被修改，沒有復原` };
      if (u.before) assertOk(await saveInspectionOption({ projectId, optionData: u.before, optionId: u.id }), '復原失敗');
      else assertOk(await deleteInspectionOption({ optionId: u.id }), '復原失敗');
    }
    return { ok: true };
  },
};

const deleteOption = {
  async prepare({ items, projectId }) {
    const options = await loadByProject('inspectionOptions', projectId);
    const warnings = ['已記錄的驗屋資料不受影響', '無法復原'];
    const rows = items.map(item => {
      const hits = findOptions(options, item);
      if (hits.length !== 1) throw new Error(hits.length ? `請指定「${item.name}」所屬的工程種類` : `沒有「${item.name}」這個${item.type}`);
      const o = hits[0];
      if (o.type === 'category' && !o.parentValue) {
        const subs = options.filter(x => x.type === 'category' && x.parentValue === o.value);
        if (subs.length) warnings.push(`「${o.value}」的 ${subs.length} 個細項會一併刪除`);
      }
      return { key: o._docId, title: `刪除${item.type}「${o.value}」`, fields: optionFields(optionData(o), null) };
    });
    return { rows, warnings, irreversible: true };
  },

  async execute({ rows, onProgress }) {
    const { applied, failed } = await runRows(rows, async row => {
      if (!(await loadDoc('inspectionOptions', row.key))) throw new Error('項目已不存在');
      assertOk(await deleteInspectionOption({ optionId: row.key }), '刪除失敗');
      return row.title;
    }, { onProgress });
    return { applied, failed };
  },
};

// ───────── 棟戶別 ─────────

const findBuilding = async (projectId, name) => (await fetchBuildingsForProject(projectId)).find(b => b.name === name || b.id === name);
const findUnit = async (projectId, buildingId, unitId) => (await fetchUnitsForBuilding(projectId, buildingId)).find(u => u.unitId === unitId);

function checkName(name) {
  const value = String(name || '').trim();
  if (!value || value.includes('/')) throw new Error(`名稱「${name ?? ''}」不可用`);
  return value;
}

/** 依動作檢查現況；allowPending：同一批先新增的棟別 */
async function buildingState(projectId, data, pending = new Set()) {
  const building = await findBuilding(projectId, data.building);
  if (data.action === '新增棟別') {
    if (building) throw new Error(`已經有 ${data.building}`);
    return {};
  }
  if (!building) {
    if (data.action === '新增戶別' && pending.has(data.building)) return {};
    throw new Error(`沒有「${data.building}」這個棟別`);
  }
  if (data.action === '修改棟別名稱') {
    if (await findBuilding(projectId, data.newName)) throw new Error(`已經有 ${data.newName}`);
    return { building };
  }
  if (data.action === '新增戶別') {
    const units = await fetchUnitsForBuilding(projectId, building.id);
    if (units.some(u => u.unitId === data.unitId || u.id === data.unitId)) throw new Error(`${data.building} 已經有 ${data.unitId}`);
    return { building };
  }
  const unit = await findUnit(projectId, building.id, data.unitId);
  if (!unit) throw new Error(`${data.building} 沒有戶號 ${data.unitId}`);
  if (data.action === '修改戶號' && await findUnit(projectId, building.id, data.newName)) throw new Error(`已經有 ${data.newName}`);
  return { building, unit };
}

const saveBuilding = {
  async prepare({ items, projectId }) {
    const pending = new Set(items.filter(i => i.action === '新增棟別').map(i => i.building));
    const rows = [];
    for (const [i, item] of items.entries()) {
      const rename = item.action === '修改棟別名稱' || item.action === '修改戶號';
      const data = {
        action: item.action, building: checkName(item.building),
        unitId: item.action.includes('戶') ? checkName(item.unitId) : null, newName: rename ? checkName(item.newName) : null,
      };
      await buildingState(projectId, data, pending);
      const isUnit = Boolean(data.unitId);
      const before = rename ? (isUnit ? data.unitId : data.building) : null;
      rows.push({
        key: `${i}`, title: `${data.action} ${isUnit ? `${data.building} ${data.unitId}` : data.building}`,
        fields: [{ key: 'name', label: isUnit ? '戶號' : '棟別', type: 'text', before, after: data.newName || data.unitId || data.building }],
        data,
      });
    }
    return { rows };
  },

  async execute({ rows, projectId, onProgress }) {
    const undo = [];
    // 棟別要先建好才能放戶別
    const ordered = [...rows].sort((a, b) => Number(b.data.action === '新增棟別') - Number(a.data.action === '新增棟別'));
    const { applied, failed } = await runRows(ordered, async row => {
      const value = checkName(row.fields[0].after);
      const { action } = row.data;
      const data = { ...row.data, ...(action === '新增棟別' ? { building: value } : action === '新增戶別' ? { unitId: value } : { newName: value }) };
      const { building, unit } = await buildingState(projectId, data);
      if (action === '新增棟別') {
        const res = await addBuildingToProject(projectId, { buildingName: value });
        undo.push({ action, buildingId: res.id });
      } else if (action === '新增戶別') {
        const res = await addUnitToBuilding(projectId, building.id, value);
        undo.push({ action, buildingId: building.id, unitDocId: res.id });
      } else if (action === '修改棟別名稱') {
        await updateBuildingInProject(projectId, building.id, value);
        undo.push({ action, buildingId: building.id, before: building.name, after: value });
      } else {
        await updateUnitInBuilding(projectId, building.id, unit.id, value);
        undo.push({ action, buildingId: building.id, unitDocId: unit.id, before: unit.unitId, after: value });
      }
      return row.title;
    }, { onProgress });
    return { applied, failed, ...(undo.length ? { undo: { steps: undo } } : {}) };
  },

  async undo({ undo, projectId }) {
    for (const s of [...undo.steps].reverse()) {
      if (s.action === '新增戶別') await deleteUnitFromBuilding(projectId, s.buildingId, s.unitDocId);
      else if (s.action === '新增棟別') {
        if ((await fetchUnitsForBuilding(projectId, s.buildingId)).length) return { ok: false, message: '棟別底下已有戶別，沒有刪除' };
        await deleteBuildingFromProject(projectId, s.buildingId);
      } else if (s.action === '修改棟別名稱') {
        const current = (await fetchBuildingsForProject(projectId)).find(b => b.id === s.buildingId);
        if (current?.name !== s.after) return { ok: false, message: '棟別之後已被修改，沒有復原' };
        await updateBuildingInProject(projectId, s.buildingId, s.before);
      } else {
        const current = (await fetchUnitsForBuilding(projectId, s.buildingId)).find(u => u.id === s.unitDocId);
        if (current?.unitId !== s.after) return { ok: false, message: '戶號之後已被修改，沒有復原' };
        await updateUnitInBuilding(projectId, s.buildingId, s.unitDocId, s.before);
      }
    }
    return { ok: true };
  },
};

const deleteBuilding = {
  async prepare({ items, projectId }) {
    const rows = [];
    for (const [i, item] of items.entries()) {
      const data = { action: item.unitId ? '刪除戶別' : '刪除棟別', building: item.building, unitId: item.unitId || null };
      await buildingState(projectId, data);
      rows.push({
        key: `${i}`, title: item.unitId ? `刪除 ${item.building} ${item.unitId}` : `刪除棟別 ${item.building}`,
        fields: [{ key: 'name', label: item.unitId ? '戶號' : '棟別', type: 'text', editable: false, before: item.unitId || item.building, after: null }],
        data,
      });
    }
    return { rows, warnings: ['驗屋紀錄與戶別資料總表不受影響'] };
  },

  async execute({ rows, projectId, onProgress }) {
    const undo = [];
    const { applied, failed } = await runRows(rows, async row => {
      const { building, unit } = await buildingState(projectId, row.data);
      if (unit) {
        await deleteUnitFromBuilding(projectId, building.id, unit.id);
        undo.push({ buildingId: building.id, unitDocId: unit.id, unitId: unit.unitId });
      } else {
        await deleteBuildingFromProject(projectId, building.id);
        undo.push({ buildingId: building.id, name: building.name });
      }
      return row.title;
    }, { onProgress });
    return { applied, failed, ...(undo.length ? { undo: { steps: undo } } : {}) };
  },

  async undo({ undo, projectId }) {
    for (const s of [...undo.steps].reverse()) {
      if (s.unitDocId) {
        await addUnitToBuilding(projectId, s.buildingId, s.unitDocId);
        if (s.unitId !== s.unitDocId) await updateUnitInBuilding(projectId, s.buildingId, s.unitDocId, s.unitId);
      } else {
        if ((await fetchBuildingsForProject(projectId)).some(b => b.id === s.buildingId)) return { ok: false, message: '棟別已重新建立，沒有復原' };
        await addBuildingToProject(projectId, { buildingName: s.buildingId });
        if (s.name !== s.buildingId) await updateBuildingInProject(projectId, s.buildingId, s.name);
      }
    }
    return { ok: true };
  },
};

// ───────── 面積找補／交屋結算設定 ─────────

const AREA_PARAMS = { areaTitle: ['title', '面積找補單標題', 'text'], buildingPct: ['buildingPct', '房屋價款比例', 'number'], sideRatio: ['sideRatio', '陽台公設折算', 'number'], capPct: ['capPct', '找補上限', 'number'], payPct: ['payPct', '實收比例', 'number'], publicArea: ['publicArea', '大公面積', 'number'], shareDen: ['shareDen', '公設持分分母', 'number'] };
const BASIS_LABELS = LOAN_BASES.map(b => b.label);
const ROUND_LABELS = ROUNDINGS.map(r => r.label);
const TYPE_LABELS = TAX_TYPES.map(t => t.label);
const SECTION_LABEL = { area: '面積找補設定', loan: '利息補貼設定', statement: '結算單標題' };
const PERIOD_FIELDS = [['type', '稅別', 'select'], ['label', '期間名稱', 'text'], ['start', '期間起日', 'date'], ['end', '期間迄日', 'date'], ['paidDate', '繳納日', 'date']];

const periodCard = p => (p ? { type: TAX_TYPES.find(t => t.key === p.type)?.label, label: p.label || null, start: p.start || null, end: p.end || null, paidDate: p.paidDate || null } : null);
const periodFields = (before, after) => PERIOD_FIELDS.map(([key, label, type]) => ({
  key, label, type, ...(key === 'type' ? { options: TYPE_LABELS } : {}), ...(after ? {} : { editable: false }),
  before: periodCard(before)?.[key] ?? null, after: after?.[key] ?? null,
}));

const stripMeta = v => {
  const { updatedAt, updatedBy, ...rest } = v || {};
  return rest;
};
const sectionPath = section => (section === 'area' ? 'areaSettlement' : `handoverSettlement.${section}`);
const rawSection = (project, section) => stripMeta(section === 'area' ? project.areaSettlement : project.handoverSettlement?.[section]);
const resolved = (project, projectName) => ({
  area: resolveAreaSettings(project.areaSettlement || {}, projectName),
  ...resolveSettleSettings(project.handoverSettlement, projectName),
});

async function assertSettle(projectId, projectName, user) {
  const permissions = (await loadDoc('userPermissions', user.key))?.permissions || {};
  const mine = permissions[projectId] || Object.values(permissions).find(p => p.projectName === projectName);
  if (!mine?.systems?.includes('交屋結算')) throw new Error('您沒有「交屋結算」權限');
}

const settlementSettings = {
  async prepare({ items, projectId, projectName, user }) {
    await assertSettle(projectId, projectName, user);
    const project = await loadDoc('projects', projectId) || {};
    const current = resolved(project, projectName);
    const rows = [];
    const sections = new Map();
    const section = key => {
      if (!sections.has(key)) sections.set(key, []);
      return sections.get(key);
    };
    for (const item of items) {
      for (const [param, [key, label, type]] of Object.entries(AREA_PARAMS)) {
        if (item[param] === undefined) continue;
        section('area').push({ key, label, type, before: current.area[key] ?? null, after: item[param] });
      }
      if (item.loanBasis !== undefined) {
        const basis = LOAN_BASES.find(b => b.label === item.loanBasis || b.key === item.loanBasis);
        if (!basis) throw new Error(`利息補貼基準只能是：${BASIS_LABELS.join('、')}`);
        section('loan').push({ key: 'basis', label: '補貼基準', type: 'select', options: BASIS_LABELS, before: LOAN_BASES.find(b => b.key === current.loan.basis).label, after: basis.label });
      }
      if (item.rounding !== undefined) section('loan').push({ key: 'rounding', label: '進位方式', type: 'select', options: ROUND_LABELS, before: ROUNDINGS.find(r => r.key === current.loan.rounding).label, after: item.rounding });
      if (item.housePct !== undefined) section('loan').push({ key: 'housePct', label: '房屋比例', type: 'number', unit: '%', before: current.loan.housePct, after: item.housePct });
      if (item.statementTitle !== undefined) section('statement').push({ key: 'title', label: '結算單標題', type: 'text', before: current.statement.title || null, after: item.statementTitle });

      if (!item.periodAction) continue;
      const existing = item.periodAction === '新增' ? null : current.tax.periods.find(p => p.id === item.periodId);
      if (item.periodAction !== '新增' && !existing) throw new Error(`沒有期間編號 ${item.periodId}`);
      let after = null;
      if (item.periodAction !== '刪除') {
        const base = periodCard(existing) || { type: null, label: null, start: null, end: null, paidDate: null };
        const given = { type: item.taxType, label: item.periodLabel, start: item.periodStart, end: item.periodEnd, paidDate: item.paidDate };
        after = Object.fromEntries(Object.entries(base).map(([k, v]) => [k, given[k] !== undefined ? given[k] : v]));
        if (!after.type || !after.start || !after.end) throw new Error('課稅期間需要稅別、起日與迄日');
        if (after.start > after.end) throw new Error('期間起日不可晚於迄日');
      }
      rows.push({
        key: `period:${existing?.id || `new${rows.length}`}`, title: `${item.periodAction}課稅期間`,
        fields: periodFields(existing, after), data: { section: 'tax', action: item.periodAction, id: existing?.id || null, before: existing ? periodCard(existing) : null },
      });
    }
    for (const [key, fields] of sections) {
      rows.push({ key, title: SECTION_LABEL[key], fields, data: { section: key } });
    }
    if (!rows.length) throw new Error('沒有要修改的設定');
    return { rows, warnings: ['面積找補與交屋結算的金額會依新設定重新計算'] };
  },

  async execute({ rows, projectId, projectName, user }) {
    await assertSettle(projectId, projectName, user);
    const project = await loadDoc('projects', projectId) || {};
    const current = resolved(project, projectName);
    const patches = {};
    let periods = null;
    const { applied, failed } = await runRows(rows, row => {
      const { section, action, id, before } = row.data;
      if (section === 'tax') {
        const list = periods || current.tax.periods.map(p => ({ ...p }));
        const existing = id ? list.find(p => p.id === id) : null;
        if (id && JSON.stringify(periodCard(existing)) !== JSON.stringify(before)) throw new Error('課稅期間已被其他人修改');
        if (action === '刪除') periods = list.filter(p => p.id !== id);
        else {
          const v = Object.fromEntries(row.fields.map(f => [f.key, f.after]));
          const type = TAX_TYPES.find(t => t.label === v.type)?.key;
          if (!type || !v.start || !v.end || v.start > v.end) throw new Error('課稅期間資料不完整');
          const next = { id: id || newPeriodId(list), type, label: v.label || '', start: v.start, end: v.end, paidDate: v.paidDate || '' };
          periods = id ? list.map(p => (p.id === id ? next : p)) : [...list, next];
        }
        return `${row.title}完成`;
      }
      const patch = {};
      for (const f of row.fields) {
        const now = f.key === 'basis' ? LOAN_BASES.find(b => b.key === current.loan.basis).label
          : f.key === 'rounding' ? ROUNDINGS.find(r => r.key === current.loan.rounding).label
            : (section === 'area' ? current.area : current[section])[f.key];
        if (!sameValue(now, f.before)) throw new Error(`「${f.label}」已被其他人修改`);
        let value = f.after;
        if (f.key === 'basis') value = LOAN_BASES.find(b => b.label === f.after)?.key;
        if (f.key === 'rounding') value = ROUNDINGS.find(r => r.label === f.after)?.key;
        if (f.type === 'number') {
          value = value === null || value === '' ? null : Number(value);
          if (value === null && f.key !== 'publicArea') throw new Error(`「${f.label}」不可空白`);
          if (value !== null && (value < 0 || (['buildingPct', 'capPct', 'payPct', 'housePct'].includes(f.key) && value > 100))) throw new Error(`「${f.label}」超出範圍`);
        }
        if (value === undefined) throw new Error(`「${f.label}」的值不正確`);
        patch[f.key] = value ?? (f.type === 'number' ? null : '');
      }
      patches[section] = patch;
    });
    if (periods) patches.tax = { periods };
    const meta = { updatedAt: new Date(), updatedBy: user.name };
    const update = {};
    const undo = [];
    for (const [key, patch] of Object.entries(patches)) {
      const before = rawSection(project, key);
      const after = key === 'area' ? { ...before, ...patch } : key === 'loan' ? { ...current.loan, ...patch } : patch;
      update[sectionPath(key)] = { ...after, ...meta };
      undo.push({ section: key, before, after });
    }
    if (!undo.length) return { applied, failed };
    const res = await updateProjectSettings(projectId, update);
    if (res?.status !== 'success') return { applied: [], failed: [...failed, res?.message || '儲存失敗'] };
    return { applied, failed, undo: { sections: undo } };
  },

  async undo({ undo, projectId, projectName, user }) {
    await assertSettle(projectId, projectName, user);
    const project = await loadDoc('projects', projectId) || {};
    const same = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].every(k => JSON.stringify(a[k]) === JSON.stringify(b[k]));
    if (undo.sections.some(s => !same(rawSection(project, s.section), s.after))) return { ok: false, message: '設定之後已被修改，沒有復原' };
    const meta = { updatedAt: new Date(), updatedBy: user.name };
    // 原本沒有設定過的區段寫回預設值
    const fallback = { area: DEFAULT_AREA_SETTINGS || {}, loan: resolveSettleSettings().loan, statement: { title: '' }, tax: { periods: [] } };
    assertOk(await updateProjectSettings(projectId, Object.fromEntries(undo.sections.map(s => [
      sectionPath(s.section), { ...(Object.keys(s.before).length ? s.before : fallback[s.section]), ...meta },
    ]))), '復原失敗');
    return { ok: true };
  },
};

export default {
  'inspection.save_option': saveOption,
  'inspection.delete_option': deleteOption,
  'inspection.save_building': saveBuilding,
  'inspection.delete_building': deleteBuilding,
  'inspection.settlement_settings': settlementSettings,
};
