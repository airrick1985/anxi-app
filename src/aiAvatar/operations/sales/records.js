// 退戶、復原退戶、退戶紀錄修改
import {
  cancelPurchase, restoreCancelledPurchase, updateCancelReason, updateCancellationDate,
  softDeleteCancelledPurchase, undoSoftDeleteCancelledPurchase, hardDeleteCancelledPurchase, updateRemarks,
} from '@/api';
import { materializeNotes, newNoteId } from '@/utils/remarkNotes';
import { Timestamp } from 'firebase/firestore';
import { CANCEL_REASONS } from '@/utils/cancelReasons';
import { runRows, describeRow, sameValue, changedFields } from '../../registry';
import { readDoc, listByProject, findByProject, ok, values, assertUnchanged, dateKey, undoEach } from './common';

const today = () => dateKey(new Date());
const reasonField = (before, after) => ({
  key: 'reasons', label: '退戶原因', type: 'multiselect', options: [...new Set([...CANCEL_REASONS, ...before, ...after])], before, after, required: true,
});

async function ownRecord(projectId, id) {
  const record = await readDoc('cancelledPurchases', id);
  if (!record || record.projectId !== projectId) throw new Error('找不到退戶紀錄');
  return record;
}
const notesOf = r => materializeNotes(r.remarkNotes, r.remarks);
const noteKey = notes => notes.map(n => `${n.noteId}|${n.content}`).join('\n');

/** 備註留言的新增／修改／刪除卡片欄位 */
function noteFields(record, item) {
  const fields = [];
  const target = id => {
    const note = notesOf(record).find(n => n.noteId === id);
    if (!note) throw new Error('查無這則備註');
    return note;
  };
  if (item.addRemark) fields.push({ key: 'addRemark', label: '新增備註', type: 'textarea', before: null, after: item.addRemark });
  if (item.editNoteId && item.editContent) fields.push({ key: `edit:${item.editNoteId}`, label: '修改備註', type: 'textarea', before: target(item.editNoteId).content, after: item.editContent });
  if (item.removeNoteId) fields.push({ key: `remove:${item.removeNoteId}`, label: `刪除備註：${target(item.removeNoteId).content.slice(0, 20)}`, type: 'boolean', before: false, after: true });
  return fields;
}
const isNoteField = f => f.key === 'addRemark' || f.key.includes(':');

/** 依卡片欄位組出新的留言陣列（與備註面板相同的格式） */
function nextNotes(record, row, user) {
  let notes = notesOf(record);
  for (const f of row.fields.filter(isNoteField)) {
    const [kind, id] = f.key.split(':');
    if (kind === 'addRemark' && f.after) {
      notes = [...notes, { noteId: newNoteId(), type: 'user', category: 'general', content: String(f.after).trim(), images: [], authorName: user.name, authorKey: user.key, createdAt: Timestamp.now(), updatedAt: null, pinned: false }];
    } else if (kind === 'edit') {
      const note = notes.find(n => n.noteId === id);
      if (!note || note.content !== f.before) throw new Error('備註已被其他人修改');
      notes = notes.map(n => (n === note ? { ...n, content: String(f.after || '').trim(), updatedAt: Timestamp.now() } : n));
    } else if (kind === 'remove' && f.after) {
      notes = notes.filter(n => n.noteId !== id);
    }
  }
  return notes;
}
const saveNotes = async (projectId, id, notes, operator) => ok(await updateRemarks(projectId, id, null, operator, notes));

const recordState = r => ({
  reasons: r.cancelReasons || [], date: dateKey(r._cancellationMeta?.cancellationDate || r.cancellationDate), deleted: r._isDeleted === true,
});

async function saveRecord(projectId, id, from, to, operator) {
  if (!sameValue(from.reasons, to.reasons)) ok(await updateCancelReason(projectId, id, to.reasons, operator));
  if (!sameValue(from.date, to.date)) ok(await updateCancellationDate(projectId, id, to.date, operator));
  if (from.deleted !== to.deleted) {
    ok(await (to.deleted ? softDeleteCancelledPurchase : undoSoftDeleteCancelledPurchase)(projectId, id, operator));
  }
}

export default {
  'sales.cancel_purchase': {
    async prepare({ items, projectId }) {
      const rows = [];
      for (const item of items) {
        const unit = await findByProject('salesHouseholds', projectId, 'unitId', item.unitId);
        if (!unit) throw new Error(`查無戶別 ${item.unitId}`);
        const parkings = (await listByProject('salesParkings', projectId)).filter(p => p.buyerUnitId === unit.unitId);
        rows.push({
          key: unit.unitId, title: unit.unitId, subtitle: unit.buyerName || undefined,
          fields: [
            { key: 'status', label: '銷控狀態', type: 'text', before: unit.salesStatus_backend || null, after: null, editable: false },
            { key: 'buyer', label: '買方姓名', type: 'text', before: unit.buyerName || null, after: null, editable: false },
            { key: 'parking', label: '車位', type: 'text', before: parkings.map(p => p.spotId).join('、') || null, after: null, editable: false },
            reasonField([], item.reasons || []),
            { key: 'date', label: '退戶日期', type: 'date', before: null, after: item.date || today(), required: true },
          ],
          ...(!unit.salesStatus_backend && !unit.buyerName ? { blocked: '目前沒有銷控狀態與買方資料，無需退戶' } : {}),
        });
      }
      return { rows, highRisk: true, warnings: ['買方資料、付款進度、銷售人員與車位關聯將清空，並備份到退戶紀錄'] };
    },
    async execute({ rows, projectId, projectName, user, onProgress }) {
      const followUp = []; const done = [];
      const result = await runRows(rows, async row => {
        const v = values(row);
        if (!v.reasons?.length) throw new Error('請選擇退戶原因');
        if (!v.date) throw new Error('請選擇退戶日期');
        const unit = await findByProject('salesHouseholds', projectId, 'unitId', row.key);
        const before = Object.fromEntries(row.fields.map(f => [f.key, f.before]));
        if (!unit || !sameValue(unit.salesStatus_backend, before.status) || !sameValue(unit.buyerName, before.buyer)) throw new Error('戶別資料已被其他人修改');
        const res = ok(await cancelPurchase(projectName, projectId, row.key, user.name, v.reasons, v.date), '退戶失敗');
        done.push({ title: row.title, unitId: row.key, cancellationId: res.cancellationId });
        const n = res.notification;
        if (n?.statusChanged && n.eligibleRecipients?.length) {
          followUp.push({ type: 'salesStatusNotify', projectId, projectName, unitId: row.key, oldStatus: n.oldStatus, newStatus: n.newStatus, triggerType: 'cancel', recipients: n.eligibleRecipients });
        }
        return `${row.title}：已退戶（${v.reasons.join('、')}）`;
      }, { onProgress });
      return {
        applied: result.applied, failed: result.failed,
        ...(done.length ? { undo: done } : {}), ...(followUp.length ? { followUp } : {}),
      };
    },
    async undo({ undo, projectId, user }) {
      return undoEach(undo, async ({ unitId, cancellationId }) => {
        const unit = await findByProject('salesHouseholds', projectId, 'unitId', unitId);
        if (unit?.salesStatus_backend || unit?.buyerName) throw new Error('退戶後已有新的銷售資料，未復原');
        ok(await restoreCancelledPurchase(projectId, cancellationId, user.name, false, false), '復原失敗');
      });
    },
  },

  'sales.restore_cancelled': {
    async prepare({ items, projectId }) {
      const rows = [];
      for (const item of items) {
        const record = await ownRecord(projectId, item.cancelledDocId);
        rows.push({
          key: record.id, title: record.unitId, subtitle: record.buyerName || undefined,
          fields: [
            { key: 'status', label: '銷控狀態', type: 'text', before: null, after: record.salesStatus_backend || null, editable: false },
            { key: 'buyer', label: '買方姓名', type: 'text', before: null, after: record.buyerName || null, editable: false },
            { key: 'keepRecord', label: '保留退戶紀錄', type: 'boolean', before: null, after: item.keepRecord === true },
            { key: 'skipParkingConflicts', label: '略過已被使用的車位', type: 'boolean', before: null, after: item.skipParkingConflicts === true },
          ],
          ...(record._isRestored ? { blocked: '這筆紀錄已復原過' } : {}),
        });
      }
      return { rows, highRisk: true, irreversible: true, warnings: ['會用退戶當時的資料覆蓋戶別目前內容'] };
    },
    async execute({ rows, projectId, user, onProgress }) {
      const { applied, failed } = await runRows(rows, async row => {
        const v = values(row);
        await ownRecord(projectId, row.key);
        ok(await restoreCancelledPurchase(projectId, row.key, user.name, v.keepRecord === true, v.skipParkingConflicts === true), '復原失敗');
        return `${row.title}：已復原退戶`;
      }, { onProgress });
      return { applied, failed };
    },
  },

  'sales.delete_cancel_record': {
    async prepare({ items, projectId }) {
      const rows = [];
      for (const item of items) {
        const record = await ownRecord(projectId, item.cancelledDocId);
        rows.push({ key: record.id, title: record.unitId, subtitle: record.buyerName || undefined, fields: [{ key: 'delete', label: '永久刪除紀錄', type: 'text', before: record.id, after: null, editable: false }] });
      }
      return { rows, highRisk: true, irreversible: true, warnings: ['退戶原因與備註一併刪除，無法找回'] };
    },
    async execute({ rows, projectId, user, onProgress }) {
      const { applied, failed } = await runRows(rows, async row => {
        await ownRecord(projectId, row.key);
        ok(await hardDeleteCancelledPurchase(projectId, row.key, user.name), '刪除失敗');
        return `${row.title}：退戶紀錄已永久刪除`;
      }, { onProgress });
      return { applied, failed };
    },
  },

  'sales.update_cancel_record': {
    async prepare({ items, projectId }) {
      const rows = [];
      for (const item of items) {
        const record = await ownRecord(projectId, item.cancelledDocId);
        const now = recordState(record);
        rows.push({
          key: record.id, title: record.unitId, subtitle: record.buyerName || undefined,
          fields: [
            reasonField(now.reasons, item.reasons || now.reasons),
            { key: 'date', label: '退戶日期', type: 'date', before: now.date, after: item.date || now.date },
            { key: 'deleted', label: '刪除紀錄', type: 'boolean', before: now.deleted, after: item.deleted ?? now.deleted },
            ...noteFields(record, item),
          ],
        });
      }
      return { rows, highRisk: items.some(i => i.deleted === true) };
    },
    async execute({ rows, projectId, user, onProgress }) {
      const undo = [];
      const { applied, failed } = await runRows(rows, async row => {
        if (!changedFields(row).length) throw new Error('沒有要修改的內容');
        const record = await ownRecord(projectId, row.key);
        const current = recordState(record);
        assertUnchanged(row, current);
        const next = values(row);
        let notes;
        if (row.fields.some(f => isNoteField(f) && !sameValue(f.before, f.after))) {
          const list = nextNotes(record, row, user);
          notes = { before: notesOf(record), after: noteKey(list) };
          await saveNotes(projectId, row.key, list, user.name);
        }
        await saveRecord(projectId, row.key, current, { ...current, reasons: next.reasons, deleted: next.deleted, date: next.date || current.date }, user.name);
        const state = keys => Object.fromEntries(['reasons', 'date', 'deleted'].map(k => [k, keys(k)]));
        undo.push({ title: row.title, id: row.key, notes, before: current, after: state(k => (k === 'date' ? next.date || current.date : next[k])) });
        return describeRow(row);
      }, { onProgress });
      return { applied, failed, ...(undo.length ? { undo } : {}) };
    },
    async undo({ undo, projectId, user }) {
      return undoEach(undo, async ({ id, before, after, notes }) => {
        const record = await ownRecord(projectId, id);
        const current = recordState(record);
        if (Object.keys(after).some(k => !sameValue(current[k], after[k]))) throw new Error('紀錄之後又被修改過');
        if (notes) {
          if (noteKey(notesOf(record)) !== notes.after) throw new Error('備註之後又被修改過');
          await saveNotes(projectId, id, notes.before, user.name);
        }
        await saveRecord(projectId, id, current, { ...current, ...before, date: before.date || current.date }, user.name);
      });
    },
  },
};
