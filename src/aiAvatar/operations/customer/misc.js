// 活動訊息、訊息中心、個人資料、客戶資料表的操作（沿用頁面呼叫的 api.js 函式）
import { collection, doc, getDoc, getDocs, query, serverTimestamp, where } from 'firebase/firestore';
import { discardActivityFiles, uploadActivityFileWithCover } from '@/services/customer/activityFiles';
import { db } from '@/firebase';
import {
  addActivityMessageMetadata, deleteActivityMessage, fetchCustomerSheetSettings, fetchMessagePermissionOptions, fetchMyMessages, fetchRecipientList, getUsersWithSystemPermission, sendMessage,
  setMessageStatus, submitCustomerSheet, updateActivityMessage, updateActivityMessagePinned, updateActivityMessagesOrder, updateActivityMessageVisibility,
  uploadMessageAttachment, writeUserProfile,
} from '@/api';
import { useUserStore } from '@/store/user';
import { activityKind } from '@/utils/activityMessage';
import { apply, beforeOf, changed, fail, field, fileField, fixed, required, runRows, sameValue, unchanged, undoEach, valueOf } from './shared';

const readDoc = async (collection, id) => {
  const snap = await getDoc(doc(db, collection, String(id)));
  return snap.exists() ? snap.data() : null;
};

// ───────── 活動訊息 ─────────

const ACTIVITY_FIELDS = [['title', '標題', 'text'], ['description', '說明', 'textarea'], ['hidden', '隱藏', 'boolean'], ['pinnedToQuote', '釘選到報價單', 'boolean']];
const activityView = m => ({ title: m.title || '', description: m.description || '', hidden: m.hidden === true, pinnedToQuote: m.pinnedToQuote === true });
const activityName = m => m.title || m.fileName || '未命名';

async function activity(projectId, id) {
  const m = await readDoc('activityMessages', id);
  if (!m || m.projectId !== projectId) fail('找不到這則活動訊息');
  return m;
}

async function saveActivity(id, m, values, keys, user) {
  if (keys.includes('title') || keys.includes('description')) {
    const title = String(values.title || '').trim().slice(0, 60);
    const page = activityKind(m) === 'page';
    if (page && !title) fail('自建頁面的標題不可空白');
    await updateActivityMessage(id, {
      title, description: String(values.description || '').trim().slice(0, 500), ...(page ? { fileName: title } : {}), updatedBy: user.key, updatedByName: user.name || '',
    });
  }
  if (keys.includes('hidden')) await updateActivityMessageVisibility(id, values.hidden);
  if (keys.includes('pinnedToQuote')) await updateActivityMessagePinned(id, values.pinnedToQuote);
}

const updateActivity = {
  async prepare({ items, projectId }) {
    const rows = [];
    for (const item of items) {
      const m = await activity(projectId, item.activityId);
      const now = activityView(m);
      const fields = ACTIVITY_FIELDS.filter(([k]) => item[k] !== undefined).map(([k, label, type]) => field(k, label, now[k], item[k], type));
      if (!fields.length) fail('沒有要修改的內容');
      rows.push({ key: item.activityId, title: activityName(m), fields });
    }
    return { rows };
  },
  async execute({ rows, projectId, user, onProgress }) {
    return apply(rows, async (row) => {
      const m = await activity(projectId, row.key);
      const now = activityView(m);
      for (const f of row.fields) unchanged(now[f.key], f.before);
      const keys = row.fields.filter(f => !sameValue(f.before, f.after)).map(f => f.key);
      if (!keys.length) fail('沒有變更');
      const next = { ...now, ...Object.fromEntries(keys.map(k => [k, valueOf(row, k) ?? (typeof now[k] === 'boolean' ? false : '')])) };
      await saveActivity(row.key, m, next, keys, user);
      return { undo: { activityId: row.key, keys, before: now, after: activityView(await activity(projectId, row.key)) } };
    }, { onProgress });
  },
  async undo({ undo, projectId, user }) {
    return undoEach(undo, async (u) => {
      const m = await activity(projectId, u.activityId);
      const now = activityView(m);
      for (const k of u.keys) unchanged(now[k], u.after[k]);
      await saveActivity(u.activityId, m, u.before, u.keys, user);
    });
  },
};

const deleteActivity = {
  async prepare({ items, projectId }) {
    const rows = [];
    for (const item of items) {
      const m = await activity(projectId, item.activityId);
      rows.push({ key: item.activityId, title: activityName(m), fields: [fixed('state', '活動訊息', activityName(m), '刪除（含檔案）')] });
    }
    return { rows, irreversible: true, highRisk: true };
  },
  async execute({ rows, projectId, user, onProgress }) {
    const { applied, failed } = await runRows(rows, async (row) => {
      const m = await activity(projectId, row.key);
      await deleteActivityMessage({ projectId, userKey: user.key, docId: row.key, storagePath: m.storagePath || '' });
      return `${row.title}：已刪除`;
    }, { onProgress });
    return { applied, failed };
  },
};

const addActivity = {
  async prepare({ items, loadFile }) {
    const rows = await Promise.all(items.map(async (item, i) => {
      const file = await loadFile(item.file || fail('請先上傳圖片或 PDF'));
      return { key: `${i}`, title: file.name, fields: [field('title', '標題', null, item.title || ''), field('description', '說明', null, item.description || '', 'textarea')], data: { file: item.file } };
    }));
    return { rows };
  },
  async execute({ rows, projectId, user, loadFile, onProgress }) {
    const base = Date.now();
    return apply(rows, async (row) => {
      const fields = await uploadActivityFileWithCover(projectId, user.key, await loadFile(row.data.file));
      let id;
      try {
        id = await addActivityMessageMetadata({
          projectId, title: String(valueOf(row, 'title') || '').trim().slice(0, 60), description: String(valueOf(row, 'description') || '').trim().slice(0, 500), ...fields,
          sortOrder: base + (rows.length - 1 - rows.indexOf(row)), uploadedBy: user.key, uploadedByName: user.name || '', createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
        });
      } catch (e) {
        discardActivityFiles(projectId, user.key, [fields.storagePath, ...fields.imagePaths]);
        throw e;
      }
      return { text: `${row.title}：已上傳`, undo: { activityId: id, storagePath: fields.storagePath } };
    }, { onProgress });
  },
  async undo({ undo, projectId, user }) {
    return undoEach(undo, async (u) => {
      const m = await activity(projectId, u.activityId);
      if (m.storagePath !== u.storagePath) fail('檔案已被更換');
      await deleteActivityMessage({ projectId, userKey: user.key, docId: u.activityId, storagePath: u.storagePath });
    });
  },
};

const replaceActivityFile = {
  async prepare({ items, projectId, loadFile }) {
    const [item] = items;
    const m = await activity(projectId, item.activityId);
    const file = await loadFile(item.file || fail('請先上傳圖片或 PDF'));
    const blocked = activityKind(m) === 'page' ? '自建頁面請到活動訊息畫面編輯' : '';
    return {
      rows: [{ key: item.activityId, title: activityName(m), fields: [fixed('file', '檔案', m.fileName || '', file.name)], ...(blocked ? { blocked } : {}), data: { file: item.file } }],
      irreversible: true, warnings: ['原本的檔案會刪除'],
    };
  },
  async execute({ rows, projectId, user, loadFile }) {
    const { applied, failed } = await runRows(rows, async (row) => {
      const m = await activity(projectId, row.key);
      unchanged(m.fileName || '', beforeOf(row, 'file'));
      const fields = await uploadActivityFileWithCover(projectId, user.key, await loadFile(row.data.file));
      try {
        await updateActivityMessage(row.key, { ...fields, updatedBy: user.key, updatedByName: user.name || '' });
      } catch (e) {
        discardActivityFiles(projectId, user.key, [fields.storagePath, ...fields.imagePaths]);
        throw e;
      }
      discardActivityFiles(projectId, user.key, [m.storagePath, ...(m.imagePaths || [])]);
      return `${row.title}：已更換檔案`;
    });
    return { applied, failed };
  },
};

/** 目前順序（與活動訊息畫面相同：sortOrder 由大到小） */
async function activityOrder(projectId) {
  const snap = await getDocs(query(collection(db, 'activityMessages'), where('projectId', '==', projectId)));
  return snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (b.sortOrder || 0) - (a.sortOrder || 0));
}

const moveActivity = {
  async prepare({ items, projectId }) {
    const list = await activityOrder(projectId);
    const rows = items.map((item) => {
      const at = list.findIndex(m => m.id === item.activityId);
      if (at < 0) fail('找不到這則活動訊息');
      return { key: item.activityId, title: activityName(list[at]), fields: [fixed('position', '位置', `第 ${at + 1} 則`, item.position === '最後' ? '最後' : '最前')] };
    });
    return { rows };
  },
  async execute({ rows, projectId }) {
    const before = (await activityOrder(projectId)).map(m => m.id);
    const pick = position => rows.filter(r => valueOf(r, 'position') === position && before.includes(r.key)).map(r => r.key);
    const first = pick('最前'); const last = pick('最後');
    const order = [...first, ...before.filter(id => !first.includes(id) && !last.includes(id)), ...last];
    await updateActivityMessagesOrder(order);
    return { applied: rows.map(r => `${r.title}：移到${valueOf(r, 'position')}`), failed: [], undo: { before, after: order } };
  },
  async undo({ undo, projectId }) {
    const now = (await activityOrder(projectId)).map(m => m.id);
    if (!sameValue(now, undo.after)) return { ok: false, message: '排序已被其他人修改' };
    await updateActivityMessagesOrder(undo.before);
    return { ok: true };
  },
};

// ───────── 訊息中心 ─────────

const escapeHtml = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/** 訊息詳情以 HTML 顯示，內容一律跳脫 */
const toHtml = text => String(text).split('\n').map(line => `<p>${escapeHtml(line)}</p>`).join('');

async function sendOptions(user, projectName) {
  const functions = (await fetchMessagePermissionOptions(user.key))[projectName] || [];
  if (!functions.length) fail(`您在「${projectName}」沒有發送訊息的權限`);
  return functions;
}

const sendMessageOp = {
  async prepare({ items, projectName, user, loadFile }) {
    const [item] = items;
    const functions = await sendOptions(user, projectName);
    if (!functions.includes(item.systemFunction)) fail(`沒有「${item.systemFunction}」的發送權限；可用：${functions.join('、')}`);
    const all = await fetchRecipientList(projectName, item.systemFunction);
    if (!all.length) fail('這個分類沒有收件人');
    const wanted = (item.recipients || []).map((name) => {
      const found = all.filter(r => r.name === name || r.phone === name);
      if (!found.length) fail(`收件人「${name}」不在名單內；可選：${all.map(r => r.name).join('、')}`);
      return found.map(r => r.phone);
    }).flat();
    const picked = item.recipients?.length ? [...new Set(wanted)] : all.map(r => r.phone);
    return {
      rows: [{
        key: 'message', title: `發送訊息給 ${picked.length} 人`, subtitle: `${projectName}・${item.systemFunction}`,
        fields: [
          field('recipients', '收件人', [], picked, 'multiselect', { options: all.map(r => ({ title: r.name, value: r.phone })) }),
          field('subject', '主旨', null, required(item.subject, '主旨')),
          field('body', '內容', null, required(item.body, '內容'), 'textarea'),
          ...(item.file ? [await fileField(loadFile, item.file)] : []),
        ],
        data: { systemFunction: item.systemFunction, file: item.file || null },
      }],
      warnings: [`收件人 ${picked.length} 人：${picked.map(p => all.find(r => r.phone === p).name).join('、')}`, '送出後無法收回'],
      irreversible: true, highRisk: true,
    };
  },
  async execute({ rows, projectName, user, loadFile }) {
    const { applied, failed } = await runRows(rows, async (row) => {
      const { systemFunction } = row.data;
      if (!(await sendOptions(user, projectName)).includes(systemFunction)) fail('沒有發送權限');
      const allowed = new Set((await fetchRecipientList(projectName, systemFunction)).map(r => r.phone));
      const recipientPhones = (valueOf(row, 'recipients') || []).filter(p => allowed.has(p));
      if (!recipientPhones.length) fail('沒有收件人');
      const subject = required(valueOf(row, 'subject'), '主旨');
      const attachments = row.data.file ? [await uploadMessageAttachment(await loadFile(row.data.file))] : [];
      await sendMessage({ senderKey: user.key, senderName: user.name, projectName, systemFunction, subject, body: toHtml(required(valueOf(row, 'body'), '內容')), recipientPhones, attachments });
      return `「${subject}」已發送給 ${recipientPhones.length} 人`;
    });
    return { applied, failed };
  },
};

/** 只能操作自己收件匣裡的訊息 */
async function myMessages(user) {
  return new Map((await fetchMyMessages(user.key)).map(m => [m.statusId, m]));
}
const mine = (map, id) => map.get(id) || fail('找不到這則訊息');

async function setFlags(statusId, current, next) {
  if (current.read !== next.read) await setMessageStatus(statusId, next.read ? 'markRead' : 'markUnread');
  if (current.important !== next.important) await setMessageStatus(statusId, 'toggleImportant');
}
const flags = m => ({ read: m.isRead === true, important: m.isImportant === true });

const markMessages = {
  async prepare({ items, user }) {
    const map = await myMessages(user);
    return { rows: items.map((item) => {
      const m = mine(map, item.statusId);
      const now = flags(m);
      const fields = [['read', '已讀'], ['important', '重要']].filter(([k]) => item[k] !== undefined).map(([k, label]) => field(k, label, now[k], item[k], 'boolean'));
      if (!fields.length) fail('沒有要修改的內容');
      return { key: m.statusId, title: m.subject, subtitle: m.senderName, fields };
    }) };
  },
  async execute({ rows, user, onProgress }) {
    const map = await myMessages(user);
    return apply(rows, async (row) => {
      const now = flags(mine(map, row.key));
      for (const f of row.fields) unchanged(now[f.key], f.before);
      const next = { ...now, ...Object.fromEntries(row.fields.filter(f => changed(row, f.key)).map(f => [f.key, f.after === true])) };
      await setFlags(row.key, now, next);
      return { undo: { statusId: row.key, before: now, after: next } };
    }, { onProgress });
  },
  async undo({ undo, user }) {
    const map = await myMessages(user);
    return undoEach(undo, async (u) => {
      const now = flags(mine(map, u.statusId));
      unchanged(now.read, u.after.read);
      unchanged(now.important, u.after.important);
      await setFlags(u.statusId, now, u.before);
    });
  },
};

const deleteMessages = {
  async prepare({ items, user }) {
    const map = await myMessages(user);
    return { irreversible: true, highRisk: true, rows: items.map((item) => {
      const m = mine(map, item.statusId);
      return { key: m.statusId, title: m.subject, subtitle: m.senderName, fields: [fixed('state', '訊息', '收件匣', '刪除')] };
    }) };
  },
  async execute({ rows, user, onProgress }) {
    const map = await myMessages(user);
    const { applied, failed } = await runRows(rows, async (row) => { mine(map, row.key); await setMessageStatus(row.key, 'delete'); return `刪除訊息：${row.title}`; }, { onProgress });
    return { applied, failed };
  },
};

// ───────── 個人資料 ─────────

async function profileOf(user) {
  const u = await readDoc('users', user.key) || fail('找不到帳號');
  if (u.isTrial === true) fail('測試帳號無法修改個人資料');
  return { name: u.name || '', email: u.email || '' };
}

/** 讓畫面右上角的姓名立即更新 */
function refreshStore(values) {
  try {
    const store = useUserStore();
    if (store.user) store.setUser({ ...store.user, ...values }, store.sessionId);
  } catch { /* 沒有畫面時略過 */ }
}

async function writeProfile(user, values) {
  await writeUserProfile(user.key, values);
  refreshStore(values);
}

const updateProfile = {
  async prepare({ items, user }) {
    const now = await profileOf(user);
    const [item] = items;
    if (item.email !== undefined && !/.+@.+\..+/.test(item.email)) fail('Email 格式不正確');
    const fields = [['name', '姓名'], ['email', 'Email']].filter(([k]) => item[k] !== undefined).map(([k, label]) => field(k, label, now[k], item[k]));
    if (!fields.length) fail('沒有要修改的內容');
    return { rows: [{ key: user.key, title: '我的個人資料', fields }], highRisk: true };
  },
  async execute({ rows, user }) {
    return apply(rows, async (row) => {
      const now = await profileOf(user);
      for (const f of row.fields) unchanged(now[f.key], f.before);
      const next = { ...now, ...Object.fromEntries(row.fields.map(f => [f.key, String(f.after ?? '').trim()])) };
      required(next.name, '姓名');
      if (changed(row, 'email') && !/.+@.+\..+/.test(next.email)) fail('Email 格式不正確');
      await writeProfile(user, next);
      return { undo: { before: now, after: next } };
    });
  },
  async undo({ undo, user }) {
    return undoEach(undo, async (u) => {
      const now = await profileOf(user);
      unchanged(now.name, u.after.name);
      unchanged(now.email, u.after.email);
      await writeProfile(user, u.before);
    });
  },
};

// ───────── 客戶資料表 ─────────

const CRM_SALES = '客資系統-銷售';
const CRM_COUNTER = '客資系統-櫃台';

/** 問卷欄位：與客戶資料表頁相同（年齡、職業＋有選項的自訂欄位） */
function sheetFields(settings) {
  const internal = settings.customerFieldSettings || {};
  const custom = Object.values(settings.vipFormFields || {}).filter(f => f.options?.length).sort((a, b) => (a.order || 99) - (b.order || 99));
  return [internal.age, internal.occupation, ...custom].filter(f => f?.label);
}
const optionValues = f => (f.options || []).map(o => (typeof o === 'object' ? o.value ?? o.label ?? o.title : o));

async function salesPeople(projectId, user) {
  const systems = (await readDoc('userPermissions', user.key))?.permissions?.[projectId]?.systems || [];
  if (![CRM_SALES, CRM_COUNTER].some(s => systems.includes(s))) fail('您沒有此建案的客資系統權限');
  const self = { name: user.name, phone: user.key };
  if (!systems.includes(CRM_COUNTER)) return [self];
  const others = await getUsersWithSystemPermission(CRM_SALES, projectId);
  return [self, ...others.filter(u => u.phone !== user.key)];
}

const SHEET_TEXT = [['姓名', 'name', 'text'], ['電話', 'phone', 'text'], ['拜訪日期', 'visitDate', 'date'], ['居住城市', 'city', 'text'], ['居住鄉鎮市區', 'district', 'text'], ['居住詳細地址', 'address', 'text'], ['任職公司', 'company', 'text']];
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' });

function checkSheet(values) {
  for (const k of ['姓名', '拜訪日期', '居住城市', '居住鄉鎮市區']) required(values[k], k);
  if (!/^09\d{8}$/.test(String(values['電話'] || ''))) fail('請輸入有效的 10 碼手機號碼');
  if (values['拜訪日期'] > today()) fail('拜訪日期不可大於今天');
}

const submitDataSheet = {
  async prepare({ items, projectId, user }) {
    const [item] = items;
    const [settings, people] = await Promise.all([fetchCustomerSheetSettings(projectId), salesPeople(projectId, user)]);
    if (settings.status !== 'success') fail(settings.message || '讀取客戶資料表設定失敗');
    const seller = item.salesperson ? people.find(p => p.name === item.salesperson) || fail(`銷售人員只能是：${people.map(p => p.name).join('、')}`) : people[0];
    const questions = sheetFields(settings);
    const answers = item.answers || {};
    const unknown = Object.keys(answers).filter(k => !questions.some(q => q.label === k));
    if (unknown.length) fail(`沒有「${unknown.join('、')}」這個欄位；可用：${questions.map(q => `${q.label}（${optionValues(q).join('／')}）`).join('、')}`);
    const fields = SHEET_TEXT.map(([label, key, type]) => field(label, label, null, key === 'visitDate' ? item[key] || today() : item[key] || '', type));
    fields.push(field('銷售人員', '銷售人員', null, seller.name, 'select', { options: people.map(p => p.name) }));
    for (const q of questions) {
      const multiple = q.selectionMode === 'multiple';
      const raw = answers[q.label];
      const value = raw === undefined ? (multiple ? [] : null) : multiple ? [].concat(raw) : [].concat(raw)[0];
      fields.push(field(q.label, q.label, null, value, multiple ? 'multiselect' : 'select', { options: optionValues(q) }));
    }
    const values = Object.fromEntries(fields.map(f => [f.key, f.after]));
    checkSheet(values);
    const id = `${projectId}_${values['電話']}`;
    const exists = !!(await readDoc('vipGuests', id));
    return {
      rows: [{ key: id, title: `${values['姓名']} ${values['電話']}`, fields, data: { questions: questions.map(q => q.label) } }],
      warnings: [...(exists ? ['這支電話已有客資，會新增一筆來訪紀錄'] : []), '送出後無法復原；電話重複時系統會通知相關人員'],
      irreversible: true,
    };
  },
  async execute({ rows, projectId, user }) {
    const { applied, failed } = await runRows(rows, async (row) => {
      const values = Object.fromEntries(row.fields.map(f => [f.key, f.after ?? (f.type === 'multiselect' ? [] : null)]));
      for (const [label] of SHEET_TEXT) values[label] = values[label] ?? '';
      checkSheet(values);
      const people = await salesPeople(projectId, user);
      const seller = people.find(p => p.name === values['銷售人員']) || fail('銷售人員不在名單內');
      const result = await submitCustomerSheet(projectId, { ...values, 銷售人員電話: seller.phone }, null);
      if (result.status !== 'success') fail(result.message || '提交失敗');
      return `${row.title}：已送出客戶資料表`;
    });
    return { applied, failed };
  },
};

export default {
  'customer.update_activity': updateActivity,
  'customer.delete_activity': deleteActivity,
  'customer.add_activity': addActivity,
  'customer.replace_activity_file': replaceActivityFile,
  'customer.move_activity': moveActivity,
  'customer.send_message': sendMessageOp,
  'customer.mark_messages': markMessages,
  'customer.delete_messages': deleteMessages,
  'customer.update_profile': updateProfile,
  'customer.submit_data_sheet': submitDataSheet,
};
