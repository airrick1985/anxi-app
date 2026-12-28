// AI 助理：簽約客戶與訊息操作的 prepare → execute → undo
// 前端打到真正的 customerCareApi／lineAiApi／customerLineBinding 處理函式（假 Firestore，LINE 與簡訊改為記錄）
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { createClient } from './helpers/loadClientModule.mjs';

const require = createRequire(new URL('../../functions/package.json', import.meta.url));
const axios = require('axios');
const sdk = require('@google-cloud/firestore');

const lineDb = require('./lineAi/db');
let client;
lineDb.getDb = () => client.db;
const secrets = require('./salesAi/secrets');
const SECRETS = { LINEAI_ENC_KEY: crypto.randomBytes(32).toString('base64'), LINECUST_p1_TOKEN: 'tok', LINECUST_p1_SECRET: 'sec' };
secrets.getSecret = async name => SECRETS[name] || 'x';
const storagePath = require.resolve('firebase-admin/storage');
const storage = require(storagePath);
require.cache[storagePath].exports = new Proxy(storage, { get: (t, k) => (k === 'getStorage' ? () => ({ bucket: () => ({ file: () => ({ save: async () => {}, delete: async () => {} }) }) }) : t[k]) });
const { LineClient } = require('./lineAi/line');
const pushed = [];
LineClient.prototype.send = async (method, path, body) => { if (path === '/message/push') pushed.push(body); return path === '/richmenu' ? { richMenuId: 'menu1' } : {}; };
LineClient.prototype.push = async (to, messages) => { pushed.push({ to, messages }); };
LineClient.prototype.quota = async () => ({ type: 'limited', limit: 200, used: 0 });
axios.post = async (url) => ({ data: { Result: true, url } });
axios.delete = async () => ({ data: {} });
axios.get = async (url) => { throw new Error(`不可連線 ${url}`); };
console.log = () => {}; console.warn = () => {}; console.error = () => {};
process.env.ANXISMART_LINE_CRM_TOKEN = 'staff';
// 前端處理上傳檔案用到的瀏覽器物件
globalThis.FileReader = class {
  readAsDataURL(blob) { blob.arrayBuffer().then((buf) => { this.result = `data:${blob.type};base64,${Buffer.from(buf).toString('base64')}`; this.onload(); }); }
};
globalThis.document = { createElement: () => ({ getContext: () => new Proxy({}, { get: () => () => {} }), toDataURL: () => `data:image/jpeg;base64,${Buffer.from([0xFF, 0xD8, 0xFF, 1]).toString('base64')}` }) };
const FILES = { img: new File([new Uint8Array([0xFF, 0xD8, 0xFF, 1, 2])], 'photo.jpg', { type: 'image/jpeg' }), pdf: new File(['%PDF-1.4 test'], '合約.pdf', { type: 'application/pdf' }) };
const loadFile = async id => FILES[id] || Promise.reject(new Error('沒有這個附件'));

const careApi = require('./customerCare/api');
const lineApi = require('./lineAi/api');
const bindingApi = require('./customerLine/api');
const lineSettings = require('./lineAi/settings');
const channels = require('./customerLine/channels');
const bindings = require('./customerLine/store');
const { encrypt } = require('./lineAi/crypto');

const P = 'p1';
const me = { key: 'care1', name: '客服甲', roles: [] };
const boss = { key: 'admin', name: '管理員', roles: ['超級管理員'] };
// 與 httpsCallable 相同：undefined 會變成 null
const wire = data => JSON.parse(JSON.stringify(data, (k, v) => (v === undefined ? null : v)));
const soon = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
const perm = (...systems) => ({ permissions: { p1: { projectName: '測試一', systems } } });
const household = (unitId, buyerName) => ({ projectId: P, unitId, building: unitId[0], floor: unitId.slice(-1), buyerName, buyerPhone: '0912345678', salesperson: ['業務甲'], salesStatus_backend: '已簽約', paymentRecords: [] });

async function setup(user = me) {
  const call = handler => data => handler.handleApi({ data: wire(data) });
  client = createClient({
    'projects/p1': { name: '測試一', isPublished: true },
    'lineCustomerChannels/p1': { displayName: '測試官方', basicId: '@test', botUserId: 'Ubot' },
    'users/care1': { name: '客服甲', activeSessionId: 's', lineId: 'Ucare1', email: 'a@b.tw' },
    'users/care2': { name: '客服乙', activeSessionId: 's', lineId: 'Ucare2' },
    'users/admin': { name: '管理員', activeSessionId: 's', roles: ['超級管理員'] },
    'users/u9': { name: '收件人' },
    'userPermissions/care1': perm('簽約客戶管理', 'LINE AI 助理', '寄信-客服', '客資系統-銷售', '銷控系統'),
    'userPermissions/care2': perm('簽約客戶管理'),
    'userPermissions/u9': perm('收信-客服'),
    'salesHouseholds/p1_A1': household('A1', '王小明'),
    'salesHouseholds/p1_A2': household('A2', '林美麗'),
    'activityMessages/m1': { projectId: P, title: '週年慶', description: '', fileName: 'a.pdf', hidden: false, type: 'pdf' },
    'messages/msg1': { subject: '會議', senderName: '主管', sentTimestamp: sdk.Timestamp.now(), projectName: '測試一' },
    'messageStatus/st1': { messageId: 'msg1', recipientPhone: 'care1', isDeleted: false, isImportant: false, readTimestamp: null },
    'lineAiChannels/c1': { displayName: 'AI 官方', enabled: true, defaultAgentId: 'ag1' },
    'lineAiAgents/ag1': { name: '助理', sendMode: 'both', enabled: true },
    'lineAiConversations/v1': { channelId: 'c1', type: 'user', lineSourceId: 'Ucustomer', displayName: '張先生', viewerKeys: ['care1'], assignState: 'assigned', active: true, summary: '舊摘要', facts: ['一'] },
  }, {
    customerCareApi: call(careApi), lineAiApi: call(lineApi), customerLineBinding: call(bindingApi),
    customerSheetApi: ({ action, data }) => {
      if (action === 'fetchCustomerSheetData') return { status: 'success', projectName: '測試一', customerFieldSettings: { age: { label: '年齡', options: ['30歲以下', '31-40歲'] } }, vipFormFields: {} };
      client.store.set(`vipGuests/${data.projectId}_${data.formData['電話']}`, data.formData);
      return { status: 'success' };
    },
    handleActivityMessageDelete: ({ docId }) => { client.store.delete(`activityMessages/${docId}`); return { status: 'success' }; },
  });
  channels.invalidate();
  lineSettings.invalidate?.();
  client.store.set('lineCustomerBindings/p1_A1', {
    projectId: P, unitId: 'A1', status: 'bound', botUserId: 'Ubot', userHash: await bindings.userHash('Ubot', 'Ucust1'),
    profileEnc: await encrypt(JSON.stringify({ lineUserId: 'Ucust1', name: '小明' })), via: 'qr', boundAt: sdk.Timestamp.now(), blocked: false,
  });
  const entry = await client.load('scripts/tests/helpers/customerOpsEntry.mjs');
  entry.login({ ...user, permissions: {} }, 's');
  pushed.length = 0;
  return { client, ops: entry.default };
}

const context = (items, user = me) => ({ items, projectId: P, projectName: '測試一', user, loadFile });
const care = (action, payload = {}) => careApi.handleApi({ data: { action, projectId: P, userKey: 'care1', sessionId: 's', ...payload } });

async function run(ops, id, items, user = me, edit) {
  const prepared = await ops[`customer.${id}`].prepare(context(items, user));
  const rows = prepared.rows.filter(r => !r.blocked);
  assert.ok(rows.length, `${id} 沒有可執行的列：${prepared.rows.map(r => r.blocked).join()}`);
  if (edit) edit(rows);
  const result = await ops[`customer.${id}`].execute({ ...context(items, user), rows: wire(rows) });
  assert.deepEqual(result.failed, [], id);
  assert.ok(result.applied.length, id);
  return { prepared, result };
}
const undo = async (ops, id, result, user = me) => ops[`customer.${id}`].undo({ undo: wire(result.undo), projectId: P, user });
const setField = (row, key, value) => { row.fields.find(f => f.key === key).after = value; };

const get = path => client.store.get(path);
const unit = id => get(`careProjects/p1/units/${id}`) || {};
const overview = async id => (await care('overview')).rows.find(r => r.unitId === id);

test('指派、暫停提醒、我的通知：可復原，資料被改過就不覆蓋', async () => {
  const { ops } = await setup();
  const assign = await run(ops, 'assign_units', [{ unitId: 'A1', assignee: '客服乙' }]);
  assert.equal(unit('A1').assigneeKey, 'care2');
  assert.deepEqual(await undo(ops, 'assign_units', assign.result), { ok: true });
  assert.equal((await overview('A1')).assigneeName, '');

  const again = await run(ops, 'assign_units', [{ unitId: 'A1', assignee: '客服乙' }]);
  await care('assign', { unitIds: ['A1'], assigneeKey: 'care1' });
  assert.equal((await undo(ops, 'assign_units', again.result)).ok, false);
  assert.equal(unit('A1').assigneeKey, 'care1');

  client.store.set('careProjects/p1/units/A2', { ...unit('A2'), state: 'handed' });
  const prepared = await ops['customer.assign_units'].prepare(context([{ unitId: 'A2', accept: true }]));
  assert.equal(prepared.irreversible, true);

  const pause = await run(ops, 'set_reminder_pause', [{ unitId: 'A1', paused: true }]);
  assert.equal((await overview('A1')).remindPaused, true);
  assert.deepEqual(await undo(ops, 'set_reminder_pause', pause.result), { ok: true });
  assert.equal((await overview('A1')).remindPaused, false);

  const mute = await run(ops, 'set_care_notify', [{ enabled: false }]);
  assert.equal((await care('boot')).me.muted, true);
  assert.deepEqual(await undo(ops, 'set_care_notify', mute.result), { ok: true });
  assert.equal((await care('boot')).me.muted, false);
});

test('LINE 訊息：高風險、收件人明列、沒綁定不送', async () => {
  const { ops } = await setup();
  const { prepared } = await run(ops, 'send_line_message', [{ unitId: 'A1', text: '您好' }, { unitId: 'A2', text: '您好' }]);
  assert.equal(prepared.highRisk, true);
  assert.equal(prepared.irreversible, true);
  assert.match(prepared.warnings[0], /A1 王小明/);
  assert.ok(prepared.rows[1].blocked);
  assert.equal(pushed.filter(p => p.to === 'Ucust1').length, 1);
});

test('通知：預覽收件人、可改內容、預約與取消、重送', async () => {
  const { ops } = await setup();
  const { prepared, result } = await run(ops, 'create_notice', [{ title: '公告', body: '內容', unitIds: ['A1', 'A2'] }], me, rows => setField(rows[0], 'body', '改過的內容'));
  assert.equal(prepared.highRisk, true);
  assert.match(prepared.warnings.join(), /A2 林美麗/);
  assert.match(result.applied[0], /成功 1/);
  assert.match(JSON.stringify(pushed), /改過的內容/);

  pushed.length = 0;
  await run(ops, 'create_notice', [{ title: '稍後', body: '內容', unitIds: ['A1'], scheduledAt: `${soon} 09:00` }]);
  assert.equal(pushed.length, 0);
  const scheduled = (await care('notices')).notices.find(n => n.status === 'scheduled');
  await run(ops, 'cancel_notice', [{ noticeId: scheduled.id }]);
  assert.equal((await care('notices')).notices.find(n => n.id === scheduled.id).status, 'cancelled');
  const retry = await ops['customer.retry_notice'].prepare(context([{ noticeId: scheduled.id }]));
  assert.ok(retry.rows[0].blocked);
});

test('案件：建立、修改可復原、回覆客戶為高風險', async () => {
  const { ops } = await setup();
  await run(ops, 'create_case', [{ unitId: 'A1', title: '漏水', text: '浴室', dueDate: '2026-12-31' }]);
  const [created] = (await care('cases')).cases;
  const update = await run(ops, 'update_case', [{ caseNo: created.no, status: '處理中', assignee: '客服乙', dueDate: '2027-01-05' }]);
  let now = (await care('cases')).cases[0];
  assert.deepEqual([now.status, now.assigneeKey, now.dueDate], ['doing', 'care2', '2027-01-05']);
  assert.deepEqual(await undo(ops, 'update_case', update.result), { ok: true });
  now = (await care('cases')).cases[0];
  assert.deepEqual([now.status, now.assigneeKey || '', now.dueDate], [created.status, created.assigneeKey || '', created.dueDate]);

  const noted = await run(ops, 'update_case', [{ caseNo: created.no, note: '已聯絡' }]);
  assert.equal(noted.prepared.irreversible, true);
  assert.equal(noted.result.undo, undefined);

  pushed.length = 0;
  const reply = await run(ops, 'reply_case', [{ caseNo: created.no, text: '明天到府', status: '已完成' }]);
  assert.equal(reply.prepared.highRisk, true);
  assert.equal((await care('cases', { open: false })).cases[0].status, 'done');
  assert.match(JSON.stringify(pushed), /Ucust1/);
});

test('待辦與備註：新增、修改、刪除、復原', async () => {
  const { ops } = await setup();
  const todos = async () => (await care('todos')).todos;
  const created = await run(ops, 'save_todo', [{ title: '回電', unitId: 'A1', dueAt: '2099-01-02 10:00' }]);
  let [todo] = await todos();
  assert.equal(todo.title, '回電');
  const edited = await run(ops, 'save_todo', [{ todoId: todo.id, title: '回電確認', done: true }]);
  [todo] = await todos();
  assert.deepEqual([todo.title, todo.done, todo.dueAt], ['回電確認', true, '2099-01-02T02:00:00.000Z']);
  assert.deepEqual(await undo(ops, 'save_todo', edited.result), { ok: true });
  [todo] = await todos();
  assert.deepEqual([todo.title, todo.done], ['回電', false]);
  assert.deepEqual(await undo(ops, 'save_todo', created.result), { ok: true });
  assert.equal((await todos()).length, 0);
  await run(ops, 'save_todo', [{ title: '刪我' }]);
  await run(ops, 'delete_todo', [{ todoId: (await todos())[0].id }]);
  assert.equal((await todos()).length, 0);

  const notes = async () => (await care('unit', { unitId: 'A1' })).notes;
  const note = await run(ops, 'add_note', [{ unitId: 'A1', text: '內部備註' }]);
  assert.equal((await notes()).length, 1);
  assert.deepEqual(await undo(ops, 'add_note', note.result), { ok: true });
  assert.equal((await notes()).length, 0);
  await run(ops, 'add_note', [{ unitId: 'A1', text: '再一則' }]);
  await run(ops, 'delete_note', [{ unitId: 'A1', noteId: (await notes())[0].id }]);
  assert.equal((await notes()).length, 0);
});

test('文件移除、匯款證明略過', async () => {
  const { ops } = await setup();
  await care('boot');
  const docs = async () => (await care('unit', { unitId: 'A1' })).docs;
  const added = await run(ops, 'add_documents', [{ unitId: 'A1', file: 'pdf', title: '權狀' }]);
  assert.equal((await docs())[0].title, '權狀');
  assert.equal(added.prepared.irreversible, false);
  assert.deepEqual(await undo(ops, 'add_documents', added.result), { ok: true });
  assert.equal((await docs()).length, 0);
  pushed.length = 0;
  const notified = await run(ops, 'add_documents', [{ unitId: 'A1', file: 'pdf', notify: true }]);
  assert.equal(notified.prepared.irreversible, true);
  assert.match(JSON.stringify(pushed), /Ucust1/);
  await run(ops, 'remove_document', [{ unitId: 'A1', documentId: (await docs())[0].id }]);
  assert.equal((await docs()).length, 0);
  await assert.rejects(ops['customer.dismiss_proof'].prepare(context([{ unitId: 'A1', recordId: 'r1' }])), /沒有這筆/);
});

test('對話：已處理、指派、刪除', async () => {
  const { ops } = await setup();
  const hash = await bindings.userHash('Ubot', 'Ucust1');
  await care('boot');
  client.store.set(`careProjects/p1/threads/${hash}`, { botUserId: 'Ubot', unitIds: ['A1'], needsReply: true, profileEnc: await encrypt(JSON.stringify({ lineUserId: 'Ucust1', name: '小明' })), lastAt: sdk.Timestamp.now() });
  const threads = async () => (await care('threads')).threads;
  const mark = await run(ops, 'mark_thread', [{ threadId: hash, handled: true }]);
  assert.equal((await threads())[0].needsReply, false);
  assert.deepEqual(await undo(ops, 'mark_thread', mark.result), { ok: true });
  assert.equal((await threads())[0].needsReply, true);
  const assigned = await run(ops, 'assign_thread', [{ threadId: hash, assignee: '客服乙' }]);
  assert.equal((await threads())[0].assigneeName, '客服乙');
  assert.deepEqual(await undo(ops, 'assign_thread', assigned.result), { ok: true });
  assert.equal((await threads())[0].assigneeName || '', '');
  const purge = await ops['customer.purge_thread'].prepare(context([{ threadId: hash }], boss));
  assert.equal(purge.irreversible, true);
  await assert.rejects(care('purge', { threadId: hash }), /管理員/);
});

test('範本與繳款提醒設定：復原回原本內容', async () => {
  const { ops } = await setup();
  const templates = async () => (await care('templates')).templates;
  const count = (await templates()).length;
  const created = await run(ops, 'save_template', [{ title: '問候', body: '您好' }]);
  const id = (await templates()).find(t => t.title === '問候').id;
  const edited = await run(ops, 'save_template', [{ templateId: id, body: '新內容' }]);
  assert.equal((await templates()).find(t => t.id === id).body, '新內容');
  assert.deepEqual(await undo(ops, 'save_template', edited.result), { ok: true });
  assert.equal((await templates()).find(t => t.id === id).body, '您好');
  const removed = await run(ops, 'delete_template', [{ templateId: id }]);
  assert.equal((await templates()).length, count);
  assert.deepEqual(await undo(ops, 'delete_template', removed.result), { ok: true });
  assert.equal((await templates()).find(t => t.id === id).title, '問候');
  assert.deepEqual(await undo(ops, 'save_template', created.result), { ok: true });
  assert.equal((await templates()).length, count);

  const read = async () => (await care('settings')).settings;
  const before = await read();
  const saved = await run(ops, 'update_care_settings', [{ offsetDays: [10, 3], sendHour: 11, bankInfo: '測試帳戶' }]);
  assert.equal(saved.prepared.highRisk, true);
  assert.deepEqual([...(await read()).reminder.offsetDays].sort((a, b) => a - b), [3, 10]);
  assert.equal((await read()).bankInfo, '測試帳戶');
  assert.deepEqual(await undo(ops, 'update_care_settings', saved.result), { ok: true });
  assert.deepEqual((await read()).reminder, before.reminder);
  assert.equal((await read()).bankInfo, before.bankInfo);
});

test('銷售移交與解除綁定', async () => {
  const { ops } = await setup();
  await care('boot');
  client.store.set('careProjects/p1/units/A1', { ...unit('A1'), state: 'pending' });
  const { prepared } = await run(ops, 'handover', [{ unitId: 'A1', note: '注意貸款' }]);
  assert.equal(prepared.highRisk, true);
  assert.equal(unit('A1').state, 'handed');
  assert.ok(pushed.length, '應通知客服');
  await run(ops, 'unbind_line', [{ unitId: 'A1' }]);
  assert.notEqual(get('lineCustomerBindings/p1_A1')?.status, 'bound');
  const none = await ops['customer.unbind_line'].prepare(context([{ unitId: 'A2' }]));
  assert.ok(none.rows[0].blocked);
});

test('LINE AI：傳訊高風險、記憶與資料來源可復原、看不到的對話不能操作', async () => {
  const { ops } = await setup();
  const sent = await run(ops, 'send_line_ai_message', [{ conversationId: 'v1', text: '您好' }]);
  assert.equal(sent.prepared.highRisk, true);
  assert.equal(pushed[0].to, 'Ucustomer');

  const memory = await run(ops, 'update_conversation_memory', [{ conversationId: 'v1', summary: '新摘要' }]);
  assert.deepEqual([get('lineAiConversations/v1').summary, get('lineAiConversations/v1').facts], ['新摘要', ['一']]);
  assert.deepEqual(await undo(ops, 'update_conversation_memory', memory.result), { ok: true });
  assert.equal(get('lineAiConversations/v1').summary, '舊摘要');

  const link = await run(ops, 'link_conversation_customer', [{ conversationId: 'v1', projectId: 'p1' }]);
  assert.equal(get('lineAiConversations/v1').projectId, 'p1');
  assert.deepEqual(await undo(ops, 'link_conversation_customer', link.result), { ok: true });
  assert.equal(get('lineAiConversations/v1').projectId, null);

  client.store.set('lineAiSources/src1', { ownerKey: 'care1', type: 'drive', name: '型錄' });
  await run(ops, 'remove_source', [{ sourceId: 'src1' }]);
  assert.equal(get('lineAiSources/src1'), undefined);

  client.store.set('lineAiConversations/v2', { channelId: 'c1', type: 'user', lineSourceId: 'Ux', viewerKeys: [], assignState: 'assigned' });
  await assert.rejects(ops['customer.send_line_ai_message'].prepare(context([{ conversationId: 'v2', text: 'x' }])));
  await assert.rejects(ops['customer.claim_conversation'].prepare(context([{ conversationId: 'v2' }])));
  const claim = await ops['customer.claim_conversation'].prepare(context([{ conversationId: 'v1' }]));
  assert.ok(claim.rows[0].blocked);
});

test('活動訊息：修改可復原、別人改過不覆蓋、刪除', async () => {
  const { ops } = await setup();
  const saved = await run(ops, 'update_activity', [{ activityId: 'm1', title: '新標題', hidden: true }]);
  assert.deepEqual([get('activityMessages/m1').title, get('activityMessages/m1').hidden], ['新標題', true]);
  assert.deepEqual(await undo(ops, 'update_activity', saved.result), { ok: true });
  assert.deepEqual([get('activityMessages/m1').title, get('activityMessages/m1').hidden], ['週年慶', false]);
  const again = await run(ops, 'update_activity', [{ activityId: 'm1', title: 'A' }]);
  client.store.set('activityMessages/m1', { ...get('activityMessages/m1'), title: 'B' });
  assert.equal((await undo(ops, 'update_activity', again.result)).ok, false);
  assert.equal(get('activityMessages/m1').title, 'B');
  await run(ops, 'delete_activity', [{ activityId: 'm1' }]);
  assert.equal(get('activityMessages/m1'), undefined);
});

test('訊息中心：發送（跳脫 HTML、限可收件人）、標記可復原、只能動自己的', async () => {
  const { ops } = await setup();
  const { prepared } = await run(ops, 'send_message', [{ systemFunction: '客服', subject: '主旨', body: '<img src=x>' }]);
  assert.equal(prepared.highRisk, true);
  assert.match(prepared.warnings[0], /收件人/);
  const sent = [...client.store.entries()].find(([k, v]) => k.startsWith('messages/') && v.subject === '主旨')[1];
  assert.equal(sent.body, '<p>&lt;img src=x&gt;</p>');
  await assert.rejects(ops['customer.send_message'].prepare(context([{ systemFunction: '財務', subject: 'a', body: 'b' }])), /權限/);

  const marked = await run(ops, 'mark_messages', [{ statusId: 'st1', read: true, important: true }]);
  assert.equal(get('messageStatus/st1').isImportant, true);
  assert.ok(get('messageStatus/st1').readTimestamp);
  assert.deepEqual(await undo(ops, 'mark_messages', marked.result), { ok: true });
  assert.equal(get('messageStatus/st1').isImportant, false);
  assert.equal(get('messageStatus/st1').readTimestamp, null);
  await assert.rejects(ops['customer.delete_messages'].prepare(context([{ statusId: 'st1' }], { key: 'care2', name: '客服乙' })), /找不到/);
  await run(ops, 'delete_messages', [{ statusId: 'st1' }]);
  assert.equal(get('messageStatus/st1').isDeleted, true);
});

test('個人資料與客戶資料表', async () => {
  const { ops } = await setup();
  const saved = await run(ops, 'update_profile', [{ name: '新名字' }]);
  assert.equal(saved.prepared.highRisk, true);
  assert.equal(get('users/care1').name, '新名字');
  assert.equal(get('users/care1').email, 'a@b.tw');
  assert.deepEqual(await undo(ops, 'update_profile', saved.result), { ok: true });
  assert.equal(get('users/care1').name, '客服甲');

  const item = { name: '陳先生', phone: '0911222333', city: '台中市', district: '西屯區', answers: { 年齡: '31-40歲' } };
  const sheet = await run(ops, 'submit_data_sheet', [item]);
  assert.equal(sheet.prepared.irreversible, true);
  const stored = get('vipGuests/p1_0911222333');
  assert.deepEqual([stored['姓名'], stored['銷售人員電話'], stored['年齡']], ['陳先生', 'care1', '31-40歲']);
  await assert.rejects(ops['customer.submit_data_sheet'].prepare(context([{ ...item, phone: '123' }])), /手機/);
});

test('附件：LINE 訊息、通知、案件、訊息中心', async () => {
  const { ops } = await setup();
  await run(ops, 'send_line_message', [{ unitId: 'A1', file: 'img' }]);
  assert.match(JSON.stringify(pushed), /"type":"image"/);
  pushed.length = 0;
  await run(ops, 'test_notice', [{ title: '公告', body: '內容', unitIds: ['A1'], file: 'pdf' }]);
  assert.deepEqual([pushed.length > 0, pushed.every(p => p.to === 'Ucare1')], [true, true]);
  await run(ops, 'create_notice', [{ title: '公告', body: '內容', unitIds: ['A1'], file: 'pdf' }]);
  await run(ops, 'create_case', [{ unitId: 'A1', title: '漏水', file: 'img' }]);
  const [c] = (await care('cases')).cases;
  assert.equal((await care('case', { id: c.id })).files.length, 1);
  await run(ops, 'reply_case', [{ caseNo: c.no, text: '請看附件', file: 'pdf' }]);
  assert.equal((await care('case', { id: c.id })).updates.at(-1).files.length, 1);
});

test('LINE 選單、綁定連結、LINE AI 已讀', async () => {
  const { ops } = await setup();
  await care('boot');
  const menu = await run(ops, 'set_line_menu', [{ enabled: true }]);
  assert.equal((await care('settings')).settings.menuOn, true);
  assert.deepEqual(await undo(ops, 'set_line_menu', menu.result), { ok: true });
  assert.equal((await care('settings')).settings.menuOn, false);

  const hash = await bindings.userHash('Ubot', 'Uother');
  client.store.set(`careProjects/p1/threads/${hash}`, { botUserId: 'Ubot', profileEnc: await encrypt(JSON.stringify({ lineUserId: 'Uother', name: '路人' })), lastAt: sdk.Timestamp.now() });
  pushed.length = 0;
  const link = await run(ops, 'send_binding_link', [{ threadId: hash, unitId: 'A2' }]);
  assert.equal(link.prepared.highRisk, true);
  assert.match(JSON.stringify(pushed), /#\/bind\//);
  assert.doesNotMatch(JSON.stringify(link), /#\/bind\//);

  await run(ops, 'mark_conversation_read', [{ conversationId: 'v1' }]);
  assert.ok(get('lineAiConversations/v1')['readAt.care1'] || get('lineAiConversations/v1').readAt?.care1);
  const drop = await ops['customer.disconnect_dropbox'].prepare(context([{}]));
  assert.ok(drop.rows[0].blocked);
});

test('活動訊息：上傳、更換檔案、排序', async () => {
  const { ops } = await setup();
  client.callables.handleActivityMessageUpload = ({ fileName }) => ({ status: 'success', downloadURL: `https://x/${fileName}`, storagePath: `projects/p1/${fileName}` });
  client.callables.handleActivityMessageAssetsDelete = () => ({ status: 'success' });
  const added = await run(ops, 'add_activity', [{ file: 'img', title: '新品' }]);
  const find = () => [...client.store.entries()].find(([k, v]) => k.startsWith('activityMessages/') && v.title === '新品');
  assert.ok(find());
  assert.deepEqual(await undo(ops, 'add_activity', added.result), { ok: true });
  assert.equal(find(), undefined);
  await run(ops, 'replace_activity_file', [{ activityId: 'm1', file: 'img' }]);
  assert.equal(get('activityMessages/m1').fileName, 'photo.jpg');

  client.store.set('activityMessages/m1', { ...get('activityMessages/m1'), sortOrder: 2 });
  client.store.set('activityMessages/m2', { projectId: P, title: '第二', sortOrder: 1 });
  const moved = await run(ops, 'move_activity', [{ activityId: 'm2', position: '最前' }]);
  assert.ok(get('activityMessages/m2').sortOrder > get('activityMessages/m1').sortOrder);
  assert.deepEqual(await undo(ops, 'move_activity', moved.result), { ok: true });
  assert.ok(get('activityMessages/m1').sortOrder > get('activityMessages/m2').sortOrder);
});

test('前後端登記一致（本領域）', async () => {
  const { ops } = await setup();
  const registry = require('./aiAvatar/registry').load(['customer']);
  assert.deepEqual(Object.keys(ops).sort(), [...registry.operations.keys()].sort());
  for (const o of registry.operations.values()) assert.ok(o.irreversible || ops[o.id].undo, `${o.id} 沒有 undo`);
});
