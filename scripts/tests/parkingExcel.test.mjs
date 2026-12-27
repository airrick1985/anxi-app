// 車位 Excel 匯出／上傳：node --test scripts/tests/parkingExcel.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import XLSX from 'xlsx-js-style';
import { CLEARABLE_FIELDS, toExcelValue, fromExcelValue, parseParkingRow, findBlankedFields } from '../../src/utils/parkingExcel.js';

const require = createRequire(import.meta.url);

// 匯出 → 存檔 → 重新讀取
const roundTrip = (keys, items) => {
  const ws = XLSX.utils.aoa_to_sheet([keys, ...items.map(item => keys.map(k => toExcelValue(item[k])))]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 's');
  const read = XLSX.read(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }), { type: 'array' });
  const [headers, ...rows] = XLSX.utils.sheet_to_json(read.Sheets.s, { header: 1 });
  return rows.map(row => parseParkingRow(row, headers.map((h, i) => [h, i])));
};

test('兩位銷售人員匯出再上傳不會少一位', () => {
  const [row] = roundTrip(['spotId', 'salesperson', 'price_list'], [{ spotId: 'B1-1', salesperson: ['陳業務', '林業務'], price_list: 280 }]);
  assert.deepEqual(row, { spotId: 'B1-1', salesperson: ['陳業務', '林業務'], price_list: 280 });
});

test('管理員版匯出的系統欄位不寫回資料', () => {
  const [row] = roundTrip(['docId', 'id', 'spotId', 'updatedAt', 'remarks', 'reservedAt'], [{ docId: 'x', id: 'x', spotId: 'B1-1', updatedAt: { seconds: 1, nanoseconds: 0 }, remarks: '備註' }]);
  assert.deepEqual(row, { spotId: 'B1-1', remarks: '備註' });
});

test('保留到期：文字照舊、Excel 日期序號轉成日期', () => {
  assert.equal(fromExcelValue('reservedUntil', '2026-12-31'), '2026-12-31');
  assert.equal(fromExcelValue('reservedUntil', 46387), '2026-12-31');
  assert.equal(fromExcelValue('price_list', 46387), 46387);
});

test('只列出檔案空白、系統有資料的欄位', () => {
  const parkings = [
    { spotId: 'B1-1', buyerName: '王小明', salesperson: ['陳業務'], remarks: '', floor: 'B1', price_list: 0 },
    { spotId: 'B1-2', buyerName: '李小華', remarks: 'x' },
  ];
  const rows = [
    { spotId: 'B1-1', buyerName: null, salesperson: null, remarks: null, floor: null, price_list: null },
    { spotId: 'B1-2', buyerName: ' ', remarks: '新備註' },
    { spotId: '新車位', buyerName: null },
    { spotId: null, buyerName: null },
  ];
  assert.deepEqual(findBlankedFields(rows, parkings), {
    'B1-1': ['price_list', 'buyerName', 'salesperson'],
    'B1-2': ['buyerName'],
  });
});

test('檔案沒有的欄位不算空白', () => {
  assert.deepEqual(findBlankedFields([{ spotId: 'B1-1', remarks: 'a' }], [{ spotId: 'B1-1', deed_type: '有獨立權狀', buyerName: '王' }]), {});
});

test('車位編號是數字也能對上', () => {
  assert.deepEqual(findBlankedFields([{ spotId: 12, remarks: null }], [{ spotId: '12', remarks: 'a' }]), { 12: ['remarks'] });
});

test('前後端可清空的欄位一致', () => {
  const backend = require('../../functions/utils/parkingUpload.js').CLEARABLE_FIELDS;
  assert.deepEqual([...backend].sort(), [...CLEARABLE_FIELDS].sort());
});
