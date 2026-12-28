// 專案服務與其報價單（限超級管理員，與訂閱管理頁相同）；訂閱的報價單在 admin.save_subscription_quote
import { collection, getDocs } from 'firebase/firestore';
import { db } from '@/firebase';
import {
  saveServiceProject, deleteServiceProject, saveSubscriptionFields, addSubscriptionFollowup, fetchSubscriptionQuoteSettings,
  SERVICE_PROJECTS,
} from '@/api';
import { createCycle, legacyToCycles, resolveDueDates } from '@/utils/subscriptionPipeline';
import { newQuote, mergeQuoteSettings, QUOTE_TITLES } from '@/components/subscription/quoteDefaults';
import { applyQuote, assignQuoteNo, quoteLogText } from '@/services/sales/quoteSave';
import { runRows, sameValue, describeRow, changedFields } from '../../registry';
import { readDoc, values, assertUnchanged, undoEach } from './common';

const clone = v => (v === undefined ? null : JSON.parse(JSON.stringify(v)));
const allOf = async name => (await getDocs(collection(db, name))).docs.map(d => ({ id: d.id, ...d.data() }));

async function findService(id) {
  const data = await readDoc(SERVICE_PROJECTS, id);
  if (!data) throw new Error('查無這個專案服務（訂閱的報價單請用儲存訂閱報價單）');
  return data;
}

// ---- 專案服務基本資料 ----
const SERVICE_FIELDS = {
  serviceName: ['服務名稱', 'text'], projectName: ['建案名稱', 'text'], billToName: ['公司名稱', 'text'], billToTaxId: ['統編', 'text'],
  contactName: ['聯絡人', 'text'], contactPhone: ['電話', 'text'], contactEmail: ['Email', 'text'], remarks: ['備註', 'textarea'],
};
const serviceValues = d => ({
  serviceName: d?.serviceName || null, projectName: d?.projectName || null, billToName: d?.billTo?.name || null, billToTaxId: d?.billTo?.taxId || null,
  contactName: d?.contactName || null, contactPhone: d?.contactPhone || null, contactEmail: d?.contactEmail || null, remarks: d?.remarks || null,
});

async function projectIdOf(name) {
  if (!name) return '';
  const project = (await allOf('projects')).find(p => p.name === name);
  if (project) return project.id;
  return (await allOf('subscriptions')).find(s => s.projectName === name && s.projectId)?.projectId || '';
}

async function servicePayload(v) {
  const t = k => String(v[k] || '').trim();
  if (!t('serviceName')) throw new Error('請填寫服務名稱');
  if (t('contactEmail') && !/^\S+@\S+\.\S+$/.test(t('contactEmail'))) throw new Error('Email 格式不正確');
  return {
    kind: 'service', serviceName: t('serviceName'), projectName: t('projectName'), projectId: await projectIdOf(t('projectName')),
    billTo: { name: t('billToName'), taxId: t('billToTaxId') }, contactName: t('contactName'), contactPhone: t('contactPhone'), contactEmail: t('contactEmail'), remarks: v.remarks || '',
  };
}

const saveService = {
  async prepare({ items }) {
    const item = items[0];
    const current = item.caseId ? await readDoc(SERVICE_PROJECTS, item.caseId) : null;
    if (item.caseId && !current) throw new Error('查無這個專案服務');
    const before = serviceValues(current);
    const fields = Object.entries(SERVICE_FIELDS).map(([key, [label, type]]) => ({ key, label, type, before: before[key], after: item[key] !== undefined ? item[key] : before[key] }));
    return { rows: [{ key: current?.id || `SVC-${Date.now()}`, title: current?.serviceName || item.serviceName || '新專案服務', data: { isNew: !current }, fields }] };
  },
  async execute({ rows, user }) {
    let undo;
    const { applied, failed } = await runRows(rows, async row => {
      const current = await readDoc(SERVICE_PROJECTS, row.key);
      if (row.data.isNew ? current : !current) throw new Error('資料已被其他人修改');
      if (current) assertUnchanged(row, serviceValues(current));
      const data = await servicePayload(values(row));
      if (!current) {
        Object.assign(data, { attachments: [], cycles: [createCycle(1, 'service')], quoteSeed: null, createdAt: new Date().toISOString(), createdBy: user.key, createdByName: user.name });
      }
      await saveServiceProject(row.key, data, user.key);
      undo = [{ title: row.title, id: row.key, isNew: !current, before: current ? Object.fromEntries(Object.keys(data).map(k => [k, clone(current[k])])) : null, after: serviceValues(data) }];
      return current ? describeRow(row) : `已新增專案服務「${data.serviceName}」（編號 ${row.key}）`;
    });
    return { applied, failed, ...(undo ? { undo } : {}) };
  },
  async undo({ undo, user }) {
    return undoEach(undo, async ({ id, isNew, before, after }) => {
      const current = await readDoc(SERVICE_PROJECTS, id);
      if (!current || !sameValue(serviceValues(current), after)) throw new Error('之後又被修改過');
      if (!isNew) return saveServiceProject(id, before, user.key);
      if ((current.cycles || []).some(c => c.quote)) throw new Error('已經開了報價單，未刪除');
      return deleteServiceProject(id, user.key);
    });
  },
};

// ---- 報價單 ----
const NEWLINE = '⏎';
const itemLines = items => (items || []).map(i => [i.name || '', i.amount ?? 0, String(i.desc || '').replace(/\n/g, NEWLINE)].join('｜')).join('\n') || null;
const parseLines = text => String(text || '').split('\n').filter(l => l.trim()).map(line => {
  const [name, amount, desc] = line.split(/[｜|]/);
  const n = Number(String(amount ?? '0').replace(/,/g, ''));
  if (!Number.isFinite(n)) throw new Error(`品項金額格式錯誤：${line}`);
  return { name: name.trim(), desc: String(desc || '').split(NEWLINE).join('\n'), amount: n };
});

const quoteValues = q => ({
  title: q.title || QUOTE_TITLES[0], no: q.no || null, date: q.date || null, validDays: q.validDays ?? null,
  billToName: q.billTo?.name || null, billToTaxId: q.billTo?.taxId || null, contactName: q.billTo?.contactName || null, phone: q.billTo?.phone || null,
  items: itemLines(q.items), discountedTotal: q.discountedTotal || 0, notes: q.notes || null,
});
const QUOTE_FIELDS = {
  title: ['標題', 'select'], no: ['編號（空白自動取號）', 'text'], date: ['日期', 'date'], validDays: ['有效天數', 'number'],
  billToName: ['公司名稱', 'text'], billToTaxId: ['統編', 'text'], contactName: ['聯絡人', 'text'], phone: ['電話', 'text'],
  items: ['品項（每行：名稱｜金額｜說明）', 'textarea'], discountedTotal: ['優惠總價', 'number'], notes: ['備註說明', 'textarea'],
};

const casesOf = async () => [...await allOf('subscriptions'), ...await allOf(SERVICE_PROJECTS)];
const cyclesOf = sub => legacyToCycles(sub) || [];

const saveQuote = {
  async prepare({ items }) {
    const item = items[0];
    const sub = await findService(item.caseId);
    const cycles = cyclesOf(sub);
    const cycle = item.cycleNo ? cycles.find(c => c.no === item.cycleNo) : cycles[cycles.length - 1];
    if (!cycle) throw new Error('這個案件沒有可開報價的輪次，請到訂閱管理操作');
    if (cycle.lost) throw new Error('這一輪已標記未成交');
    const settings = mergeQuoteSettings(await fetchSubscriptionQuoteSettings());
    const base = cycle.quote || newQuote(sub, settings, cycles.find(c => c.no === cycle.no - 1)?.quote || null);
    const before = cycle.quote ? quoteValues(cycle.quote) : {};
    const draft = quoteValues(base);
    const fields = Object.entries(QUOTE_FIELDS).map(([key, [label, type]]) => ({
      key, label, type, ...(key === 'title' ? { options: QUOTE_TITLES } : {}),
      before: before[key] ?? null, after: item[key] === undefined ? draft[key] : key === 'items' ? itemLines(item.items) : item[key],
    }));
    return { rows: [{ key: item.caseId, title: `${sub.serviceName}（第 ${cycle.no} 輪）`, data: { cycleId: cycle.id, before: JSON.stringify(cycle.quote || null), draft: JSON.stringify(base) }, fields }] };
  },
  async execute({ rows, user }) {
    let undo;
    const { applied, failed } = await runRows(rows, async row => {
      const sub = await findService(row.key);
      const cycles = cyclesOf(sub);
      const cycle = cycles.find(c => c.id === row.data.cycleId);
      if (!cycle || JSON.stringify(cycle.quote || null) !== row.data.before) throw new Error('報價單已被其他人修改');
      const before = cycle.quote;
      const v = values(row);
      const draft = JSON.parse(row.data.draft);
      const changedItems = changedFields(row).some(f => f.key === 'items');
      const next = {
        ...draft, title: v.title, no: String(v.no || '').trim(), date: v.date, validDays: Number(v.validDays) || 0,
        billTo: { ...draft.billTo, name: v.billToName || '', taxId: v.billToTaxId || '', contactName: v.contactName || '', phone: v.phone || '' },
        items: before && !changedItems ? draft.items : parseLines(v.items), discountedTotal: Number(v.discountedTotal) || 0, notes: v.notes || '',
      };
      // 已存過 PDF 的版本被修改 → 新版號（與報價單編輯器相同）
      if (before && before.pdfVersion > 0 && before.pdfVersion === before.version) next.version = before.version + 1;
      const takenNos = (await casesOf()).flatMap(s => (s.cycles || []).filter(c => c.quote?.no && !(s.id === row.key && c.id === cycle.id)).map(c => c.quote.no));
      const quote = await assignQuoteNo(next, takenNos);
      const newCycles = clone(cycles.map(c => (c.id === cycle.id ? applyQuote(clone(c), quote) : c)).map(c => resolveDueDates(c, {}).cycle));
      const extra = sub.quoteSeed ? { quoteSeed: null } : {};
      await saveSubscriptionFields(row.key, { cycles: newCycles, billTo: { ...quote.billTo }, ...extra }, user.key, SERVICE_PROJECTS);
      const log = quoteLogText(before, quote, n => `$${Number(n).toLocaleString()}`);
      if (log) await addSubscriptionFollowup(row.key, { type: '系統', content: log, cycleNo: cycle.no, createdBy: user.key, createdByName: user.name }, SERVICE_PROJECTS);
      undo = [{ title: row.title, id: row.key, cycleId: cycle.id, after: JSON.stringify(quote), before: { cycles: clone(sub.cycles || []), billTo: clone(sub.billTo), ...(sub.quoteSeed ? { quoteSeed: clone(sub.quoteSeed) } : {}) } }];
      return `${row.title}：${quote.title} ${quote.no} v${quote.version} 已儲存`;
    });
    return { applied, failed, ...(undo ? { undo } : {}) };
  },
  async undo({ undo, user }) {
    return undoEach(undo, async ({ id, cycleId, before, after }) => {
      const sub = await readDoc(SERVICE_PROJECTS, id);
      const quote = (sub?.cycles || []).find(c => c.id === cycleId)?.quote;
      if (!quote || !sameValue(quote, JSON.parse(after))) throw new Error('之後又被修改過');
      await saveSubscriptionFields(id, before, user.key, SERVICE_PROJECTS);
    });
  },
};

export default { 'sales.save_service_project': saveService, 'sales.save_case_quote': saveQuote };
