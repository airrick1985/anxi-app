// 系統上傳到 Google Drive 的檔案標記所屬建案。標記只有系統帳號能寫，資料庫裡的檔案編號則是使用者改得到的，
// 用公司帳號代讀檔案前以標記為準。
const KEY = 'anxiProject';

const ownerProps = projectId => ({ [KEY]: String(projectId) });
const ownerOf = meta => meta?.appProperties?.[KEY] || null;

module.exports = { ownerProps, ownerOf };
