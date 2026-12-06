// 同客戶名單（同電話、同負責銷售）的 LINE 分配卡：卡上多一行列出同客戶名單；
// 同一次匯入裡同電話、同銷售只發一張卡。載入真正的 functions/index.js（假 Firestore、封鎖對外連線）。
const test = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');
const { db, loadIndex } = require('./helpers/loadIndexOffline.cjs');

const quiet = { log: console.log, warn: console.warn, error: console.error };
console.log = () => {}; console.warn = () => {}; console.error = () => {};
const index = loadIndex();
test.after(() => Object.assign(console, quiet));

const { store } = db;
const lineCalls = [];
axios.post = async (url, body) => { lineCalls.push({ url, body }); return { data: {} }; };

const PHONE = '0911000001';
const seed = (extra = {}) => {
  store.clear();
  lineCalls.length = 0;
  Object.entries({
    'users/s1': { name: '小明', roles: [], lineId: 'Us1' },
    'users/s2': { name: '小華', roles: [], lineId: 'Us2' },
    'projects/p1': { name: 'A建案' },
    'projects/p2': { name: 'B建案' },
    'projectSettings/p1': {},
    'leads/b1': {
      projectId: 'p2', projectName: 'B建案', phone: PHONE, assignedTo: 's1', assignedName: '小明', isDeleted: false,
      status: '未接', lastReportedAt: { toDate: () => new Date('2026-12-01T04:00:00Z') },
    },
    'leads/b-other-sales': { projectId: 'p2', projectName: 'B建案', phone: PHONE, assignedTo: 's2', isDeleted: false, status: '' },
    'leads/b-trash': { projectId: 'p2', projectName: 'B建案', phone: PHONE, assignedTo: 's1', isDeleted: true, status: '' },
    ...extra,
  }).forEach(([key, value]) => store.set(key, value));
};
const cardTexts = call => call.body.messages[0].contents.body.contents.map(item => item.text || '');
const linkedLine = call => cardTexts(call).find(text => text.startsWith('同客戶：'));

test('匯入：同電話同銷售只發一張卡，卡上列出本案另一筆與他案名單；不同銷售、垃圾桶不列', async () => {
  seed();
  const sales = { assignedTo: 's1', assignedName: '小明' };
  await index.batchImportAndAssignLeads.run({ data: {
    projectId: 'p1', operator: '櫃台', sendLineNotify: true,
    leads: [{ name: '王', phone: PHONE, ...sales }, { name: '王', phone: PHONE, ...sales }, { name: '李', phone: '0922000002', ...sales }],
  } });
  const leads = [...store.keys()].filter(key => /^leads\/auto/.test(key));
  assert.equal(leads.length, 3);
  assert.equal(lineCalls.length, 2);
  const line = linkedLine(lineCalls[0]);
  assert.match(line, /本案另一筆（未回報）/);
  assert.match(line, /B建案（未接 12\/1）/);
  assert.equal(line.match(/B建案/g).length, 1);
  assert.equal(linkedLine(lineCalls[1]), undefined);
});

test('單筆分配：卡上列出他案同客戶名單', async () => {
  seed({ 'leads/a1': { projectId: 'p1', projectName: 'A建案', name: '王', phone: PHONE, isDeleted: false, status: '' } });
  await index.processAndAssignLead.run({ data: { leadId: 'a1', projectId: 'p1', salesId: 's1', salesName: '小明' } });
  assert.equal(lineCalls.length, 1);
  assert.equal(linkedLine(lineCalls[0]), '同客戶：B建案（未接 12/1）');
});

test('只列同一位銷售負責的同客戶名單，沒有就不顯示', async () => {
  seed({ 'leads/a1': { projectId: 'p1', projectName: 'A建案', name: '王', phone: PHONE, isDeleted: false, status: '' } });
  await index.processAndAssignLead.run({ data: { leadId: 'a1', projectId: 'p1', salesId: 's2', salesName: '小華' } });
  assert.equal(linkedLine(lineCalls[0]), '同客戶：B建案（未回報）');
  seed({
    'leads/a1': { projectId: 'p1', projectName: 'A建案', name: '王', phone: PHONE, isDeleted: false, status: '' },
    'users/s3': { name: '小李', roles: [], lineId: 'Us3' },
  });
  await index.processAndAssignLead.run({ data: { leadId: 'a1', projectId: 'p1', salesId: 's3', salesName: '小李' } });
  assert.equal(linkedLine(lineCalls[0]), undefined);
});
