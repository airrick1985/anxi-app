// 同一組欄位定義用於輸入、計數、摘要及重設。上下限合併為一個條件。
const fields = [
  { key: 'keyword', label: '搜尋', type: 'text' },
  { key: 'statuses', label: '銷控狀態', group: 'unit', type: 'multi', salesOnly: true },
  { key: 'buildings', label: '棟別', group: 'unit', type: 'multi' },
  { key: 'floors', label: '樓層', group: 'unit', type: 'multi' },
  { key: 'tags', label: '標籤', group: 'unit', type: 'multi' },
  { key: 'quoteCustomized', label: '報價顯示已自訂', group: 'unit', type: 'toggle', salesOnly: true },
  { key: 'area', label: '房屋面積', group: 'price', type: 'number', unit: '坪' },
  { key: 'totalPrice', label: '房屋總價', group: 'price', type: 'number', unit: '萬', byMode: true },
  { key: 'unitPrice', label: '房屋單價', group: 'price', type: 'number', unit: '萬/坪', byMode: true },
  { key: 'terrace', label: '露臺面積', group: 'price', type: 'number', unit: '坪', salesOnly: true },
  { key: 'floorPrice', label: '房屋底價', group: 'price', type: 'number', unit: '萬', salesOnly: true },
  { key: 'floorUnitPrice', label: '底價單價', group: 'price', type: 'number', unit: '萬/坪', salesOnly: true },
  { key: 'transPrice', label: '成交總價（含車）', group: 'price', type: 'number', unit: '萬', salesOnly: true },
  { key: 'salesperson', label: '銷售人員', group: 'people', type: 'multi', salesOnly: true },
  { key: 'buyerName', label: '買方姓名', group: 'people', type: 'text', salesOnly: true },
  { key: 'depositDate', label: '小訂日期', group: 'people', type: 'date', salesOnly: true },
  { key: 'contractDate', label: '簽約日期', group: 'people', type: 'date', salesOnly: true },
];

export function salesFilterFields(viewMode, priceLabel) {
  const quote = viewMode === 'quote';
  return fields.filter(field => !quote || !field.salesOnly).map(field => field.byMode
    ? { ...field, label: `${field.label}（${quote ? '表價' : priceLabel}）` }
    : field);
}

export function emptyFilter({ key, type }) {
  switch (type) {
    case 'number': return { [key + 'Min']: null, [key + 'Max']: null };
    case 'date': return { [key + 'Start']: '', [key + 'End']: '' };
    case 'multi': return { [key]: [] };
    case 'toggle': return { [key]: false };
    default: return { [key]: '' };
  }
}

export function createSalesFilters() {
  return Object.assign({}, ...fields.map(emptyFilter));
}

const filled = v => v !== '' && v != null;

export function filterRange(field, values) {
  const date = field.type === 'date';
  const min = values[field.key + (date ? 'Start' : 'Min')];
  const max = values[field.key + (date ? 'End' : 'Max')];
  const both = filled(min) && filled(max);
  const reversed = both && (date ? min > max : Number(min) > Number(max));
  const text = both ? `${min} ～ ${max}`
    : filled(min) ? `≥ ${min}` : filled(max) ? `≤ ${max}` : '';
  return { reversed, text: text && field.unit ? text + ' ' + field.unit : text };
}

export function activeSalesFilters(visibleFields, values) {
  const active = [];
  for (const field of visibleFields) {
    const value = values[field.key];
    let text;
    switch (field.type) {
      case 'date':
      case 'number':
        text = filterRange(field, values).text;
        break;
      case 'toggle':
        if (value) active.push({ ...field, text: field.label });
        continue;
      case 'multi':
        text = value.join('、');
        break;
      default:
        text = value.trim();
    }
    if (!text) continue;
    const summary = field.type === 'multi' && value.length > 2
      ? field.label + ' ' + value.length + ' 項'
      : '';
    active.push({ ...field, text: field.label + ' ' + text, summary });
  }
  return active;
}

// 全選只作用於目前可見的選項，取消時保留搜尋範圍外的勾選。
export function filterSelection(selected, visible) {
  const scope = new Set(visible);
  const count = selected.filter(value => scope.has(value)).length;
  const all = scope.size > 0 && count === scope.size;
  return {
    count,
    all,
    next: all
      ? selected.filter(value => !scope.has(value))
      : [...new Set([...selected, ...scope])],
  };
}
