// AI 分身：建案文件搜尋與讀取（假 Storage／Drive，不連線）
const test = require('node:test');
const assert = require('node:assert/strict');
const PDFKit = require('pdfkit');
const { PDFDocument } = require('pdf-lib');
const JSZip = require('jszip');
const XLSX = require('xlsx');
const { createHarness } = require('./helpers/avatarHarness.cjs');
const documents = require('../aiAvatar/core/documents');

const quiet = { error: console.error, warn: console.warn };
console.error = () => {}; console.warn = () => {};
test.after(() => { Object.assign(console, quiet); documents.setDeps({}); });

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const FOLDER = 'application/vnd.google-apps.folder';
const ID = c => c.repeat(28);

const textPdf = () => new Promise(resolve => {
  const doc = new PDFKit(); const out = [];
  doc.on('data', d => out.push(d)); doc.on('end', () => resolve(Buffer.concat(out)));
  doc.text('Handover notice for unit A1. Please bring identification and the signed contract to the site office.');
  doc.end();
});
const scanPdf = async pages => { const d = await PDFDocument.create(); for (let i = 0; i < pages; i++) d.addPage(); return Buffer.from(await d.save()); };
const docx = async text => { const z = new JSZip(); z.file('word/document.xml', `<w:document><w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:body></w:document>`); return z.generateAsync({ type: 'nodebuffer' }); };

async function setup() {
  const files = {
    'projects/p1/salesImages/plan.png': PNG,
    'projects/p1/salesImages/hidden.png': PNG,
    'projects/p1/activityMessages/flyer.pdf': await textPdf(),
    'contractPrint/p1/t1.pdf': await scanPdf(12),
    'contractDocs/p1/A1/out.docx': await docx('合約製作輸出'),
    'projects/p2/salesImages/other.png': PNG,
    'secret/passwords.txt': Buffer.from('x'),
  };
  const bucket = {
    file: path => ({
      getMetadata: async () => { if (!files[path]) throw new Error('404'); return [{ size: files[path].length, contentType: path.endsWith('.pdf') ? 'application/pdf' : undefined }]; },
      download: async () => [files[path]],
    }),
    getFiles: async ({ prefix }) => [Object.keys(files).filter(n => n.startsWith(prefix)).map(name => ({ name, metadata: {} }))],
  };
  const book = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet([{ 戶別: 'A1', 金額: 100 }]), '表');
  const driveFiles = {
    [ID('d')]: { own: 'p1', name: 'A1 合約.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', body: XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) },
    [ID('f')]: { open: true, name: '驗屋報告', mimeType: FOLDER, children: [ID('s'), ID('r')] },
    [ID('s')]: { open: true, name: '舊版', mimeType: FOLDER, children: [ID('o')] },
    [ID('r')]: { open: true, name: 'report.pdf', mimeType: 'application/pdf', body: await textPdf() },
    [ID('o')]: { open: true, name: 'old.txt', mimeType: 'text/plain', body: Buffer.from('舊報告') },
    [ID('x')]: { name: '別人的.txt', mimeType: 'text/plain', body: Buffer.from('no') },
    [ID('q')]: { own: 'p2', name: '別案合約.txt', mimeType: 'text/plain', body: Buffer.from('no') },
    [ID('p')]: { name: '公司內部', mimeType: FOLDER, children: [ID('x')] },
  };
  const drive = {
    files: {
      list: async ({ q }) => { const id = q.split("'")[1]; return { data: { files: (driveFiles[id]?.children || []).map(c => ({ id: c, name: driveFiles[c].name, mimeType: driveFiles[c].mimeType })) } }; },
      get: async ({ fileId, alt }) => {
        const f = driveFiles[fileId]; if (!f) throw new Error('404');
        return alt ? { data: f.body } : { data: { name: f.name, mimeType: f.mimeType, size: f.body?.length, ownedByMe: true, appProperties: f.own ? { anxiProject: f.own } : undefined, permissionIds: f.open ? ['anyoneWithLink'] : ['123'] } };
      },
      export: async () => ({ data: Buffer.from('') }),
    },
  };
  documents.setDeps({ bucket: () => bucket, drive: () => drive, openSealed: async v => v });

  const h = createHarness({
    domains: [],
    seed: {
      'salesImages/p1_平面': { projectId: 'p1', imageName: 'A 棟平面圖', storagePath: 'projects/p1/salesImages/plan.png' },
      'salesImages/p1_底價': { projectId: 'p1', imageName: '內部底價表', storagePath: 'projects/p1/salesImages/hidden.png' },
      'salesImages/p1_bad': { projectId: 'p1', imageName: '壞路徑', storagePath: 'secret/passwords.txt' },
      'salesImages/p1_trav': { projectId: 'p1', imageName: '穿越', storagePath: 'projects/p1/salesImages/../../../secret/passwords.txt' },
      'salesImages/p2_x': { projectId: 'p2', imageName: '二案圖', storagePath: 'projects/p2/salesImages/other.png' },
      'activityMessages/m1': { projectId: 'p1', title: '交屋通知', storagePath: 'projects/p1/activityMessages/flyer.pdf' },
      'activityMessages/m2': { projectId: 'p1', title: '隱藏活動', hidden: true, storagePath: 'projects/p1/activityMessages/flyer.pdf' },
      'announcements/a1': { projectId: 'p1', title: '停水公告', contentText: '週五停水', targets: ['sales'] },
      'contractPrintTemplates/t1': { projectId: 'p1', name: '預售合約', pdfPath: 'contractPrint/p1/t1.pdf' },
      'salesHouseholds/p1_A1': { projectId: 'p1', unitId: 'A1', salesImages: ['A 棟平面圖'], contractDrawingFolderUrl: `https://drive.google.com/drive/folders/${ID('p')}`,
        unitDocuments: [{ id: 'u1', fileId: ID('d'), fileName: 'A1 合約.xlsx', docTypeLabel: '合約書' }, { id: 'u2', fileId: ID('x'), fileName: '偽造.txt' }, { id: 'u3', fileId: ID('q'), fileName: '別案.txt' }] },
      'households/p1_A1': { projectId: 'p1', unitId: 'A1', inspectionReportFolderUrl: `https://drive.google.com/drive/folders/${ID('f')}` },
      'careProjects/p1/assets/c1': { nameEnc: '匯款單.png', mime: 'image/png', source: 'customer', createdAt: new Date() },
    },
  })
    .user('sales', { permissions: { p1: ['AI 分身', '銷控系統'] } })
    .user('quote', { permissions: { p1: ['AI 分身', '報價系統'] } })
    .user('report', { permissions: { p1: ['AI 分身', '驗屋報告管理'] } })
    .user('both', { permissions: { p1: ['AI 分身', '銷控系統'], p2: ['AI 分身'] } });
  return h;
}

async function open(h, key, id, options) {
  const ctx = await h.turn(key, { projectId: 'p1' });
  const result = await documents.read(ctx, id, options);
  return { ...result, media: ctx.out.filter(m => m.type === 'media').flatMap(m => m.list) };
}
const find = async (h, key, query, project) => documents.search(await h.turn(key, { projectId: 'p1' }), query, project);
const names = r => (r.documents || []).map(d => d.名稱);

test('搜尋只列出有權限的來源', async () => {
  const h = await setup();
  const all = names(await find(h, 'sales', ''));
  assert.ok(all.includes('A 棟平面圖') && all.includes('A1 A1 合約.xlsx') && all.includes('隱藏活動'));
  assert.ok(!all.some(n => /驗屋報告|匯款單|二案圖/.test(n)));
  const quote = names(await find(h, 'quote', ''));
  assert.deepEqual(quote.sort(), ['A 棟平面圖', '交屋通知'].sort(), '報價只看到戶別引用的圖、未隱藏的活動、給報價的公告');
  assert.deepEqual(names(await find(h, 'report', '')), ['A1 驗屋報告']);
  assert.equal(names(await find(h, 'sales', '平面圖'))[0], 'A 棟平面圖');
  assert.deepEqual(names(await find(h, 'sales', 'A1 合約')).filter(n => n.startsWith('B')), []);
  assert.match((await find(h, 'sales', '', 'p2')).error, /沒有這個建案/);
});

test('讀取：圖片附畫面、PDF 取文字、掃描檔分頁、Drive 試算表、docx、公告', async () => {
  const h = await setup();
  const img = await open(h, 'sales', 'p1~salesImage~p1_平面');
  assert.equal(img.media[0].mimeType, 'image/png');
  const pdf = await open(h, 'sales', 'p1~activity~m1');
  assert.match(pdf.內容, /Handover notice/);
  assert.equal(pdf.media.length, 0);
  const scan = await open(h, 'sales', 'p1~contractPrint~t1', { page: 6 });
  assert.match(scan.畫面, /第 6～10 頁（共 12 頁）/);
  assert.equal((await PDFDocument.load(Buffer.from(scan.media[0].data, 'base64'))).getPageCount(), 5);
  assert.match((await open(h, 'sales', 'p1~unitDoc~A1/u1')).內容, /A1,100/);
  assert.match((await open(h, 'sales', 'p1~contractDoc~A1/out.docx')).內容, /合約製作輸出/);
  assert.match((await open(h, 'sales', 'p1~announcement~a1')).內容, /週五停水/);
});

test('資料夾逐層開啟；不在資料夾裡的檔案 ID 讀不到', async () => {
  const h = await setup();
  const folder = await open(h, 'report', 'p1~inspectionReport~A1');
  assert.equal(folder.documents.length, 2);
  assert.match((await open(h, 'report', folder.documents[1].documentId)).內容, /Handover/);
  const sub = await open(h, 'report', folder.documents[0].documentId);
  assert.match((await open(h, 'report', sub.documents[0].documentId)).內容, /舊報告/);
  assert.match((await open(h, 'report', `p1~inspectionReport~A1/${ID('x')}`)).error, /找不到/);
  assert.match((await open(h, 'report', `p1~inspectionReport~A1/${ID('o')}`)).error, /找不到/);
});

test('沒權限、跨建案、偽造編號、路徑穿越都拒絕', async () => {
  const h = await setup();
  for (const [key, id] of [
    ['quote', 'p1~unitDoc~A1/u1'], ['quote', 'p1~contractPrint~t1'], ['sales', 'p1~inspectionReport~A1'], ['sales', 'p1~careFile~c1'],
    ['quote', 'p1~salesImage~p1_底價'], ['quote', 'p1~activity~m2'], ['quote', 'p1~announcement~a1'], ['sales', '_~quoteImage~x'],
    ['sales', 'p2~salesImage~p2_x'], ['both', 'p2~salesImage~p2_x'], ['sales', 'p1~salesImage~p2_x'],
    ['sales', 'p1~salesImage~projects/p1/salesImages/plan.png'], ['sales', 'p1~nope~1'], ['sales', 'secret/passwords.txt'],
    ['sales', 'p1~salesImage~p1_bad'], ['sales', 'p1~salesImage~p1_trav'], ['sales', `p1~unitDoc~A1/${ID('x')}`],
  ]) {
    const r = await open(h, key, id);
    assert.ok(r.error, `${key} ${id}`);
    assert.equal(r.media.length, 0);
  }
});

test('雲端硬碟：公司帳號看得到但使用者沒有連結權限的檔案不讀', async () => {
  const h = await setup();
  assert.match((await open(h, 'sales', 'p1~planFolder~A1')).error, /沒有開放連結/); // 位置欄位被改成公司內部資料夾
  assert.match((await open(h, 'sales', 'p1~unitDoc~A1/u2')).error, /沒有開放連結/); // 紀錄被填入別人的檔案
  assert.match((await open(h, 'sales', 'p1~unitDoc~A1/u3')).error, /沒有開放連結/); // 別案上傳的檔案
  assert.ok(!(await open(h, 'sales', 'p1~unitDoc~A1/u1')).error); // 系統上傳的戶別文件
});
