// 自訂表單欄位與回覆內容的轉換（CustomFormResponses 與 AI 助理共用）

export const extractAllFieldIds = (fields) => {
  const ids = [];
  if (!fields) return ids;
  fields.forEach(f => {
    // 排除純顯示欄位
    if (['header', 'description', 'divider', 'link'].includes(f.type)) return;
    if (f.id) ids.push(f.id);
    // 遞迴提取子欄位 ID
    if (f.options) {
      f.options.forEach(opt => {
        if (opt.subFields) {
          ids.push(...extractAllFieldIds(opt.subFields));
        }
      });
    }
  });
  return ids;
};

// --- 建立 ID 到 Label 的映射（用於從原始數據查找標籤值）---
/** @returns {Record<string, string>} */
export const buildIdToLabelMap = (fields) => {
  /** @type {Record<string, string>} */
  const map = {};
  if (!fields) return map;

  fields.forEach(f => {
    // 排除純顯示欄位
    if (['header', 'description', 'divider', 'link'].includes(f.type)) return;
    if (f.id && f.label) {
      map[f.id] = f.label;
    }
    // 遞迴處理子欄位
    if (f.options) {
      f.options.forEach(opt => {
        if (opt.subFields) {
          Object.assign(map, buildIdToLabelMap(opt.subFields));
        }
      });
    }
  });

  return map;
};

// --- 提取頂級字段的 ID（不包括子字段）---
export const extractTopLevelFieldIds = (fields) => {
  const ids = [];
  if (!fields) return ids;
  fields.forEach(f => {
    // 排除純顯示欄位
    if (['header', 'description', 'divider', 'link'].includes(f.type)) return;
    if (f.id) {
      ids.push(f.id);  // 只添加頂級字段的 ID，不遞迴
    }
  });
  return ids;
};

// 深度轉換 Proxy 對象為普通物件（Firestore 相容）
const convertProxyToPlain = (obj) => {
  if (obj === null || obj === undefined) return obj;
  if (typeof obj !== 'object') return obj;
  if (obj instanceof Date) return obj;
  if (Array.isArray(obj)) {
    return obj.map(item => convertProxyToPlain(item));
  }
  const plain = {};
  for (const key in obj) {
    if (obj.hasOwnProperty(key)) {
      plain[key] = convertProxyToPlain(obj[key]);
    }
  }
  return plain;
};

/** 編輯後的值（key 為欄位 ID 或標籤）→ 要寫入的 data（ID 為 key）與 readableSnapshot（標籤為 key） */
export function buildResponsePayload(formDefinition, edited) {
    // 建立 ID 到 Label 的映射（含所有層級）
    const idToLabelMap = buildIdToLabelMap(formDefinition);

    // 建立 Label 到 ID 的映射，頂級欄位優先
    // 重點：radio 的「其他」子欄位可能與父欄位同名（如「緊急聯絡人關係」、「行業別」），
    // 必須確保 labelToIdMap 映射到頂級（父）欄位 ID，子欄位由 ID key 自行處理
    const topLevelIds = new Set(extractTopLevelFieldIds(formDefinition));
    const labelToIdMap = {};
    // 先放入所有映射（子欄位可能覆蓋父欄位）
    Object.entries(idToLabelMap).forEach(([id, label]) => {
      labelToIdMap[label] = id;
    });
    // 再用頂級欄位覆蓋回來，確保頂級優先
    Object.entries(idToLabelMap).forEach(([id, label]) => {
      if (topLevelIds.has(id)) {
        labelToIdMap[label] = id;
      }
    });

    const allFieldIds = extractAllFieldIds(formDefinition);
    const idSet = new Set(allFieldIds);

    // 分離 ID keys 和 Label keys
    const dataPayload = {};      // 用 ID 作為 key
    const readablePayload = {};  // 用 label 作為 key

    Object.entries(edited).forEach(([key, value]) => {
      // 跳過 undefined 和 null 值
      if (value === undefined || value === null) return;

      // 轉換 Proxy 為普通物件
      const plainValue = convertProxyToPlain(value);

      // 如果 key 是 field ID，放入 data
      if (idSet.has(key)) {
        dataPayload[key] = plainValue;
      } else {
        // 否則視為 label，放入 readableSnapshot
        readablePayload[key] = plainValue;
        // 【關鍵】同時將值同步到對應的頂級欄位 ID key
        const correspondingId = labelToIdMap[key];
        if (correspondingId) {
          dataPayload[correspondingId] = plainValue;
        }
      }
    });

    // 反向同步：確保 ID key 的值也更新到對應的 label key
    Object.entries(dataPayload).forEach(([id, value]) => {
      const label = idToLabelMap[id];
      if (label && !(label in readablePayload)) {
        readablePayload[label] = value;
      }
    });

    // 後處理：radio 欄位選擇帶有子欄位的選項時（如「其他」），
    // 若子欄位與父欄位同名，readableSnapshot 應使用子欄位的輸入值而非選項值
    // 例：行業別選「其他」→ 子欄位「行業別」輸入「保險業」→ Sheet 應顯示「保險業」
    const formFields = formDefinition;
    formFields.forEach((field) => {
      if (field.type !== 'radio' || !field.options) return;
      const selectedValue = readablePayload[field.label];
      if (!selectedValue) return;

      const selectedOption = field.options.find(opt => opt.value === selectedValue);
      if (!selectedOption?.subFields?.length) return;

      for (const subField of selectedOption.subFields) {
        if (subField.label === field.label && dataPayload[subField.id]) {
          // 子欄位與父欄位同名，用子欄位的實際輸入值取代「其他」
          readablePayload[field.label] = dataPayload[subField.id];
          break;
        }
      }
    });

    return { data: dataPayload, readableSnapshot: readablePayload };
}
