// 戶別圖片：上傳／加入／移出／更換（與戶別視窗、圖片管理呼叫同一批 Cloud Function）
import { doc, updateDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '@/firebase';
import { saveSalesImage, deleteSalesImages, updateHouseholdSalesImages } from '@/api';
import { SALES_IMAGE_ACCEPT, fileToBase64, fileBaseName, uniqueImageName, prepareSalesImageUpload } from '@/utils/salesImages';
import { runRows, sameValue } from '../../registry';
import { listByProject, findByProject, values, undoEach } from './common';

const SYNC_EACH_LIMIT = 10; // 超過此戶數改走批次函式，Sheet 只整批同步一次

const namesOf = unit => (Array.isArray(unit?.salesImages) ? unit.salesImages : []);
const unitOf = async (projectId, unitId) => {
  const unit = await findByProject('salesHouseholds', projectId, 'unitId', unitId);
  if (!unit) throw new Error(`查無戶別 ${unitId}`);
  return unit;
};
const libraryOf = projectId => listByProject('salesImages', projectId);

async function checkedFile(loadFile, attachmentId) {
  const file = await loadFile(attachmentId);
  if (!SALES_IMAGE_ACCEPT.split(',').includes(file.type)) throw new Error('戶別圖片僅支援 PNG、JPG、WEBP');
  return file;
}

async function upload(projectId, file, target) {
  const { upload: out, width, height, panorama } = await prepareSalesImageUpload(file);
  return saveSalesImage({
    projectId, ...target, fileName: out.name, contentType: out.type, fileBase64: await fileToBase64(out), width, height, panorama,
  });
}

async function applyChanges(projectId, userKey, changes, field) {
  const list = changes.filter(c => c[field].length).map(c => ({ docId: c.docId, [field]: c[field] }));
  if (list.length) await updateHouseholdSalesImages({ projectId, userKey, changes: list });
}

/** 沒有任何戶別引用的新上傳圖片才刪除 */
async function dropUnused(projectId, ids) {
  if (!ids.length) return;
  const [units, library] = await Promise.all([listByProject('salesHouseholds', projectId), libraryOf(projectId)]);
  const used = new Set(units.flatMap(namesOf));
  const unused = library.filter(i => ids.includes(i.id) && !used.has(i.imageName)).map(i => i.id);
  if (unused.length) await deleteSalesImages(projectId, unused);
}

const updateImages = {
  async prepare({ items, projectId, loadFile }) {
    const library = await libraryOf(projectId);
    const known = library.map(i => i.imageName);
    const taken = new Set(known);
    const uploads = new Map(); // 同一附件套用多戶只上傳一次
    for (const item of items) {
      for (const id of item.images || []) {
        if (uploads.has(id)) continue;
        const file = await checkedFile(loadFile, id);
        const name = uniqueImageName(item.images.length === 1 && item.imageName ? item.imageName : fileBaseName(file.name), taken);
        taken.add(name);
        uploads.set(id, name);
      }
    }
    const rows = [];
    for (const item of items) {
      const unit = await unitOf(projectId, item.unitId);
      const missing = [...(item.addNames || []), ...(item.removeNames || [])].filter(n => !known.includes(n) && !namesOf(unit).includes(n));
      if (missing.length) throw new Error(`圖庫沒有這張圖片：${missing.join('、')}`);
      const added = [...(item.images || []).map(id => uploads.get(id)), ...(item.addNames || [])];
      const before = namesOf(unit);
      const after = [...new Set([...before, ...added])].filter(n => !(item.removeNames || []).includes(n));
      rows.push({
        key: unit.unitId, title: unit.unitId, subtitle: unit.buyerName || undefined,
        data: { uploads: (item.images || []).map(id => ({ id, name: uploads.get(id) })) },
        fields: [{ key: 'images', label: '戶別圖片', type: 'multiselect', options: [...new Set([...before, ...known, ...added])], before, after }],
      });
    }
    return { rows, warnings: items.some(i => i.removeNames?.length) ? ['移出的圖片仍保留在建案圖庫'] : [] };
  },
  async execute({ rows, projectId, user, loadFile }) {
    const uploaded = new Map(); // 附件 → 圖片文件 ID
    const changes = [];
    const { applied, failed, done } = await runRows(rows, async row => {
      const unit = await unitOf(projectId, row.key);
      const field = row.fields[0];
      if (!sameValue(namesOf(unit), field.before)) throw new Error('戶別圖片已被其他人修改');
      const after = field.after || [];
      for (const u of row.data?.uploads || []) {
        if (!after.includes(u.name) || uploaded.has(u.id)) continue;
        const res = await upload(projectId, await checkedFile(loadFile, u.id), { imageName: u.name });
        uploaded.set(u.id, res.docId);
      }
      const add = after.filter(n => !field.before.includes(n));
      const remove = field.before.filter(n => !after.includes(n));
      if (!add.length && !remove.length) throw new Error('沒有要修改的內容');
      changes.push({ docId: unit.id, add, remove, title: row.title, before: field.before });
      return `${row.title}：${[add.length && `加入 ${add.join('、')}`, remove.length && `移出 ${remove.join('、')}`].filter(Boolean).join('；')}`;
    });
    if (!done.length) return { applied, failed };
    try {
      await applyChanges(projectId, user.key, changes, 'remove');
      await applyChanges(projectId, user.key, changes, 'add');
    } catch (e) {
      return { applied: [], failed: [...failed, e.message] };
    }
    return { applied, failed, undo: { units: changes, uploaded: [...uploaded.values()] } };
  },
  async undo({ undo, projectId, user }) {
    const current = new Map((await listByProject('salesHouseholds', projectId)).map(u => [u.id, namesOf(u)]));
    const restore = [];
    const skipped = [];
    for (const c of undo.units) {
      const now = current.get(c.docId) || [];
      const expected = [...c.before.filter(n => !c.remove.includes(n)), ...c.add];
      if (sameValue([...now].sort(), [...expected].sort())) restore.push(c);
      else skipped.push(c.title);
    }
    if (restore.length <= SYNC_EACH_LIMIT) {
      for (const c of restore) await updateDoc(doc(db, 'salesHouseholds', c.docId), { salesImages: c.before, updatedAt: serverTimestamp() });
    } else {
      await applyChanges(projectId, user.key, restore.map(c => ({ docId: c.docId, gone: c.add })).map(c => ({ docId: c.docId, remove: c.gone })), 'remove');
      await applyChanges(projectId, user.key, restore.map(c => ({ docId: c.docId, add: c.remove })), 'add');
    }
    await dropUnused(projectId, undo.uploaded);
    return skipped.length ? { ok: false, message: `${skipped.join('、')} 之後又被修改過，未復原` } : { ok: true };
  },
};

const replaceImage = {
  async prepare({ items, projectId, loadFile }) {
    const item = items[0];
    const [library, units] = await Promise.all([libraryOf(projectId), listByProject('salesHouseholds', projectId)]);
    const image = library.find(i => i.imageName === item.imageName);
    if (!image) throw new Error(`圖庫沒有這張圖片：${item.imageName}`);
    const file = await checkedFile(loadFile, item.file);
    const users = units.filter(u => namesOf(u).includes(item.imageName)).map(u => u.unitId);
    if (item.unitId && !users.includes(item.unitId)) throw new Error(`${item.unitId} 沒有使用這張圖片`);
    const only = item.unitId && users.length > 1 ? item.unitId : null;
    return {
      rows: [{
        key: image.id, title: image.imageName, data: { file: item.file, unitId: only },
        fields: [
          { key: 'file', label: '新檔案', type: 'text', before: image.fileName || null, after: file.name, editable: false },
          { key: 'scope', label: '影響戶別', type: 'text', before: null, after: only || users.join('、') || '尚無戶別使用', editable: false },
        ],
      }],
      irreversible: !only,
      warnings: only ? [`另存為新圖片，只換 ${only}`] : [`${users.length} 戶共用的原圖會直接被換掉`],
    };
  },
  async execute({ rows, projectId, loadFile }) {
    let undo;
    const { applied, failed } = await runRows(rows, async row => {
      const library = await libraryOf(projectId);
      const image = library.find(i => i.id === row.key);
      if (!image || !sameValue(image.fileName, row.fields[0].before)) throw new Error('圖片已被其他人修改');
      const file = await checkedFile(loadFile, row.data.file);
      if (!row.data.unitId) {
        await upload(projectId, file, { docId: image.id });
        return `已更換「${image.imageName}」`;
      }
      const unit = await unitOf(projectId, row.data.unitId);
      const name = uniqueImageName(`${image.imageName} (${unit.unitId})`, new Set(library.map(i => i.imageName)));
      const saved = await upload(projectId, file, { imageName: name });
      const before = namesOf(unit);
      const after = before.map(n => (n === image.imageName ? name : n));
      await updateDoc(doc(db, 'salesHouseholds', unit.id), { salesImages: after, updatedAt: serverTimestamp() });
      undo = [{ title: unit.unitId, unitId: unit.unitId, before, after, imageId: saved.docId }];
      return `${unit.unitId}：已另存為「${name}」`;
    });
    return { applied, failed, ...(undo ? { undo } : {}) };
  },
  async undo({ undo, projectId }) {
    return undoEach(undo, async ({ unitId, before, after, imageId }) => {
      const unit = await unitOf(projectId, unitId);
      if (!sameValue(namesOf(unit), after)) throw new Error('之後又被修改過');
      await updateDoc(doc(db, 'salesHouseholds', unit.id), { salesImages: before, updatedAt: serverTimestamp() });
      await dropUnused(projectId, [imageId]);
    });
  },
};

export default { 'sales.update_unit_images': updateImages, 'sales.replace_unit_image': replaceImage };
