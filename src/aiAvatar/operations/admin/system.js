// 系統公告（權限由後端依建案檢查）。儲存呼叫公告管理使用的同一支函式。
import {
  newAnnouncementId, createAnnouncement, updateAnnouncement, deleteAnnouncement, uploadAnnouncementImages, deleteAnnouncementImages,
  announcementPlainText, plainTextToHtml, toInputDateTime, toDate,
} from '@/services/announcementService';
import { runRows, sameValue, describeRow } from '../../registry.js';
import { str, conflict, get as field, after, info, read, attachmentNames, loadFiles } from './common.js';

// ------------------------------------------------------------------
// 系統公告（權限由後端依建案檢查）
// ------------------------------------------------------------------
const LEVELS = { info: '一般', important: '重要', urgent: '緊急' };
const TARGETS = { sales: '銷控系統', quote: '報價系統' };
const keyOf = (map, label) => Object.keys(map).find(k => map[k] === label);
const ANNOUNCEMENT_FIELDS = [
  ['title', '標題', 'text'], ['content', '內容', 'textarea'], ['level', '重要程度', 'select', Object.values(LEVELS)],
  ['targets', '發佈位置', 'multiselect', Object.values(TARGETS)], ['pinned', '置頂', 'boolean'], ['popup', '彈出提醒', 'boolean'], ['active', '啟用', 'boolean'],
  ['startAt', '開始時間', 'datetime'], ['endAt', '結束時間', 'datetime'],
];
const inputTime = v => toInputDateTime(v).replace('T', ' ') || null;

/** 文件 → 卡片上的值 */
const toCard = a => ({
  title: a.title || '', content: announcementPlainText(a), level: LEVELS[a.level] || '一般',
  targets: (a.targets?.length ? a.targets : ['sales', 'quote']).map(t => TARGETS[t]),
  pinned: !!a.pinned, popup: !!a.popup, active: a.active !== false, startAt: inputTime(a.startAt), endAt: inputTime(a.endAt),
});
/** 文件中會被儲存函式整份寫回的欄位（可存成 JSON 供復原） */
const toDoc = a => ({
  title: a.title || '', content: a.content || '', contentFormat: a.contentFormat || 'text', images: a.images || [],
  targets: a.targets || [], level: a.level || 'info', pinned: !!a.pinned, popup: !!a.popup, active: a.active !== false,
  startAt: toDate(a.startAt)?.toISOString() || null, endAt: toDate(a.endAt)?.toISOString() || null,
});

async function readAnnouncement(id, projectId) {
  const a = await read('announcements', id, '公告');
  if (a.projectId !== projectId) throw new Error('這則公告不屬於目前建案');
  return a;
}

const saveAnnouncement = {
  async prepare({ items, projectId, loadFile }) {
    const rows = [];
    for (const [i, item] of items.entries()) {
      const current = item.announcementId ? await readAnnouncement(item.announcementId, projectId) : null;
      const card = current ? toCard(current) : { title: '', content: '', level: '一般', targets: ['銷控系統'], pinned: false, popup: false, active: true, startAt: null, endAt: null };
      const images = current?.images || [];
      const removed = item.removeImages || [];
      const unknown = removed.filter(name => !images.some(x => x.name === name));
      if (unknown.length) throw new Error(`找不到圖片：${unknown.join('、')}`);
      const added = await attachmentNames(loadFile, item.addImages);
      const fields = ANNOUNCEMENT_FIELDS.map(([key, label, type, options]) => ({
        key, label, type, options, before: current ? card[key] : null, required: key === 'title' || key === 'targets',
        after: item[key] === undefined ? card[key] : item[key],
      }));
      if (added.length || removed.length) {
        const names = images.map(x => x.name);
        fields.push(info('images', '圖片', [...names.filter(x => !removed.includes(x)), ...added].join('、') || '無', names.join('、') || null));
      }
      rows.push({
        key: item.announcementId || `new-${i}`, title: current ? current.title : `新公告：${item.title}`,
        data: { id: item.announcementId || null, addImages: item.addImages || [], removeImages: removed, images: images.map(x => x.name) }, fields,
      });
    }
    const popup = rows.some(r => after(r, 'popup'));
    return { rows, warnings: [`發佈後該建案的使用者進入銷控／報價系統就會看到${popup ? '，並跳出提醒' : ''}`] };
  },
  async execute({ rows, projectId, user, loadFile, onProgress }) {
    const author = { name: user.name, key: user.key };
    const { applied, failed, done } = await runRows(rows, async row => {
      const current = row.data.id ? await readAnnouncement(row.data.id, projectId) : null;
      if (current) {
        const card = toCard(current);
        if (ANNOUNCEMENT_FIELDS.some(([k]) => !sameValue(card[k], field(row, k).before))) throw conflict();
      }
      const value = k => after(row, k);
      if (!str(value('title')) || !value('targets')?.length) throw new Error('請填寫標題與發佈位置');
      const time = v => (v ? new Date(String(v).replace(' ', 'T')) : null);
      if (value('startAt') && value('endAt') && time(value('endAt')) < time(value('startAt'))) throw new Error('結束時間不可早於開始時間');
      const contentChanged = !current || !sameValue(value('content'), field(row, 'content').before);
      const payload = {
        ...(current ? toDoc(current) : { images: [] }),
        title: value('title'), level: keyOf(LEVELS, value('level')) || 'info', targets: value('targets').map(t => keyOf(TARGETS, t)),
        pinned: value('pinned') === true, popup: value('popup') === true, active: value('active') !== false,
        startAt: time(value('startAt')), endAt: time(value('endAt')),
        ...(contentChanged ? { content: plainTextToHtml(value('content') || ''), contentFormat: 'html' } : {}),
      };
      const id = row.data.id || newAnnouncementId();
      let dropped = [];
      let added = [];
      if (row.data.addImages.length || row.data.removeImages.length) {
        if (current && !sameValue((current.images || []).map(x => x.name), row.data.images)) throw conflict();
        const files = await loadFiles(loadFile, row.data.addImages);
        if (files.some(f => !f.type.startsWith('image/'))) throw new Error('公告只能附圖片');
        added = await uploadAnnouncementImages(projectId, id, files);
        dropped = (current?.images || []).filter(x => row.data.removeImages.includes(x.name));
        payload.images = [...(current?.images || []).filter(x => !row.data.removeImages.includes(x.name)), ...added];
      }
      if (current) await updateAnnouncement(id, payload, author);
      else await createAnnouncement(id, projectId, payload, author);
      if (dropped.length) await deleteAnnouncementImages(dropped);
      row.data = { id, before: current ? toDoc(current) : null, after: toCard(await readAnnouncement(id, projectId)), added, dropped: dropped.length > 0 };
      return current ? describeRow(row) : `已發佈公告「${value('title')}」`;
    }, { onProgress });
    // 圖片已刪除就無法復原
    return { applied, failed, undo: done.length && !done.some(d => d.row.data.dropped) ? done.map(({ row }) => row.data) : null };
  },
  async undo({ undo, projectId, user }) {
    for (const u of undo) {
      const card = toCard(await readAnnouncement(u.id, projectId));
      if (ANNOUNCEMENT_FIELDS.some(([k]) => !sameValue(card[k], u.after[k]))) return { ok: false, message: '公告之後又被修改過，未復原' };
    }
    for (const u of undo) {
      if (u.before) {
        await updateAnnouncement(u.id, u.before, { name: user.name, key: user.key });
        await deleteAnnouncementImages(u.added);
      } else await deleteAnnouncement(u.id, u.added);
    }
    return { ok: true };
  },
};

const removeAnnouncement = {
  async prepare({ items, projectId }) {
    const rows = [];
    for (const item of items) {
      const a = await readAnnouncement(item.announcementId, projectId);
      rows.push({ key: item.announcementId, title: a.title || item.announcementId, fields: [{ key: 'announcement', label: '公告', type: 'text', before: a.title || '', after: '刪除', editable: false }] });
    }
    return { rows, irreversible: true, warnings: ['公告與圖片會永久刪除'] };
  },
  async execute({ rows, projectId, onProgress }) {
    const { applied, failed } = await runRows(rows, async row => {
      const a = await readAnnouncement(row.key, projectId);
      await deleteAnnouncement(row.key, a.images || []);
      return `已刪除公告「${row.title}」`;
    }, { onProgress });
    return { applied, failed };
  },
};

export default {
  'admin.save_announcement': saveAnnouncement,
  'admin.delete_announcement': removeAnnouncement,
};
