// AI 分身：驗屋與交屋（格式見 ../../registry.js）
const tools = require('./tools');
const operations = require('./operations');
const { REQUIRES } = require('./shared');

const page = (id, label, requires, params) => ({ id: `inspection_${id}`, label, requires, ...(params ? { params } : {}) });

module.exports = {
  id: 'inspection',
  label: '驗屋與交屋',
  tools,
  operations,
  pages: [
    page('households', '戶別資料總表', REQUIRES.grid),
    page('handover', '交屋控管表', REQUIRES.grid),
    page('settlement', '交屋結算', REQUIRES.settle, { sheet: 'area 面積找補／loan 利息補貼／tax 稅金補貼／statement 結算單' }),
    page('console', '驗屋紀錄', REQUIRES.console),
    page('reports', '驗屋報告管理', { systems: ['驗屋報告管理'] }),
    page('settings', '驗屋系統設定（棟戶別、分類、報告模板）', REQUIRES.config),
    page('report_upload', '驗屋報告上傳', { systems: ['驗屋報告管理'] }),
  ],
};
