// 房土比公式、付款表 logo、合約套印範本、實價登錄土地／車位清單、官方 LINE 移除
import {
  getProjectSettings, updateProjectSalesSettings, listContractPrintTemplates, getContractPrintTemplate,
  saveContractPrintTemplate, replaceContractPrintTemplatePdf, deleteContractPrintTemplate,
} from '@/api';
import { PDFDocument } from 'pdf-lib';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '@/firebase';
import {
  buildDefaultFormulas, checkPriceFormulas, computeHouseLandPrices, formulaToDisplayString, parseFormulaText,
  roundingToDisplayString, transactionTotalOf, parkingTransactionTotal, PRICE_FORMULA_SAMPLE,
} from '@/composables/usePriceFormula';
import { convertImageToPng, uploadPaymentLogo } from '@/services/finance/paymentLogo';
import { loadProjectRealPriceReport, saveProjectRealPriceReport } from '@/composables/useRealPriceReport';
import { CAR_DATA_SCHEMA, CAR_NAME_TO_CODE, LAND_DATA_SCHEMA, buildEmptyCarRow, buildEmptyLandRow } from '@/constants/realPriceReportSchema';
import { CITIES, getTownsByCity } from '@/constants/landOfficeCodeTable';
import { fetchLandSections } from '@/composables/useLandSections';
import { staffBindingCall } from '@/utils/customerLineBinding';
import { sameValue } from '../../registry';
import { field, conflict, execute, undoSteps } from './common';

const show = (key, label, before, after) => field(key, label, before, after, 'textarea', { editable: false });
async function loadProject(projectId) {
  const project = await getProjectSettings(projectId);
  if (!project) throw new Error('找不到建案');
  return project;
}

// ───────── 房土比公式 ─────────

const PARTS = [['house', 'housePriceFormula', '房屋價款公式'], ['land', 'landPriceFormula', '土地價款公式']];
const formulaText = f => `${formulaToDisplayString(f)}，${roundingToDisplayString(f.rounding)}`;
function exampleText(unit, settings) {
  const { housePrice, landPrice, error } = computeHouseLandPrices(unit, settings);
  if (error) return error;
  return `成交總價 ${transactionTotalOf(unit)}、車位 ${parkingTransactionTotal(unit)}、房 ${Number(unit.housePriceRatio) || 0}%／土 ${Number(unit.landPriceRatio) || 0}% → 房屋 ${housePrice} 萬、土地 ${landPrice} 萬`;
}
const writeFormulas = (projectId, value) => updateProjectSalesSettings(projectId, { priceFormulaSettings: value });

const priceFormula = {
  async prepare({ items, projectId, projectName }) {
    const item = items[0];
    const saved = (await loadProject(projectId)).priceFormulaSettings || null;
    const defaults = buildDefaultFormulas();
    const current = { ...defaults, ...(saved || {}) };
    const next = item.reset ? defaults : JSON.parse(JSON.stringify(current));
    for (const [name, key] of PARTS) {
      if (item[`${name}Formula`] !== undefined) next[key].tokens = parseFormulaText(item[`${name}Formula`]);
      for (const [param, prop] of [[`${name}Rounding`, 'mode'], [`${name}Decimals`, 'decimals']]) {
        if (item[param] !== undefined) next[key].rounding = { ...next[key].rounding, [prop]: item[param] };
      }
    }
    const error = checkPriceFormulas(next);
    if (error) throw new Error(error);
    const fields = PARTS.filter(([, key]) => !sameValue(current[key], next[key])).map(([, key, label]) => show(key, label, formulaText(current[key]), formulaText(next[key])));
    const changed = fields.length > 0;
    fields.push(show('sample', '試算範例', exampleText(PRICE_FORMULA_SAMPLE, current), exampleText(PRICE_FORMULA_SAMPLE, next)));
    if (item.unitId) {
      const snap = await getDoc(doc(db, 'salesHouseholds', `${projectId}_${item.unitId}`));
      if (!snap.exists()) throw new Error(`找不到戶別 ${item.unitId}`);
      fields.push(show('unit', `${item.unitId} 試算`, exampleText(snap.data(), current), exampleText(snap.data(), next)));
    }
    return {
      rows: [{ key: 'formula', title: `${projectName || projectId} 房土比公式`, fields, blocked: changed ? undefined : '公式沒有變動', data: { before: saved, after: next } }],
      warnings: ['之後各戶的房屋／土地價款、付款表與合約都改用新公式計算'],
    };
  },
  async execute({ rows, projectId }) {
    return execute(rows, async (row) => {
      const { before, after } = row.data;
      if (!sameValue((await loadProject(projectId)).priceFormulaSettings || null, before)) throw conflict();
      await writeFormulas(projectId, after);
      return { undo: { title: row.title, before, after }, text: '已更新房土比公式' };
    });
  },
  async undo({ undo, projectId }) {
    return undoSteps(undo, async (s) => {
      if (!sameValue((await loadProject(projectId)).priceFormulaSettings || null, s.after)) throw conflict();
      await writeFormulas(projectId, s.before);
    });
  },
};

// ───────── 付款表 logo ─────────

const logoOf = p => ({ logoUrl: p.paymentDocSettings?.logoUrl || '', logoPath: p.paymentDocSettings?.logoPath || '' });
/** 舊檔保留不刪，復原時才找得回來 */
async function writeLogo(projectId, logo) {
  const project = await loadProject(projectId);
  await updateProjectSalesSettings(projectId, { paymentDocSettings: { ...(project.paymentDocSettings || {}), ...logo } });
}
async function imageFile(loadFile, id) {
  const file = await loadFile(id);
  if (!String(file?.type).startsWith('image/')) throw new Error('logo 請上傳圖片檔');
  if (file.size > 10 * 1024 * 1024) throw new Error('圖片檔案大小不能超過 10MB');
  return file;
}

const paymentLogo = {
  async prepare({ items, projectId, projectName, loadFile }) {
    const item = items[0];
    const before = logoOf(await loadProject(projectId));
    if (!item.remove && !item.file) throw new Error('請先上傳 logo 圖片，或指定移除');
    const file = item.remove ? null : await imageFile(loadFile, item.file);
    return {
      rows: [{
        key: 'logo', title: `${projectName || projectId} 付款表 logo`,
        fields: [show('logo', 'logo', before.logoUrl ? '已上傳' : '未上傳', item.remove ? '移除' : file.name)],
        blocked: item.remove && !before.logoUrl ? '目前沒有 logo' : undefined,
        data: { before, file: item.remove ? null : item.file },
      }],
    };
  },
  async execute({ rows, projectId, loadFile }) {
    return execute(rows, async (row) => {
      const { before, file } = row.data;
      if (!sameValue(logoOf(await loadProject(projectId)), before)) throw conflict();
      const after = file ? await uploadPaymentLogo(projectId, await convertImageToPng(await imageFile(loadFile, file))) : { logoUrl: '', logoPath: '' };
      await writeLogo(projectId, after);
      return { undo: { title: row.title, before, after }, text: file ? '建案 logo 已上傳' : '建案 logo 已移除' };
    });
  },
  async undo({ undo, projectId }) {
    return undoSteps(undo, async (s) => {
      if (!sameValue(logoOf(await loadProject(projectId)), s.after)) throw conflict();
      await writeLogo(projectId, s.before);
    });
  },
};

// ───────── 合約套印範本（改名、刪除、換 PDF；欄位座標在頁面調整） ─────────

const signature = t => JSON.stringify([t.name, t.pdfPath, t.pages || 0, t.removedPages || [], t.objects || []]);
async function pdfBytes(loadFile, id) {
  const file = await loadFile(id);
  if (file?.type !== 'application/pdf') throw new Error('請上傳 PDF 檔');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const pages = (await PDFDocument.load(bytes).catch(() => { throw new Error('無法讀取這個 PDF'); })).getPageCount();
  return { bytes, pages, name: file.name };
}
/** 換 PDF 後沿用原頁碼的欄位；超出新頁數的拿掉 */
const keptOn = (template, pages) => ({
  objects: (template.objects || []).filter(o => (o.page || 1) <= pages),
  removedPages: (template.removedPages || []).filter(n => n <= pages),
});

const printTemplate = {
  async prepare({ items, projectId, loadFile }) {
    const all = await listContractPrintTemplates(projectId);
    const warnings = [];
    let irreversible = false;
    const rows = await Promise.all(items.map(async (item) => {
      const found = all.filter(t => t.id === item.templateId || t.name === item.templateId);
      if (found.length !== 1) throw new Error(found.length ? `有多個「${item.templateId}」，請改用範本ID` : `找不到套印範本「${item.templateId}」，可用：${all.map(t => t.name).join('、') || '無'}`);
      const template = await getContractPrintTemplate(found[0].id);
      const { action } = item;
      const row = { key: `${action}:${template.id}`, title: template.name, data: { action, id: template.id, check: signature(template) } };
      if (action === 'rename') {
        const name = String(item.name || '').trim().slice(0, 80);
        if (!name) throw new Error('請提供新的範本名稱');
        return { ...row, data: { action, id: template.id, before: template.name, after: name }, fields: [field('name', '範本名稱', template.name, name, 'text', { editable: false })], blocked: name === template.name ? '名稱沒有變動' : undefined };
      }
      irreversible = true;
      if (action === 'delete') {
        warnings.push(`「${template.name}」連同 ${found[0].count} 個欄位設定與 PDF 一起刪除`);
        return { ...row, fields: [show('name', '套印範本', template.name, '刪除')] };
      }
      if (!item.file) throw new Error('請先上傳新的空白合約 PDF');
      const pdf = await pdfBytes(loadFile, item.file);
      const dropped = (template.objects || []).length - keptOn(template, pdf.pages).objects.length;
      warnings.push('欄位沿用原本的頁碼與座標，換完請開合約套印檢查位置');
      if (dropped) warnings.push(`「${template.name}」超出新頁數的 ${dropped} 個欄位會刪除`);
      return {
        ...row, data: { ...row.data, file: item.file },
        fields: [show('pdf', 'PDF', template.pdfName || '', pdf.name), show('pages', '總頁數', String(template.pages || 0), String(pdf.pages))],
      };
    }));
    return { rows, warnings, highRisk: irreversible || undefined, irreversible: irreversible || undefined };
  },
  async execute({ rows, loadFile, onProgress }) {
    return execute(rows, async (row) => {
      const { action, id, check, before, after, file } = row.data;
      const template = await getContractPrintTemplate(id).catch(() => { throw conflict(); });
      if (action === 'rename') {
        if (template.name !== before) throw conflict();
        await saveContractPrintTemplate(id, { name: after });
        return { undo: { title: row.title, id, before, after }, text: `已改名為「${after}」` };
      }
      if (signature(template) !== check) throw conflict();
      if (action === 'delete') {
        await deleteContractPrintTemplate(template);
        return { text: `已刪除套印範本「${row.title}」` };
      }
      const pdf = await pdfBytes(loadFile, file);
      await replaceContractPrintTemplatePdf(template, { bytes: pdf.bytes, pages: pdf.pages, ...keptOn(template, pdf.pages) });
      return { text: `「${row.title}」已換成 ${pdf.name}` };
    }, { onProgress });
  },
  async undo({ undo }) {
    return undoSteps(undo, async (s) => {
      if ((await getContractPrintTemplate(s.id)).name !== s.after) throw conflict();
      await saveContractPrintTemplate(s.id, { name: s.before });
    });
  },
};

// ───────── 實價登錄建案預設的土地／車位清單 ─────────

const LISTS = {
  land: { key: 'landDefaults', label: '土地', schema: LAND_DATA_SCHEMA, empty: buildEmptyLandRow },
  car: { key: 'carDefaults', label: '車位', schema: CAR_DATA_SCHEMA, empty: () => ({ ...buildEmptyCarRow(), car_type: '1', car_typec: '坡道平面' }) },
};
const rowText = (list, row) => (row ? list.schema.filter(f => row[f.key]).map(f => `${f.label.replace(/ \(.*\)$/, '')} ${row[f.key]}`).join('、') || '（空白）' : null);

/** 畫面上的下拉與連動：名稱帶代碼，未列出的選項擋下 */
function setValue(list, row, key, raw) {
  const spec = list.schema.find(f => f.key === key || f.label === key);
  if (!spec) throw new Error(`${list.label}資料沒有欄位「${key}」，可用：${list.schema.map(f => `${f.key}(${f.label})`).join('、')}`);
  const value = String(raw ?? '').trim();
  const codeKey = spec.codeKey || CAR_NAME_TO_CODE[spec.key];
  if (spec.type === 'select' || codeKey) {
    const options = spec.options || list.schema.find(f => f.key === codeKey).options;
    const byName = !spec.options || spec.codeKey;
    const hit = options.find(o => o.label === value || o.value === value);
    if (value && !hit) throw new Error(`${spec.label}只能是 ${options.map(o => o.label).join('、')}`);
    row[spec.key] = hit ? (byName ? hit.label : hit.value) : '';
    if (codeKey) row[codeKey] = hit ? (spec.codeKey ? hit.code : hit.value) : '';
    if (!spec.codeKey && spec.options) {
      const nameKey = Object.keys(CAR_NAME_TO_CODE).find(k => CAR_NAME_TO_CODE[k] === spec.key);
      if (nameKey) row[nameKey] = hit?.label || '';
    }
    if (row.car_type !== undefined && row.car_type !== '7') row.car_typeText = '';
    return;
  }
  row[spec.key] = value;
}

/** 縣市、鄉鎮、段小段以名稱輸入時補上代碼（與土地編輯器的連動相同） */
async function fillLandCodes(row, warnings) {
  const plain = v => String(v || '').replace(/台/g, '臺');
  if (row.land_x45c) {
    const city = CITIES.find(c => plain(c.name) === plain(row.land_x45c));
    if (!city) throw new Error(`沒有「${row.land_x45c}」這個縣市`);
    Object.assign(row, { land_x45: city.code, land_x45c: city.name });
  }
  if (row.land_x46c) {
    const town = getTownsByCity(row.land_x45).find(t => plain(t.name) === plain(row.land_x46c));
    if (!town) throw new Error(`「${row.land_x45c || '未指定縣市'}」沒有「${row.land_x46c}」這個鄉鎮區`);
    Object.assign(row, { land_x46: town.code, land_x46c: town.name });
  }
  if (row.land_x48c && !row.land_x48 && row.land_x45 && row.land_x46) {
    const sections = await fetchLandSections(row.land_x45, row.land_x46).catch(() => []);
    row.land_x48 = sections.find(s => s.section === row.land_x48c)?.sectCode || '';
    if (!row.land_x48) warnings.push(`查不到段小段「${row.land_x48c}」的代碼，請到設定頁確認`);
  }
}

const realPriceList = {
  async prepare({ items, projectId }) {
    const settings = await loadProjectRealPriceReport(projectId);
    const warnings = [];
    const rows = [];
    for (const [name, list] of Object.entries(LISTS)) {
      const wanted = items.filter(i => i.list === name);
      if (!wanted.length) continue;
      const before = settings[list.key] || [];
      const next = before.map(r => ({ ...list.empty(), ...r }));
      const removed = new Set();
      const added = [];
      for (const item of wanted) {
        const position = Number(item.index) - 1;
        if (item.action !== 'add' && !before[position]) throw new Error(`${list.label}清單只有 ${before.length} 筆，沒有第 ${item.index ?? '?'} 筆`);
        if (item.action === 'delete') { removed.add(position); continue; }
        const row = item.action === 'add' ? list.empty() : next[position];
        const old = { ...row };
        for (const v of item.values || []) setValue(list, row, v.key, v.value);
        if (name === 'land') {
          // 換縣市或鄉鎮時，下層的舊代碼與名稱清掉
          const given = new Set((item.values || []).map(v => list.schema.find(f => f.key === v.key || f.label === v.key)?.key));
          if (row.land_x45c !== old.land_x45c) for (const k of ['land_x46', 'land_x46c', 'land_x48', 'land_x48c']) if (!given.has(k)) row[k] = '';
          if (row.land_x46c !== old.land_x46c) for (const k of ['land_x48', 'land_x48c']) if (!given.has(k)) row[k] = '';
          if (row.land_x48c !== old.land_x48c && !given.has('land_x48')) row.land_x48 = '';
          await fillLandCodes(row, warnings);
        }
        if (item.action === 'add') added.push(row);
      }
      const after = [...next.filter((_, i) => !removed.has(i)), ...added];
      const fields = [];
      before.forEach((r, i) => {
        if (removed.has(i)) fields.push(show(`del${i}`, `第 ${i + 1} 筆`, rowText(list, r), '刪除'));
        else if (!sameValue({ ...list.empty(), ...r }, next[i])) fields.push(show(`row${i}`, `第 ${i + 1} 筆`, rowText(list, r), rowText(list, next[i])));
      });
      added.forEach((r, i) => fields.push(show(`add${i}`, `新增 ${i + 1}`, null, rowText(list, r))));
      rows.push({ key: list.key, title: `實價登錄預設${list.label}清單`, fields, blocked: fields.length ? undefined : '內容沒有變動', data: { key: list.key, before, after } });
    }
    return { rows, warnings };
  },
  async execute({ rows, projectId, user }) {
    return execute(rows, async (row) => {
      const { key, before, after } = row.data;
      const settings = await loadProjectRealPriceReport(projectId);
      if (!sameValue(settings[key], before)) throw conflict();
      await saveProjectRealPriceReport(projectId, { ...settings, [key]: after }, user?.name || '');
      return { undo: { title: row.title, key, before, after } };
    });
  },
  async undo({ undo, projectId, user }) {
    return undoSteps(undo, async (s) => {
      const settings = await loadProjectRealPriceReport(projectId);
      if (!sameValue(settings[s.key], s.after)) throw conflict();
      await saveProjectRealPriceReport(projectId, { ...settings, [s.key]: s.before }, user?.name || '');
    });
  },
};

// ───────── 官方 LINE 帳號移除（連接需要金鑰，只在頁面做） ─────────

const removeLine = {
  async prepare({ projectId, projectName }) {
    const { account } = await staffBindingCall('account', projectId);
    const bound = account?.boundCount || 0;
    return {
      rows: [{
        key: 'account', title: `${projectName || projectId} 官方 LINE`,
        fields: [show('account', '帳號', account?.displayName || null, '移除')],
        blocked: account ? undefined : '本建案沒有連接官方 LINE', data: { displayName: account?.displayName, bound },
      }],
      warnings: [...(bound ? [`已綁定的 ${bound} 戶會失效`] : []), '移除後要重新貼上金鑰才能接回'],
      highRisk: true, irreversible: true,
    };
  },
  async execute({ rows, projectId }) {
    return execute(rows, async (row) => {
      const { account } = await staffBindingCall('account', projectId);
      if (!account || account.displayName !== row.data.displayName || (account.boundCount || 0) !== row.data.bound) throw conflict();
      await staffBindingCall('accountRemove', projectId);
      return { text: `已移除「${account.displayName}」` };
    });
  },
};

export default {
  'finance.update_price_formula': priceFormula,
  'finance.update_payment_logo': paymentLogo,
  'finance.manage_contract_print_template': printTemplate,
  'finance.update_real_price_list': realPriceList,
  'finance.remove_official_line': removeLine,
};
