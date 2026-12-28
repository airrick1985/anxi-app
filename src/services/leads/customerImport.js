// 客戶資料 Excel 匯入的欄位解析（CustomerManagement 批次匯入與 AI 分身共用）

// ✅ [打勾] 欄位與匯出報表完全一致
export const EXCEL_COLUMN_MAP = [
  { header: '電話(主鍵)', key: 'phone', target: 'root' },
  { header: '姓名', key: 'latestName', target: 'root' },
  { header: '其他聯絡人', key: 'otherPhones', target: 'root', type: 'otherPhones' },
  { header: '銷售人員', key: 'latestSalesName', target: 'root' },
  { header: '銷售人員PHONE', key: 'latestSalesPhone', target: 'root' },
  { header: '建立時間', key: 'createdAt', target: 'root', type: 'timestamp' },
  { header: '等級', key: 'rating', target: 'profile' },
  { header: '居住城市', key: '居住城市', target: 'profile', type: 'array' },
  { header: '居住區域', key: '居住鄉鎮市區', target: 'profile', type: 'array' },
  { header: '居住詳細地址', key: '居住詳細地址', target: 'profile', type: 'array' },
  { header: '購屋預算', key: '購屋預算', target: 'profile', type: 'array' },
  { header: '購屋動機', key: '購屋動機', target: 'profile', type: 'array' },
  { header: '房型需求', key: '房型需求', target: 'profile', type: 'array' },
  { header: '坪數需求', key: '坪數需求', target: 'profile', type: 'array' },
  { header: '從何得知本建案', key: '從何得知本建案', target: 'profile', type: 'array' },
  { header: '職業', key: '職業', target: 'profile', type: 'array' },
  { header: '任職公司', key: '任職公司', target: 'profile', type: 'array' },
  // ✅ [修正] 關聯建案欄位 (匯入/匯出統一使用 projectId)
  { header: '關聯建案', key: 'linkedProjectIds', target: 'root', type: 'linkedProjects' },
];

// ✅ [新增] 輔助函式：解析 Excel 日期 (支援 "2026/3/8 15:23:51" 格式與 Excel 序號)
export const parseExcelDate = (val) => {
  if (!val) return null;
  // Excel 數字日期序號 (例如 46088.641 = 某日期)
  if (typeof val === 'number') {
    const excelEpoch = new Date(1899, 11, 30); // Excel 日期起點
    const d = new Date(excelEpoch.getTime() + val * 86400000);
    return isNaN(d.getTime()) ? null : d;
  }
  // 字串格式 ("2026/3/8 15:23:51" 或 "2026-03-08")
  const d = new Date(String(val).replace(/\//g, '-'));
  return isNaN(d.getTime()) ? null : d;
};

// 🔧 [新增] 解析 "姓名(關係):電話; ..." 字串為陣列物件
export const parseOtherPhonesStr = (str) => {
  if (!str) return [];
  return String(str).split(/[;；]/).map(item => {
    // 匹配格式：姓名(關係):電話
    const match = item.trim().match(/^(.*?)\((.*?)\)[:：](.*)$/);
    if (match) {
      return { 
        name: match[1].trim(), 
        relation: match[2].trim(), 
        phone: match[3].trim() 
      };
    }
    return null;
  }).filter(Boolean);
};

/** profilesToImport／logsRaw 是兩個工作表的列（中文欄名），回傳 batchImportCustomers 的資料 */
export function buildCustomerImportPayloads(profilesToImport, logsRaw, projectId) {
  const jsNow = new Date();

  const toArr = (val) => {
    if (val === undefined || val === null || val === '') return [];
    return String(val).split(/[,，;；]/).map(s => s.trim()).filter(Boolean);
  };

  // 1. 處理「洽談紀錄」分組邏輯
  const logsGroupByPhone = {};
  if (logsRaw && logsRaw.length > 0) {
    logsRaw.forEach(log => {
      const logPhone = String(log['客戶電話(關聯)'] || '').trim();
      if (!logPhone) return;
      if (!logsGroupByPhone[logPhone]) logsGroupByPhone[logPhone] = [];
      
      logsGroupByPhone[logPhone].push({
        logId: String(Date.now() + Math.floor(Math.random() * 1000)), 
        date: log['洽談日期'] || '',
        content: log['詳細內容'] || '',
        recorderName: log['記錄人員'] || '',
        recorderPhone: log['記錄人員電話'] || '',
        createdAt: jsNow,
        tags: {
          interactionType: log['互動類型'] || '',
          rating: log['當下等級'] || '',
          visitors: String(log['訪客數'] || '1'),
          noPurchaseReason: toArr(log['未買原因']),
          keyTags: toArr(log['重點標籤'])
        }
      });
    });
  }

  // 2. 建立客戶資料 Payload
  return profilesToImport.map(row => {
    const phone = String(row['電話(主鍵)'] || '').trim();
    if (!phone) return null;

    const name = String(row['姓名'] || '').trim();
    const otherPhonesStr = String(row['其他聯絡人'] || '');
    const otherPhones = parseOtherPhonesStr(otherPhonesStr);

    const myLogs = logsGroupByPhone[phone] || [];

    const rawCreatedAt = row['建立時間'];
    const parsedDate = parseExcelDate(rawCreatedAt);
    const visitDate = parsedDate ? parsedDate.toISOString().split('T')[0] : jsNow.toISOString().split('T')[0];
    const createdAtDate = parsedDate || jsNow;

    const submissionEntry = {
      submissionSource: 'excel_import',
      importSource: 'Excel Batch Upload',
      submittedAt: createdAtDate, 
      姓名: name,
      電話: phone,
      銷售人員: row['銷售人員'] || '',
      銷售人員電話: row['銷售人員PHONE'] || '',
      居住城市: row['居住城市'] || '',
      居住鄉鎮市區: row['居住區域'] || '',
      購屋預算: row['購屋預算'] || '',
      房型需求: toArr(row['房型需求']),
      購屋動機: toArr(row['購屋動機']),
      坪數需求: toArr(row['坪數需求']),
      從何得知本建案: toArr(row['從何得知本建案']),
      職業: row['職業'] || '',
      任職公司: row['任職公司'] || '',
      拜訪日期: visitDate
    };

    const importedRating = String(row['等級'] || '').trim();
    if (importedRating && myLogs.length === 0) {
      myLogs.push({
        logId: String(Date.now() + Math.floor(Math.random() * 1000)),
        date: visitDate,
        content: '(Excel 匯入自動建立)',
        recorderName: '系統匯入',
        recorderPhone: '',
        createdAt: createdAtDate,
        tags: {
          interactionType: 'Excel匯入',
          rating: importedRating,
          visitors: '1',
          noPurchaseReason: [],
          keyTags: []
        }
      });
    }

    const linkedPidsRaw = String(row['關聯建案'] || '').trim();
    const linkedPids = linkedPidsRaw
      ? linkedPidsRaw.split(/[,，]/).map(s => s.trim()).filter(Boolean)
      : [];
    const allPids = [...new Set([projectId, ...linkedPids])];

    const data = {
      projectId: projectId,
      phone: phone,
      latestName: name,
      latestSalesName: row['銷售人員'] || '',
      latestSalesPhone: row['銷售人員PHONE'] || '',
      otherPhones: otherPhones,
      searchableNames: Array.from(new Set([name, ...otherPhones.map(p => p.name)])).filter(Boolean),
      searchablePhones: Array.from(new Set([phone, ...otherPhones.map(p => p.phone)])).filter(Boolean),
      submissions: [submissionEntry],
      interactionLogs: myLogs,
      updatedAt: jsNow,
      createdAt: createdAtDate,
      allProjectIds: allPids,
      linkedProjectIds: linkedPids,
      profile: {
        姓名: [name],
        電話: [phone],
        otherPhones: otherPhones,
        submissionSource: ['excel_import'],
        submittedAt: [createdAtDate]
      }
    };

    EXCEL_COLUMN_MAP.forEach(cfg => {
      let rawVal = row[cfg.header];
      if (rawVal === undefined || rawVal === null || rawVal === '') return;
      if (cfg.type === 'linkedProjects' || cfg.type === 'timestamp') return;
      let finalVal = (cfg.type === 'array') ? toArr(rawVal) : rawVal;
      if (cfg.target === 'profile') {
        data.profile[cfg.key] = finalVal;
      }
    });

    return { 
      docId: `${projectId}_${phone}`, 
      ...data 
    };
  }).filter(Boolean);
}
