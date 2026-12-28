// 驗屋紀錄：新增、修改、刪除、還原
import {
  addInspectionRecordFB, deleteInspectionRecordFB, fetchBuildingsForProject, fetchUnitsForBuilding, restoreInspectionRecordFB,
  updateInspectionRecordFB, uploadInspectionPhotoFB,
} from '@/api';
import { findHousehold, looseUnitKey } from '@/utils/householdFields';
import { runRows, sameValue } from '../../registry';
import { assertOk, loadByProject, loadDoc, localDate, toDay } from './common';

const FIELDS = [
  ['inspectionDate', '驗屋日期', 'date'], ['phase', '驗屋階段', 'phase'], ['area', '區域', 'area'], ['category', '工程種類', 'category'],
  ['subCategory', '細項', 'sub'], ['status', '狀態', 'status'], ['level', '缺失等級', 'level'], ['progress', '進度', 'progress'],
  ['description', '說明', 'textarea'], ['customerView', '顯示於驗屋報告', 'boolean'],
];
const mainCategories = options => options.filter(o => o.type === 'category' && !o.parentValue).map(o => o.value);
const OPTION_KEYS = ['phase', 'area', 'status', 'level', 'progress'];

const loadOptions = async projectId => (await loadByProject('inspectionOptions', projectId))
  .sort((a, b) => (a.order || Infinity) - (b.order || Infinity));
const valuesOf = (options, type, parent) => options.filter(o => o.type === type && (parent === undefined || o.parentValue === parent)).map(o => o.value);

/** 紀錄上的值 → 卡片值 */
const cardValue = (record, key) => {
  if (key === 'inspectionDate') return record.inspectionDate ? toDay(record.inspectionDate) : null;
  if (key === 'customerView') return record.customerView !== false;
  return record[key] || null;
};

function cardFields(options, before, after, keys) {
  return FIELDS.filter(([key]) => keys.includes(key)).map(([key, label, kind]) => {
    const list = key === 'category' ? mainCategories(options)
      : key === 'subCategory' ? valuesOf(options, 'category', after.category)
        : OPTION_KEYS.includes(key) ? valuesOf(options, key) : null;
    return {
      key, label, type: kind === 'date' || kind === 'boolean' || kind === 'textarea' ? kind : list?.length ? 'select' : 'text',
      ...(list?.length ? { options: list } : {}),
      before: before ? cardValue(before, key) : null, after: after[key],
    };
  });
}

/** 分類必須是建案設定的項目 */
function validate(options, record, keys) {
  for (const key of keys) {
    if (!OPTION_KEYS.includes(key) && key !== 'category' && key !== 'subCategory') continue;
    const [, label] = FIELDS.find(f => f[0] === key);
    const list = key === 'subCategory' ? valuesOf(options, 'category', record.category)
      : key === 'category' ? mainCategories(options)
        : valuesOf(options, key);
    if (!record[key]) throw new Error(`缺少${label}`);
    if (list.length && !list.includes(record[key])) throw new Error(`${label}「${record[key]}」不在設定中，可用：${list.join('、')}`);
  }
}

const toPayload = (key, value) => {
  if (key === 'inspectionDate') return localDate(value).toISOString();
  if (key === 'customerView') return value === true;
  return value ?? '';
};

async function unitList(projectId) {
  const buildings = await fetchBuildingsForProject(projectId);
  const units = (await Promise.all(buildings.map(b => fetchUnitsForBuilding(projectId, b.id)))).flat();
  return [...units.map(u => ({ unitId: u.unitId })), ...(await loadByProject('households', projectId))];
}

const MAX_PHOTOS = 4;

/** 確認附件是圖片，回傳檔名 */
async function photoNames(ids, loadFile) {
  const files = await Promise.all(ids.map(loadFile));
  const wrong = files.find(f => !f.type.startsWith('image/'));
  if (wrong) throw new Error(`${wrong.name} 不是圖片`);
  return files.map(f => f.name);
}

async function uploadPhotos(projectId, unitId, ids, loadFile) {
  const out = [];
  for (const id of ids) {
    const res = assertOk(await uploadInspectionPhotoFB(projectId, unitId, await loadFile(id)), '照片上傳失敗');
    out.push({ name: res.name, url: res.url, path: res.path });
  }
  return out;
}

const photoField = (before, after, names) => ({
  key: 'photos', label: '照片', type: 'text', editable: false,
  before: before === null ? null : `${before} 張`, after: `${after} 張${names.length ? `（新增 ${names.join('、')}）` : ''}`,
});

const addRecord = {
  async prepare({ items, projectId, loadFile }) {
    const [options, units] = await Promise.all([loadOptions(projectId), unitList(projectId)]);
    const first = type => valuesOf(options, type)[0] || null;
    const rows = await Promise.all(items.map(async (item, i) => {
      const unit = findHousehold(units, item.unitId) || units.find(u => looseUnitKey(u.unitId) === looseUnitKey(item.unitId));
      if (!unit) throw new Error(`建案沒有戶號 ${item.unitId}`);
      // 與頁面相同：單選項目預設第一個
      const after = {
        inspectionDate: item.inspectionDate || toDay(new Date()), phase: item.phase || first('phase'), area: item.area,
        category: item.category, subCategory: item.subCategory, status: item.status || first('status'), level: item.level || first('level'),
        progress: item.progress || first('progress'), description: item.description || null, customerView: item.customerView !== false,
      };
      validate(options, after, Object.keys(after));
      const fields = cardFields(options, null, after, Object.keys(after));
      const photos = item.photos || [];
      if (photos.length > MAX_PHOTOS) throw new Error(`每筆紀錄最多 ${MAX_PHOTOS} 張照片`);
      if (photos.length) fields.push(photoField(null, photos.length, await photoNames(photos, loadFile)));
      return { key: `${unit.unitId}#${i}`, title: unit.unitId, subtitle: `${after.area}／${after.subCategory}`, fields, data: { unitId: unit.unitId, photos } };
    }));
    return { rows };
  },

  async execute({ rows, projectId, user, onProgress, loadFile }) {
    const options = await loadOptions(projectId);
    const ids = [];
    const { applied, failed } = await runRows(rows, async row => {
      const values = Object.fromEntries(row.fields.filter(f => f.key !== 'photos').map(f => [f.key, f.after]));
      validate(options, values, Object.keys(values));
      if (!values.inspectionDate) throw new Error('缺少驗屋日期');
      const photos = await uploadPhotos(projectId, row.data.unitId, row.data.photos || [], loadFile);
      const res = assertOk(await addInspectionRecordFB({
        projectId, unitId: row.data.unitId, photos, inspectorName: user.name, inspectorPhone: user.key,
        ...Object.fromEntries(Object.entries(values).map(([k, v]) => [k, toPayload(k, v)])),
      }), '新增失敗');
      ids.push(res.id);
      return `${row.title}：新增驗屋紀錄 ${row.subtitle}`;
    }, { onProgress });
    return { applied, failed, ...(ids.length ? { undo: { ids } } : {}) };
  },

  async undo({ undo }) {
    for (const id of undo.ids) assertOk(await deleteInspectionRecordFB(id), '復原失敗');
    return { ok: true, message: '已移到資源回收桶' };
  },
};

async function findRecord(projectId, item) {
  const record = await loadDoc('inspectionRecords', item.recordId);
  if (!record || record.projectId !== projectId || looseUnitKey(record.unitId) !== looseUnitKey(item.unitId)) {
    throw new Error(`${item.unitId} 沒有紀錄 ${item.recordId}`);
  }
  return record;
}

const urlsOf = record => (record.photos || []).map(p => p.url);

const updateRecord = {
  async prepare({ items, projectId, loadFile }) {
    const options = await loadOptions(projectId);
    const rows = [];
    let clears = false;
    for (const item of items) {
      const record = await findRecord(projectId, item);
      if (record.isDeleted) throw new Error('這筆紀錄在資源回收桶，請先還原');
      const changed = FIELDS.map(f => f[0]).filter(k => item[k] !== undefined && !sameValue(cardValue(record, k), item[k]));
      // 換工程種類時細項要跟著換
      if (changed.includes('category') && !changed.includes('subCategory')) changed.push('subCategory');
      const after = Object.fromEntries(FIELDS.map(([k]) => [k, item[k] !== undefined ? item[k] : cardValue(record, k)]));
      validate(options, after, changed);
      const fields = cardFields(options, record, after, changed);
      if (item.clearConfirmation && record.customerConfirmedAt) {
        clears = true;
        fields.push({ key: 'customerConfirmedAt', label: '客戶確認日', type: 'date', editable: false, before: toDay(record.customerConfirmedAt), after: null });
      }
      const data = { unitId: record.unitId };
      const add = item.addPhotos || [];
      const remove = item.removePhotos || [];
      if (add.length || remove.length) {
        const urls = urlsOf(record);
        const bad = remove.find(n => !urls[n - 1]);
        if (bad !== undefined) throw new Error(`這筆紀錄只有 ${urls.length} 張照片，沒有第 ${bad} 張`);
        const kept = urls.filter((_, i) => !remove.includes(i + 1));
        const total = kept.length + add.length;
        if (total > MAX_PHOTOS) throw new Error(`每筆紀錄最多 ${MAX_PHOTOS} 張照片`);
        fields.push(photoField(urls.length, total, await photoNames(add, loadFile)));
        Object.assign(data, { photosBefore: urls, kept, add });
      }
      if (!fields.length) continue;
      rows.push({ key: record._docId, title: record.unitId, subtitle: `${record.area || ''}／${record.subCategory || ''}`, fields, data });
    }
    if (!rows.length) throw new Error('內容與目前紀錄相同');
    return { rows, ...(clears ? { irreversible: true, warnings: ['清除客戶確認後無法復原'] } : {}) };
  },

  async execute({ rows, projectId, user, onProgress, loadFile }) {
    const options = await loadOptions(projectId);
    const undo = [];
    const { applied, failed } = await runRows(rows, async row => {
      const record = await findRecord(projectId, { recordId: row.key, unitId: row.data.unitId });
      if (record.isDeleted) throw new Error('紀錄已被刪除');
      const payload = {};
      const before = {};
      const after = {};
      const merged = Object.fromEntries(FIELDS.map(([k]) => [k, cardValue(record, k)]));
      let clears = false;
      for (const f of row.fields) {
        if (f.key === 'customerConfirmedAt') { payload.customerConfirmedAt = null; clears = true; continue; }
        if (f.key === 'photos') {
          if (!sameValue(urlsOf(record), row.data.photosBefore)) throw new Error('照片已被其他人修改');
          continue;
        }
        if (!sameValue(cardValue(record, f.key), f.before)) throw new Error(`「${f.label}」已被其他人修改`);
        merged[f.key] = f.after;
        payload[f.key] = toPayload(f.key, f.after);
        before[f.key] = f.before;
        after[f.key] = f.after;
      }
      validate(options, merged, Object.keys(after));
      let photos = null;
      if (row.data.photosBefore) {
        const added = await uploadPhotos(projectId, record.unitId, row.data.add, loadFile);
        payload.photos = [...(record.photos || []).filter(p => row.data.kept.includes(p.url)), ...added];
        photos = { before: record.photos || [], after: payload.photos.map(p => p.url) };
      }
      assertOk(await updateInspectionRecordFB(row.key, { ...payload, inspectorName: user.name, inspectorPhone: user.key }), '修改失敗');
      if (!clears) undo.push({ id: row.key, unitId: record.unitId, before, after, photos, inspectorName: record.inspectorName || '', inspectorPhone: record.inspectorPhone || '' });
    }, { onProgress });
    return { applied, failed, ...(undo.length ? { undo: { records: undo } } : {}) };
  },

  async undo({ undo, projectId }) {
    const skipped = [];
    let restored = 0;
    for (const u of undo.records) {
      const record = await findRecord(projectId, { recordId: u.id, unitId: u.unitId });
      if (record.isDeleted || Object.entries(u.after).some(([k, v]) => !sameValue(cardValue(record, k), v))
        || (u.photos && !sameValue(urlsOf(record), u.photos.after))) { skipped.push(u.unitId); continue; }
      const payload = Object.fromEntries(Object.entries(u.before).filter(([k, v]) => k !== 'inspectionDate' || v).map(([k, v]) => [k, toPayload(k, v)]));
      if (u.photos) payload.photos = u.photos.before;
      assertOk(await updateInspectionRecordFB(u.id, { ...payload, inspectorName: u.inspectorName, inspectorPhone: u.inspectorPhone }), '復原失敗');
      restored += 1;
    }
    if (!restored) return { ok: false, message: '紀錄之後已被修改，沒有復原' };
    return { ok: true, message: skipped.length ? `${skipped.join('、')} 之後已被修改，沒有復原` : undefined };
  },
};

/** 刪除（移到資源回收桶）與還原互為復原 */
function moveOperation(remove) {
  const act = remove ? deleteInspectionRecordFB : restoreInspectionRecordFB;
  const back = remove ? restoreInspectionRecordFB : deleteInspectionRecordFB;
  const verb = remove ? '刪除' : '還原';
  const state = deleted => (deleted ? '資源回收桶' : '使用中');
  return {
    async prepare({ items, projectId }) {
      const rows = [];
      for (const item of items) {
        const record = await findRecord(projectId, item);
        if (Boolean(record.isDeleted) === remove) throw new Error(remove ? '這筆紀錄已經刪除' : '這筆紀錄沒有被刪除');
        rows.push({
          key: record._docId, title: record.unitId, subtitle: `${record.area || ''}／${record.subCategory || ''}`,
          fields: [
            { key: 'state', label: '紀錄', type: 'text', editable: false, before: state(!remove), after: state(remove) },
            { key: 'description', label: '說明', type: 'text', editable: false, before: record.description || null, after: record.description || null },
          ],
          data: { unitId: record.unitId },
        });
      }
      return { rows };
    },
    async execute({ rows, projectId, onProgress }) {
      const done = [];
      const { applied, failed } = await runRows(rows, async row => {
        const record = await findRecord(projectId, { recordId: row.key, unitId: row.data.unitId });
        if (Boolean(record.isDeleted) === remove) throw new Error(`紀錄已${verb}`);
        assertOk(await act(row.key), `${verb}失敗`);
        done.push({ id: row.key, unitId: record.unitId });
        return `${row.title}：${verb}驗屋紀錄 ${row.subtitle}`;
      }, { onProgress });
      return { applied, failed, ...(done.length ? { undo: { records: done } } : {}) };
    },
    async undo({ undo }) {
      for (const r of undo.records) {
        const record = await loadDoc('inspectionRecords', r.id);
        if (record && Boolean(record.isDeleted) === remove) assertOk(await back(r.id), '復原失敗');
      }
      return { ok: true };
    },
  };
}

export default {
  'inspection.add_record': addRecord,
  'inspection.update_record': updateRecord,
  'inspection.delete_record': moveOperation(true),
  'inspection.restore_record': moveOperation(false),
};
