// 實價登錄建案預設值、試算表同步、合約製作資料範本
import { loadProjectRealPriceReport, saveProjectRealPriceReport } from '@/composables/useRealPriceReport';
import {
  getProjectSettings, syncSalesHouseholdsToSheet, syncCancelledPurchasesToSheet,
  fetchContractDocTemplates, setContractDocTemplate, deleteContractDocTemplate,
} from '@/api';
import { buildDefaultContractDocConfig } from '@/utils/contractDocDefaults';
import { sameValue } from '../../registry';
import { field, conflict, execute, undoSteps } from './common';

// ───────── 實價登錄建案預設值 ─────────

const SECTIONS = { mainDefaults: '主檔', buildDefaults: '建物', signDefaults: '簽約' };

const realPrice = {
  async prepare({ items, projectId }) {
    const settings = await loadProjectRealPriceReport(projectId);
    const rows = items.map((item) => {
      const section = settings[item.section] || {};
      if (!(item.key in section)) throw new Error(`${SECTIONS[item.section]}沒有欄位「${item.key}」，可用：${Object.keys(section).join('、')}`);
      const before = section[item.key];
      if (before && typeof before === 'object') throw new Error(`「${item.key}」是清單欄位，請用 finance.update_real_price_list`);
      const after = typeof before === 'number' ? Number(item.value) : typeof before === 'boolean' ? ['true', '是'].includes(item.value) : item.value;
      return {
        key: `${item.section}.${item.key}`, title: `${SECTIONS[item.section]} ${item.key}`,
        fields: [field('value', item.key, before, after, typeof before === 'boolean' ? 'boolean' : typeof before === 'number' ? 'number' : 'text')],
        blocked: sameValue(before, after) ? '內容沒有變動' : undefined, data: { section: item.section, key: item.key },
      };
    });
    return { rows };
  },
  async execute({ rows, projectId, user }) {
    const settings = await loadProjectRealPriceReport(projectId);
    const changed = [];
    const out = await execute(rows, async (row) => {
      const { section, key } = row.data;
      const { before, after } = row.fields[0];
      if (!sameValue(settings[section]?.[key], before)) throw conflict();
      settings[section][key] = after;
      changed.push({ section, key, before, after });
      return {};
    });
    if (changed.length) {
      await saveProjectRealPriceReport(projectId, settings, user?.name || '');
      out.undo = { steps: [{ title: '實價登錄設定', changed }] };
    }
    return out;
  },
  async undo({ undo, projectId, user }) {
    return undoSteps(undo, async (s) => {
      const settings = await loadProjectRealPriceReport(projectId);
      if (s.changed.some(c => !sameValue(settings[c.section]?.[c.key], c.after))) throw conflict();
      for (const c of s.changed) settings[c.section][c.key] = c.before;
      await saveProjectRealPriceReport(projectId, settings, user?.name || '');
    });
  },
};

// ───────── 試算表同步（整張覆寫，並啟用即時同步） ─────────

const SHEET = { sales: '銷控資料', cancelled: '退戶資料' };
const sheetId = url => String(url || '').match(/\/d\/([a-zA-Z0-9-_]+)/)?.[1] || String(url || '').trim();

const sheetSync = {
  async prepare({ items, projectId }) {
    const project = await getProjectSettings(projectId);
    let changed = false;
    const rows = items.map((item) => {
      const saved = item.kind === 'cancelled' ? project.cancelledSyncConfig || {} : { spreadsheetId: project.salesSheetId, sheetName: project.salesSheetTabName };
      const id = sheetId(item.url) || saved.spreadsheetId;
      const sheetName = item.sheetName || saved.sheetName;
      if (!id || !sheetName) throw new Error('請提供試算表網址與工作表名稱');
      if (id !== saved.spreadsheetId) changed = true;
      return {
        key: item.kind, title: `同步${SHEET[item.kind]}到試算表`,
        fields: [field('sheet', '目標工作表', saved.spreadsheetId ? `${saved.spreadsheetId}／${saved.sheetName || ''}` : null, `https://docs.google.com/spreadsheets/d/${id}（${sheetName}）`, 'text', { editable: false })],
        data: { kind: item.kind, spreadsheetId: id, sheetName },
      };
    });
    return { rows, warnings: [...(changed ? ['目標試算表與目前設定不同，全部銷控資料（含買方個資）會寫到新的試算表，請確認網址'] : []), '工作表內容會被整批覆寫，之後資料異動即時同步；無法復原'], highRisk: true, irreversible: true };
  },
  async execute({ rows, projectId, onProgress }) {
    return execute(rows, async (row) => {
      const { kind, spreadsheetId, sheetName } = row.data;
      const res = await (kind === 'cancelled' ? syncCancelledPurchasesToSheet : syncSalesHouseholdsToSheet)({ projectId, spreadsheetId, sheetName });
      if (res.status !== 'success') throw new Error(res.message || '同步失敗');
      return { text: `${SHEET[kind]}已同步 ${res.count} 筆` };
    }, { onProgress });
  },
};

// ───────── 合約製作資料範本（全域） ─────────

const findTemplate = async id => (await fetchContractDocTemplates()).find(t => t.id === id);
const signature = t => JSON.stringify([t.name, t.description || '', t.config || {}]);
const payload = (t, changes = {}) => ({ name: t.name, description: t.description || '', config: JSON.parse(JSON.stringify(t.config || {})), createdAt: t.createdAt || new Date(), ...changes });
const newId = () => `tpl_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

const docTemplate = {
  async prepare({ items }) {
    const all = await fetchContractDocTemplates();
    const rows = items.map((item, i) => {
      const { action } = item;
      const source = action === 'create' ? null : all.find(t => t.id === item.templateId || t.name === item.templateId);
      if (action !== 'create' && !source) throw new Error('找不到範本，請先查詢範本清單');
      if (action === 'delete') {
        return { key: source.id, title: source.name, fields: [field('name', '範本', source.name, '刪除', 'text', { editable: false })], data: { action, id: source.id, check: signature(source) } };
      }
      const name = item.name || (action === 'copy' ? `${source.name} (複製)` : source?.name);
      if (!name) throw new Error('請提供範本名稱');
      const fields = [field('name', '範本名稱', action === 'rename' ? source.name : null, name)];
      const description = item.description ?? source?.description ?? '';
      fields.push(field('description', '描述', action === 'rename' ? source.description || '' : null, description));
      return { key: `${action}:${source?.id || i}`, title: name, subtitle: action === 'copy' ? `複製自 ${source.name}` : action === 'create' ? '以預設內容建立' : '', fields, data: { action, id: source?.id || null } };
    });
    return { rows, highRisk: items.some(i => i.action === 'delete') || undefined };
  },
  async execute({ rows }) {
    return execute(rows, async (row) => {
      const { action, id, check } = row.data;
      const source = id ? await findTemplate(id) : null;
      if (action !== 'create' && !source) throw conflict();
      if (action === 'delete') {
        if (signature(source) !== check) throw conflict();
        await deleteContractDocTemplate(id);
        return { undo: { title: row.title, action, id, data: payload(source, { createdAt: undefined }) }, text: `已刪除範本「${row.title}」` };
      }
      const values = Object.fromEntries(row.fields.map(f => [f.key, f.after ?? '']));
      if (action === 'rename') {
        if (row.fields.some(f => !sameValue(source[f.key], f.before))) throw conflict();
        await setContractDocTemplate(id, payload(source, values));
        return { undo: { title: row.title, action, id, before: { name: source.name, description: source.description || '' }, after: values }, text: `已更新範本「${values.name}」` };
      }
      let config = source?.config;
      if (action === 'create') { config = buildDefaultContractDocConfig(null); delete config.projectId; }
      const createdId = newId();
      await setContractDocTemplate(createdId, payload({ config }, values));
      return { undo: { title: row.title, action, id: createdId, check: signature(await findTemplate(createdId)) }, text: `已建立範本「${values.name}」` };
    });
  },
  async undo({ undo }) {
    return undoSteps(undo, async (s) => {
      const current = await findTemplate(s.id);
      if (s.action === 'delete') {
        if (current) throw conflict();
        return setContractDocTemplate(s.id, { ...s.data, createdAt: new Date() });
      }
      if (!current) throw conflict();
      if (s.action === 'rename') {
        if (!sameValue(current.name, s.after.name) || !sameValue(current.description, s.after.description)) throw conflict();
        return setContractDocTemplate(s.id, payload(current, s.before));
      }
      if (signature(current) !== s.check) throw conflict();
      return deleteContractDocTemplate(s.id);
    });
  },
};

export default {
  'finance.update_real_price_settings': realPrice,
  'finance.sync_sheet': sheetSync,
  'finance.manage_contract_doc_template': docTemplate,
};
