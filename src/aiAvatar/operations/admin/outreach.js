// 試用留資與客戶開發（僅超級管理員）。沿用兩個管理頁的函式。
import { arrayUnion, collection, doc, getDocs, setDoc } from 'firebase/firestore';
import { db } from '@/firebase';
import { sendMarketingEmailAPI, uploadMarketingAttachment, snapshotTrialSandboxAPI, resetTrialSandboxNowAPI, prospectHarvestAPI } from '@/api';
import {
  updateTrialLead, addTrialLeadNote, deleteTrialLeadNote, fetchTrialLeads, fetchTrialLeadTags, saveTrialLeadTags, renameTagOnAllLeads, removeTagFromAllLeads,
  fetchEmailTemplates, saveEmailTemplate, deleteEmailTemplate, fetchTrialSettings, saveTrialSettings, toDate,
} from '@/services/trialLeadsService';
import {
  updateProspect, makeEvent, fetchProspects, createProspect, deleteProspect, bulkDeleteProspects, runProspectImport, saveProspectImport,
  fetchProspectTags, prospectTagAdapter, fetchProspectSettings, saveProspectSettings, fetchSuperAdmins, emailContacts, buildEmailIndex,
  fetchEmailCampaign, scheduleFollowUpAfterEmail, nameKey, genId, isValidEmail,
} from '@/services/prospectService';
import { runRows, sameValue, changedFields } from '../../registry.js';
import { str, clone, conflict, after, field, info, read, assertSuper, attachmentNames, loadFiles } from './common.js';

const LEAD_STATUS = { new: '新留資', contacted: '已聯絡', subscribed: '已訂閱', archived: '已封存' };
const PROSPECT_STATUS = { new: '未聯絡', emailed: '已寄信', replied: '已回覆', negotiating: '洽談中', won: '已成交', paused: '暫緩', do_not_contact: '不聯絡' };
const USE_TYPE = { personal: '個人使用', company: '公司使用' };
const PRIORITY = { 0: '一般', 1: '高', 2: '最高' };
const CATEGORY = { project: '建案', builder: '建商', agency: '代銷', resource: '公會平台' };
const EVENT = { 電話聯絡: 'call', 'LINE 聯絡': 'line', 會面: 'meeting', 對方回覆: 'reply' };
const codeOf = (map, label) => Object.keys(map).find(k => map[k] === label);
const nextTags = (current, item) => [...new Set([...current, ...(item.addTags || [])])].filter(t => !(item.removeTags || []).includes(t));
const ymd = v => toDate(v)?.toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' }) || null;
const atNine = d => new Date(`${d}T09:00:00+08:00`);
const escapeHtml = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const toHtml = text => str(text).split(/\n{2,}/).map(p => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`).join('');
const plain = html => String(html || '').replace(/<\/p>|<br\s*\/?>/g, '\n').replace(/<[^>]+>/g, '').trim();

// ------------------------------------------------------------------
// 名單資料修改
// ------------------------------------------------------------------
// 每個可改欄位：[參數名, 標籤, 型別, 文件欄位, 讀成卡片值, 卡片值寫回]
const LEAD_FIELDS = [
  ['status', '狀態', 'select', 'status', v => LEAD_STATUS[v || 'new'], v => codeOf(LEAD_STATUS, v), Object.values(LEAD_STATUS)],
  ['name', '姓名', 'text', 'name'], ['company', '公司', 'text', 'company'],
  ['useType', '型態', 'select', 'useType', v => USE_TYPE[v] || '', v => codeOf(USE_TYPE, v), Object.values(USE_TYPE)],
  ['phone', '電話', 'text', 'phone'], ['email', 'Email', 'text', 'email'],
];
const PROSPECT_FIELDS = [
  ['status', '狀態', 'select', 'status', v => PROSPECT_STATUS[v || 'new'], v => codeOf(PROSPECT_STATUS, v), Object.values(PROSPECT_STATUS)],
  ['priority', '優先度', 'select', 'priority', v => PRIORITY[v || 0], v => Number(codeOf(PRIORITY, v)), Object.values(PRIORITY)],
  ['followUpDate', '追蹤日', 'date', 'followUpAt', ymd, v => (v ? atNine(v) : null)],
  ['memo', '備忘', 'textarea', 'memo'], ['name', '名稱', 'text', 'name'], ['region', '區域', 'text', 'region'], ['builder', '建商', 'text', 'builder'],
  ['agency', '代銷', 'text', 'agency'], ['saleStatus', '銷售狀態', 'text', 'saleStatus'], ['phone', '電話', 'text', 'phone'], ['website', '網站', 'text', 'website'],
  ['facebook', 'Facebook', 'text', 'facebook'], ['line', 'LINE', 'text', 'line'], ['siteAddress', '基地地址', 'text', 'siteAddress'], ['receptionAddress', '接待中心地址', 'text', 'receptionAddress'],
];
const cardValue = ([, , , key, read_], data) => (read_ ? read_(data[key]) : data[key] || '');

function fieldsFor(defs, data, item) {
  return defs.filter(([param]) => item[param] !== undefined).map(def => {
    const [param, label, type, , , , options] = def;
    return field(param, label, type, cardValue(def, data), item[param], options ? { options } : {});
  });
}

/** 依卡片算出要寫入的欄位與改前的值 */
function patchFor(defs, data, row) {
  const patch = {};
  const before = {};
  for (const f of changedFields(row)) {
    const def = defs.find(d => d[0] === f.key);
    if (!def) continue;
    if (!sameValue(cardValue(def, data), f.before)) throw conflict();
    const [, , , key, , write] = def;
    patch[key] = write ? write(f.after) : str(f.after);
    before[key] = data[key] ?? null;
  }
  const tags = row.fields.find(f => f.key === 'tags');
  if (tags && !sameValue(tags.before, tags.after)) {
    if (!sameValue(data.tags || [], tags.before)) throw conflict();
    patch.tags = tags.after || [];
    before.tags = data.tags || [];
  }
  return { patch, before };
}
const tagsField = (current, item) => (item.addTags || item.removeTags
  ? [field('tags', '標籤', 'multiselect', current, nextTags(current, item), { options: nextTags(current, { addTags: item.addTags }) })] : []);
/** 文件值 → 可比較、可放進復原資料的值 */
const plainValue = v => (v && (v.toDate || v instanceof Date) ? toDate(v).toISOString() : clone(v ?? null));
const snapshotOf = (data, keys) => JSON.stringify(keys.map(k => plainValue(data[k])));

const updateTrialLeads = {
  async prepare({ items, user }) {
    assertSuper(user);
    const rows = [];
    for (const item of items) {
      const lead = await read('trialLeads', item.leadId, '留資');
      const fields = [...fieldsFor(LEAD_FIELDS, lead, item), ...tagsField(lead.tags || [], item)];
      if (item.note) fields.push(field('note', '新增備註', 'textarea', null, item.note));
      let removeId = null;
      if (item.removeNote) {
        const note = (lead.notes || []).find(x => x.text === item.removeNote);
        if (!note) throw new Error(`找不到備註：${item.removeNote}`);
        removeId = note.id;
        fields.push(info('removeNote', '刪除備註', '刪除', note.text));
      }
      if (!fields.length) throw new Error('沒有要修改的內容');
      rows.push({ key: item.leadId, title: lead.name || item.leadId, subtitle: lead.company || '', fields, data: { removeId } });
    }
    return { rows };
  },
  async execute({ rows, user, onProgress }) {
    assertSuper(user);
    const { applied, failed, done } = await runRows(rows, async row => {
      const lead = await read('trialLeads', row.key, '留資');
      const { patch, before } = patchFor(LEAD_FIELDS, lead, row);
      const note = str(after(row, 'note'));
      const { removeId } = row.data;
      if (!Object.keys(patch).length && !note && !removeId) throw new Error('沒有變更');
      if (Object.keys(patch).length) await updateTrialLead(row.key, patch);
      let removedNote = null;
      if (removeId) {
        removedNote = (lead.notes || []).find(x => x.id === removeId);
        if (!removedNote) throw conflict();
        await deleteTrialLeadNote(row.key, removeId);
      }
      const added = note ? await addTrialLeadNote(row.key, { text: note, author: user.name, authorKey: user.key }) : null;
      row.data = { before, after: snapshotOf({ ...lead, ...patch }, Object.keys(before)), noteId: added?.id || null, removedNote };
    }, { onProgress });
    // 刪掉的備註含時間戳記，無法原樣放回
    const undoable = done.length && !done.some(d => d.row.data.removedNote);
    return { applied, failed, undo: undoable ? done.map(({ row }) => ({ id: row.key, ...row.data })) : null };
  },
  async undo({ undo, user }) {
    assertSuper(user);
    for (const u of undo) {
      const lead = await read('trialLeads', u.id, '留資');
      if (snapshotOf(lead, Object.keys(u.before)) !== u.after) return { ok: false, message: '留資資料之後又被修改過，未復原' };
    }
    for (const u of undo) {
      if (Object.keys(u.before).length) await updateTrialLead(u.id, u.before);
      if (u.noteId) await deleteTrialLeadNote(u.id, u.noteId);
    }
    return { ok: true };
  },
};

async function ownerOf(name) {
  if (name === '無') return { owner: null, ownerName: '' };
  const admin = (await fetchSuperAdmins()).find(a => a.name === name || a.key === name);
  if (!admin) throw new Error(`負責人需是超級管理員：${name}`);
  return { owner: admin.key, ownerName: admin.name };
}

const updateProspects = {
  async prepare({ items, user }) {
    assertSuper(user);
    const rows = [];
    for (const item of items) {
      const p = await read('prospects', item.prospectId, '名單');
      const fields = [...fieldsFor(PROSPECT_FIELDS, p, item), ...tagsField(p.tags || [], item)];
      if (item.owner !== undefined) fields.push(field('owner', '負責人', 'text', p.ownerName || '無', (await ownerOf(item.owner || '無')).ownerName || '無'));
      const contacts = p.contacts || [];
      if (item.addContact) fields.push(info('addContact', '新增聯絡人', [item.addContact.name, item.addContact.title, item.addContact.email, item.addContact.phone].filter(Boolean).join(' ')));
      let removeContact = null;
      if (item.removeContactEmail) {
        removeContact = contacts.find(c => String(c.email).toLowerCase() === item.removeContactEmail.toLowerCase())?.id;
        if (!removeContact) throw new Error(`找不到聯絡人：${item.removeContactEmail}`);
        fields.push(info('removeContact', '移除聯絡人', '移除', item.removeContactEmail));
      }
      if (item.note) fields.push(field('note', '新增備註', 'textarea', null, item.note));
      if (item.eventType) {
        fields.push(field('eventType', '活動類型', 'select', null, item.eventType, { options: Object.keys(EVENT) }),
          field('eventDate', '活動日期', 'date', null, item.eventDate || ymd(new Date())),
          field('eventText', '活動內容', 'textarea', null, item.eventText || ''));
      }
      if (!fields.length) throw new Error('沒有要修改的內容');
      rows.push({ key: item.prospectId, title: p.name || item.prospectId, subtitle: p.region || '', fields, data: { addContact: item.addContact || null, removeContact } });
    }
    return { rows };
  },
  async execute({ rows, user, onProgress }) {
    assertSuper(user);
    const by = { by: user.key, byName: user.name };
    const { applied, failed, done } = await runRows(rows, async row => {
      const p = await read('prospects', row.key, '名單');
      const { patch, before } = patchFor(PROSPECT_FIELDS, p, row);
      const events = [];
      if (patch.status) events.push(makeEvent('status_changed', { ...by, text: `${PROSPECT_STATUS[p.status || 'new']} → ${PROSPECT_STATUS[patch.status]}`, meta: { from: p.status || 'new', to: patch.status } }));
      if ('followUpAt' in patch) {
        const date = after(row, 'followUpDate');
        events.push(makeEvent('followup_set', { ...by, text: date ? `追蹤日設為 ${date}` : '清除追蹤日', meta: { followUpAt: patch.followUpAt?.toISOString() || null } }));
      }
      const owner = changedFields(row).find(f => f.key === 'owner');
      if (owner) {
        if ((p.ownerName || '無') !== owner.before) throw conflict();
        Object.assign(patch, await ownerOf(owner.after || '無'));
        Object.assign(before, { owner: p.owner || null, ownerName: p.ownerName || '' });
      }
      // 與詳情面板相同：沒掛公司的建案，公司名稱跟著建商
      if (patch.builder !== undefined && p.category === 'project' && !p.companyId) {
        patch.companyName = patch.builder;
        before.companyName = p.companyName || '';
      }
      const { addContact, removeContact } = row.data;
      if (addContact || removeContact) {
        let contacts = (p.contacts || []).filter(c => c.id !== removeContact);
        if (addContact) {
          if (addContact.email && !isValidEmail(addContact.email)) throw new Error('Email 格式不正確');
          contacts = [...contacts, { id: genId('c_'), name: '', title: '', email: '', phone: '', line: '', note: '', ...addContact, isPrimary: !contacts.length }];
        }
        patch.contacts = contacts;
        before.contacts = p.contacts || [];
      }
      const note = str(after(row, 'note'));
      if (note) events.push(makeEvent('note', { ...by, text: note }));
      const type = EVENT[after(row, 'eventType')];
      if (type) {
        const at = atNine(after(row, 'eventDate') || ymd(new Date()));
        events.push(makeEvent(type, { ...by, at, text: str(after(row, 'eventText')) }));
        if (type === 'reply') {
          patch.repliedAt = at;
          before.repliedAt = plainValue(p.repliedAt);
          if (!patch.status && ['new', 'emailed'].includes(p.status || 'new')) { patch.status = 'replied'; before.status = p.status || 'new'; }
        }
      }
      if (!Object.keys(patch).length && !events.length) throw new Error('沒有變更');
      await updateProspect(row.key, events.length ? { ...patch, events: arrayUnion(...events) } : patch, user.key);
      const saved = await read('prospects', row.key, '名單');
      row.data = { before: Object.fromEntries(Object.entries(before).map(([k, v]) => [k, plainValue(v)])), after: snapshotOf(saved, Object.keys(before)), eventIds: events.map(e => e.id) };
    }, { onProgress });
    return { applied, failed, undo: done.length ? done.map(({ row }) => ({ id: row.key, ...row.data })) : null };
  },
  async undo({ undo, user }) {
    assertSuper(user);
    const current = [];
    for (const u of undo) {
      const p = await read('prospects', u.id, '名單');
      if (snapshotOf(p, Object.keys(u.before)) !== u.after) return { ok: false, message: '名單之後又被修改過，未復原' };
      current.push({ u, p });
    }
    for (const { u, p } of current) {
      const patch = { ...u.before };
      for (const key of ['followUpAt', 'repliedAt']) if (patch[key]) patch[key] = new Date(patch[key]);
      if (u.eventIds.length) patch.events = (p.events || []).filter(e => !u.eventIds.includes(e.id));
      await updateProspect(u.id, patch, user.key);
    }
    return { ok: true };
  },
};

// ------------------------------------------------------------------
// 新增／匯入／刪除名單
// ------------------------------------------------------------------
const IMPORT_KEYS = ['region', 'builder', 'agency', 'saleStatus', 'phone', 'website', 'facebook', 'line', 'siteAddress', 'receptionAddress', 'note'];
const LABELS = Object.fromEntries(PROSPECT_FIELDS.map(([k, label]) => [k, label]).concat([['note', '說明']]));
const keyOf = (category, name) => `${category}|${nameKey(name)}`;

const createProspects = {
  async prepare({ items, user }) {
    assertSuper(user);
    const existing = new Set((await fetchProspects()).map(p => keyOf(p.category, p.name)));
    const single = items.length === 1;
    const seen = new Set();
    const rows = items.map((item, i) => {
      const category = codeOf(CATEGORY, item.category);
      const name = str(item.name);
      const key = keyOf(category, name);
      const duplicate = seen.has(key);
      seen.add(key);
      const exists = existing.has(key);
      return {
        key: `${i}`, title: `${exists ? '更新' : '新增'} ${name}`, subtitle: item.category,
        blocked: !name ? '缺少名稱' : duplicate ? '清單內重複' : single && exists ? '已有同名名單' : undefined,
        data: { category, overwrite: item.overwrite === true },
        fields: [
          info('name', '名稱', name),
          field('email', 'Email', 'text', null, item.email || ''),
          ...IMPORT_KEYS.filter(k => item[k]).map(k => field(k, LABELS[k], 'text', null, item[k])),
        ],
      };
    });
    return { rows, warnings: rows.some(r => r.title.startsWith('更新')) ? ['同名名單只補空白欄位（指定覆蓋時例外）'] : [] };
  },
  async execute({ rows, user, onProgress }) {
    assertSuper(user);
    const operator = { key: user.key, name: user.name };
    const existing = await fetchProspects();
    const known = new Set(existing.map(p => p.id));
    const valuesOf = row => Object.fromEntries(IMPORT_KEYS.map(k => [k, str(after(row, k))]).filter(([, v]) => v));
    onProgress?.(`匯入 ${rows.length} 筆`);
    if (rows.length === 1) {
      const [row] = rows;
      const name = after(row, 'name');
      if (existing.some(p => keyOf(p.category, p.name) === keyOf(row.data.category, name))) return { applied: [], failed: [`${name}：已有同名名單`] };
      const email = str(after(row, 'email'));
      const contacts = email ? [{ id: genId('c_'), name: '', title: '', email, phone: '', line: '', note: '', isPrimary: true }] : [];
      const id = await createProspect({ category: row.data.category, name, contacts, tags: email ? ['有 Email'] : [], ...valuesOf(row) }, operator);
      return { applied: [`已新增 ${name}`], failed: [], undo: { ids: [id] } };
    }
    const batchId = genId('imp_');
    let applied = [];
    const failed = [];
    for (const overwrite of [false, true]) {
      const group = rows.filter(r => r.data.overwrite === overwrite);
      if (!group.length) continue;
      const sheets = Object.keys(CATEGORY).map(category => ({
        category, errors: [],
        rows: group.filter(r => r.data.category === category).map(r => ({ ...valuesOf(r), name: after(r, 'name'), category, _email: str(after(r, 'email')) })),
      })).filter(s => s.rows.length);
      try {
        const result = await runProspectImport(sheets, await fetchProspects(), { overwrite, batchId, operator });
        applied = applied.concat(Object.entries(result.summary).map(([c, x]) => `${CATEGORY[c]}：新增 ${x.created} 筆、更新 ${x.updated} 筆`));
        await saveProspectImport({ id: batchId, fileName: 'AI 助理匯入', sheetSummary: result.summary, createdBy: user.key, createdByName: user.name });
      } catch (e) {
        failed.push(`匯入失敗：${e.message}`);
      }
    }
    const created = (await fetchProspects()).filter(p => p.importBatchId === batchId && !known.has(p.id)).map(p => p.id);
    return { applied, failed, undo: created.length ? { ids: created } : null };
  },
  async undo({ undo, user }) {
    assertSuper(user);
    for (const id of undo.ids) {
      const p = await read('prospects', id, '名單');
      if ((p.status || 'new') !== 'new' || p.emailLogs?.length) return { ok: false, message: `${p.name} 已開始開發，未復原` };
    }
    await bulkDeleteProspects(undo.ids);
    return { ok: true, message: '已刪除新增的名單（既有名單補上的欄位保留）' };
  },
};

const removeProspects = {
  async prepare({ items, user }) {
    assertSuper(user);
    const rows = [];
    for (const item of items) {
      const p = await read('prospects', item.prospectId, '名單');
      rows.push({ key: item.prospectId, title: p.name || item.prospectId, subtitle: p.region || '', fields: [info('prospect', '名單', '刪除', PROSPECT_STATUS[p.status || 'new'])] });
    }
    return { rows, irreversible: true, warnings: ['名單與聯絡紀錄永久刪除'] };
  },
  async execute({ rows, user, onProgress }) {
    assertSuper(user);
    const { applied, failed } = await runRows(rows, async row => {
      await read('prospects', row.key, '名單');
      await deleteProspect(row.key);
      return `已刪除 ${row.title}`;
    }, { onProgress });
    return { applied, failed };
  },
};

// ------------------------------------------------------------------
// 寄信
// ------------------------------------------------------------------
const TARGET = { 試用留資: 'trialLeads', 客戶開發: 'prospects' };
const scopeOf = target => (target === 'prospects' ? 'prospect' : 'trial');

/** 收件人：與寄信編輯器相同的排除規則 */
async function recipientsFor(target, ids) {
  const settings = target === 'prospects' ? await fetchProspectSettings() : null;
  const all = target === 'prospects' ? await fetchProspects() : await fetchTrialLeads();
  const index = target === 'prospects' ? buildEmailIndex(all) : null;
  const byId = Object.fromEntries(all.map(x => [x.id, x]));
  const seen = new Set();
  return ids.map(id => {
    const x = byId[id];
    if (!x) throw new Error(`找不到名單：${id}`);
    const tags = Array.isArray(x.tags) ? x.tags : [];
    const builder = x.category === 'project' ? (x.companyName || x.builder || '') : (x.category === 'builder' ? x.name : '');
    const list = target === 'prospects'
      ? emailContacts(x).map(c => ({
        leadId: id, contactId: c.id, name: c.name || '', email: c.email, company: x.name,
        vars: { 建案: x.category === 'project' ? x.name : '', 建商: builder, 聯絡人: c.name || '', 公司: x.category === 'project' ? (x.companyName || x.builder || x.name) : x.name },
        lastSentAt: index.get(String(c.email).trim().toLowerCase())?.lastSentAt || 0,
      }))
      : (str(x.email) ? [{ leadId: id, name: x.name || '', email: str(x.email), company: x.company || '' }] : []);
    let reason = x.status === 'do_not_contact' || tags.includes('不聯絡') ? '不聯絡' : !list.length ? '沒有 Email' : '';
    const cooldown = settings?.emailCooldownDays || 0;
    const usable = reason ? [] : list.filter(r => {
      const key = String(r.email).trim().toLowerCase();
      if (seen.has(key)) { reason = '重複 Email'; return false; }
      if (cooldown && r.lastSentAt && Date.now() - r.lastSentAt < cooldown * 86400000) { reason = `${cooldown} 天內已寄過`; return false; }
      seen.add(key);
      return true;
    });
    return { id, title: x.name || id, recipients: usable.map(({ lastSentAt, ...r }) => r), blocked: usable.length ? undefined : reason };
  });
}

const sendMarketing = {
  async prepare({ items, user, loadFile }) {
    assertSuper(user);
    const head = items[0];
    const target = TARGET[head.target];
    if (items.some(x => x.target !== head.target)) throw new Error('同一次只能寄同一種名單');
    let { subject, content } = head;
    let template = null;
    if (head.templateName) {
      template = (await fetchEmailTemplates(scopeOf(target))).find(t => t.name === head.templateName);
      if (!template) throw new Error(`找不到範本：${head.templateName}`);
      subject = subject || template.subject;
    }
    if (!str(subject) || !(str(content) || template)) throw new Error('請提供主旨與內容，或指定範本');
    const html = str(content) ? toHtml(content) : template.html;
    const testOnly = head.testOnly === true;
    let replyTo = str(head.replyTo);
    if (!replyTo && target === 'prospects') replyTo = (await fetchProspectSettings()).defaultReplyTo || '';
    const names = await attachmentNames(loadFile, head.attachmentFiles);
    const attached = [...(template?.attachments || []).map(a => a.name), ...names];
    const list = await recipientsFor(target, items.map(x => x.recipientId));
    const rows = list.map((r, i) => ({
      key: r.id, title: r.title, subtitle: r.recipients.map(x => x.email).join('、'), blocked: r.blocked,
      data: {
        target, recipients: r.recipients, subject: str(subject), html, attachments: template?.attachments || [], files: head.attachmentFiles || [],
        replyTo, tracking: head.tracking !== false, testOnly,
      },
      fields: [
        info('to', '收件人', testOnly ? '只寄測試信給自己' : r.recipients.map(x => `${x.name || r.title} <${x.email}>`).join('、') || '—'),
        ...(i === 0 ? [
          field('subject', '主旨', 'text', null, str(subject), { required: true }),
          info('content', '內容', plain(html)),
          ...(attached.length ? [info('files', '附件', attached.join('、'))] : []),
        ] : []),
      ],
    }));
    const emails = rows.filter(r => !r.blocked).flatMap(r => r.data.recipients.map(x => x.email));
    return {
      rows, irreversible: true,
      warnings: [testOnly ? '只寄一封測試信給自己' : `會寄 Email 給公司外部 ${emails.length} 個信箱：${emails.slice(0, 10).join('、')}${emails.length > 10 ? ' 等' : ''}`, '寄出後無法收回'],
    };
  },
  async execute({ rows, user, loadFile, onProgress }) {
    assertSuper(user);
    if (!rows.length) return { applied: [], failed: [] };
    const { data } = rows[0];
    const { target, testOnly } = data;
    const subject = str(rows.map(r => after(r, 'subject')).find(Boolean) ?? data.subject);
    if (!subject) throw new Error('請填寫主旨');
    let recipients;
    if (testOnly) {
      const me = await read('users', user.key, '帳號');
      if (!me.email) throw new Error('您的帳號沒有 Email，無法寄測試信');
      recipients = [{ leadId: null, name: user.name, email: me.email, company: '（測試）', vars: data.recipients[0]?.vars }];
    } else {
      // 寄出前再套用一次排除規則
      const current = await recipientsFor(target, rows.map(r => r.key));
      recipients = current.flatMap(r => r.recipients);
      if (!recipients.length) return { applied: [], failed: current.map(r => `${r.title}：${r.blocked}`) };
    }
    onProgress?.(`寄送 ${recipients.length} 封`);
    const uploaded = [];
    for (const file of await loadFiles(loadFile, data.files)) uploaded.push(await uploadMarketingAttachment(file));
    const payload = {
      operatorKey: user.key, subject: testOnly ? `[測試] ${subject}` : subject, html: data.html,
      attachments: [...data.attachments, ...uploaded].map(a => ({ name: a.name, url: a.url, size: a.size })),
      recipients: recipients.map(r => ({ leadId: r.leadId || null, contactId: r.contactId || null, name: r.name || '', email: r.email, company: r.company || '', vars: r.vars || undefined })),
      target,
      ...(target === 'prospects' ? { replyTo: data.replyTo, tracking: data.tracking } : {}),
    };
    const result = await sendMarketingEmailAPI(payload);
    if (!testOnly && target === 'prospects' && result?.campaignId) {
      const campaign = await fetchEmailCampaign(result.campaignId);
      if (campaign) {
        const byId = Object.fromEntries((await fetchProspects()).map(p => [p.id, p]));
        await scheduleFollowUpAfterEmail(campaign, byId, (await fetchProspectSettings()).followUpDaysAfterEmail, { key: user.key, name: user.name });
      }
    }
    return {
      applied: [`「${subject}」寄送完成：成功 ${result?.sent ?? 0}，失敗 ${result?.failed ?? 0}`],
      failed: result?.failed ? [`${result.failed} 封寄送失敗，請到寄信紀錄查看原因`] : [],
    };
  },
};

// ------------------------------------------------------------------
// 標籤、範本
// ------------------------------------------------------------------
const TAGS = {
  trialLeads: { fetch: fetchTrialLeadTags, save: saveTrialLeadTags, rename: renameTagOnAllLeads, remove: removeTagFromAllLeads },
  prospects: { fetch: fetchProspectTags, save: prospectTagAdapter.save, rename: prospectTagAdapter.renameOnAll, remove: prospectTagAdapter.removeFromAll },
};

const saveTag = {
  async prepare({ items, user }) {
    assertSuper(user);
    const rows = [];
    for (const [i, item] of items.entries()) {
      const target = TARGET[item.target];
      const tags = await TAGS[target].fetch();
      const tag = tags.find(t => t.name === item.name);
      if (item.action === '新增' && tag) throw new Error(`已有標籤「${item.name}」`);
      if (item.action !== '新增' && !tag) throw new Error(`找不到標籤「${item.name}」`);
      const nextName = item.action === '修改' ? str(item.newName || item.name) : item.name;
      rows.push({
        key: `${i}`, title: `${item.target}標籤`, data: { target, action: item.action, name: item.name },
        fields: item.action === '刪除' ? [info('tag', '標籤', '刪除', item.name)] : [
          field('name', '名稱', 'text', tag?.name || null, nextName, { required: true }),
          field('color', '顏色', 'text', tag?.color || null, item.color || tag?.color || 'blue'),
        ],
      });
    }
    const destructive = items.some(x => x.action === '刪除');
    return { rows, irreversible: destructive, warnings: destructive ? ['刪除的標籤會從所有名單移除'] : [] };
  },
  async execute({ rows, user, onProgress }) {
    assertSuper(user);
    const { applied, failed, done } = await runRows(rows, async row => {
      const { target, action, name } = row.data;
      const api = TAGS[target];
      const tags = await api.fetch();
      const tag = tags.find(t => t.name === name);
      if (action === '刪除') {
        if (!tag) throw conflict();
        const count = await api.remove(name);
        await api.save(tags.filter(t => t.id !== tag.id));
        return `已刪除標籤「${name}」（${count} 筆名單）`;
      }
      const next = str(after(row, 'name'));
      if (!next) throw new Error('請填寫名稱');
      if (tags.some(t => t.name === next && t !== tag)) throw new Error(`已有標籤「${next}」`);
      if (action === '新增') {
        const id = genId('tag_');
        await api.save([...tags, { id, name: next, color: after(row, 'color') }]);
        row.data.addedId = id;
        return `已新增標籤「${next}」`;
      }
      if (!tag) throw conflict();
      if (next !== name) await api.rename(name, next);
      await api.save(tags.map(t => (t.id === tag.id ? { ...t, name: next, color: after(row, 'color') } : t)));
      return `已更新標籤「${next}」`;
    }, { onProgress });
    const added = done.filter(d => d.row.data.addedId);
    return { applied, failed, undo: added.length && added.length === done.length ? added.map(({ row }) => ({ target: row.data.target, id: row.data.addedId })) : null };
  },
  async undo({ undo, user }) {
    assertSuper(user);
    for (const u of undo) await TAGS[u.target].save((await TAGS[u.target].fetch()).filter(t => t.id !== u.id));
    return { ok: true };
  },
};

const templateShape = t => JSON.stringify([t.name, t.subject, t.html, (t.attachments || []).map(a => a.url)]);
const templateIds = async () => (await getDocs(collection(db, 'emailTemplates'))).docs.map(d => d.id);

const saveTemplate = {
  async prepare({ items, user, loadFile }) {
    assertSuper(user);
    const rows = [];
    for (const [i, item] of items.entries()) {
      const current = item.templateId ? await read('emailTemplates', item.templateId, '範本') : null;
      if (!current && !(item.target && item.name && item.subject && item.content)) throw new Error('新範本需要名單、名稱、主旨與內容');
      const names = await attachmentNames(loadFile, item.attachmentFiles);
      rows.push({
        key: item.templateId || `new-${i}`, title: current ? current.name : `新增範本 ${item.name}`,
        data: { id: item.templateId || null, scope: current?.scope || scopeOf(TARGET[item.target]), files: item.attachmentFiles || [], shape: current ? templateShape(current) : null, content: item.content ?? null },
        fields: [
          field('name', '範本名稱', 'text', current?.name ?? null, item.name ?? current.name, { required: true }),
          field('subject', '主旨', 'text', current?.subject ?? null, item.subject ?? current.subject, { required: true }),
          field('content', '內容', 'textarea', current ? plain(current.html) : null, item.content ?? plain(current.html)),
          ...(names.length ? [info('files', '新增附件', names.join('、'))] : []),
        ],
      });
    }
    return { rows };
  },
  async execute({ rows, user, loadFile, onProgress }) {
    assertSuper(user);
    const { applied, failed, done } = await runRows(rows, async row => {
      const current = row.data.id ? await read('emailTemplates', row.data.id, '範本') : null;
      if (current && templateShape(current) !== row.data.shape) throw conflict();
      const attachments = [...(current?.attachments || [])];
      for (const file of await loadFiles(loadFile, row.data.files)) {
        const meta = await uploadMarketingAttachment(file);
        attachments.push({ name: meta.name, url: meta.url, size: meta.size });
      }
      // 內容沒動就保留原本的排版
      const contentField = row.fields.find(f => f.key === 'content');
      const html = current && sameValue(contentField.before, contentField.after) ? current.html : toHtml(contentField.after);
      const id = await saveEmailTemplate({ id: row.data.id, name: str(after(row, 'name')), subject: str(after(row, 'subject')), html, attachments, scope: row.data.scope }, user.name);
      row.data = { id, before: current ? clone({ ...current, updatedAt: null, createdAt: null }) : null, after: templateShape(await read('emailTemplates', id, '範本')) };
      return `已儲存範本「${after(row, 'name')}」`;
    }, { onProgress });
    return { applied, failed, undo: done.length ? done.map(({ row }) => row.data) : null };
  },
  async undo({ undo, user }) {
    assertSuper(user);
    for (const u of undo) if (templateShape(await read('emailTemplates', u.id, '範本')) !== u.after) return { ok: false, message: '範本之後又被修改過，未復原' };
    for (const u of undo) {
      if (u.before) await saveEmailTemplate({ ...u.before, id: u.id }, user.name);
      else await deleteEmailTemplate(u.id);
    }
    return { ok: true };
  },
};

const removeTemplate = {
  async prepare({ items, user }) {
    assertSuper(user);
    const rows = [];
    for (const item of items) {
      const t = await read('emailTemplates', item.templateId, '範本');
      rows.push({ key: item.templateId, title: t.name, fields: [info('template', '範本', '刪除', t.subject || t.name)] });
    }
    return { rows };
  },
  async execute({ rows, user, onProgress }) {
    assertSuper(user);
    const { applied, failed, done } = await runRows(rows, async row => {
      const t = await read('emailTemplates', row.key, '範本');
      await deleteEmailTemplate(row.key);
      row.data = { before: clone({ ...t, createdAt: null, updatedAt: null }) };
      return `已刪除範本「${row.title}」`;
    }, { onProgress });
    return { applied, failed, undo: done.length ? done.map(({ row }) => ({ id: row.key, before: row.data.before })) : null };
  },
  async undo({ undo, user }) {
    assertSuper(user);
    for (const u of undo) await setDoc(doc(db, 'emailTemplates', u.id), u.before);
    return { ok: true };
  },
};

// ------------------------------------------------------------------
// 設定、沙盒、網路蒐集
// ------------------------------------------------------------------
/** 單一設定文件：只列要改的欄位，寫回時帶上原本其他欄位 */
const settingsOp = ({ title, labels, load, save, warnings = [] }) => ({
  async prepare({ items, user }) {
    assertSuper(user);
    const current = await load();
    const fields = Object.entries(labels).filter(([k]) => items[0][k] !== undefined).map(([key, [label, type, options]]) => field(key, label, type, current[key] ?? null, items[0][key], options ? { options: [...new Set([...(current[key] || []), ...items[0][key]])] } : {}));
    if (!fields.length) throw new Error('沒有要修改的內容');
    return { rows: [{ key: 'settings', title, fields }], warnings };
  },
  async execute({ rows, user, onProgress }) {
    assertSuper(user);
    const { applied, failed, done } = await runRows(rows, async row => {
      const current = await load();
      const changes = changedFields(row);
      if (!changes.length) throw new Error('沒有變更');
      if (changes.some(f => !sameValue(current[f.key], f.before))) throw conflict();
      const patch = Object.fromEntries(changes.map(f => [f.key, f.after]));
      await save({ ...current, ...patch }, user);
      row.data = { before: Object.fromEntries(changes.map(f => [f.key, f.before])), after: patch };
    }, { onProgress });
    return { applied, failed, undo: done.length ? done[0].row.data : null };
  },
  async undo({ undo, user }) {
    assertSuper(user);
    const current = await load();
    if (Object.entries(undo.after).some(([k, v]) => !sameValue(current[k], v))) return { ok: false, message: '設定之後又被修改過，未復原' };
    await save({ ...current, ...undo.before }, user);
    return { ok: true };
  },
});

const trialSettings = settingsOp({
  title: '試用沙盒設定',
  labels: {
    enabled: ['開放試用', 'boolean'], accountKey: ['試用帳號', 'text'], projectIds: ['沙盒建案 ID', 'multiselect', true], projectNames: ['沙盒建案名稱', 'multiselect', true],
    sandboxCollections: ['沙盒集合', 'multiselect', true], blockOutbound: ['封鎖對外發送', 'boolean'], resetEnabled: ['每日重置', 'boolean'], resetHour: ['重置時間（時）', 'number'],
  },
  load: fetchTrialSettings,
  // 密碼欄位不經過 AI（merge 寫入，不帶就不會動到）
  save: ({ password, ...settings }, user) => saveTrialSettings(settings, user.name),
  warnings: ['沙盒建案與集合會影響每日重置的資料範圍'],
});

const prospectSettings = settingsOp({
  title: '客戶開發設定',
  labels: {
    followUpDaysAfterEmail: ['寄信後追蹤天數', 'number'], defaultReplyTo: ['預設回信地址', 'text'], trackingEnabled: ['開信追蹤', 'boolean'], emailCooldownDays: ['冷卻天數', 'number'],
  },
  load: fetchProspectSettings,
  save: (settings, user) => saveProspectSettings(settings, user.name),
});

const sandbox = {
  async prepare({ items, user }) {
    assertSuper(user);
    const { action } = items[0];
    let detail = '沙盒資料還原成範本';
    if (action === '建立快照') {
      const result = await snapshotTrialSandboxAPI({ operatorKey: user.key, dryRun: true });
      const counts = result?.counts || result?.data?.counts || {};
      detail = `${Object.keys(counts).length} 個集合，共 ${Object.values(counts).reduce((s, v) => s + (Number(v) || 0), 0)} 筆`;
    }
    return { rows: [{ key: 'sandbox', title: action, data: { action }, fields: [info('action', action, detail)] }], irreversible: true, warnings: [action === '建立快照' ? '會覆蓋舊的沙盒範本' : '沙盒建案目前的資料會被清掉'] };
  },
  async execute({ rows, user, onProgress }) {
    assertSuper(user);
    const { applied, failed } = await runRows(rows, async row => {
      if (row.data.action === '建立快照') await snapshotTrialSandboxAPI({ operatorKey: user.key, dryRun: false });
      else await resetTrialSandboxNowAPI({ operatorKey: user.key });
      return `${row.data.action}完成`;
    }, { onProgress });
    return { applied, failed };
  },
};

const CITIES_DEFAULT = ['臺北市', '新北市', '桃園市', '臺中市', '臺南市', '高雄市'];
const harvest = {
  async prepare({ items, user }) {
    assertSuper(user);
    const item = items[0];
    if (item.action === '取消') {
      const jobs = (await getDocs(collection(db, 'prospectHarvestJobs'))).docs.map(d => ({ id: d.id, ...d.data() }));
      const job = jobs.find(j => ['queued', 'running'].includes(j.status));
      if (!job) throw new Error('目前沒有執行中的蒐集工作');
      return { rows: [{ key: 'harvest', title: '取消網路蒐集', data: { action: '取消', jobId: job.id }, fields: [info('action', '工作', '取消', job.status === 'queued' ? '排隊中' : '執行中')] }] };
    }
    const categories = item.categories?.length ? item.categories : ['建案', '建商', '代銷'];
    return {
      rows: [{
        key: 'harvest', title: '開始網路蒐集', data: { action: '開始' },
        fields: [
          field('cities', '縣市', 'multiselect', [], item.cities?.length ? item.cities : CITIES_DEFAULT, { options: [...new Set([...CITIES_DEFAULT, ...(item.cities || [])])] }),
          field('categories', '類別', 'multiselect', [], categories, { options: ['建案', '建商', '代銷'] }),
          field('since', '建案備查起日', 'date', null, item.since || '2024-01-01'),
          field('enrich', '補 Email', 'boolean', null, item.enrich !== false),
        ],
      }],
      warnings: ['會在背景蒐集公開資料並新增到開發名單'],
    };
  },
  async execute({ rows, user, onProgress }) {
    assertSuper(user);
    const { applied, failed } = await runRows(rows, async row => {
      const { action, jobId } = row.data;
      if (action === '取消') {
        await prospectHarvestAPI({ action: 'cancel', operatorKey: user.key, jobId });
        return '已送出取消';
      }
      const params = { cities: after(row, 'cities'), categories: (after(row, 'categories') || []).map(c => codeOf(CATEGORY, c)), since: after(row, 'since'), enrich: after(row, 'enrich') === true };
      await prospectHarvestAPI({ action: 'start', operatorKey: user.key, params });
      return '已開始蒐集';
    }, { onProgress });
    return { applied, failed };
  },
};

export default {
  'admin.update_trial_leads': updateTrialLeads,
  'admin.update_prospects': updateProspects,
  'admin.create_prospects': createProspects,
  'admin.delete_prospects': removeProspects,
  'admin.send_marketing_email': sendMarketing,
  'admin.save_marketing_tag': saveTag,
  'admin.save_email_template': saveTemplate,
  'admin.delete_email_template': removeTemplate,
  'admin.save_trial_settings': trialSettings,
  'admin.save_prospect_settings': prospectSettings,
  'admin.trial_sandbox': sandbox,
  'admin.prospect_harvest': harvest,
};
