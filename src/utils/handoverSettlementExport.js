/**
 * 交屋結算 — 利息補貼／稅金補貼 Excel、交屋結算單（畫面預覽、複製圖片、PDF 共用同一份 HTML）
 *
 * Excel 版面同「下載戶別資料」：第 1 列標題、第 2 列表頭、第 3 列起資料，第一欄文件ID。
 * 可輸入欄的表頭與總表欄名相同，改好後可直接用總表的「上傳戶別資料」寫回；計算欄上傳時會被略過。
 * 因此不放合計列（上傳會被當成新增戶別），合計寫在標題列。
 */
import { renderHtmlToPngBlob, PNG_FONT_FAMILY } from './htmlToPng.js';
import { AREA_FIELDS, excelRound, summarizeAreaUnits } from './areaSettlement.js';
import { formatDateSlash } from './dateInput.js';
import {
  LOAN_FIELDS, TAX_TYPES, dayToDate, isTruthy, directionLabel, settleFileName, summarizeLoan, summarizeTax,
  taxColumnLabel, TAX_AMOUNTS_FIELD,
} from './handoverSettlement.js';
import { areaDiff } from './settleCalcColumns.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, ch =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
const money = (n) => (Number.isFinite(n) ? excelRound(n, 0).toLocaleString('en-US') : '');

// ───────────── Excel ─────────────

const FONT = '微軟正黑體';
const thin = { style: 'thin', color: { rgb: 'BFBFC4' } };
const BORDER = { top: thin, bottom: thin, left: thin, right: thin };
const xs = ({ bold = false, color = '1D1D1F', fill = '', align = 'center', fmt = '' } = {}) => ({
  font: { name: FONT, sz: 11, bold, color: { rgb: color } },
  alignment: { horizontal: align, vertical: 'center', wrapText: true },
  border: BORDER,
  ...(fill ? { fill: { patternType: 'solid', fgColor: { rgb: fill } } } : {}),
  ...(fmt ? { numFmt: fmt } : {}),
});
const FMT_YUAN = '#,##0;[Red]-#,##0';
const FMT_RATE = '0.00##';
const FILL_INPUT = 'E8F1FD'; // 可上傳的欄位
const FILL_CALC = 'F2F2F7'; // 計算結果

const fmtStamp = (d) => {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

// 日期寫成 yyyy/MM/dd 文字（同下載戶別資料），重新上傳時後端照樣解析
const toCellDate = (v) => formatDateSlash(v) || (typeof v === 'string' ? v : '');

/**
 * 建立工作表
 * @param {object} XLSX xlsx-js-style
 * @param {Array<{label, w, get, fmt?, input?, align?, bold?, color?}>} cols
 */
function buildSheet(XLSX, cols, rows, title, note) {
  const ws = {};
  const put = (r, c, v, style, fmt) => {
    const ref = XLSX.utils.encode_cell({ r, c });
    const isNum = typeof v === 'number' && Number.isFinite(v);
    ws[ref] = { v: v === null || v === undefined ? '' : v, t: isNum ? 'n' : (typeof v === 'boolean' ? 'b' : 's'), s: style };
    if (isNum && fmt) ws[ref].z = fmt;
  };
  put(0, 0, `${title}　${note}`, { font: { name: FONT, sz: 12, bold: true }, alignment: { horizontal: 'left', vertical: 'center' } });
  cols.forEach((c, i) => put(1, i, c.label, xs({ bold: true, fill: c.input ? FILL_INPUT : FILL_CALC })));
  rows.forEach((u, ri) => {
    cols.forEach((c, ci) => {
      const v = c.get(u);
      put(ri + 2, ci, v ?? '', xs({ align: c.align || (typeof v === 'number' ? 'right' : 'center'), bold: !!c.bold, color: c.color || '1D1D1F', fmt: c.fmt }), c.fmt);
    });
  });
  ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(1, rows.length + 1), c: cols.length - 1 } });
  ws['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: cols.length - 1 } }];
  ws['!cols'] = cols.map(c => ({ wch: c.w || 12 }));
  ws['!rows'] = [{ hpt: 24 }, { hpt: 34 }];
  ws['!freeze'] = { xSplit: 2, ySplit: 2 };
  return ws;
}

async function writeBook(sheetName, ws, fileName) {
  const mod = await import('xlsx-js-style');
  const XLSX = mod.utils ? mod : mod.default;
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, typeof ws === 'function' ? ws(XLSX) : ws, sheetName);
  XLSX.writeFile(wb, fileName);
}

const LOAN_LABEL = Object.fromEntries(LOAN_FIELDS.map(f => [f.key, f.label]));
const raw = (u, key) => {
  const v = u.household?.[key];
  return v === undefined || v === null ? '' : v;
};
const rawNumber = (u, key) => {
  const v = u.household?.[key];
  if (typeof v === 'number') return v;
  const n = Number(String(v ?? '').replace(/[,，\s]/g, ''));
  return String(v ?? '').trim() === '' || Number.isNaN(n) ? (v ?? '') : n;
};
const missingText = (list) => (list.length ? `缺：${list.join('、')}` : '');

/** 利息補貼欄位定義（Excel） */
export function loanExcelColumns() {
  return [
    { label: '文件ID', w: 22, get: u => u.docId, align: 'left' },
    { label: '戶號', w: 10, get: u => u.unitId },
    { label: '買方', w: 12, get: u => u.name, align: 'left' },
    { label: LOAN_LABEL.handoverDate, w: 12, get: u => toCellDate(u.household?.handoverDate), input: true },
    { label: '交屋預約日', w: 12, get: u => (u.handover.source === 'booking' ? formatDateSlash(u.handover.date) : '') },
    { label: '撥款日', w: 12, get: u => toCellDate(u.household?.appropriationDate), input: true },
    { label: LOAN_LABEL.loanContractAmount, w: 15, get: u => rawNumber(u, 'loanContractAmount'), fmt: FMT_YUAN, input: true },
    { label: LOAN_LABEL.loanApprovedAmount, w: 14, get: u => rawNumber(u, 'loanApprovedAmount'), fmt: FMT_YUAN, input: true },
    { label: LOAN_LABEL.loanDisbursedAmount, w: 14, get: u => rawNumber(u, 'loanDisbursedAmount'), fmt: FMT_YUAN, input: true },
    { label: LOAN_LABEL.loanRate, w: 11, get: u => rawNumber(u, 'loanRate'), fmt: FMT_RATE, input: true },
    { label: LOAN_LABEL.bank, w: 12, get: u => raw(u, 'bank'), align: 'left', input: true },
    { label: LOAN_LABEL.loanBasis, w: 16, get: u => raw(u, 'loanBasis'), input: true },
    { label: LOAN_LABEL.loanInterestFixed, w: 14, get: u => rawNumber(u, 'loanInterestFixed'), fmt: FMT_YUAN, input: true },
    { label: LOAN_LABEL.loanNoSubsidy, w: 10, get: u => (isTruthy(u.household?.loanNoSubsidy) ? 'TRUE' : 'FALSE'), input: true },
    { label: LOAN_LABEL.loanNote, w: 20, get: u => raw(u, 'loanNote'), align: 'left', input: true },
    { label: '採用基準', w: 16, get: u => (u.loan.status === 'none' ? '' : u.loan.basis.label) },
    { label: '基準金額(元)', w: 14, get: u => u.loan.basisAmount, fmt: FMT_YUAN },
    { label: '補貼天數', w: 9, get: u => u.loan.days },
    { label: '利息補貼(元)', w: 13, get: u => u.loan.amount, fmt: FMT_YUAN, bold: true },
    { label: '房屋(元)', w: 12, get: u => u.loan.house, fmt: FMT_YUAN },
    { label: '土地(元)', w: 12, get: u => u.loan.land, fmt: FMT_YUAN },
    { label: '狀態', w: 22, get: u => (u.loan.status === 'none' ? '不補貼' : missingText(u.loan.missing) || u.loan.warnings.join('、') || (u.loan.fixed ? '指定金額' : '')), align: 'left', color: 'C2410C' },
  ];
}

export async function downloadLoanExcel(units, settings, { projectName = '', exportedAt = new Date() } = {}) {
  const sum = summarizeLoan(units);
  const note = `匯出 ${fmtStamp(exportedAt)}　利息補貼合計 ${money(sum.amount)} 元（${sum.ready} 戶）　房屋 ${settings.loan.housePct}%／土地 ${excelRound(100 - settings.loan.housePct, 4)}%　藍色欄可改後用總表「上傳戶別資料」寫回`;
  await writeBook('利息補貼', XLSX => buildSheet(XLSX, loanExcelColumns(), units, `${projectName} 貸款利息補貼`, note),
    settleFileName(projectName, '利息補貼', null, 'xlsx'));
}

/** 稅金補貼欄位定義（Excel）；每個課稅期間一欄稅額 */
export function taxExcelColumns(periods) {
  const cols = [
    { label: '文件ID', w: 22, get: u => u.docId, align: 'left' },
    { label: '戶號', w: 10, get: u => u.unitId },
    { label: '買方', w: 12, get: u => u.name, align: 'left' },
    { label: '交屋日', w: 12, get: u => toCellDate(u.household?.handoverDate), input: true },
    { label: '交屋預約日', w: 12, get: u => (u.handover.source === 'booking' ? formatDateSlash(u.handover.date) : '') },
  ];
  for (const p of periods) {
    cols.push({
      label: taxColumnLabel(p),
      w: 15,
      get: (u) => {
        const v = u.household?.[TAX_AMOUNTS_FIELD]?.[p.id];
        const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(/[,，\s]/g, ''));
        return v === undefined || v === null || String(v).trim() === '' ? '' : (Number.isNaN(n) ? v : n);
      },
      fmt: FMT_YUAN,
      input: true,
    });
  }
  for (const t of TAX_TYPES) {
    if (!periods.some(p => p.type === t.key)) continue;
    cols.push({ label: `${t.label}方向`, w: 11, get: u => raw(u, t.directionKey), input: true });
  }
  cols.push({ label: '稅金備註', w: 20, get: u => raw(u, 'taxNote'), align: 'left', input: true });
  for (const t of TAX_TYPES) {
    if (!periods.some(p => p.type === t.key)) continue;
    const item = (u) => u.tax.byType[t.key];
    cols.push(
      { label: `${t.label} 期間`, w: 14, get: u => item(u).period?.displayLabel || '' },
      { label: `${t.label} 採用方向`, w: 11, get: u => (item(u).status === 'ok' ? directionLabel(item(u).direction) : '') },
      { label: `${t.label} 天數`, w: 9, get: u => (item(u).status === 'ok' ? item(u).days : null) },
      { label: `${t.label} 金額(元)`, w: 12, get: u => item(u).amount, fmt: FMT_YUAN, bold: true },
    );
  }
  cols.push(
    { label: '稅金淨額(元)', w: 13, get: u => (u.tax.ready ? u.tax.net : null), fmt: FMT_YUAN, bold: true },
    { label: '狀態', w: 22, get: u => missingText(u.tax.missing), align: 'left', color: 'C2410C' },
  );
  return cols;
}

export async function downloadTaxExcel(units, settings, { projectName = '', exportedAt = new Date() } = {}) {
  const sum = summarizeTax(units);
  const note = `匯出 ${fmtStamp(exportedAt)}　建商補貼 ${money(sum.seller)} 元　買方補繳 ${money(sum.buyer)} 元（${sum.ready} 戶）　淨額正數＝買方補繳、負數＝建商補貼　藍色欄可改後用總表「上傳戶別資料」寫回`;
  await writeBook('稅金補貼', XLSX => buildSheet(XLSX, taxExcelColumns(settings.tax.periods), units, `${projectName} 稅金補貼`, note),
    settleFileName(projectName, '稅金補貼', null, 'xlsx'));
}

/** 面積找補欄位定義（Excel）；可輸入欄依總表欄名，計算欄放最後 */
export function areaExcelColumns() {
  const width = { sqm: 12, money: 15, number: 11 };
  const diffCol = (label, part) => ({ label: `差異${label}(㎡)`, w: 12, get: u => areaDiff(u, part), fmt: '0.00;[Red]-0.00' });
  return [
    { label: '文件ID', w: 22, get: u => u.docId, align: 'left' },
    { label: '戶號', w: 10, get: u => u.unitId },
    { label: '買方', w: 12, get: u => u.name, align: 'left' },
    ...AREA_FIELDS.map(f => (f.kind === 'text'
      ? { label: f.label, w: f.key === 'areaSettleNote' ? 22 : 12, get: u => raw(u, f.key), align: 'left', input: true }
      : { label: f.label, w: width[f.kind], get: u => rawNumber(u, f.key), fmt: { sqm: '0.00', money: FMT_YUAN }[f.kind], input: true })),
    diffCol('主建物', 'main'),
    diffCol('陽台', 'balcony'),
    diffCol('公設', 'common'),
    { label: '找補金額(元)', w: 14, get: u => u.calc?.sum.amount ?? null, fmt: FMT_YUAN, bold: true },
    { label: '實收(元)', w: 13, get: u => u.calc?.pay ?? null, fmt: FMT_YUAN, bold: true },
    { label: '狀態', w: 26, get: u => missingText(u.missing), align: 'left', color: 'C2410C' },
  ];
}

export async function downloadAreaTableExcel(units, settings, { projectName = '', exportedAt = new Date() } = {}) {
  const sum = summarizeAreaUnits(units);
  const note = `匯出 ${fmtStamp(exportedAt)}　找補合計 ${money(sum.amount)} 元　實收 ${money(sum.pay)} 元（${sum.ready} 戶，實收 ${settings.payPct}%）　藍色欄可改後用總表「上傳戶別資料」寫回`;
  await writeBook('面積找補', XLSX => buildSheet(XLSX, areaExcelColumns(), units, `${projectName} 面積找補`, note),
    settleFileName(projectName, '面積找補表', null, 'xlsx'));
}

// ───────────── 交屋結算單 ─────────────

export const STATEMENT_WIDTH = 794; // A4 寬（96dpi）

export const STATEMENT_CSS = `
.st-page{width:${STATEMENT_WIDTH}px;min-height:1123px;padding:48px 52px;background:#fff;color:#000;box-sizing:border-box;
font-family:${PNG_FONT_FAMILY};font-variant-numeric:tabular-nums}
.st-title{margin:0 0 22px;text-align:center;font-size:24px;font-weight:600;letter-spacing:.3em;text-indent:.3em}
.st-meta{display:flex;flex-wrap:wrap;gap:6px 28px;margin-bottom:14px;font-size:14px}
.st-meta b{font-weight:700}
.st-meta .red{color:#e0001b}
.st-table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:13px}
.st-table th,.st-table td{border:1px solid #000;padding:8px 6px;vertical-align:middle;line-height:1.4;word-break:normal;overflow-wrap:anywhere}
.st-table .nw{white-space:nowrap}
.st-table th{background:#f2f2f2;font-weight:600;text-align:center}
.st-table td.num{text-align:right;white-space:nowrap}
.st-table td.c{text-align:center}
.st-table tr.sum td{font-weight:700;background:#fafafa}
.st-table .ed{cursor:text}
.st-net{margin-top:16px;padding:12px 14px;border:1.5px solid #000;font-size:16px;font-weight:700;display:flex;justify-content:space-between}
.st-net .red{color:#e0001b}
.st-note{margin-top:10px;font-size:12px;color:#444;line-height:1.6}
.st-sign{display:flex;gap:40px;margin-top:56px;font-size:14px}
.st-sign span{flex:1;border-bottom:1px solid #000;padding-bottom:4px}
`;

/**
 * 結算單 HTML
 * @param {object} unit buildSettleUnits() 的一戶
 * @param {object} statement buildStatement() 結果
 * @param {object} settings resolveSettleSettings()
 * @param {object} opts { editable } 畫面預覽：標題可點擊修改
 */
// 期間「起–迄」只在破折號後換行
const periodHtml = (text) => {
  const [a, b] = String(text || '').split('–');
  return b === undefined ? esc(a) : `<span class="nw">${esc(a)}–</span><span class="nw">${esc(b)}</span>`;
};

export function buildStatementHtml(unit, statement, settings, { editable = false } = {}) {
  const title = esc(settings.statement.displayTitle);
  const handover = unit?.handover?.day !== null && unit?.handover?.day !== undefined ? formatDateSlash(dayToDate(unit.handover.day)) : '';
  const rows = (statement?.items || []).map(i => `<tr>
      <td>${esc(i.label)}</td>
      <td class="c">${periodHtml(i.period)}</td>
      <td>${esc(i.formula)}</td>
      <td class="num">${i.amount > 0 ? money(i.amount) : ''}</td>
      <td class="num">${i.amount < 0 ? money(-i.amount) : ''}</td>
    </tr>`).join('');
  const buyerSum = (statement?.items || []).filter(i => i.amount > 0).reduce((s, i) => s + i.amount, 0);
  const sellerSum = (statement?.items || []).filter(i => i.amount < 0).reduce((s, i) => s - i.amount, 0);
  const total = statement?.total || 0;
  const netLabel = total > 0 ? '買方應補繳' : total < 0 ? '建商應退還買方' : '無需找補';
  return `<div class="st-page">
    <div class="st-title${editable ? ' ed' : ''}"${editable ? ' data-edit="@title"' : ''}>${title}</div>
    <div class="st-meta">
      <span>戶　號：<b class="red">${esc(unit?.unitId || '')}</b></span>
      <span>產權名義人：<b>${esc(unit?.name || '')}</b></span>
      <span>交屋日：<b>${esc(handover)}</b></span>
    </div>
    <table class="st-table">
      <colgroup><col style="width:19%"><col style="width:25%"><col style="width:28%"><col style="width:14%"><col style="width:14%"></colgroup>
      <tr><th>項目</th><th>期間</th><th>計算</th><th>買方應補繳(元)</th><th>建商應退(元)</th></tr>
      ${rows || '<tr><td colspan="5" class="c">—</td></tr>'}
      <tr class="sum"><td>合計</td><td></td><td></td><td class="num">${money(buyerSum)}</td><td class="num">${money(sellerSum)}</td></tr>
    </table>
    <div class="st-net"><span>${netLabel}</span><span class="${total < 0 ? 'red' : ''}">${total === 0 ? '0' : money(Math.abs(total))} 元</span></div>
    <div class="st-sign"><span>買方簽認：</span><span>日期：</span></div>
  </div>`;
}

export function renderStatementPng(unit, statement, settings, { scale = 2 } = {}) {
  return renderHtmlToPngBlob(buildStatementHtml(unit, statement, settings), { width: STATEMENT_WIDTH, scale, css: STATEMENT_CSS });
}

async function blobToJpegDataUrl(blob, quality = 0.92) {
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('圖片讀取失敗'));
      el.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0);
    return { dataUrl: canvas.toDataURL('image/jpeg', quality), w: canvas.width, h: canvas.height };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * 下載結算單 PDF（A4 直式，每戶一頁）
 * @param {Array<{unit, statement}>} list
 */
export async function downloadStatementPdf(list, settings, { projectName = '', onProgress, isCancelled } = {}) {
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait', compress: true });
  const pageW = 210;
  const pageH = 297;
  for (let i = 0; i < list.length; i += 1) {
    if (isCancelled?.()) return false;
    const png = await renderStatementPng(list[i].unit, list[i].statement, settings);
    const { dataUrl, w, h } = await blobToJpegDataUrl(png);
    if (i > 0) pdf.addPage('a4', 'portrait');
    pdf.addImage(dataUrl, 'JPEG', 0, 0, pageW, Math.min(pageW * h / w, pageH), undefined, 'FAST');
    onProgress?.(i + 1, list.length);
  }
  pdf.save(settleFileName(projectName, '交屋結算單', list.length === 1 ? list[0].unit : null, 'pdf'));
  return true;
}

export const statementImageFileName = (projectName, unit) => settleFileName(projectName, '交屋結算單', unit, 'png');
