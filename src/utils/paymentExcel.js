// 繳款紀錄 Excel：下載（一列一期）與上傳解析；比對與寫入在後端 functions/payments/importer.js
import { parseDateInput, formatDateIso } from '@/utils/dateInput';
import { interestOf, isPaidRecord, paymentRecordVersion, recordDueState } from '@/utils/paymentRecordStatus';

const SHEET = '繳款紀錄';
const NUMBER = '#,##0';
export const EXCEL_COLUMNS = [
  { key: 'action', title: '動作', width: 8 }, { key: 'unitId', title: '戶別', width: 12 }, { key: 'buyerName', title: '買方', width: 16, info: true }, { key: 'period', title: '期別', width: 20 },
  { key: 'expectedDate', title: '預計日', width: 13, date: true }, { key: 'expectedAmount', title: '預計金額', width: 14, money: true }, { key: 'date', title: '繳款日', width: 13, date: true },
  { key: 'amount', title: '實繳金額', width: 14, money: true }, { key: 'interest', title: '其中利息', width: 12, money: true }, { key: 'note', title: '備註', width: 24 },
  { key: 'state', title: '狀態', width: 14, info: true }, { key: 'key', title: '系統編號', width: 34, info: true },
];
const HELP = [
  ['動作', '空白＝依內容新增或修改；要刪除請選「刪除」；同一期要再加一筆請選「新增」'],
  ['空白儲存格', '維持原本的內容'], ['清空', '要清除原本的內容時，在儲存格填「清空」'],
  ['日期', '2027/1/31 或 116/1/31'], ['繳款日、實繳金額', '兩格都填代表已繳'], ['其中利息', '只有公司借貸需要；已包含在金額內'],
  ['買方、狀態', '僅供參考，修改不會寫入'], ['系統編號', '用來對應原本的紀錄，請勿修改；新增的列留空'],
];

const dateCell = ymd => (ymd ? new Date(`${ymd}T00:00:00Z`) : null);

/** @param {{ unitId, buyerName, records, estimate?: { period, amount }[] }[]} units */
export function excelRows(units) {
  return units.flatMap(({ unitId, buyerName, records, estimate = [] }) => (records?.length
    ? records.map(r => ({
      action: '', unitId, buyerName, period: r.period || '', expectedDate: r.expectedDate || '', expectedAmount: Number(r.expectedAmount) || null, date: r.date || '', amount: Number(r.amount) || null,
      interest: interestOf(r) || null, note: r.note || '', state: isPaidRecord(r) ? '已繳' : recordDueState(r).label, key: r.id ? `${r.id}|${r.ver || paymentRecordVersion(r)}` : '',
    }))
    : estimate.map(e => ({ action: '', unitId, buyerName, period: e.period, expectedDate: '', expectedAmount: e.amount, date: '', amount: null, interest: null, note: '', state: '試算', key: '' }))));
}

export async function buildPaymentWorkbook(rows) {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(SHEET, { views: [{ state: 'frozen', xSplit: 4, ySplit: 1 }] });
  ws.columns = EXCEL_COLUMNS.map(c => ({ key: c.key, header: c.title, width: c.width, style: { numFmt: c.date ? 'yyyy/mm/dd' : (c.money ? NUMBER : (c.key === 'unitId' || c.key === 'period' ? '@' : 'General')) } }));
  rows.forEach(r => ws.addRow(Object.fromEntries(EXCEL_COLUMNS.map(c => [c.key, c.date ? dateCell(r[c.key]) : (r[c.key] ?? null)]))));
  const head = ws.getRow(1);
  head.height = 24;
  EXCEL_COLUMNS.forEach((c, i) => {
    const cell = head.getCell(i + 1);
    Object.assign(cell, { font: { bold: true, color: { argb: c.info ? 'FF6E6E73' : 'FFFFFFFF' } }, alignment: { vertical: 'middle', horizontal: 'center' }, fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: c.info ? 'FFE5E5EA' : 'FF1D6F42' } } });
  });
  const last = rows.length + 300; // 多留空白列給新增的資料
  ws.dataValidations?.add(`A2:A${last}`, { type: 'list', allowBlank: true, formulae: ['"新增,修改,刪除"'] });
  for (let r = 2; r <= rows.length + 1; r += 1) for (const [i, c] of EXCEL_COLUMNS.entries()) if (c.info) ws.getRow(r).getCell(i + 1).font = { color: { argb: 'FF8E8E93' } };
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: EXCEL_COLUMNS.length } };
  const help = wb.addWorksheet('填寫說明');
  help.columns = [{ width: 20 }, { width: 80 }];
  HELP.forEach(row => help.addRow(row));
  help.getColumn(1).font = { bold: true };
  return wb;
}

export async function downloadPaymentWorkbook(rows, fileName) {
  const buffer = await (await buildPaymentWorkbook(rows)).xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  Object.assign(document.createElement('a'), { href: url, download: fileName }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/** 公式、超連結、格式化文字都取出實際的值 */
function plain(value) {
  if (value === null || value === undefined) return '';
  if (value instanceof Date || typeof value !== 'object') return value;
  if (value.richText) return value.richText.map(t => t.text).join('');
  if ('result' in value) return plain(value.result);
  if ('error' in value) return '';
  return value.text ?? '';
}

function cellText(value, column) {
  const v = plain(value);
  if (v === '') return '';
  if (column.date) {
    if (v instanceof Date) return v.toISOString().slice(0, 10);
    // 沒有設定日期格式的儲存格會是序號
    if (typeof v === 'number' && v > 20000 && v < 80000) return new Date(Math.round((v - 25569) * 86400000)).toISOString().slice(0, 10);
    const parsed = parseDateInput(String(v).trim());
    return parsed ? formatDateIso(parsed) : String(v).trim();
  }
  return (v instanceof Date ? v.toISOString().slice(0, 10) : String(v)).trim();
}

/** @returns {{ row: number, action, unitId, ... }[]} 整列空白的略過 */
export async function parsePaymentFile(file) {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(await file.arrayBuffer()); } catch { throw new Error('無法讀取，請使用 .xlsx 檔案'); }
  const ws = wb.getWorksheet(SHEET) || wb.worksheets[0];
  const titles = new Map();
  ws?.getRow(1).eachCell((cell, i) => titles.set(String(plain(cell.value)).trim(), i));
  if (!titles.has('戶別') || !titles.has('期別')) throw new Error('找不到「戶別」和「期別」欄位，請使用下載的檔案');
  const columns = EXCEL_COLUMNS.filter(c => titles.has(c.title) && !['buyerName', 'state'].includes(c.key));
  const rows = [];
  ws.eachRow((line, number) => {
    if (number === 1) return;
    const row = Object.fromEntries(columns.map(c => [c.key, cellText(line.getCell(titles.get(c.title)).value, c)]));
    if (Object.values(row).some(Boolean)) rows.push({ ...row, row: number });
  });
  if (!rows.length) throw new Error('檔案裡沒有資料');
  return rows;
}
