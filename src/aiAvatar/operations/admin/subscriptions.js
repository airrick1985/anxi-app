// 訂閱管理（僅超級管理員）。寫入沿用訂閱管理頁與跟進流程抽屜的函式。
import {
  fetchAllSubscriptions, fetchMasterDataForSubscriptionForm, addSubscription, deleteSubscription, saveSubscriptionFields,
  ensureSubscriptionProject, addSubscriptionFollowup, fetchSubscriptionFollowups, deleteSubscriptionFollowup,
  uploadSubscriptionFile, uploadSalesImage, updateProjectSalesSettings, fetchSubscriptionQuoteSettings,
  fetchEarliestValidAppointmentDates, allocateQuoteSeq, reserveQuoteSeq,
} from '@/api';
import {
  legacyToCycles, createCycle, createInstallment, canOperate, canUndo, canMarkLost, isClosed, resolveDueDates,
  quoteTotals, taiwanToday, addDays, addMonths, STEP_LABELS, INSTALLMENT_STEP_KEYS,
} from '@/utils/subscriptionPipeline';
import { newQuote, mergeQuoteSettings } from '@/components/subscription/quoteDefaults';
import { applyQuote, assignQuoteNo, quoteLogText } from '@/services/sales/quoteSave';
import { activationFields, nextStepValue, putStep, resetStep, stepLogText, projectIdError, projectIdSiblings } from '@/services/admin/subscriptionFlow.js';
import { runRows, sameValue, changedFields } from '../../registry.js';
import { str, clone, conflict, after, field, info, assertSuper, attachmentNames, loadFiles } from './common.js';

async function loadAll(user) {
  assertSuper(user);
  const [subs, master] = await Promise.all([fetchAllSubscriptions(user.key), fetchMasterDataForSubscriptionForm(user.key)]);
  return { subs, projects: master.projects };
}
function findSub(subs, id) {
  const sub = subs.find(s => s.id === id);
  if (!sub) throw new Error(`找不到訂閱：${id}`);
  return sub;
}
const getSub = async (user, id) => findSub((await loadAll(user)).subs, id);
const titleOf = s => `${s.projectName || ''}・${s.systemFunction || ''}`;

/** 與訂閱管理頁相同：沒有任何紀錄的訂閱給固定 id 的第 1 輪 */
function cyclesOf(sub) {
  const cycles = legacyToCycles(sub);
  return clone(cycles.length ? cycles : [{ ...createCycle(1), id: 'CYC-1' }]);
}
function pickCycle(cycles, no) {
  const cycle = no ? cycles.find(c => c.no === Number(no)) : cycles[cycles.length - 1];
  if (!cycle) throw new Error(`沒有第 ${no} 輪`);
  return cycle;
}
const snapshot = sub => JSON.stringify(sub.cycles || null);
const replaceCycle = (cycles, cycle) => cycles.map(c => (c.id === cycle.id ? cycle : c));
const pathPrefix = (sub, no) => `subscriptions/${sub.projectId || 'misc'}/${sub.id}/c${no || 1}`;

async function upload(loadFile, ids, prefix, projectId) {
  const list = [];
  for (const file of await loadFiles(loadFile, ids)) {
    list.push(await uploadSubscriptionFile(file, file.name, `${prefix}/${Date.now()}_${file.name.replace(/[^\w.\-]/g, '_')}`, projectId));
  }
  return list;
}

async function contextOf(sub) {
  const dates = await fetchEarliestValidAppointmentDates([sub.projectId]);
  return { firstAppointmentDate: dates[sub.projectId] || '' };
}

async function systemLog(user, id, content, cycleNo) {
  if (content) await addSubscriptionFollowup(id, { type: '系統', content, cycleNo: cycleNo || null, createdBy: user.key, createdByName: user.name });
}

const FLOW_KEYS = ['cycles', 'startDate', 'endDate', 'userLimitTiers', 'projectId', 'billTo', 'quoteSeed'];
const EMPTY = { cycles: [], startDate: '', endDate: '', userLimitTiers: [], projectId: '', billTo: { name: '', taxId: '' }, quoteSeed: null };

/** 寫入輪次並記錄復原資料 */
async function persist({ user, sub, cycles, extra = {}, log = '', cycleNo, ctx }) {
  const patch = { cycles: clone(cycles.map(c => resolveDueDates(c, ctx).cycle)), ...extra };
  const before = Object.fromEntries(FLOW_KEYS.filter(k => k in patch).map(k => [k, clone(sub[k] ?? EMPTY[k])]));
  await saveSubscriptionFields(sub.id, patch, user.key);
  await systemLog(user, sub.id, log, cycleNo);
  return { id: sub.id, before, after: JSON.stringify(patch.cycles) };
}

/**
 * 流程類操作的共同外框：同一張卡對同一訂閱的多筆依序套用。
 * apply(row, sub, ctx) 回傳 { cycles, extra, log, cycleNo, note }
 */
async function runFlow({ rows, user, onProgress }, apply) {
  const written = new Map();
  const { applied, failed, done } = await runRows(rows, async row => {
    const sub = await getSub(user, row.data.id);
    if (snapshot(sub) !== row.data.snapshot && snapshot(sub) !== written.get(sub.id)) throw conflict();
    const ctx = await contextOf(sub);
    const result = await apply(row, sub, ctx);
    row.data.undo = await persist({ user, sub, ctx, ...result });
    written.set(sub.id, row.data.undo.after);
    await result.finish?.();
    if (result.siblings) row.data.undo.siblings = result.siblings;
    return `${row.title}：${result.note}`;
  }, { onProgress });
  return { applied, failed, undo: done.length ? done.map(({ row }) => row.data.undo) : null };
}

async function undoFlow({ undo, user }) {
  // 同一訂閱多筆時只檢查最後一次寫入的結果
  const last = new Map(undo.map(u => [u.id, u.after]));
  for (const [id, value] of last) {
    if (snapshot(await getSub(user, id)) !== value) return { ok: false, message: '訂閱流程之後又被修改過，未復原' };
  }
  for (const u of [...undo].reverse()) {
    await saveSubscriptionFields(u.id, u.before, user.key);
    for (const id of u.siblings || []) await saveSubscriptionFields(id, { projectId: '' }, user.key);
    await systemLog(user, u.id, '復原上一步操作');
  }
  return { ok: true };
}

// ------------------------------------------------------------------
// 流程步驟
// ------------------------------------------------------------------
const STEP_KEY = { 報價: 'quote', 回簽: 'signed', 啟用: 'activated', 開票: 'invoice', 送件: 'submitted', 兌現: 'cashed' };
const DATE_LABEL = { quote: '報價日期', signed: '回簽日期', invoice: '發票日期', submitted: '送件日期', cashed: '兌現日期' };
const STEP_FIELDS = {
  activated: [['startDate', '啟用日', 'date'], ['endDate', '停用日', 'date'], ['userCount', '使用人數', 'number']],
  invoice: [['invoiceNo', '發票號碼', 'text'], ['invoiceAmount', '發票金額', 'number']],
  submitted: [['expectedPayDate', '預計撥款日', 'date']],
  cashed: [['method', '收款方式', 'select', ['匯款', '支票', '現金']], ['chequeNo', '支票號碼', 'text'], ['chequeDueDate', '票期', 'date'], ['receivedAmount', '實收金額', 'number']],
};
const NUMBERS = ['userCount', 'invoiceAmount', 'receivedAmount'];

/** 找出步驟與可否操作；cycle 為目前（或同卡前幾筆套用後）的狀態 */
function locate(cycle, item) {
  const stepKey = STEP_KEY[item.step];
  let inst = null;
  if (INSTALLMENT_STEP_KEYS.includes(stepKey)) {
    inst = cycle.installments.find(i => i.no === Number(item.installmentNo));
    if (!inst) throw new Error('請指定期數');
  }
  const step = inst ? inst.steps[stepKey] : cycle.steps[stepKey];
  if (!step) throw new Error(`這一輪沒有「${item.step}」步驟`);
  const skipped = step.status === 'skipped';
  if (item.action === '撤銷') {
    if (!isClosed(step) || !canUndo(cycle, stepKey, inst)) throw new Error(`目前不能撤銷「${item.step}」`);
  } else if (item.action === '編輯') {
    if (!isClosed(step)) throw new Error(`「${item.step}」尚未完成，無法編輯`);
  } else if (!(item.action === '完成' && skipped) && (isClosed(step) || !canOperate(cycle, stepKey, inst))) {
    throw new Error(`目前不能${item.action}「${item.step}」，請確認前面的步驟`);
  }
  return { stepKey, inst, step, mode: item.action === '完成' && skipped ? 'backfill' : item.action };
}

/** 表單預設值與訂閱管理頁的步驟視窗相同 */
function stepForm(cycles, cycle, sub, item, { stepKey, inst, step }) {
  const filling = item.action === '完成';
  const values = { date: step.date || '', note: step.note || '' };
  for (const [key, , type] of STEP_FIELDS[stepKey] || []) values[key] = step[key] ?? (type === 'number' ? 0 : '');
  if (filling) {
    if (!values.date) values.date = stepKey === 'quote' && cycle.quote ? cycle.quote.date : taiwanToday();
    if (stepKey === 'activated') {
      if (!values.startDate) values.startDate = item.startDate || taiwanToday();
      if (!values.endDate) values.endDate = addDays(addMonths(values.startDate, 12), -1);
      if (!values.userCount) values.userCount = cycles.filter(c => c.no < cycle.no && c.steps.activated?.userCount).pop()?.steps.activated.userCount || 0;
    }
    if (stepKey === 'invoice' && !values.invoiceAmount) values.invoiceAmount = Number(inst.amount) || 0;
    if (stepKey === 'cashed' && !values.receivedAmount) values.receivedAmount = Number(inst.amount) || 0;
  }
  return values;
}

function stepFields(cycles, cycle, sub, item, found) {
  const { stepKey, step } = found;
  const fields = [info('step', '步驟', `${item.action}「${item.step}」${found.inst ? ` · ${found.inst.label}` : ''}`)];
  if (item.action === '撤銷') return fields;
  if (item.action === '略過') return [...fields, field('skipReason', '略過原因', 'text', step.skipReason || null, item.skipReason || '', { required: true })];
  const form = stepForm(cycles, cycle, sub, item, found);
  const before = key => (item.action === '編輯' ? step[key] ?? null : null);
  const add = (key, label, type, options) => fields.push(field(key, label, type, before(key), item[key] ?? form[key] ?? null, options ? { options } : {}));
  if (stepKey !== 'activated') add('date', DATE_LABEL[stepKey], 'date');
  for (const [key, label, type, options] of STEP_FIELDS[stepKey] || []) add(key, label, type, options);
  if (stepKey === 'activated' && item.action === '完成' && !sub.projectId) fields.push(field('projectId', '建案 ID', 'text', null, item.projectId || '', { required: true }));
  add('note', '備註', 'textarea');
  return fields;
}

/** 依卡片內容組出新的輪次 */
async function applyStep({ row, sub, ctx, user, loadFile, subs, projects }) {
  const { item } = row.data;
  const cycles = cyclesOf(sub);
  const cycle = pickCycle(cycles, row.data.cycleNo);
  const found = locate(cycle, item);
  const { stepKey, inst, step: original, mode } = found;
  const suffix = inst ? inst.label : `第${cycle.no}輪`;

  if (item.action === '撤銷') {
    const next = resetStep(clone(cycle), stepKey, inst?.id, ctx);
    const list = replaceCycle(cycles, next);
    return { cycles: list, extra: stepKey === 'activated' ? activationFields(sub.userLimitTiers, list, cycle.id) : {}, log: `撤銷「${STEP_LABELS[stepKey]}」${suffix}`, cycleNo: cycle.no, note: `已撤銷「${item.step}」` };
  }

  const value = key => after(row, key);
  const input = { ...clone(original), ...Object.fromEntries(row.fields.filter(f => !['step', 'files', 'projectId'].includes(f.key)).map(f => [f.key, f.after ?? ''])) };
  NUMBERS.forEach(k => { if (k in input) input[k] = Number(input[k]) || 0; });
  if (input.method && input.method !== '支票') { input.chequeNo = ''; input.chequeDueDate = ''; }

  const newProjectId = str(value('projectId'));
  if (item.action === '略過') {
    if (!str(input.skipReason)) throw new Error('請填寫略過原因');
  } else if (stepKey === 'activated') {
    if (item.action === '完成' && !sub.projectId) {
      const error = projectIdError(newProjectId, sub.projectName, { projects, subscriptions: subs, selfId: sub.id, required: true });
      if (error) throw new Error(error);
    }
    if (!input.startDate || !input.endDate) throw new Error('請填寫啟用日與停用日');
    if (input.endDate < input.startDate) throw new Error('停用日不可早於啟用日');
    if (!(input.userCount > 0)) throw new Error('請填寫使用人數');
    input.date = input.startDate;
  } else if (item.action === '完成' && !input.date) {
    throw new Error(`請填寫${DATE_LABEL[stepKey]}`);
  }

  const added = await upload(loadFile, row.data.files, pathPrefix(sub, cycle.no), sub.projectId);
  if (added.length) input.attachments = [...(input.attachments || []), ...added];

  const action = item.action === '略過' ? 'skip' : item.action === '完成' ? 'complete' : 'edit';
  const meta = { by: user.key, byName: user.name, at: new Date().toISOString() };
  const next = nextStepValue(original, input, action, meta);
  if (action === 'skip' && added.length) next.attachments = input.attachments;
  const updated = putStep(clone(cycle), stepKey, inst?.id, next, ctx);
  const list = replaceCycle(cycles, updated);

  const projectId = sub.projectId || (next.status === 'done' && stepKey === 'activated' ? newProjectId : '');
  let extra = {};
  if (stepKey === 'activated') {
    extra = activationFields(sub.userLimitTiers, list, cycle.id);
    if (projectId && !sub.projectId) extra.projectId = projectId;
    if (next.status === 'done') await ensureSubscriptionProject(projectId, sub.projectName, sub.projectIconUrl || '');
  }
  const log = stepLogText({ stepKey, suffix, action, skipReason: next.skipReason, originalSkipReason: original.skipReason, backfilled: mode === 'backfill' });
  const siblings = extra.projectId ? projectIdSiblings(subs, sub).filter(s => !s.projectId).map(s => s.id) : [];
  return {
    cycles: list, extra, log, cycleNo: cycle.no, siblings,
    note: `${item.action}「${item.step}」${inst ? ` ${inst.label}` : ''}`,
    finish: async () => { for (const id of siblings) await saveSubscriptionFields(id, { projectId: extra.projectId }, user.key); },
  };
}

const subscriptionStep = {
  async prepare({ items, user, loadFile }) {
    const { subs } = await loadAll(user);
    const drafts = new Map(); // 同一張卡前幾筆套用後的狀態
    const rows = [];
    for (const [i, item] of items.entries()) {
      const sub = findSub(subs, item.subscriptionId);
      const cycles = drafts.get(sub.id) || cyclesOf(sub);
      const cycle = pickCycle(cycles, item.cycleNo);
      const found = locate(cycle, item);
      const fields = stepFields(cycles, cycle, sub, item, found);
      if (item.attachmentFiles?.length) fields.push(info('files', '附件', (await attachmentNames(loadFile, item.attachmentFiles)).join('、')));
      rows.push({
        key: `${sub.id}#${i}`, title: titleOf(sub), subtitle: `第${cycle.no}輪`, fields,
        data: { id: sub.id, item: clone(item), cycleNo: cycle.no, files: item.attachmentFiles || [], snapshot: snapshot(sub) },
      });
      const status = item.action === '略過' ? 'skipped' : item.action === '撤銷' ? 'pending' : 'done';
      const draft = clone(cycle);
      (found.inst ? draft.installments.find(x => x.id === found.inst.id).steps : draft.steps)[found.stepKey].status = status;
      drafts.set(sub.id, replaceCycle(cycles, draft));
    }
    const warnings = ['會更新訂閱的流程紀錄'];
    if (items.some(x => x.step === '啟用' && x.action !== '略過')) warnings.push('啟用會寫入訂閱期間與使用人數，並建立或更新建案');
    return { rows, warnings };
  },
  async execute(context) {
    const { user, loadFile } = context;
    return runFlow(context, async (row, sub, ctx) => {
      const { subs, projects } = await loadAll(user);
      return applyStep({ row, sub, ctx, user, loadFile, subs, projects });
    });
  },
  undo: undoFlow,
};

// ------------------------------------------------------------------
// 輪次與款項
// ------------------------------------------------------------------
function assertCycleAction(cycles, cycle, action) {
  const last = cycles[cycles.length - 1];
  if (action === '開新一輪' && !(isClosed(last.steps.activated) || last.lost)) throw new Error('目前這一輪尚未啟用或結案，不能開新一輪');
  if (action === '標記未成交' && !canMarkLost(cycle)) throw new Error('只有已報價、尚未回簽的輪次可以標記未成交');
  if (action === '復原未成交' && !cycle.lost) throw new Error('這一輪沒有標記未成交');
}

const subscriptionCycle = {
  async prepare({ items, user }) {
    const { subs } = await loadAll(user);
    const rows = [];
    for (const [i, item] of items.entries()) {
      const sub = findSub(subs, item.subscriptionId);
      const cycles = cyclesOf(sub);
      const cycle = pickCycle(cycles, item.cycleNo);
      assertCycleAction(cycles, cycle, item.action);
      const no = item.action === '開新一輪' ? cycles[cycles.length - 1].no + 1 : cycle.no;
      rows.push({
        key: `${sub.id}#${i}`, title: titleOf(sub), data: { id: sub.id, action: item.action, cycleNo: cycle.no, snapshot: snapshot(sub) },
        fields: [
          info('action', '動作', `${item.action}（第${no}輪）`),
          ...(item.action === '標記未成交' ? [
            field('date', '日期', 'date', null, item.date || taiwanToday()),
            field('reason', '原因', 'text', null, item.reason || '', { required: true }),
          ] : []),
        ],
      });
    }
    return { rows };
  },
  async execute(context) {
    const { user } = context;
    return runFlow(context, async row => {
      const { action } = row.data;
      const sub = await getSub(user, row.data.id);
      const cycles = cyclesOf(sub);
      const cycle = pickCycle(cycles, row.data.cycleNo);
      assertCycleAction(cycles, cycle, action);
      if (action === '開新一輪') {
        const no = cycles[cycles.length - 1].no + 1;
        return { cycles: [...cycles, createCycle(no)], log: `開新一輪（第${no}輪）`, cycleNo: no, note: `已開第${no}輪` };
      }
      const reason = str(after(row, 'reason'));
      if (action === '標記未成交' && !reason) throw new Error('請填寫原因');
      const lost = action === '標記未成交' ? { date: after(row, 'date') || taiwanToday(), reason, by: user.key, byName: user.name, at: new Date().toISOString() } : null;
      return { cycles: replaceCycle(cycles, { ...cycle, lost }), log: lost ? `標記未成交第${cycle.no}輪：${reason}` : `復原未成交第${cycle.no}輪`, cycleNo: cycle.no, note: action };
    });
  },
  undo: undoFlow,
};

function findInstallment(cycle, no) {
  const inst = cycle.installments.find(i => i.no === Number(no));
  if (!inst) throw new Error(`沒有第 ${no} 期`);
  return inst;
}
const hasProgress = inst => INSTALLMENT_STEP_KEYS.some(k => isClosed(inst.steps[k]));
const INSTALLMENT_FIELDS = [['label', '名稱', 'text'], ['amount', '金額', 'number'], ['dueDate', '預計請款日', 'date'], ['note', '備註', 'textarea']];

const saveInstallment = {
  async prepare({ items, user }) {
    const { subs } = await loadAll(user);
    const rows = [];
    for (const [i, item] of items.entries()) {
      const sub = findSub(subs, item.subscriptionId);
      const cycle = pickCycle(cyclesOf(sub), item.cycleNo);
      const inst = item.installmentNo ? findInstallment(cycle, item.installmentNo) : null;
      const nextNo = cycle.installments.reduce((m, x) => Math.max(m, x.no), 0) + 1;
      const base = inst || { label: `第${nextNo}期`, amount: 0, dueDate: '', note: '' };
      rows.push({
        key: `${sub.id}#${i}`, title: titleOf(sub), subtitle: inst ? inst.label : '新增款項',
        data: { id: sub.id, cycleNo: cycle.no, installmentNo: item.installmentNo || null, snapshot: snapshot(sub) },
        fields: INSTALLMENT_FIELDS.map(([key, label, type]) => field(key, label, type, inst ? inst[key] ?? '' : null, item[key] === undefined ? base[key] : item[key])),
      });
    }
    return { rows };
  },
  async execute(context) {
    const { user } = context;
    return runFlow(context, async row => {
      const sub = await getSub(user, row.data.id);
      const cycles = cyclesOf(sub);
      const cycle = pickCycle(cycles, row.data.cycleNo);
      const value = { label: str(after(row, 'label')), amount: Number(after(row, 'amount')) || 0, dueDate: after(row, 'dueDate') || '', note: after(row, 'note') || '' };
      if (!row.data.installmentNo) {
        const no = cycle.installments.reduce((m, x) => Math.max(m, x.no), 0) + 1;
        const inst = createInstallment(no - 1, { ...value, base: 'date', fixedDate: value.dueDate });
        return { cycles: replaceCycle(cycles, { ...cycle, installments: [...cycle.installments, inst] }), log: `新增款項「${inst.label}」$${inst.amount.toLocaleString()}`, cycleNo: cycle.no, note: `新增款項「${inst.label}」` };
      }
      const original = findInstallment(cycle, row.data.installmentNo);
      const edited = { ...original, ...value, ...(value.dueDate !== original.dueDate ? { dueDateManual: !!value.dueDate } : {}) };
      return { cycles: replaceCycle(cycles, { ...cycle, installments: cycle.installments.map(x => (x.id === edited.id ? edited : x)) }), cycleNo: cycle.no, note: `更新款項「${edited.label}」` };
    });
  },
  undo: undoFlow,
};

const deleteInstallment = {
  async prepare({ items, user }) {
    const { subs } = await loadAll(user);
    const rows = [];
    for (const [i, item] of items.entries()) {
      const sub = findSub(subs, item.subscriptionId);
      const cycle = pickCycle(cyclesOf(sub), item.cycleNo);
      const inst = findInstallment(cycle, item.installmentNo);
      rows.push({
        key: `${sub.id}#${i}`, title: titleOf(sub), blocked: hasProgress(inst) ? '已有開票或收款紀錄，不可刪除' : undefined,
        data: { id: sub.id, cycleNo: cycle.no, installmentNo: inst.no, snapshot: snapshot(sub) },
        fields: [info('installment', '款項', '刪除', `${inst.label} $${Number(inst.amount).toLocaleString()}`)],
      });
    }
    return { rows };
  },
  async execute(context) {
    const { user } = context;
    return runFlow(context, async row => {
      const sub = await getSub(user, row.data.id);
      const cycles = cyclesOf(sub);
      const cycle = pickCycle(cycles, row.data.cycleNo);
      const inst = findInstallment(cycle, row.data.installmentNo);
      if (hasProgress(inst)) throw new Error('已有開票或收款紀錄，不可刪除');
      return { cycles: replaceCycle(cycles, { ...cycle, installments: cycle.installments.filter(x => x.id !== inst.id) }), log: `刪除款項「${inst.label}」`, cycleNo: cycle.no, note: `刪除款項「${inst.label}」` };
    });
  },
  undo: undoFlow,
};

// ------------------------------------------------------------------
// 報價單
// ------------------------------------------------------------------
const QUOTE_FIELDS = [
  ['no', '編號', 'text'], ['title', '抬頭', 'select'], ['date', '報價日期', 'date'], ['validDays', '有效天數', 'number'],
  ['discountedTotal', '優惠價', 'number'], ['notes', '備註', 'textarea'],
];

async function takenNos(user, subId, cycleId) {
  const { subs } = await loadAll(user);
  return subs.flatMap(s => (s.cycles || []).filter(c => c.quote?.no && !(s.id === subId && c.id === cycleId)).map(c => c.quote.no));
}

const saveQuote = {
  async prepare({ items, user }) {
    const { subs } = await loadAll(user);
    const settings = mergeQuoteSettings(await fetchSubscriptionQuoteSettings().catch(() => null));
    const rows = [];
    for (const item of items) {
      const sub = findSub(subs, item.subscriptionId);
      const cycles = cyclesOf(sub);
      const cycle = pickCycle(cycles, item.cycleNo);
      const prev = cycles.filter(c => c.no < cycle.no && c.quote).pop();
      const quote = cycle.quote ? clone(cycle.quote) : newQuote({ billTo: { name: '', taxId: '' }, ...sub }, settings, prev?.quote || null);
      const next = clone(quote);
      const map = { no: item.quoteNo, title: item.title, date: item.date, validDays: item.validDays, discountedTotal: item.discountedTotal, notes: item.notes, version: item.version };
      Object.entries(map).forEach(([k, v]) => { if (v !== undefined) next[k] = v; });
      next.billTo = { ...next.billTo };
      [['name', item.billToName], ['taxId', item.billToTaxId], ['contactName', item.billToContact], ['phone', item.billToPhone]].forEach(([k, v]) => { if (v !== undefined) next.billTo[k] = v; });
      if (item.items) next.items = item.items.map(x => ({ name: x.name, desc: x.desc || '', amount: Number(x.amount) || 0 }));
      if (item.plan) next.plan = item.plan.map((p, i) => ({ label: p.label || `第${i + 1}期`, mode: p.mode, value: p.value, base: p.base, offset: p.offset || 0, offsetUnit: p.offsetUnit || 'day', fixedDate: p.fixedDate || '' }));
      // 已產生過 PDF 的版本有變更時自動進版
      if (cycle.quote && item.version === undefined && !sameValue(quote, next) && quote.pdfVersion > 0 && quote.pdfVersion === quote.version) next.version = quote.version + 1;
      const line = q => (q.items || []).map(x => `${x.name} ${Number(x.amount).toLocaleString()}`).join('\n');
      rows.push({
        key: sub.id, title: titleOf(sub), subtitle: `第${cycle.no}輪`, data: { id: sub.id, cycleNo: cycle.no, quote: next, snapshot: snapshot(sub) },
        fields: [
          ...QUOTE_FIELDS.map(([key, label, type]) => field(key, label, type, cycle.quote ? quote[key] ?? '' : null, next[key] ?? '', type === 'select' ? { options: ['報價單', '請款單'] } : {})),
          info('billTo', '買受人', [next.billTo.name, next.billTo.taxId].filter(Boolean).join(' '), cycle.quote ? [quote.billTo?.name, quote.billTo?.taxId].filter(Boolean).join(' ') : null),
          info('items', '項目', line(next), cycle.quote ? line(quote) : null),
          info('total', '金額', quoteTotals(next).finalAmount.toLocaleString(), cycle.quote ? quoteTotals(quote).finalAmount.toLocaleString() : null),
        ],
      });
    }
    return { rows, warnings: ['款項尚無進度時會依付款條件重新拆期', '報價單 PDF 需到訂閱管理頁產生'] };
  },
  async execute(context) {
    const { user } = context;
    return runFlow(context, async row => {
      const sub = await getSub(user, row.data.id);
      const cycles = cyclesOf(sub);
      const cycle = pickCycle(cycles, row.data.cycleNo);
      let quote = clone(row.data.quote);
      QUOTE_FIELDS.forEach(([key, , type]) => { quote[key] = type === 'number' ? Number(after(row, key)) || 0 : after(row, key) ?? ''; });
      const before = clone(cycle.quote);
      quote = await assignQuoteNo(quote, await takenNos(user, sub.id, cycle.id));
      const updated = applyQuote(clone(cycle), quote);
      return {
        cycles: replaceCycle(cycles, updated), cycleNo: cycle.no,
        extra: { billTo: { ...quote.billTo }, ...(sub.quoteSeed ? { quoteSeed: null } : {}) },
        log: quoteLogText(before, quote, n => `$${(Number(n) || 0).toLocaleString()}`), note: `已儲存報價單 ${quote.no} v${quote.version}`,
      };
    });
  },
  undo: undoFlow,
};

// ------------------------------------------------------------------
// 訂閱資料
// ------------------------------------------------------------------
const TEXT_FIELDS = [
  ['contactName', '聯絡人'], ['contactPhone', '聯絡電話'], ['contactEmail', '聯絡 Email'], ['subscriptionType', '訂閱類型'], ['remarks', '備註'],
];
const BILL = { billToName: ['name', '買受人'], billToTaxId: ['taxId', '統一編號'] };
const tierText = t => `${t.count} 人 ${t.startDate}～${t.endDate}${t.paymentAmount ? ` $${Number(t.paymentAmount).toLocaleString()}` : ''}`;
const TIER_FIELDS = [['count', '人數', 'number'], ['paymentAmount', '金額', 'number'], ['paymentDate', '付款日', 'date'], ['startDate', '開始日', 'date'], ['endDate', '結束日', 'date']];

async function uploadIcon(loadFile, id, projectId) {
  const file = await loadFile(id);
  if (!file.type.startsWith('image/')) throw new Error('建案圖示需要圖片');
  const ext = file.name.split('.').pop();
  const path = projectId ? `projects/${projectId}/icon.${ext}` : `subscriptions/pending/icon_${Date.now()}.${ext}`;
  const base64 = btoa(Array.from(new Uint8Array(await file.arrayBuffer()), b => String.fromCharCode(b)).join(''));
  return (await uploadSalesImage(path, file.name, base64, projectId || 'subscription')).downloadURL;
}

const createSubscription = {
  async prepare({ items, user, loadFile }) {
    const { subs, projects } = await loadAll(user);
    const rows = [];
    for (const [i, item] of items.entries()) {
      const projectName = str(item.projectName);
      if (!projectName) throw new Error('請填寫建案名稱');
      if (!item.systems?.length) throw new Error('請至少選擇一個系統功能');
      const known = projects.find(p => p.name === projectName)?.id || subs.find(s => s.projectName === projectName && s.projectId)?.projectId;
      const projectId = str(known || item.projectId);
      const values = [['contactName', '聯絡人'], ['contactPhone', '聯絡電話'], ['contactEmail', '聯絡 Email'], ['billToName', '買受人'], ['billToTaxId', '統一編號'], ['subscriptionType', '訂閱類型'], ['remarks', '備註']];
      const names = await attachmentNames(loadFile, [...(item.iconFile ? [item.iconFile] : []), ...(item.attachmentFiles || [])]);
      rows.push({
        key: `new-${i}`, title: `新增訂閱 ${projectName}`, data: { iconFile: item.iconFile || null, files: item.attachmentFiles || [] },
        fields: [
          info('projectName', '建案名稱', projectName),
          field('projectId', '建案 ID', 'text', null, projectId, { editable: !known }),
          field('systems', '系統功能', 'multiselect', [], item.systems, { options: ['驗屋系統', '銷控系統', '預約驗屋系統', '客資系統'] }),
          ...values.map(([key, label]) => field(key, label, 'text', null, item[key] || '')),
          ...(names.length ? [info('files', '附件', names.join('、'))] : []),
        ],
      });
    }
    return { rows, warnings: ['建立後尚未啟用，需再走報價、回簽、啟用流程'] };
  },
  async execute({ rows, user, loadFile, onProgress }) {
    const { applied, failed, done } = await runRows(rows, async row => {
      const { subs, projects } = await loadAll(user);
      const projectName = after(row, 'projectName');
      const projectId = str(after(row, 'projectId'));
      const systems = after(row, 'systems') || [];
      if (!systems.length) throw new Error('請至少選擇一個系統功能');
      const error = projectIdError(projectId, projectName, { projects, subscriptions: subs });
      if (error) throw new Error(error);
      const duplicate = systems.find(system => subs.some(s => ((projectId && s.projectId === projectId) || s.projectName === projectName) && s.systemFunction === system));
      if (duplicate) throw new Error(`「${projectName}」的「${duplicate}」已有訂閱，續約請開新一輪`);
      const exists = !!projectId && projects.some(p => p.id === projectId);
      const iconUrl = row.data.iconFile ? await uploadIcon(loadFile, row.data.iconFile, projectId) : null;
      const attachments = await upload(loadFile, row.data.files, `subscriptions/${projectId || 'misc'}/new`, projectId);
      const base = {
        projectName, projectId, contactName: after(row, 'contactName') || '', contactEmail: after(row, 'contactEmail') || '', contactPhone: after(row, 'contactPhone') || '',
        billTo: { name: after(row, 'billToName') || '', taxId: after(row, 'billToTaxId') || '' }, subscriptionType: after(row, 'subscriptionType') || '',
        remarks: after(row, 'remarks') || '', attachments, ...(iconUrl && !exists ? { projectIconUrl: iconUrl } : {}),
      };
      const stamp = Date.now();
      const ids = [];
      for (const [index, system] of systems.entries()) {
        const id = `SUB-${stamp}-${index}`;
        await addSubscription(id, { ...base, systemFunction: system, startDate: '', endDate: '', userLimitTiers: [], cycles: [createCycle(1)] }, user.key);
        ids.push(id);
      }
      const siblings = projectId ? projectIdSiblings(subs, { id: null, projectName }).filter(s => !s.projectId).map(s => s.id) : [];
      for (const id of siblings) await saveSubscriptionFields(id, { projectId }, user.key);
      if (iconUrl && exists) await updateProjectSalesSettings(projectId, { iconUrl });
      row.data.undo = { ids, siblings };
      return `已新增訂閱 ${projectName}：${systems.join('、')}（${ids.join('、')}）`;
    }, { onProgress });
    return { applied, failed, undo: done.length ? done.map(({ row }) => row.data.undo) : null };
  },
  async undo({ undo, user }) {
    const { subs } = await loadAll(user);
    const touched = id => {
      const s = subs.find(x => x.id === id);
      return !s || s.startDate || cyclesOf(s).some(c => c.quote || Object.values(c.steps).some(isClosed));
    };
    if (undo.some(u => u.ids.some(touched))) return { ok: false, message: '新增的訂閱已進入流程，未復原' };
    for (const u of undo) {
      for (const id of u.ids) await deleteSubscription(id, user.key);
      for (const id of u.siblings) await saveSubscriptionFields(id, { projectId: '' }, user.key);
    }
    return { ok: true };
  },
};

const updateSubscription = {
  async prepare({ items, user, loadFile }) {
    const { subs, projects } = await loadAll(user);
    const rows = [];
    for (const item of items) {
      const sub = findSub(subs, item.subscriptionId);
      const fields = [];
      const locked = !!sub.startDate || (!!sub.projectId && projects.some(p => p.id === sub.projectId));
      if (item.projectName !== undefined) fields.push(field('projectName', '建案名稱', 'text', sub.projectName || '', item.projectName));
      if (item.projectId !== undefined) {
        if (locked && item.projectId !== sub.projectId) throw new Error('建案 ID 已鎖定（已啟用或建案已建立）');
        fields.push(field('projectId', '建案 ID', 'text', sub.projectId || '', item.projectId));
      }
      if (item.systemFunction !== undefined) fields.push(field('systemFunction', '系統功能', 'text', [].concat(sub.systemFunction || '')[0] || '', item.systemFunction));
      for (const [key, [sourceKey, label]] of Object.entries(BILL)) if (item[key] !== undefined) fields.push(field(key, label, 'text', sub.billTo?.[sourceKey] || '', item[key]));
      for (const [key, label] of TEXT_FIELDS) if (item[key] !== undefined) fields.push(field(key, label, key === 'remarks' ? 'textarea' : 'text', sub[key] || '', item[key]));

      const tiers = sub.userLimitTiers || [];
      const add = item.addUserTier;
      if (add) {
        fields.push(...TIER_FIELDS.map(([k, label, type]) => field(`tier.${k}`, `新增名額・${label}`, type, null, add[k] ?? (type === 'number' ? 0 : null))));
      }
      const edit = item.editUserTier;
      if (edit) {
        const tier = tiers[edit.index - 1];
        if (!tier) throw new Error(`沒有第 ${edit.index} 組名額`);
        fields.push(...TIER_FIELDS.filter(([k]) => edit[k] !== undefined).map(([k, label, type]) => field(`edit.${k}`, `名額 ${edit.index}・${label}`, type, tier[k] ?? null, edit[k])));
      }
      if (item.removeUserTier) {
        const tier = tiers[item.removeUserTier - 1];
        if (!tier) throw new Error(`沒有第 ${item.removeUserTier} 組名額`);
        fields.push(info('removeTier', `名額 ${item.removeUserTier}`, '刪除', tierText(tier)));
      }
      const current = (sub.attachments || []).map(a => a.name);
      const removed = item.removeAttachments || [];
      const unknown = removed.filter(name => !current.includes(name));
      if (unknown.length) throw new Error(`找不到附件：${unknown.join('、')}`);
      const added = await attachmentNames(loadFile, item.attachmentFiles);
      if (added.length || removed.length) fields.push(info('files', '附件', [...current.filter(x => !removed.includes(x)), ...added].join('、') || '無', current.join('、')));
      if (item.iconFile) fields.push(info('icon', '建案圖示', (await loadFile(item.iconFile)).name));
      if (!fields.length) throw new Error('沒有要修改的內容');
      rows.push({
        key: sub.id, title: titleOf(sub), fields,
        data: { tiers: add || edit || item.removeUserTier ? clone(tiers) : null, attachments: clone(sub.attachments || []), files: item.attachmentFiles || [], removed, iconFile: item.iconFile || null, editIndex: edit?.index, removeIndex: item.removeUserTier },
      });
    }
    return { rows, warnings: ['會影響訂閱管理資料'] };
  },
  async execute({ rows, user, loadFile, onProgress }) {
    const { applied, failed, done } = await runRows(rows, async row => {
      const { subs, projects } = await loadAll(user);
      const sub = findSub(subs, row.key);
      const patch = {};
      for (const f of changedFields(row)) {
        const current = f.key === 'projectName' || f.key === 'projectId' || TEXT_FIELDS.some(([k]) => k === f.key) ? sub[f.key] || ''
          : f.key === 'systemFunction' ? [].concat(sub.systemFunction || '')[0] || '' : BILL[f.key] ? sub.billTo?.[BILL[f.key][0]] || '' : undefined;
        if (current === undefined) continue;
        if (!sameValue(current, f.before)) throw conflict();
        if (BILL[f.key]) patch.billTo = { ...sub.billTo, ...patch.billTo, [BILL[f.key][0]]: f.after || '' };
        else patch[f.key] = f.after ?? '';
      }
      const projectId = str(patch.projectId ?? sub.projectId);
      if (patch.projectId !== undefined) {
        const error = projectIdError(projectId, patch.projectName ?? sub.projectName, { projects, subscriptions: subs, selfId: sub.id });
        if (error) throw new Error(error);
      }
      if (row.data.tiers) {
        if (!sameValue(sub.userLimitTiers || [], row.data.tiers)) throw conflict();
        let tiers = clone(row.data.tiers);
        const numeric = t => ({ ...t, count: Number(t.count) || 0, paymentAmount: Number(t.paymentAmount) || 0, paymentDate: t.paymentDate || '' });
        const valid = t => t.count > 0 && t.startDate && t.endDate && t.endDate >= t.startDate;
        const edits = row.fields.filter(f => f.key.startsWith('edit.'));
        if (edits.length) {
          const next = numeric({ ...tiers[row.data.editIndex - 1], ...Object.fromEntries(edits.map(f => [f.key.slice(5), f.after])) });
          if (!valid(next)) throw new Error('名額的人數或日期不正確');
          tiers[row.data.editIndex - 1] = next;
        }
        if (row.data.removeIndex) tiers = tiers.filter((_, i) => i !== row.data.removeIndex - 1);
        if (row.fields.some(f => f.key.startsWith('tier.'))) {
          const next = numeric(Object.fromEntries(TIER_FIELDS.map(([k]) => [k, after(row, `tier.${k}`)])));
          if (!valid(next)) throw new Error('名額的人數或日期不正確');
          tiers.push(next);
        }
        patch.userLimitTiers = tiers;
      }
      if (row.data.files.length || row.data.removed.length) {
        if (!sameValue(sub.attachments || [], row.data.attachments)) throw conflict();
        const added = await upload(loadFile, row.data.files, `subscriptions/${projectId || 'misc'}/${sub.id}/files`, projectId);
        patch.attachments = [...row.data.attachments.filter(a => !row.data.removed.includes(a.name)), ...added];
      }
      const exists = !!projectId && projects.some(p => p.id === projectId);
      const iconUrl = row.data.iconFile ? await uploadIcon(loadFile, row.data.iconFile, projectId) : null;
      if (iconUrl && !exists) patch.projectIconUrl = iconUrl;
      if (!Object.keys(patch).length && !iconUrl) throw new Error('沒有變更');
      const before = Object.fromEntries(Object.keys(patch).map(k => [k, clone(sub[k] ?? (k === 'userLimitTiers' || k === 'attachments' ? [] : ''))]));
      // 改名時建案文件一起更新；尚未啟用的新建案不建立
      if (patch.projectName && projectId && (exists || sub.startDate)) await ensureSubscriptionProject(projectId, patch.projectName);
      if (Object.keys(patch).length) await saveSubscriptionFields(sub.id, patch, user.key);
      let siblings = [];
      if (patch.projectId && patch.projectId !== sub.projectId) {
        siblings = projectIdSiblings(subs, sub, sub.projectId).map(s => ({ id: s.id, projectId: s.projectId || '' }));
        for (const s of siblings) await saveSubscriptionFields(s.id, { projectId: patch.projectId }, user.key);
      }
      if (iconUrl && exists) await updateProjectSalesSettings(projectId, { iconUrl });
      row.data.undo = { id: sub.id, before, after: clone(patch), siblings, projectName: patch.projectName && exists ? sub.projectName : null, projectId };
    }, { onProgress });
    const list = done.map(({ row }) => row.data.undo);
    return { applied, failed, undo: list.some(u => Object.keys(u.before).length) ? list : null };
  },
  async undo({ undo, user }) {
    for (const u of undo) {
      const sub = await getSub(user, u.id);
      if (Object.entries(u.after).some(([k, v]) => !sameValue(sub[k] ?? null, v))) return { ok: false, message: '訂閱資料之後又被修改過，未復原' };
    }
    for (const u of undo) {
      if (Object.keys(u.before).length) await saveSubscriptionFields(u.id, u.before, user.key);
      for (const s of u.siblings) await saveSubscriptionFields(s.id, { projectId: s.projectId }, user.key);
      if (u.projectName) await ensureSubscriptionProject(u.projectId, u.projectName);
    }
    return { ok: true };
  },
};

const addFollowup = {
  async prepare({ items, user, loadFile }) {
    const { subs } = await loadAll(user);
    const rows = [];
    for (const [i, item] of items.entries()) {
      const sub = findSub(subs, item.subscriptionId);
      const names = await attachmentNames(loadFile, item.attachmentFiles);
      rows.push({
        key: `${sub.id}#${i}`, title: titleOf(sub), data: { id: sub.id, files: item.attachmentFiles || [] },
        fields: [
          field('type', '類型', 'select', null, item.type || '其他', { options: ['電話', 'LINE', 'Email', '拜訪', '其他'] }),
          field('content', '內容', 'textarea', null, item.content, { required: true }),
          field('nextFollowUpDate', '下次跟進日', 'date', null, item.nextFollowUpDate || null),
          ...(names.length ? [info('files', '附件', names.join('、'))] : []),
        ],
      });
    }
    return { rows };
  },
  async execute({ rows, user, loadFile, onProgress }) {
    const { applied, failed, done } = await runRows(rows, async row => {
      const sub = await getSub(user, row.data.id);
      if (!str(after(row, 'content'))) throw new Error('請填寫內容');
      const attachments = await upload(loadFile, row.data.files, `subscriptions/${sub.projectId || 'misc'}/${sub.id}/followups`, sub.projectId);
      const known = new Set((await fetchSubscriptionFollowups(sub.id)).map(f => f.id));
      await addSubscriptionFollowup(sub.id, {
        type: after(row, 'type'), content: str(after(row, 'content')), nextFollowUpDate: after(row, 'nextFollowUpDate') || '',
        attachments, createdBy: user.key, createdByName: user.name,
      });
      row.data.followupId = (await fetchSubscriptionFollowups(sub.id)).find(f => !known.has(f.id))?.id;
    }, { onProgress });
    return { applied, failed, undo: done.length ? done.map(({ row }) => ({ id: row.data.id, followupId: row.data.followupId })).filter(d => d.followupId) : null };
  },
  async undo({ undo, user }) {
    assertSuper(user);
    for (const u of undo) await deleteSubscriptionFollowup(u.id, u.followupId);
    return { ok: true };
  },
};

const removeSubscription = {
  async prepare({ items, user }) {
    const { subs } = await loadAll(user);
    const rows = items.map(item => {
      const sub = findSub(subs, item.subscriptionId);
      return { key: sub.id, title: titleOf(sub), fields: [info('subscription', '訂閱紀錄', '刪除', sub.contactName ? `聯絡人 ${sub.contactName}` : '有資料')] };
    });
    return { rows, irreversible: true, warnings: ['永久刪除訂閱紀錄（含報價、請款進度），無法復原'] };
  },
  async execute({ rows, user, onProgress }) {
    assertSuper(user);
    const { applied, failed } = await runRows(rows, async row => {
      await getSub(user, row.key);
      await deleteSubscription(row.key, user.key);
      return `已刪除訂閱 ${row.title}`;
    }, { onProgress });
    return { applied, failed };
  },
};

export default {
  'admin.create_subscription': createSubscription,
  'admin.update_subscription': updateSubscription,
  'admin.subscription_step': subscriptionStep,
  'admin.subscription_cycle': subscriptionCycle,
  'admin.save_installment': saveInstallment,
  'admin.delete_installment': deleteInstallment,
  'admin.save_subscription_quote': saveQuote,
  'admin.add_subscription_followup': addFollowup,
  'admin.delete_subscription': removeSubscription,
};
