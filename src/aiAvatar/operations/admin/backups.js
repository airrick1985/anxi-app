// 資料庫管理（僅超級管理員）。沿用資料庫管理頁的函式。
import { collection, doc, getDocs, setDoc } from 'firebase/firestore';
import { db } from '@/firebase';
import { createBackupJob, updateBackupJob, deleteBackupJob, triggerBackupJob, triggerDeleteJob, triggerDeleteBackupFile } from '@/api';
import { runRows, sameValue, changedFields } from '../../registry.js';
import { str, conflict, after, field, info, read, assertSuper } from './common.js';

const readJob = id => read('backupJobs', id, '資料庫任務');
const TYPE = { backup: '備份', delete: '刪除' };
const SCHEDULE = { manual: '僅手動', daily: '每日', weekly: '每週' };
const STATUS = { enabled: '啟用中', disabled: '已停用' };
const codeOf = (map, label) => Object.keys(map).find(k => map[k] === label);
const JOB_FIELDS = [
  ['jobName', '任務名稱', 'text'], ['jobType', '任務類型', 'select', TYPE], ['targetCollection', '目標集合', 'text'], ['projectId', '篩選建案 ID', 'text'],
  ['scheduleType', '排程', 'select', SCHEDULE], ['scheduleTime', '執行時間', 'text'], ['status', '任務狀態', 'select', STATUS],
];
const DEFAULTS = { jobName: '', jobType: '備份', targetCollection: '', projectId: '', scheduleType: '僅手動', scheduleTime: '03:00', status: '啟用中' };
const toCard = job => ({
  jobName: job.jobName || '', jobType: TYPE[job.jobType] || '', targetCollection: job.targetCollection || '', projectId: job.filters?.projectId || '',
  scheduleType: SCHEDULE[job.scheduleType] || '僅手動', scheduleTime: job.scheduleTime || '03:00', status: STATUS[job.status] || '啟用中',
});
function toDoc(card) {
  const data = {
    jobName: str(card.jobName), jobType: codeOf(TYPE, card.jobType), targetCollection: str(card.targetCollection),
    filters: { projectId: str(card.projectId) || null }, scheduleType: codeOf(SCHEDULE, card.scheduleType), status: codeOf(STATUS, card.status),
  };
  if (data.scheduleType !== 'manual') data.scheduleTime = card.scheduleTime;
  if (!data.jobName || !data.jobType || !data.targetCollection) throw new Error('請填寫任務名稱、類型與目標集合');
  if (data.scheduleTime !== undefined && !/^\d{2}:\d{2}$/.test(data.scheduleTime)) throw new Error('執行時間格式為 HH:mm');
  return data;
}
const jobIds = async () => (await getDocs(collection(db, 'backupJobs'))).docs.map(d => d.id);
const jobWarnings = rows => (rows.some(r => after(r, 'jobType') === '刪除') ? ['刪除類任務執行時會永久刪除資料；設了排程會自動執行'] : []);

const saveJob = {
  async prepare({ items, user }) {
    assertSuper(user);
    const rows = [];
    for (const [i, item] of items.entries()) {
      const current = item.jobId ? await readJob(item.jobId) : null;
      const card = current ? toCard(current) : DEFAULTS;
      rows.push({
        key: item.jobId || `new-${i}`, title: current ? current.jobName || item.jobId : `新增任務 ${item.jobName || ''}`, data: { id: item.jobId || null },
        fields: JOB_FIELDS.map(([key, label, type, map]) => field(key, label, type, current ? card[key] : null, item[key] === undefined ? card[key] : item[key], map ? { options: Object.values(map) } : {})),
      });
    }
    return { rows, warnings: jobWarnings(rows) };
  },
  async execute({ rows, user, onProgress }) {
    assertSuper(user);
    const { applied, failed, done } = await runRows(rows, async row => {
      const { id } = row.data;
      const value = Object.fromEntries(JOB_FIELDS.map(([k]) => [k, after(row, k)]));
      const data = toDoc(value);
      if (id) {
        const current = toCard(await readJob(id));
        if (JOB_FIELDS.some(([k]) => !sameValue(current[k], row.fields.find(f => f.key === k).before))) throw conflict();
        if (!changedFields(row).length) throw new Error('沒有變更');
        const before = await readJob(id);
        await updateBackupJob(id, data);
        row.data.undo = { id, before, after: toCard(await readJob(id)) };
        return `已更新任務 ${data.jobName}`;
      }
      const known = new Set(await jobIds());
      await createBackupJob(data);
      const newId = (await jobIds()).find(x => !known.has(x));
      row.data.undo = { id: newId, before: null, after: toCard(await readJob(newId)) };
      return `已新增任務 ${data.jobName}`;
    }, { onProgress });
    return { applied, failed, undo: done.length ? done.map(({ row }) => row.data.undo) : null };
  },
  async undo({ undo, user }) {
    assertSuper(user);
    for (const u of undo) if (!sameValue(toCard(await readJob(u.id)), u.after)) return { ok: false, message: '任務之後又被修改過，未復原' };
    for (const u of undo) {
      if (u.before) await setDoc(doc(db, 'backupJobs', u.id), u.before);
      else await deleteBackupJob(u.id);
    }
    return { ok: true };
  },
};

const removeJob = {
  async prepare({ items, user }) {
    assertSuper(user);
    const rows = [];
    for (const item of items) {
      const job = await readJob(item.jobId);
      rows.push({ key: item.jobId, title: job.jobName || item.jobId, fields: [info('job', '任務', '刪除', `${TYPE[job.jobType] || ''}・${job.targetCollection || ''}`)] });
    }
    return { rows };
  },
  async execute({ rows, user, onProgress }) {
    assertSuper(user);
    const { applied, failed, done } = await runRows(rows, async row => {
      const job = await readJob(row.key);
      await deleteBackupJob(row.key);
      row.data = { job };
      return `已刪除任務 ${row.title}`;
    }, { onProgress });
    return { applied, failed, undo: done.length ? done.map(({ row }) => ({ id: row.key, job: row.data.job })) : null };
  },
  async undo({ undo, user }) {
    assertSuper(user);
    for (const u of undo) await setDoc(doc(db, 'backupJobs', u.id), u.job);
    return { ok: true };
  },
};

const runBackup = {
  async prepare({ items, user }) {
    assertSuper(user);
    const rows = [];
    for (const item of items) {
      const job = await readJob(item.jobId);
      rows.push({
        key: item.jobId, title: job.jobName || item.jobId, blocked: job.jobType === 'backup' ? undefined : '這是刪除任務，請用「執行刪除任務」',
        fields: [info('run', '目標集合', job.targetCollection || '')],
      });
    }
    return { rows, irreversible: true };
  },
  async execute({ rows, user, onProgress }) {
    assertSuper(user);
    const { applied, failed } = await runRows(rows, async row => {
      const job = await readJob(row.key);
      if (job.jobType !== 'backup') throw new Error('只能執行備份任務');
      const result = await triggerBackupJob(row.key, { id: row.key, ...job });
      if (result?.status !== 'success') throw new Error(result?.message || '備份失敗');
      return `${row.title}：${result.message}`;
    }, { onProgress });
    return { applied, failed };
  },
};

async function preview(id, job) {
  const result = await triggerDeleteJob(id, { id, ...job }, true);
  if (result?.status !== 'success') throw new Error(result?.message || '預覽失敗');
  return result.docsAffected || 0;
}

const runDelete = {
  async prepare({ items, user }) {
    assertSuper(user);
    const rows = [];
    for (const item of items) {
      const job = await readJob(item.jobId);
      if (job.jobType !== 'delete') throw new Error(`${job.jobName || item.jobId} 不是刪除任務`);
      const count = await preview(item.jobId, job);
      rows.push({
        key: item.jobId, title: job.jobName || item.jobId, blocked: count ? undefined : '沒有可刪除的文件', data: { count, config: JSON.stringify([job.targetCollection, job.filters || null]) },
        fields: [info('delete', '永久刪除', `${job.targetCollection} ${count} 筆文件${job.filters?.projectId ? `（建案 ${job.filters.projectId}）` : '（全部建案）'}`)],
      });
    }
    return { rows, irreversible: true, warnings: ['文件永久刪除，無法復原'] };
  },
  async execute({ rows, user, onProgress }) {
    assertSuper(user);
    const { applied, failed } = await runRows(rows, async row => {
      const job = await readJob(row.key);
      if (job.jobType !== 'delete' || JSON.stringify([job.targetCollection, job.filters || null]) !== row.data.config) throw conflict();
      const count = await preview(row.key, job);
      if (count !== row.data.count) throw new Error(`符合條件的文件變成 ${count} 筆，請重新確認`);
      const result = await triggerDeleteJob(row.key, { id: row.key, ...job }, false);
      if (result?.status !== 'success') throw new Error(result?.message || '刪除失敗');
      return `${row.title}：${result.message}`;
    }, { onProgress });
    return { applied, failed };
  },
};

const deleteFile = {
  async prepare({ items, user }) {
    assertSuper(user);
    return {
      rows: items.map(item => ({
        key: item.path, title: item.path.split('/').pop(), blocked: item.path.startsWith('backups/') ? undefined : '只能刪除 backups/ 內的檔案',
        fields: [info('path', '備份檔案', '刪除', item.path)],
      })),
      irreversible: true,
      warnings: ['備份檔案永久刪除，之後無法用它還原資料庫'],
    };
  },
  async execute({ rows, user, onProgress }) {
    assertSuper(user);
    const { applied, failed } = await runRows(rows, async row => {
      if (!row.key.startsWith('backups/')) throw new Error('只能刪除 backups/ 內的檔案');
      const result = await triggerDeleteBackupFile(row.key);
      if (result?.status !== 'success') throw new Error(result?.message || '刪除失敗');
      return `已刪除 ${row.key}`;
    }, { onProgress });
    return { applied, failed };
  },
};

export default {
  'admin.save_backup_job': saveJob,
  'admin.delete_backup_job': removeJob,
  'admin.run_backup': runBackup,
  'admin.run_delete_job': runDelete,
  'admin.delete_backup_file': deleteFile,
};
