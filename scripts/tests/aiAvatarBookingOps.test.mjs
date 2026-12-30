// AI 助理：驗屋預約操作的 預覽→儲存→復原（假資料、假 Cloud Function）
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createClient } from './helpers/loadClientModule.mjs';

const { Timestamp } = createRequire(new URL('../../functions/package.json', import.meta.url))('@google-cloud/firestore');
const at = d => Timestamp.fromDate(new Date(`${d}T00:00:00+08:00`));
const dayOf = v => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei' }).format(v.toDate());
const user = { key: 'u1', name: '王小明', roles: [] };

function setup() {
  const seed = {
    'projects/p1': {
      name: '測試一', isPublished: false, validateId: 'OFF', inspectionStaff: ['阿明'],
      bookingMenu: [{ title: '初驗', methods: [{ title: '屋主自驗', customFields: [], subOptions: [] }, { title: '代驗', customFields: [], subOptions: ['A公司'] }] }],
      pageSettingsByItem: { 初驗: { pageTitle: '舊標題', visibleToCustomer: false, intro: { greeting: '<p>您好</p>' } } },
      attachmentLibrary: [{ name: '須知.pdf', path: 'a/1.pdf' }],
    },
    'households/p1_A1': { projectId: 'p1', unitId: 'A1', initialInspectionBatch: '1', buyerName: '陳買方', buyerPhone: '0911', buyerEmail: 'a@b.c', address: '某路', remarks: '' },
    'households/p1_A2': { projectId: 'p1', unitId: 'A2', initialInspectionBatch: '1' },
    'bookingBatches/b1': { projectId: 'p1', batchCode: '1', bookingType: '初驗', isDeleted: false, bookingStart: '2027-03-01', bookingEnd: '2027-03-31', applicationStart: at('2027-01-01'), applicationEnd: at('2027-02-01') },
    'batchRuleLinks/l1': { batchId: 'b1', ruleId: 'r1', date: '2027-03-01', projectId: 'p1', isDeleted: false },
    'batchRuleLinks/l2': { batchId: 'b1', ruleId: 'r2', date: '2027-03-02', projectId: 'p1', isDeleted: false },
    'dateRules/r1': { projectId: 'p1', date: '2027-03-01', isShared: true, isDeleted: false, slots: { '09:00': { capacity: 1, methods: ['屋主自驗'] } } },
    'dateRules/r2': { projectId: 'p1', date: '2027-03-02', isShared: false, isDeleted: false, slots: { '10:00': { capacity: 2, methods: ['屋主自驗'] } } },
    'appointments/ap1': { projectId: 'p1', unitId: 'A2', bookingType: '初驗', batchCode: '1', status: '預約中', appointmentDate: at('2027-03-02'), appointmentTimeSlot: '10:00', inspectionMethod: '屋主自驗', bookerName: '林先生', bookerPhone: '0922', bookerEmail: 'x@y.z', scheduleHistory: [] },
  };
  const state = { n: 0, mails: [] };
  let client;
  const doc = key => client.store.get(key);
  const patch = (key, data) => client.store.set(key, { ...doc(key), ...data });
  const list = prefix => [...client.store.entries()].filter(([k]) => k.startsWith(`${prefix}/`)).map(([k, v]) => ({ id: k.split('/')[1], ...v }));

  const callables = {
    adminBookingApi: ({ data }) => {
      const { appointmentDate, ...rest } = data.newBookingData;
      const id = `new${++state.n}`;
      client.store.set(`appointments/${id}`, { ...rest, projectId: data.projectId, appointmentDate: at(appointmentDate), status: '預約中', bookingCode: id });
      if (!data.silent) state.mails.push('add');
      return { status: 'success', data: { bookingCode: id } };
    },
    inspectionCalendarApi: ({ action, data }) => {
      const key = `appointments/${data.appointmentId}`;
      switch (action) {
        case 'getCancelNotifyRecipients': return { status: 'success', booker: { name: '預約人', email: 'x@y.z' }, ccRecipients: [{ name: '副本', email: 'cc@y.z' }], mandatoryRecipients: [] };
        case 'updateAppointmentInspectors': patch(key, { inspectors: data.inspectors.join(',') }); return { status: 'success' };
        case 'updateAppointment': {
          const current = doc(key);
          const payload = { ...data.bookingPayload };
          if (data.restoreHistoryId) {
            const entry = current.scheduleHistory.find(e => e.id === data.restoreHistoryId);
            Object.assign(payload, { appointmentDate: entry.fromDate, appointmentTimeSlot: entry.fromTime });
          }
          if (payload.appointmentDate) {
            const next = payload.appointmentDate;
            if (next !== dayOf(current.appointmentDate)) payload.scheduleHistory = [...(current.scheduleHistory || []), { id: `h${++state.n}`, fromDate: dayOf(current.appointmentDate), fromTime: current.appointmentTimeSlot }];
            payload.appointmentDate = at(next);
          }
          patch(key, payload);
          if (data.householdPayload?.remarks !== undefined) patch(`households/${data.householdDocId}`, { remarks: data.householdPayload.remarks });
          if (!data.silent) state.mails.push('update');
          return { status: 'success', notify: { sent: !data.silent } };
        }
        case 'cancelAppointment': patch(key, { status: '取消' }); state.mails.push(data.notify); return { status: 'success' };
        case 'fetchInspectorLeaves': return { status: 'success', data: list('inspectorLeaves').filter(l => l.date >= data.startDate && l.date <= data.endDate) };
        case 'saveInspectorLeaves': data.entries.forEach(e => client.store.set(`inspectorLeaves/${e.date}_${e.staffName}`, { ...e, projectId: data.projectId })); return { status: 'success' };
        case 'deleteInspectorLeave': client.store.delete(`inspectorLeaves/${data.leaveId}`); return { status: 'success' };
        case 'fetchCalendarNotes': return { status: 'success', data: list('notes') };
        case 'saveCalendarNote': {
          const groupId = data.groupId || `g${++state.n}`;
          list('notes').filter(x => x.groupId === groupId).forEach(x => client.store.delete(`notes/${x.id}`));
          data.dates.forEach(date => client.store.set(`notes/${groupId}_${date}`, { groupId, date, note: data.note, color: data.color }));
          return { status: 'success', groupId };
        }
        case 'deleteCalendarNote': list('notes').filter(x => x.groupId === data.groupId).forEach(x => client.store.delete(`notes/${x.id}`)); return { status: 'success' };
        case 'updateInspectionStaffList': patch(`projects/${data.projectId}`, { inspectionStaff: data.inspectionStaff }); return { status: 'success' };
        default: throw new Error(action);
      }
    },
  };
  client = createClient(seed, callables);
  return { client, state, doc, list };
}

const load = async env => (await env.client.load('scripts/tests/helpers/bookingOpsEntry.mjs')).default;
async function run(ops, id, items, { edit } = {}) {
  const args = { items, projectId: 'p1', projectName: '測試一', user };
  const card = await ops[id].prepare(args);
  edit?.(card);
  const rows = card.rows.filter(r => !r.blocked);
  const result = rows.length ? await ops[id].execute({ ...args, rows }) : { applied: [], failed: [] };
  return { card, result, undo: () => ops[id].undo({ undo: result.undo, projectId: 'p1', user }) };
}
const fieldOf = (row, key) => row.fields.find(f => f.key === key);
const ok = (result, n = 1) => { assert.deepEqual(result.failed, []); assert.equal(result.applied.length, n); };

test('新增預約：名額檢查、通知選擇、復原取消', async () => {
  const env = setup(); const ops = await load(env);
  const base = { unitId: 'A1', bookingType: '初驗', date: '2027-03-01', time: '09:00', inspectionMethod: '屋主自驗', sameAsBuyer: true };
  const full = await ops['booking.add_appointment'].prepare({ items: [base, { ...base, unitId: 'A2', sameAsBuyer: false, bookerName: 'x', bookerPhone: '1', bookerEmail: 'a@a' }], projectId: 'p1', user });
  assert.match(full.rows[1].blocked, /名額已滿/);
  const r = await run(ops, 'booking.add_appointment', [{ ...base, inspectors: ['阿明'], notify: false }]);
  ok(r.result);
  const created = env.doc('appointments/new1');
  assert.equal(created.bookerName, '陳買方');
  assert.equal(created.inspectors, '阿明');
  assert.deepEqual(env.state.mails, []);
  assert.deepEqual(await r.undo(), { ok: true });
  assert.equal(env.doc('appointments/new1').status, '取消');
  assert.deepEqual(env.state.mails.at(-1), { toBooker: false, cc: [] });
});

test('改期：預設不通知、可復原、資料已變動不覆蓋', async () => {
  const env = setup(); const ops = await load(env);
  const r = await run(ops, 'booking.update_appointment', [{ appointmentId: 'ap1', date: '2027-03-01', time: '09:00' }]);
  assert.equal(fieldOf(r.card.rows[0], 'notify').after, false);
  ok(r.result);
  assert.equal(dayOf(env.doc('appointments/ap1').appointmentDate), '2027-03-01');
  assert.deepEqual(env.state.mails, []);
  assert.deepEqual(await r.undo(), { ok: true });
  assert.equal(dayOf(env.doc('appointments/ap1').appointmentDate), '2027-03-02');

  const card = await ops['booking.update_appointment'].prepare({ items: [{ appointmentId: 'ap1', bookerPhone: '0999' }], projectId: 'p1', user });
  env.doc('appointments/ap1').bookerPhone = '0000';
  const res = await ops['booking.update_appointment'].execute({ rows: card.rows, projectId: 'p1', user });
  assert.match(res.failed[0], /已被其他人修改/);
});

test('備註與人員、還原改期、取消', async () => {
  const env = setup(); const ops = await load(env);
  const note = await run(ops, 'booking.update_note', [{ appointmentId: 'ap1', inspectors: ['阿明'], bookingRemarks: '帶鑰匙', importantRemarks: '注意' }]);
  ok(note.result);
  assert.equal(env.doc('households/p1_A2').remarks, '注意');
  assert.deepEqual(env.state.mails, []);
  assert.deepEqual(await note.undo(), { ok: true });
  assert.equal(env.doc('appointments/ap1').bookingRemarks, '');
  assert.equal(env.doc('households/p1_A2').remarks, '');

  await run(ops, 'booking.update_appointment', [{ appointmentId: 'ap1', date: '2027-03-01', time: '09:00' }]);
  const restore = await run(ops, 'booking.restore_schedule', [{ appointmentId: 'ap1' }]);
  ok(restore.result);
  assert.equal(dayOf(env.doc('appointments/ap1').appointmentDate), '2027-03-02');
  assert.deepEqual(await restore.undo(), { ok: true });
  assert.equal(dayOf(env.doc('appointments/ap1').appointmentDate), '2027-03-01');

  const cancel = await run(ops, 'booking.cancel_appointment', [{ appointmentId: 'ap1', notifyCc: [] }]);
  assert.equal(cancel.card.irreversible, true);
  ok(cancel.result);
  assert.equal(env.doc('appointments/ap1').status, '取消');
  assert.deepEqual(env.state.mails.at(-1), { toBooker: true, cc: [] });
});

test('其他建案的預約不能改', async () => {
  const env = setup(); const ops = await load(env);
  env.doc('appointments/ap1').projectId = 'p2';
  await assert.rejects(ops['booking.cancel_appointment'].prepare({ items: [{ appointmentId: 'ap1' }], projectId: 'p1', user }), /找不到預約/);
});

test('排休、行事曆備註、人員名單', async () => {
  const env = setup(); const ops = await load(env);
  const leave = await run(ops, 'booking.set_leave', [{ staffName: '阿明', date: '2027-03-02', type: '上休' }]);
  ok(leave.result);
  assert.equal(env.list('inspectorLeaves')[0].type, 'am');
  assert.deepEqual(await leave.undo(), { ok: true });
  assert.equal(env.list('inspectorLeaves').length, 0);

  const add = await run(ops, 'booking.calendar_note', [{ action: '新增', dates: ['2027-03-01', '2027-03-02'], note: '公休' }]);
  ok(add.result);
  assert.equal(env.list('notes').length, 2);
  const groupId = env.list('notes')[0].groupId;
  const del = await run(ops, 'booking.calendar_note', [{ action: '刪除', groupId }]);
  ok(del.result);
  assert.equal(env.list('notes').length, 0);
  assert.deepEqual(await del.undo(), { ok: true });
  assert.equal(env.list('notes').length, 2);

  const staff = await run(ops, 'booking.update_staff', [{ action: '新增', name: '阿華' }]);
  ok(staff.result);
  assert.deepEqual(env.doc('projects/p1').inspectionStaff, ['阿明', '阿華']);
  assert.deepEqual(await staff.undo(), { ok: true });
  assert.deepEqual(env.doc('projects/p1').inspectionStaff, ['阿明']);
});

test('總開關、客戶可見、批次開放', async () => {
  const env = setup(); const ops = await load(env);
  const sw = await run(ops, 'booking.set_system_switch', [{ open: true }]);
  ok(sw.result);
  assert.equal(env.doc('projects/p1').isPublished, true);
  assert.deepEqual(await sw.undo(), { ok: true });
  assert.equal(env.doc('projects/p1').isPublished, false);

  const vis = await run(ops, 'booking.set_item_visibility', [{ bookingType: '初驗', visible: true }]);
  ok(vis.result);
  assert.equal(env.doc('projects/p1').pageSettingsByItem.初驗.visibleToCustomer, true);
  assert.deepEqual(await vis.undo(), { ok: true });

  const open = await run(ops, 'booking.set_batch_open', [{ batchId: 'b1', mode: '開放' }]);
  ok(open.result);
  assert.ok(open.card.warnings.some(w => w.includes('總開關')));
  assert.equal(env.doc('bookingBatches/b1').openOverride, 'open');
  assert.equal(env.doc('projects/p1').pageSettingsByItem.初驗.visibleToCustomer, true);
  assert.deepEqual(await open.undo(), { ok: true });
  assert.equal(env.doc('bookingBatches/b1').openOverride, null);
  assert.equal(env.doc('projects/p1').pageSettingsByItem.初驗.visibleToCustomer, false);
});

test('批次：修改、新增、刪除', async () => {
  const env = setup(); const ops = await load(env);
  const upd = await run(ops, 'booking.update_batch', [{ batchCode: '1', bookingEnd: '2027-04-15', totalLimits: [{ method: '代驗', subOption: 'A公司', limit: 3 }] }]);
  ok(upd.result);
  assert.equal(env.doc('bookingBatches/b1').bookingEnd, '2027-04-15');
  assert.deepEqual(env.doc('bookingBatches/b1').subOptionTotalLimits, [{ method: '代驗', subOption: 'A公司', limit: 3 }]);
  assert.deepEqual(await upd.undo(), { ok: true });
  assert.equal(env.doc('bookingBatches/b1').bookingEnd, '2027-03-31');
  assert.deepEqual(env.doc('bookingBatches/b1').subOptionTotalLimits, []);

  const create = await run(ops, 'booking.create_batch', [{ bookingType: '初驗', batchCode: '2', applicationStart: '2027-01-01T09:00', applicationEnd: '2027-02-01T18:00', bookingStart: '2027-04-01', bookingEnd: '2027-04-30' }]);
  ok(create.result);
  const created = env.list('bookingBatches').find(b => b.batchCode === '2');
  assert.equal(created.quotaMode, 'shared');
  assert.equal(created.isDeleted, false);
  assert.deepEqual(await create.undo(), { ok: true });
  assert.equal(env.doc(`bookingBatches/${created.id}`).isDeleted, true);

  const del = await run(ops, 'booking.delete_batch', [{ batchId: 'b1' }]);
  assert.equal(del.card.irreversible, true);
  ok(del.result);
  assert.equal(env.doc('bookingBatches/b1').isDeleted, true);
});

const slotsOf = (env, date) => {
  const link = env.list('batchRuleLinks').find(l => l.batchId === 'b1' && l.date === date && !l.isDeleted);
  return link ? env.doc(`dateRules/${link.ruleId}`).slots : {};
};

test('時段名額：改名額、加時段、復原、衝突', async () => {
  const env = setup(); const ops = await load(env);
  const r = await run(ops, 'booking.set_slot_quota', [{ batchId: 'b1', dates: ['2027-03-01', '2027-03-03'], slots: [{ time: '09:00', capacity: 3, methods: [{ method: '屋主自驗', mode: '不限' }] }] }]);
  ok(r.result, 2);
  assert.equal(slotsOf(env, '2027-03-01')['09:00'].capacity, 3);
  assert.equal(slotsOf(env, '2027-03-03')['09:00'].capacity, 3);
  assert.deepEqual(await r.undo(), { ok: true });
  assert.equal(slotsOf(env, '2027-03-01')['09:00'].capacity, 1);
  assert.deepEqual(slotsOf(env, '2027-03-03'), {});

  const card = await ops['booking.set_slot_quota'].prepare({ items: [{ batchId: 'b1', dates: ['2027-03-02'], clear: true }], projectId: 'p1', user });
  assert.ok(card.warnings.some(w => w.includes('超過新名額')));
  env.doc('dateRules/r2').slots = { '10:00': { capacity: 9, methods: [] } };
  const res = await ops['booking.set_slot_quota'].execute({ rows: card.rows, projectId: 'p1', user });
  assert.match(res.failed[0], /已被其他人修改/);
});

test('系統設定、預約頁內容、預約選單', async () => {
  const env = setup(); const ops = await load(env);
  const set = await run(ops, 'booking.update_settings', [{ validateId: 'ON', reminderEnabled: true, reminderDays: [3, 7], enableScheduledPublish: true, publishStartTime: '2027-01-01T09:00' }]);
  ok(set.result);
  assert.equal(env.doc('projects/p1').validateId, 'ON');
  assert.equal(env.doc('projects/p1').reportSettings.uploadReminderSchedule.enabled, true);
  assert.deepEqual(env.doc('projects/p1').reportSettings.uploadReminderDays, [3, 7]);
  assert.deepEqual(await set.undo(), { ok: true });
  assert.equal(env.doc('projects/p1').validateId, 'OFF');
  assert.deepEqual(env.doc('projects/p1').reportSettings, {});

  const page = await run(ops, 'booking.update_page_text', [{ bookingType: '初驗', pageTitle: '新標題', body: '內容', attachments: ['須知.pdf'] }]);
  ok(page.result);
  const saved = env.doc('projects/p1').pageSettingsByItem.初驗;
  assert.equal(saved.pageTitle, '新標題');
  assert.equal(saved.intro.body, '<p>內容</p>');
  assert.equal(saved.intro.greeting, '<p>您好</p>');
  assert.deepEqual(saved.intro.selectedAttachmentPaths, ['a/1.pdf']);
  assert.deepEqual(await page.undo(), { ok: true });
  assert.equal(env.doc('projects/p1').pageSettingsByItem.初驗.pageTitle, '舊標題');

  const menu = await run(ops, 'booking.update_menu', [
    { action: '新增項目', bookingType: '複驗' },
    { action: '新增方式', bookingType: '複驗', method: '代驗', subOptions: ['B公司'] },
  ]);
  ok(menu.result, 2);
  assert.equal(env.doc('projects/p1').bookingMenu.length, 2);
  assert.equal(env.doc('dateRules/r1').slots['09:00'].subOptionLimits['B公司'], 0);
  assert.deepEqual(await menu.undo(), { ok: true });
  assert.equal(env.doc('projects/p1').bookingMenu.length, 1);
});

test('額外欄位、客戶回傳、欄位標籤、選單改名與永久刪除', async () => {
  const env = setup(); const ops = await load(env);
  const cf = await run(ops, 'booking.set_custom_fields', [{ bookingType: '初驗', method: '代驗', fields: [{ type: 'radio', label: '是否停車', options: ['是', '否'] }] }]);
  ok(cf.result);
  assert.equal(env.doc('projects/p1').bookingMenu[0].methods[1].customFields[0].options.length, 2);
  assert.deepEqual(await cf.undo(), { ok: true });
  assert.equal(env.doc('projects/p1').bookingMenu[0].methods[1].customFields.length, 0);

  const msg = await run(ops, 'booking.customer_message', [{ action: '新增', functionName: '名片回傳', fields: [{ type: 'text', label: '公司' }] }]);
  ok(msg.result);
  assert.equal(env.doc('projects/p1').customerMessageConfigs[0].customFields[0].label, '公司');
  assert.deepEqual(await msg.undo(), { ok: true });
  assert.equal(env.doc('projects/p1').customerMessageConfigs.length, 0);

  const labels = await run(ops, 'booking.update_field_labels', [{ field: 'unit', label: '戶號' }]);
  ok(labels.result);
  assert.equal(env.doc('projects/p1').fieldLabels.unit.label, '戶號');
  assert.deepEqual(await labels.undo(), { ok: true });
  assert.equal(env.doc('projects/p1').fieldLabels.unit.label, '');

  const moved = [];
  env.client.callables.bookingLineNotifyApi = ({ action, projectId, from, to }) => { moved.push([action, projectId, from, to]); return { ok: true }; };
  const rename = await run(ops, 'booking.update_menu', [{ action: '改名項目', bookingType: '初驗', newName: '第一次驗屋' }]);
  ok(rename.result);
  assert.ok(env.doc('projects/p1').pageSettingsByItem['第一次驗屋']);
  assert.deepEqual(await rename.undo(), { ok: true });
  assert.ok(env.doc('projects/p1').pageSettingsByItem.初驗);
  assert.deepEqual(moved, [['rename', 'p1', '初驗', '第一次驗屋'], ['rename', 'p1', '第一次驗屋', '初驗']]); // LINE 通知設定跟著改名、復原

  const gone = await run(ops, 'booking.update_menu', [
    { action: '刪除方式', bookingType: '初驗', method: '代驗' }, { action: '永久刪除方式', bookingType: '初驗', method: '代驗' },
  ]);
  assert.equal(gone.card.irreversible, true);
  assert.equal(gone.result.undo, undefined);
  assert.equal(env.doc('projects/p1').bookingMenu[0].methods.length, 1);
});

test('附件與 LOGO', async () => {
  const env = setup(); const ops = await load(env);
  env.client.callables.handleAttachmentUpload = d => ({ status: 'success', name: d.fileName, url: 'u', path: `p/${d.fileName}` });
  env.client.callables.handleAttachmentDelete = () => ({ status: 'success' });
  globalThis.FileReader = class {
    readAsDataURL(blob) { blob.arrayBuffer().then(b => { this.result = `data:x;base64,${Buffer.from(b).toString('base64')}`; this.onload(); }); }
  };
  const loadFile = async id => new File(['abc'], id === 'img' ? 'logo.png' : '圖.pdf', { type: id === 'img' ? 'image/png' : 'application/pdf' });
  const go = async (id, items) => {
    const args = { items, projectId: 'p1', user, loadFile };
    const card = await ops[id].prepare(args);
    const result = await ops[id].execute({ ...args, rows: card.rows });
    return { card, result, undo: () => ops[id].undo({ undo: result.undo, projectId: 'p1', user }) };
  };
  const up = await go('booking.upload_attachment', [{ file: 'pdf' }]);
  ok(up.result);
  assert.equal(env.doc('projects/p1').attachmentLibrary.length, 2);
  assert.deepEqual(await up.undo(), { ok: true });
  assert.equal(env.doc('projects/p1').attachmentLibrary.length, 1);
  globalThis.fetch = async () => new Response(new Blob(['x'], { type: 'application/pdf' }));
  const rename = await go('booking.edit_attachment', [{ name: '須知.pdf', newName: '須知 v1.2' }]);
  ok(rename.result);
  assert.equal(rename.card.irreversible, false);
  assert.equal(env.doc('projects/p1').attachmentLibrary[0].name, '須知 v1.2.pdf');
  assert.deepEqual(await rename.undo(), { ok: true });
  assert.equal(env.doc('projects/p1').attachmentLibrary[0].name, '須知.pdf');
  const cover = await go('booking.edit_attachment', [{ name: '須知.pdf', file: 'img' }]);
  ok(cover.result);
  assert.equal(cover.card.irreversible, true);
  assert.equal(env.doc('projects/p1').attachmentLibrary[0].name, '須知.png');
  const blocked = await ops['booking.edit_attachment'].prepare({ items: [{ name: '沒有.pdf', newName: 'x' }, { name: '須知.png' }], projectId: 'p1', loadFile });
  assert.deepEqual(blocked.rows.map(r => r.blocked), ['附件庫沒有這個檔案', '沒有要修改的內容']);
  const del = await go('booking.delete_attachment', [{ name: '須知.png' }]);
  ok(del.result);
  assert.equal(env.doc('projects/p1').attachmentLibrary.length, 0);
  const logo = await go('booking.set_logo', [{ file: 'img' }]);
  ok(logo.result);
  assert.match(env.doc('projects/p1').logoUrl, /^data:image\/png;base64,/);
  assert.deepEqual(await logo.undo(), { ok: true });
  assert.equal(env.doc('projects/p1').logoUrl, '');
});

test('上傳頁設定、LINE 通知、事件顏色、透視方案、試算表同步', async () => {
  const env = setup(); const ops = await load(env);
  const page = await run(ops, 'booking.update_report_page', [{ body: '說明', schedule: [{ day: 'monday', enabled: true, time: '09:00' }] }]);
  ok(page.result);
  assert.equal(env.doc('projects/p1').reportUploadIntro.body, '<p>說明</p>');
  assert.equal(env.doc('projects/p1').reportSettings.notDownloadedReminderSchedule.monday.enabled, true);
  assert.deepEqual(await page.undo(), { ok: true });

  const sent = [];
  env.client.callables.getNotificationRecipients = () => ({ recipients: [{ name: '阿明', lineId: 'U1', hasLineBinding: true }, { name: '無綁定', hasLineBinding: false }] });
  env.client.callables.sendNotDownloadedReportReminder = d => { sent.push(d); return { message: 'ok' }; };
  const line = await run(ops, 'booking.notify_report_line', [{}]);
  assert.doesNotMatch(JSON.stringify(line.card), /U1/);
  ok(line.result);
  assert.deepEqual(sent[0].selectedLineIds, ['U1']);

  const base = env.client.callables.inspectionCalendarApi;
  env.client.callables.inspectionCalendarApi = input => {
    if (input.action !== 'saveEventColorSettings') return base(input);
    env.doc('projects/p1').eventColorSettings = input.data.eventColorSettings;
    return { status: 'success' };
  };
  const colors = await run(ops, 'booking.update_event_colors', [{ typeColors: [{ source: '後台', bookingType: '初驗', color: '#ff0000' }] }]);
  ok(colors.result);
  assert.equal(env.doc('projects/p1').eventColorSettings.admin.初驗, '#FF0000');
  assert.deepEqual(await colors.undo(), { ok: true });

  env.client.store.set('inspectionPivotPresets/a', { projectId: 'p1', name: '人員件數' });
  const preset = await run(ops, 'booking.pivot_preset', [{ action: '改名', name: '人員件數', newName: '工作量' }]);
  ok(preset.result);
  assert.equal(env.doc('inspectionPivotPresets/a').name, '工作量');
  assert.deepEqual(await preset.undo(), { ok: true });

  Object.assign(env.doc('projects/p1'), { appointmentsSheetId: 's', appointmentsSheetTabName: 't' });
  env.client.callables.syncAppointmentsToSheet = () => ({ message: '完成', count: 1 });
  const sync = await run(ops, 'booking.sync_sheet', [{ target: '預約資料' }]);
  assert.equal(sync.card.irreversible, true);
  ok(sync.result);
});
