// 極簡 JSON Schema 驗證：只支援本功能用到的關鍵字，並把模型常見的型別誤差（"3450"、單值當陣列）轉正
// 支援：type、enum、properties、required、items、minimum、maximum、maxItems、format(date|datetime|time)

const FORMATS = {
  date: /^\d{4}-\d{2}-\d{2}$/,
  datetime: /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2})?$/,
  time: /^\d{2}:\d{2}$/,
};
const FORMAT_HINT = { date: 'YYYY-MM-DD', datetime: 'YYYY-MM-DD HH:mm', time: 'HH:mm' };

const nameOf = (schema, path) => schema.title || path || '內容';

/** @returns {{ value: any, errors: string[] }} */
function validate(schema, input, path = '') {
  const errors = [];
  const value = walk(schema || {}, input, path, errors);
  return { value, errors };
}

function walk(schema, input, path, errors) {
  if (input === null) {
    // null 代表「清空」，只有明示 nullable 的欄位可以
    if (schema.nullable) return null;
    errors.push(`${nameOf(schema, path)}不可為空`);
    return undefined;
  }
  let v = input;
  switch (schema.type) {
    case 'number':
    case 'integer': {
      if (typeof v === 'string') {
        const n = Number(v.replace(/[,，\s]/g, ''));
        if (v.trim() !== '' && Number.isFinite(n)) v = n;
      }
      if (typeof v !== 'number' || !Number.isFinite(v)) { errors.push(`${nameOf(schema, path)}必須是數字`); return undefined; }
      if (schema.type === 'integer' && !Number.isInteger(v)) errors.push(`${nameOf(schema, path)}必須是整數`);
      if (schema.minimum !== undefined && v < schema.minimum) errors.push(`${nameOf(schema, path)}不可小於 ${schema.minimum}`);
      if (schema.maximum !== undefined && v > schema.maximum) errors.push(`${nameOf(schema, path)}不可大於 ${schema.maximum}`);
      break;
    }
    case 'boolean':
      if (v === 'true') v = true; else if (v === 'false') v = false;
      if (typeof v !== 'boolean') { errors.push(`${nameOf(schema, path)}必須是「是」或「否」`); return undefined; }
      break;
    case 'array': {
      if (!Array.isArray(v)) v = [v];
      if (schema.maxItems && v.length > schema.maxItems) errors.push(`${nameOf(schema, path)}最多 ${schema.maxItems} 筆`);
      v = v.map((x, i) => walk(schema.items || {}, x, `${path}[${i}]`, errors));
      break;
    }
    case 'object': {
      if (typeof v !== 'object' || Array.isArray(v)) { errors.push(`${nameOf(schema, path)}格式錯誤`); return undefined; }
      const props = schema.properties || {};
      const out = {};
      for (const [k, x] of Object.entries(v)) {
        if (x === undefined) continue;
        if (!props[k]) {
          if (schema.additionalProperties) out[k] = x;
          else errors.push(`沒有「${k}」這個欄位；可用欄位：${Object.keys(props).join('、')}`);
          continue;
        }
        out[k] = walk(props[k], x, k, errors);
      }
      for (const k of schema.required || []) {
        if (out[k] === undefined || out[k] === '') errors.push(`缺少${nameOf(props[k] || {}, k)}（${k}）`);
      }
      return out;
    }
    case 'string':
      if (typeof v === 'number' || typeof v === 'boolean') v = String(v);
      if (typeof v !== 'string') { errors.push(`${nameOf(schema, path)}必須是文字`); return undefined; }
      if (schema.format && FORMATS[schema.format]) {
        if (schema.format !== 'time') v = v.replace(/\//g, '-');
        if (!FORMATS[schema.format].test(v)) errors.push(`${nameOf(schema, path)}格式必須是 ${FORMAT_HINT[schema.format]}`);
      }
      break;
    default:
  }
  if (Array.isArray(schema.enum) && !schema.enum.includes(v)) errors.push(`${nameOf(schema, path)}只能是：${schema.enum.join('、')}`);
  return v;
}

module.exports = { validate };
