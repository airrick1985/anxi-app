// 公司帳號的 Google Drive 連線。只載入 Drive，不載入整套 googleapis（縮短冷啟動）。
// 登入物件一定要用這個模組自帶的 auth.OAuth2：另外 require('google-auth-library') 會拿到較舊的版本，
// 請求不會帶登入憑證，Drive 一律回「Login Required」。
function createDriveClient() {
  const { drive, auth } = require('googleapis/build/src/apis/drive');
  const client = new auth.OAuth2(process.env.DRIVE_CLIENT_ID, process.env.DRIVE_CLIENT_SECRET, 'https://developers.google.com/oauthplayground');
  client.setCredentials({ refresh_token: process.env.DRIVE_REFRESH_TOKEN });
  return drive({ version: 'v3', auth: client });
}

module.exports = { createDriveClient };
