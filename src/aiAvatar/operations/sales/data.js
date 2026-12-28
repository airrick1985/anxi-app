// 車位資料、戶別標籤與加註、報價核准與備註、銷售圖面名稱
import { doc, updateDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '@/firebase';
import {
  updateParkingLot, listQuoteApproverCandidates, updateProjectSalesSettings, fetchQuoteRemark, saveQuoteRemark, getSalesDrawing, updateSalesDrawing, duplicateSalesDrawing, deleteSalesDrawing,
} from '@/api';
import { parkingChanges } from '@/services/sales/parkingSave';
import { buildCommitmentOverrides, classifyCommitment } from '@/utils/salesStatusGroups';
import { normalizeSalespersons } from '@/utils/salespersonUtils';
import { addDaysKey, DEFAULT_RESERVATION_DAYS } from '@/composables/useParkingRatio';
import { BACKEND_STATUSES } from '@/utils/parkingSpotCard';
import { normalizeUnitTags } from '@/utils/unitTags';
import { isAnnotationHtmlEmpty } from '@/utils/unitAnnotation';
import { runRows, describeRow, sameValue, changedFields } from '../../registry';
import { readDoc, listByProject, findByProject, ok, values, assertUnchanged, dateKey, encode, decode, undoEach } from './common';

// ---- 車位 ----
const PARKING_FIELDS = {
  status_backend: { label: '狀態', type: 'select' }, price_list: { label: '表價', type: 'number', unit: '萬' }, price_floor: { label: '底價', type: 'number', unit: '萬' },
  price_transaction: { label: '成交價', type: 'number', unit: '萬' }, buyerName: { label: '買方姓名', type: 'text' }, salesperson: { label: '銷售人員', type: 'multiselect' },
  reservedBy: { label: '保留人', type: 'text' }, reservedUntil: { label: '保留到期', type: 'date' }, reservedNote: { label: '保留備註', type: 'text' },
  type: { label: '類型', type: 'select', options: ['法定', '增設', '獎勵'] }, type2: { label: '車位形式', type: 'text' }, size: { label: '尺寸', type: 'text' }, remarks: { label: '備註', type: 'text' },
  deed_type: { label: '權狀類型', type: 'text' }, area: { label: '面積', type: 'number' }, area_ping: { label: '面積（坪）', type: 'number' },
  buyerUnitId: { label: '戶別', type: 'text' }, status: { label: '報價系統狀態', type: 'text' },
};

function parkingValue(key, v) {
  if (key === 'salesperson') return normalizeSalespersons(v);
  if (key === 'reservedUntil') return dateKey(v);
  if (key === 'status_backend') return !v || v === '可售' ? '' : v;
  return v === undefined || v === '' ? null : v;
}

async function parkingEnv(projectId) {
  const [parameters, personnel] = await Promise.all([listByProject('salesParameters', projectId), listByProject('salesPersonnel', projectId)]);
  return { parameters, personnel, tierOverrides: buildCommitmentOverrides(parameters) };
}

const findSpot = async (projectId, spotId) => {
  const spot = await findByProject('salesParkings', projectId, 'spotId', spotId);
  if (!spot) throw new Error(`查無車位 ${spotId}`);
  return spot;
};

const updateParking = {
  async prepare({ items, projectId }) {
    const env = await parkingEnv(projectId);
    const statuses = [...new Set([...BACKEND_STATUSES, ...env.parameters.map(p => p.statusName).filter(Boolean)])];
    const rows = [];
    for (const item of items) {
      const spot = await findSpot(projectId, item.spotId);
      const fields = Object.entries(PARKING_FIELDS).filter(([k]) => item[k] !== undefined).map(([key, meta]) => ({
        key, ...meta, before: parkingValue(key, spot[key]), after: parkingValue(key, item[key]),
        ...(key === 'status_backend' ? { options: [{ title: '可售', value: '' }, ...statuses] } : {}),
        ...(key === 'salesperson' ? { options: env.personnel.map(p => p.name) } : {}),
      }));
      rows.push({ key: spot.spotId, title: spot.spotId, subtitle: spot.buyerUnitId || undefined, fields });
    }
    return { rows };
  },
  async execute({ rows, projectId, onProgress }) {
    const env = await parkingEnv(projectId);
    const undo = [];
    const { applied, failed } = await runRows(rows, async row => {
      if (!changedFields(row).length) throw new Error('沒有要修改的內容');
      const spot = await findSpot(projectId, row.key);
      assertUnchanged(row, Object.fromEntries(row.fields.map(f => [f.key, parkingValue(f.key, spot[f.key])])));
      const original = { ...spot, reservedUntil: dateKey(spot.reservedUntil) || '' };
      const edited = { ...original, ...Object.fromEntries(changedFields(row).map(f => [f.key, parkingValue(f.key, f.after)])) };
      // 與編輯車位對話框相同：切到暫時保留且沒有到期日時，預設今天起算
      if (classifyCommitment(edited.status_backend, env.tierOverrides) === 'held' && !edited.reservedUntil) edited.reservedUntil = addDaysKey(DEFAULT_RESERVATION_DAYS);
      const changes = parkingChanges(original, edited, env);
      if (Object.keys(changes).length) await updateParkingLot(spot.id, { ...changes, updatedAt: new Date() });
      undo.push({ title: row.title, id: spot.id, fields: Object.keys(changes).map(k => ({ k, from: encode(spot[k]), to: encode(changes[k]) })) });
      return describeRow(row);
    }, { onProgress });
    return { applied, failed, ...(undo.length ? { undo } : {}) };
  },
  async undo({ undo }) {
    return undoEach(undo, async ({ id, fields }) => {
      const spot = await readDoc('salesParkings', id);
      if (!spot || fields.some(f => !sameValue(encode(spot[f.k]), f.to))) throw new Error('車位之後又被修改過');
      await updateParkingLot(id, { ...Object.fromEntries(fields.map(f => [f.k, decode(f.from)])), updatedAt: new Date() });
    });
  },
};

// ---- 戶別標籤與加註（檢視模式即時寫入的欄位，局部更新）----
const plain = html => String(html || '').replace(/<\/(p|div|li)>|<br\s*\/?>/g, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim() || null;
const escapeHtml = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const toHtml = (text, wrap) => String(text).split('\n').map(line => wrap(escapeHtml(line))).join('');
const tagText = tags => normalizeUnitTags(tags).map(t => t.text).join('、') || null;
const marksOf = unit => ({ tags: tagText(unit.unitTags), annotation: plain(unit.unitAnnotation?.html) });

const findUnit = async (projectId, unitId) => {
  const unit = await findByProject('salesHouseholds', projectId, 'unitId', unitId);
  if (!unit) throw new Error(`查無戶別 ${unitId}`);
  return unit;
};
const writeUnit = (id, data) => updateDoc(doc(db, 'salesHouseholds', id), { ...data, updatedAt: serverTimestamp() });

const updateMarks = {
  async prepare({ items, projectId }) {
    const rows = [];
    for (const item of items) {
      const unit = await findUnit(projectId, item.unitId);
      const now = marksOf(unit);
      const fields = [];
      if (item.tags !== undefined) fields.push({ key: 'tags', label: '文字標籤（以、分隔）', type: 'text', before: now.tags, after: (item.tags || []).join('、') || null });
      if (item.annotation !== undefined) fields.push({ key: 'annotation', label: '加註說明', type: 'textarea', before: now.annotation, after: item.annotation || null });
      if (!fields.length) throw new Error('沒有要修改的內容');
      rows.push({ key: unit.unitId, title: unit.unitId, subtitle: unit.buyerName || undefined, fields });
    }
    return { rows };
  },
  async execute({ rows, projectId, user, onProgress }) {
    const undo = [];
    const { applied, failed } = await runRows(rows, async row => {
      const unit = await findUnit(projectId, row.key);
      assertUnchanged(row, marksOf(unit));
      const data = {};
      for (const f of changedFields(row)) {
        if (f.key === 'tags') {
          const old = normalizeUnitTags(unit.unitTags);
          data.unitTags = normalizeUnitTags(String(f.after || '').split(/[、,，\n]/).map(t => old.find(o => o.text === t.trim()) || t));
        } else {
          const html = f.after ? toHtml(f.after, line => `<p>${line}</p>`) : '';
          data.unitAnnotation = isAnnotationHtmlEmpty(html) ? null : { html, updatedAt: new Date().toISOString(), updatedBy: user.name };
        }
      }
      if (!Object.keys(data).length) throw new Error('沒有要修改的內容');
      await writeUnit(unit.id, data);
      undo.push({ title: row.title, id: unit.id, before: Object.fromEntries(Object.keys(data).map(k => [k, unit[k] ?? null])), after: marksOf({ ...unit, ...data }) });
      return describeRow(row);
    }, { onProgress });
    return { applied, failed, ...(undo.length ? { undo } : {}) };
  },
  async undo({ undo }) {
    return undoEach(undo, async ({ id, before, after }) => {
      const unit = await readDoc('salesHouseholds', id);
      const now = marksOf(unit || {});
      if (!unit || ('unitTags' in before && now.tags !== after.tags) || ('unitAnnotation' in before && now.annotation !== after.annotation)) throw new Error('之後又被修改過');
      await writeUnit(id, before);
    });
  },
};

// ---- 報價核准設定 ----
const approvalOf = project => ({ tolerance: Number(project?.quoteFloorTolerance) || 0, approverKeys: project?.quoteApprovers || [] });
const saveApproval = (projectId, v, userName) => updateProjectSalesSettings(projectId, {
  quoteApprovers: v.approverKeys, quoteFloorTolerance: v.tolerance,
  quoteApprovalMeta: { updatedBy: userName, updatedAt: new Date().toISOString() },
});

const updateApproval = {
  async prepare({ items, projectId, user }) {
    const [project, res] = await Promise.all([readDoc('projects', projectId), listQuoteApproverCandidates({ projectId, operatorKey: user.key })]);
    ok(res, '無法讀取主管名單');
    const now = approvalOf(project);
    const item = items[0];
    return {
      rows: [{
        key: projectId, title: '報價核准設定',
        fields: [
          { key: 'tolerance', label: '授權額度', type: 'number', unit: '萬', before: now.tolerance, after: item.tolerance ?? now.tolerance },
          {
            key: 'approverKeys', label: '核准主管', type: 'multiselect', before: now.approverKeys, after: item.approverKeys ?? now.approverKeys,
            options: res.candidates.filter(c => c.hasLine || c.hasEmail).map(c => ({ title: c.name, value: c.userKey })),
          },
        ],
      }],
    };
  },
  async execute({ rows, projectId, user }) {
    const undo = [];
    const { applied, failed } = await runRows(rows, async row => {
      const res = ok(await listQuoteApproverCandidates({ projectId, operatorKey: user.key }), '無法讀取主管名單');
      const current = approvalOf(await readDoc('projects', projectId));
      assertUnchanged(row, current);
      const v = values(row);
      const tolerance = Number(v.tolerance ?? 0);
      if (!Number.isFinite(tolerance) || tolerance < 0) throw new Error('授權額度請輸入 0 或正數');
      // 與設定視窗相同：收不到通知的人不列入
      const reachable = new Set(res.candidates.filter(c => c.hasLine || c.hasEmail).map(c => c.userKey));
      const next = { tolerance, approverKeys: (v.approverKeys || []).filter(k => reachable.has(k)) };
      await saveApproval(projectId, next, user.name);
      undo.push({ title: row.title, before: current, after: next });
      return describeRow(row);
    });
    return { applied, failed, ...(undo.length ? { undo } : {}) };
  },
  async undo({ undo, projectId, user }) {
    return undoEach(undo, async ({ before, after }) => {
      const now = approvalOf(await readDoc('projects', projectId));
      if (!sameValue(now.tolerance, after.tolerance) || !sameValue(now.approverKeys, after.approverKeys)) throw new Error('之後又被修改過');
      await saveApproval(projectId, before, user.name);
    });
  },
};

// ---- 報價備註 ----
const remarkHtml = async projectId => ok(await fetchQuoteRemark(projectId), '讀取失敗').data?.content || '';

const updateRemark = {
  async prepare({ items, projectId }) {
    const before = plain(await remarkHtml(projectId));
    return { rows: [{ key: projectId, title: '報價備註', fields: [{ key: 'content', label: '內容', type: 'textarea', before, after: items[0].content || null }] }], warnings: ['整段取代，原有的文字樣式不會保留'] };
  },
  async execute({ rows, projectId, user }) {
    const undo = [];
    const { applied, failed } = await runRows(rows, async row => {
      const old = await remarkHtml(projectId);
      assertUnchanged(row, { content: plain(old) });
      const text = values(row).content;
      const html = text ? toHtml(text, line => `<div>${line || '<br>'}</div>`) : '';
      ok(await saveQuoteRemark(projectId, html, user.name));
      undo.push({ title: row.title, before: old, after: html });
      return '報價備註已更新';
    });
    return { applied, failed, ...(undo.length ? { undo } : {}) };
  },
  async undo({ undo, projectId, user }) {
    return undoEach(undo, async ({ before, after }) => {
      if (await remarkHtml(projectId) !== after) throw new Error('之後又被修改過');
      ok(await saveQuoteRemark(projectId, before, user.name));
    });
  },
};

// ---- 銷售圖面名稱 ----
const drawingOf = async (projectId, id) => {
  const d = await getSalesDrawing(id);
  if (!d || d.projectId !== projectId) throw new Error('找不到圖面');
  return d;
};
const renameTo = (id, name, user) => updateSalesDrawing(id, { name }, { userKey: user.key, name: user.name });

const renameDrawing = {
  async prepare({ items, projectId }) {
    const rows = [];
    for (const item of items) {
      const d = await drawingOf(projectId, item.drawingId);
      rows.push({ key: d.id, title: d.name, fields: [{ key: 'name', label: '名稱', type: 'text', before: d.name, after: item.name, required: true }] });
    }
    return { rows };
  },
  async execute({ rows, projectId, user, onProgress }) {
    const undo = [];
    const { applied, failed } = await runRows(rows, async row => {
      const d = await drawingOf(projectId, row.key);
      assertUnchanged(row, { name: d.name });
      const name = String(values(row).name || '').trim();
      if (!name) throw new Error('請輸入名稱');
      await renameTo(d.id, name, user);
      undo.push({ title: row.title, id: d.id, before: d.name, after: name });
      return describeRow(row);
    }, { onProgress });
    return { applied, failed, ...(undo.length ? { undo } : {}) };
  },
  async undo({ undo, projectId, user }) {
    return undoEach(undo, async ({ id, before, after }) => {
      if ((await drawingOf(projectId, id)).name !== after) throw new Error('之後又被改名');
      await renameTo(id, before, user);
    });
  },
};

// ---- 銷售圖面複製與刪除 ----
const duplicateDrawing = {
  async prepare({ items, projectId }) {
    const rows = [];
    for (const item of items) {
      const d = await drawingOf(projectId, item.drawingId);
      rows.push({ key: d.id, title: d.name, fields: [{ key: 'name', label: '新圖面名稱', type: 'text', before: null, after: item.name || `${d.name} (複製)`, required: true }] });
    }
    return { rows };
  },
  async execute({ rows, projectId, user, onProgress }) {
    const undo = [];
    const { applied, failed } = await runRows(rows, async row => {
      const name = String(values(row).name || '').trim();
      if (!name) throw new Error('請輸入名稱');
      const id = await duplicateSalesDrawing(await drawingOf(projectId, row.key), name, { userKey: user.key, name: user.name });
      undo.push({ title: name, id, name });
      return `${row.title}：已複製為「${name}」`;
    }, { onProgress });
    return { applied, failed, ...(undo.length ? { undo } : {}) };
  },
  async undo({ undo, projectId }) {
    return undoEach(undo, async ({ id, name }) => {
      const d = await drawingOf(projectId, id);
      if (d.name !== name || d.rev > 1) throw new Error('複製出的圖面已被修改，未刪除');
      // 底圖與原圖共用，不可刪到原檔
      await deleteSalesDrawing({ ...d, thumbnailUrl: null });
    });
  },
};

const removeDrawing = {
  async prepare({ items, projectId }) {
    const rows = [];
    for (const item of items) {
      const d = await drawingOf(projectId, item.drawingId);
      rows.push({ key: d.id, title: d.name, fields: [{ key: 'delete', label: '刪除圖面', type: 'text', before: d.name, after: null, editable: false }] });
    }
    return { rows, highRisk: true, irreversible: true };
  },
  async execute({ rows, projectId, onProgress }) {
    const { applied, failed } = await runRows(rows, async row => {
      const d = await drawingOf(projectId, row.key);
      if (d.name !== row.fields[0].before) throw new Error('圖面已被改名');
      await deleteSalesDrawing(d);
      return `已刪除圖面「${d.name}」`;
    }, { onProgress });
    return { applied, failed };
  },
};

export default {
  'sales.duplicate_drawing': duplicateDrawing,
  'sales.delete_drawing': removeDrawing,
  'sales.update_parking': updateParking,
  'sales.update_unit_marks': updateMarks,
  'sales.update_quote_approval': updateApproval,
  'sales.update_quote_remark': updateRemark,
  'sales.rename_drawing': renameDrawing,
};
