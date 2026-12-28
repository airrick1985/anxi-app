// 建案文件搜尋與讀取
// 每個來源：{ id, label, requires, list(ctx) → [{ key, name, type, note, url|storagePath, mimeType }] }
// documentId = <建案>~<來源>~<key>；讀取時重新檢查權限並由來源重新取得位置，不接受外部網址。

const SOURCES = [];

function search() { return { documents: [], note: '目前沒有可搜尋的文件來源' }; }
async function read() { return { error: '找不到這份文件' }; }

module.exports = { SOURCES, search, read };
