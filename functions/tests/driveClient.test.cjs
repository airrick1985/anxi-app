// 公司帳號的 Drive 連線：真正的 googleapis，只換掉對外連線；確認請求有帶登入憑證
const test = require('node:test');
const assert = require('node:assert/strict');
const { Readable } = require('node:stream');
const { createDriveClient } = require('../utils/driveClient');

test('上傳、改名、查詢都帶公司帳號的登入憑證', async () => {
  Object.assign(process.env, { DRIVE_CLIENT_ID: 'id', DRIVE_CLIENT_SECRET: 'secret', DRIVE_REFRESH_TOKEN: 'refresh' });
  const drive = createDriveClient();
  const auth = drive.context._options.auth;
  assert.equal(auth.credentials.refresh_token, 'refresh');
  auth.setCredentials({ access_token: 'token', expiry_date: Date.now() + 3600000 });

  const seen = [];
  const options = { fetchImplementation: async (url, init) => {
    seen.push(new Headers(init.headers).get('authorization'));
    init.body?.resume?.();
    return new Response('{"id":"f1"}', { status: 200, headers: { 'content-type': 'application/json' } });
  } };
  await drive.files.create({ requestBody: { name: 'a.png' }, media: { mimeType: 'image/png', body: Readable.from(Buffer.from('x')) }, fields: 'id' }, options);
  await drive.files.update({ fileId: 'f1', requestBody: { name: 'b.png' } }, options);
  await drive.files.get({ fileId: 'f1' }, options);
  assert.deepEqual(seen, ['Bearer token', 'Bearer token', 'Bearer token']);
});
