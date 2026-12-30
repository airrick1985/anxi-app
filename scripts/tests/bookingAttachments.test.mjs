// 預約頁附件：狀態判讀（含舊資料）、勾選、改名、覆蓋、刪除與寫入範圍
import test from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from './helpers/loadClientModule.mjs';
import { applyAttachmentState, attachmentState, nameError, removeFile, replaceFile, setShown, splitName, uniqueName } from '../../src/utils/bookingAttachments.js';

const f = n => ({ name: `${n}.pdf`, url: `u/${n}`, path: `p/${n}` });
const intro = (paths, showAttachments = true, extra = {}) => ({ selectedAttachmentPaths: paths, showAttachments, ...extra });

test('判讀：與客戶頁相同，開關關閉視為沒有顯示，順序依附件庫', () => {
  const state = attachmentState({ attachmentLibrary: [f('a'), f('b')], pageSettingsByItem: { 對保: { intro: intro(['p/b', 'p/a', 'p/gone']) }, 初驗: { intro: intro(['p/a'], false) }, 複驗: {} } });
  assert.deepEqual(state.shown, { 對保: ['p/a', 'p/b'], 初驗: [], 複驗: [] });
});

test('判讀舊資料：附件存在各項目裡', () => {
  // 沒有附件庫時客戶頁看的是舊清單，即使勾選清單是空的
  const legacy = attachmentState({ pageSettingsByItem: { 對保: { intro: intro([], true, { attachments: [f('a'), f('b')] }) }, 初驗: { intro: { showAttachments: false, attachments: [f('a')] } } } });
  assert.deepEqual(legacy.library.map(x => x.path), ['p/a', 'p/b']);
  assert.deepEqual(legacy.shown, { 對保: ['p/a', 'p/b'], 初驗: [] });
  // 已改用附件庫的，舊清單不再算數（刪掉的檔案不會跑回來）
  const migrated = attachmentState({ attachmentLibrary: [f('a')], pageSettingsByItem: { 對保: { intro: intro(['p/a'], true, { attachments: [f('a'), f('b')] }) } } });
  assert.deepEqual(migrated.library.map(x => x.path), ['p/a']);
  assert.deepEqual(attachmentState(null), { library: [], shown: {} });
});

test('勾選、覆蓋、刪除', () => {
  const state = { library: [f('a'), f('b')], shown: { 對保: ['p/b'], 初驗: [] } };
  assert.deepEqual(setShown(state, '對保', 'p/a', true).shown.對保, ['p/a', 'p/b']);
  assert.deepEqual(setShown(state, '對保', 'p/b', false).shown.對保, []);
  assert.throws(() => setShown(state, '對保', 'p/x', true), /已被刪除/);
  const next = replaceFile(state, 'p/b', f('c'));
  assert.deepEqual([next.library.map(x => x.name), next.shown.對保], [['a.pdf', 'c.pdf'], ['p/c']]);
  assert.deepEqual(replaceFile(state, 'p/b', { name: 'z.pdf' }).library[1], { name: 'z.pdf', url: 'u/b', path: 'p/b' });
  assert.throws(() => replaceFile(state, 'p/x', f('c')), /已被刪除/);
  assert.deepEqual(removeFile(state, 'p/b'), { library: [f('a')], shown: { 對保: [], 初驗: [] } });
});

test('套回畫面只動附件欄位', () => {
  const settings = { pageSettingsByItem: { 對保: { pageTitle: '未儲存', intro: { greeting: '改到一半', attachments: [f('a')] } }, 初驗: {} } };
  applyAttachmentState(settings, { library: [f('a')], shown: { 對保: ['p/a'] } });
  assert.deepEqual(settings.pageSettingsByItem.對保, { pageTitle: '未儲存', intro: { greeting: '改到一半', attachments: [], selectedAttachmentPaths: ['p/a'], showAttachments: true } });
  assert.deepEqual(settings.pageSettingsByItem.初驗, {});
});

test('檔名', () => {
  assert.deepEqual(splitName('利率表 v1.2.pdf'), { base: '利率表 v1.2', ext: '.pdf' });
  assert.deepEqual(splitName('沒有副檔名'), { base: '沒有副檔名', ext: '' });
  assert.equal(nameError([f('a')], 'a.pdf', 'p/a'), '');
  assert.match(nameError([f('a')], 'a.pdf'), /同名/);
  assert.match(nameError([], 'x/y.pdf'), /不可有/);
  assert.equal(uniqueName(['a.pdf', 'a (2).pdf'], 'a.pdf'), 'a (3).pdf');
});

function setup(project) {
  const files = [];
  let n = 0;
  const client = createClient({ 'projects/p1': project }, {
    handleAttachmentUpload: d => { if (d.fileName === '壞檔.pdf') throw new Error('不是有效的 PDF'); const path = `p/n${++n}`; files.push(`+${d.fileName}`); return { status: 'success', name: d.fileName, url: `u/n${n}`, path }; },
    handleAttachmentDelete: d => { files.push(`-${d.storagePath}`); return { status: 'success' }; },
  });
  globalThis.FileReader = class { readAsDataURL(blob) { blob.arrayBuffer().then(b => { this.result = `data:x;base64,${Buffer.from(b).toString('base64')}`; this.onload(); }); } };
  return { client, files, project: () => client.store.get('projects/p1'), load: () => client.load('src/services/bookingAttachmentService.js') };
}
const pdf = name => new File(['%PDF'], name, { type: 'application/pdf' });

test('寫入只動附件，其他頁面設定保留；沒有設定的項目寫入完整內容', async () => {
  const env = setup({ name: '一', attachmentLibrary: [f('a')], pageSettingsByItem: { '對保(填寫.資料)': { pageTitle: 'T', visibleToCustomer: false, intro: { greeting: 'hi', attachments: [f('a')] } }, 初驗: { visibleToCustomer: false } } });
  const api = await env.load();
  await api.showBookingAttachment('p1', { title: '初驗', path: 'p/a', on: true, page: { pageTitle: '初', visibleToCustomer: true, intro: { alert: { show: true } } } });
  const { pageSettingsByItem: pages } = env.project();
  assert.deepEqual(pages.初驗, { pageTitle: '初', visibleToCustomer: false, intro: { alert: { show: true }, selectedAttachmentPaths: ['p/a'], showAttachments: true, attachments: [] } });
  await assert.rejects(api.showBookingAttachment('p2', { title: '初驗', path: 'p/a', on: true }), /找不到建案/);
});

test('改名：以新檔名重新存檔並刪舊檔；取不到原檔時只改名稱', async (t) => {
  const env = setup({ attachmentLibrary: [f('a'), f('b')], pageSettingsByItem: { 對保: { intro: { greeting: 'hi', ...intro(['p/a']) } } } });
  const api = await env.load();
  t.mock.method(globalThis, 'fetch', async () => new Response(new Blob(['%PDF'], { type: 'application/pdf' })));
  await api.editBookingAttachment('p1', f('a'), { name: '新名.pdf' });
  assert.deepEqual(env.project().attachmentLibrary, [{ name: '新名.pdf', url: 'u/n1', path: 'p/n1' }, f('b')]);
  assert.deepEqual(env.project().pageSettingsByItem.對保.intro.selectedAttachmentPaths, ['p/n1']);
  assert.equal(env.project().pageSettingsByItem.對保.intro.greeting, 'hi');
  assert.deepEqual(env.files, ['+新名.pdf', '-p/a']);
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('offline'); });
  t.mock.method(console, 'warn', () => {});
  await api.editBookingAttachment('p1', f('b'), { name: '乙.pdf' });
  assert.deepEqual(env.project().attachmentLibrary[1], { ...f('b'), name: '乙.pdf' });
  assert.equal(env.files.length, 2);
});

test('覆蓋：勾選保留；附件已被別人刪除時清掉剛上傳的檔案；上傳失敗不影響舊檔', async (t) => {
  t.mock.method(console, 'error', () => {});
  const env = setup({ attachmentLibrary: [f('a')], pageSettingsByItem: { 對保: { intro: intro(['p/a']) } } });
  const api = await env.load();
  await assert.rejects(api.editBookingAttachment('p1', f('a'), { file: pdf('壞檔.pdf'), name: '壞檔.pdf' }), /不是有效/);
  assert.deepEqual(env.project().attachmentLibrary, [f('a')]);
  await api.editBookingAttachment('p1', f('a'), { file: pdf('v2.pdf') });
  assert.equal(env.project().attachmentLibrary[0].name, 'a.pdf');
  assert.deepEqual(env.project().pageSettingsByItem.對保.intro.selectedAttachmentPaths, ['p/n1']);
  await assert.rejects(api.editBookingAttachment('p1', f('a'), { file: pdf('v3.pdf') }), /已被刪除/);
  assert.deepEqual(env.files, ['+a.pdf', '-p/a', '+a.pdf', '-p/n2']);
});

test('上傳與刪除', async (t) => {
  t.mock.method(console, 'error', () => {});
  const env = setup({ pageSettingsByItem: { 對保: { intro: { showAttachments: true, attachments: [f('a')] } } } });
  const api = await env.load();
  const result = await api.uploadBookingAttachments('p1', [{ file: pdf('x.pdf'), name: 'y.pdf' }, { file: pdf('壞檔.pdf') }]);
  assert.deepEqual([result.added.map(x => x.name), result.failed.map(x => x.name)], [['y.pdf'], ['壞檔.pdf']]);
  assert.deepEqual(env.project().attachmentLibrary.map(x => x.name), ['a.pdf', 'y.pdf']); // 舊附件一起併入附件庫
  assert.deepEqual(env.project().pageSettingsByItem.對保.intro.selectedAttachmentPaths, ['p/a']);
  await api.deleteBookingAttachment('p1', 'p/a');
  assert.deepEqual(attachmentState(env.project()), { library: [{ name: 'y.pdf', url: 'u/n1', path: 'p/n1' }], shown: { 對保: [] } });
});
