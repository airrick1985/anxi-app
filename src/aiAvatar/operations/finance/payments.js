// 繳款紀錄：一律經 paymentRecordsApi（版本檢查、修改原因、修改紀錄、憑證、復原都在後端）
import { doc, getDoc } from 'firebase/firestore';
import { db } from '@/firebase';
import { getProjectSettings, updateProjectSalesSettings, paymentReminderApi } from '@/api';
import { callPayments, markPaymentRecordPaid, paymentProofFileToBase64, paymentWarnings, recordRef, PAYMENT_FIELDS } from '@/utils/paymentRecordActions';
import { isPaidRecord, isPlannedRecord, paymentPeriodLabel, paymentRecordVersion, normalizePaymentReminderSettings, taipeiToday, interestOf, isValidYmd } from '@/utils/paymentRecordStatus';
import { estimatePlan, planChoices, PLAN_CONTRACT, PLAN_NONE } from '@/utils/paymentPlanEstimate';
import { buildCompanyLoanSchedule } from '@/utils/companyLoanCalculation';
import { applyNewRounding } from '@/utils/paymentCalculation';
import { sameValue } from '../../registry';
import { has, field, afterOf, conflict, execute, undoSteps } from './common';

const LABEL = { period: '期別', note: '備註', expectedDate: '預計日', expectedAmount: '預計金額(元)', date: '繳款日', amount: '實繳金額(元)', interest: '其中利息(元)' };
const TYPE = { period: 'text', note: 'text', expectedDate: 'date', expectedAmount: 'number', date: 'date', amount: 'number', interest: 'number' };
const target = projectId => ({ scope: 'sales', projectId });
const money = v => Number(v || 0).toLocaleString('zh-TW');
const blankToNull = v => (v === '' || v === undefined ? null : v);
const recordName = r => [paymentPeriodLabel(r) || '款項', isPaidRecord(r) ? `${r.date} 已繳 ${money(r.amount)}` : `${r.expectedDate || '未定'} ${r.expectedAmount ? money(r.expectedAmount) : ''}`].join(' ').trim();

async function loadUnit(projectId, unitId) {
  const snap = await getDoc(doc(db, 'salesHouseholds', `${projectId}_${unitId}`));
  if (!snap.exists()) throw new Error(`找不到戶別 ${unitId}`);
  const data = snap.data();
  return { ...data, records: (data.paymentRecords || []).filter(Boolean) };
}
/** 同一批多筆同戶只讀一次 */
const unitCache = (projectId) => {
  const cache = new Map();
  return unitId => cache.get(unitId) || cache.set(unitId, loadUnit(projectId, unitId)).get(unitId);
};
const findRecord = (unit, id) => unit.records.find(r => r.id === id);

async function currentRecord(projectId, row) {
  const record = findRecord(await loadUnit(projectId, row.data.unitId), row.data.recordId);
  if (!record || paymentRecordVersion(record) !== row.data.ver) throw conflict();
  return record;
}

const step = (row, result, note = '') => ({ undo: result.logId ? { title: row.title, logId: result.logId } : null, text: `${row.title}：${row.data.summary || '已儲存'}${note}` });
/** 復原走修改紀錄：之後又被改過時後端會拒絕 */
const undoByLog = async ({ undo, projectId }) => undoSteps(undo, s => callPayments(target(projectId), 'undo', { logId: s.logId }));

// 改到已繳要有原因；放成卡片欄位讓使用者可以補改
const reasonField = reason => field('reason', '修改原因', null, reason || null, 'text', { required: true });

async function proofField(loadFile, id, before = null) {
  return field('file', '憑證', before, (await loadFile(id)).name, 'text', { editable: false });
}
const proofPayload = async (loadFile, id) => (id ? { base64: await paymentProofFileToBase64(await loadFile(id)) } : {});

const addPayment = {
  async prepare({ items, projectId, loadFile }) {
    const unit = unitCache(projectId);
    const warnings = new Set();
    const rows = await Promise.all(items.map(async (item, i) => {
      const u = await unit(item.unitId);
      const values = Object.fromEntries(PAYMENT_FIELDS.filter(f => has(item, f) && item[f] !== '').map(f => [f, item[f]]));
      if (values.period && u.records.some(r => r.period === values.period)) warnings.add(`${item.unitId} 已有「${values.period}」的紀錄`);
      const complete = (values.date && values.amount) || (!values.date && !values.amount && (values.expectedDate || values.expectedAmount));
      const fields = Object.entries(values).map(([k, v]) => field(k, LABEL[k], null, v, TYPE[k]));
      if (item.file) fields.push(await proofField(loadFile, item.file));
      const unpaidProof = item.file && !values.date;
      return {
        key: `${item.unitId}#${i}`, title: item.unitId, subtitle: u.buyerName || '', fields,
        blocked: unpaidProof ? '尚未繳款的紀錄不能附憑證' : complete ? undefined : '預計日／預計金額至少填一個；已繳要同時有繳款日與實繳金額',
        data: { unitId: item.unitId, file: item.file || null },
      };
    }));
    return { rows, warnings: [...warnings] };
  },
  async execute({ rows, projectId, loadFile, onProgress }) {
    return execute(rows, async (row) => {
      const { file: _name, ...fields } = afterOf(row);
      const result = await callPayments(target(projectId), 'save', { unitId: row.data.unitId, items: [{ fields, ...await proofPayload(loadFile, row.data.file) }] });
      row.data.summary = `新增 ${recordName(fields)}`;
      return step(row, result);
    }, { onProgress });
  },
  undo: undoByLog,
};

const updatePayment = {
  async prepare({ items, projectId, loadFile }) {
    const unit = unitCache(projectId);
    const rows = await Promise.all(items.map(async (item) => {
      const u = await unit(item.unitId);
      const record = findRecord(u, item.recordId);
      if (!record) throw new Error(`${item.unitId} 找不到這筆繳款紀錄，請先查詢紀錄編號`);
      const fields = PAYMENT_FIELDS.filter(f => item[f] !== undefined && !sameValue(record[f], item[f]))
        .map(f => field(f, LABEL[f], blankToNull(record[f]), blankToNull(item[f]), TYPE[f]));
      const paid = isPaidRecord(record);
      if (item.file) fields.push(await proofField(loadFile, item.file, record.file?.name));
      else if (item.removeFile && record.file) fields.push(field('file', '憑證', record.file.name, '移除', 'text', { editable: false }));
      if (paid && fields.length) fields.push(reasonField(item.reason));
      return {
        key: item.recordId, title: `${item.unitId} ${paymentPeriodLabel(record) || '款項'}`, subtitle: u.buyerName || '', fields,
        blocked: fields.length ? undefined : '內容沒有變動',
        data: { unitId: item.unitId, recordId: item.recordId, ver: paymentRecordVersion(record), paid, file: item.file || null, removeFile: !item.file && !!item.removeFile && !!record.file },
      };
    }));
    return { rows, highRisk: rows.some(r => r.data.paid) || undefined };
  },
  async execute({ rows, projectId, loadFile, onProgress }) {
    return execute(rows, async (row) => {
      const record = await currentRecord(projectId, row);
      const { reason, file: _name, ...after } = afterOf(row);
      const fields = Object.fromEntries(Object.entries(after).filter(([k, v]) => !sameValue(record[k], v)));
      const proof = row.data.removeFile ? { removeFile: true } : await proofPayload(loadFile, row.data.file);
      if (!Object.keys(fields).length && !Object.keys(proof).length) throw new Error('內容沒有變動');
      const result = await callPayments(target(projectId), 'save', { unitId: row.data.unitId, items: [{ ...recordRef(record), fields, ...proof }], reason: reason || '' });
      row.data.summary = `已修改 ${Object.entries(fields).map(([k, v]) => `${LABEL[k]} ${record[k] ?? '空白'} → ${v ?? '空白'}`).join('、')}`;
      return step(row, result);
    }, { onProgress });
  },
  undo: undoByLog,
};

const deletePayment = {
  async prepare({ items, projectId }) {
    const unit = unitCache(projectId);
    const rows = await Promise.all(items.map(async (item) => {
      const u = await unit(item.unitId);
      const record = findRecord(u, item.recordId);
      if (!record) throw new Error(`${item.unitId} 找不到這筆繳款紀錄`);
      const fields = [field('record', '紀錄', recordName(record), '刪除', 'text', { editable: false })];
      if (isPaidRecord(record)) fields.push(reasonField(item.reason));
      return { key: item.recordId, title: item.unitId, subtitle: u.buyerName || '', fields, data: { unitId: item.unitId, recordId: item.recordId, ver: paymentRecordVersion(record) } };
    }));
    return { rows, highRisk: true };
  },
  async execute({ rows, projectId, onProgress }) {
    return execute(rows, async (row) => {
      const record = await currentRecord(projectId, row);
      const result = await callPayments(target(projectId), 'save', { unitId: row.data.unitId, remove: [recordRef(record)], reason: afterOf(row).reason || '' });
      row.data.summary = `已刪除 ${recordName(record)}`;
      return step(row, result, paymentWarnings(result).map(w => `（${w}）`).join(''));
    }, { onProgress });
  },
  undo: undoByLog,
};

const markPaid = {
  async prepare({ items, projectId, loadFile }) {
    const unit = unitCache(projectId);
    const warnings = [];
    let notifying = 0;
    const rows = await Promise.all(items.map(async (item) => {
      const u = await unit(item.unitId);
      const record = findRecord(u, item.recordId);
      if (!record) throw new Error(`${item.unitId} 找不到這筆繳款紀錄`);
      const amount = item.amount ?? record.expectedAmount ?? null;
      const rest = (Number(record.expectedAmount) || 0) - (Number(amount) || 0);
      let notify = item.notify === true;
      if (notify) {
        const { line } = await callPayments(target(projectId), 'line', { unitId: item.unitId });
        if (line !== 'bound') { notify = false; warnings.push(`${item.unitId} ${line === 'blocked' ? '客戶已封鎖官方 LINE' : '客戶沒有綁定官方 LINE'}，不會通知`); } else notifying += 1;
      }
      const fields = [
        field('date', '繳款日', null, item.date || taipeiToday(), 'date', { required: true }),
        field('amount', '實繳金額(元)', null, amount, 'number', { required: true }),
        field('interest', '其中利息(元)', null, item.interest ?? (interestOf(record) ? Math.min(interestOf(record), Number(amount) || 0) : null), 'number'),
      ];
      if (item.note !== undefined) fields.push(field('note', '備註', blankToNull(record.note), item.note));
      if (rest > 0) {
        fields.push(field('splitBalance', `差額 ${money(rest)} 元另成一筆`, null, item.splitBalance === true, 'boolean'));
        fields.push(field('balanceExpectedDate', '差額預計日', null, item.balanceExpectedDate || null, 'date'));
      }
      if (item.file) fields.push(await proofField(loadFile, item.file, record.file?.name));
      // 是否通知在建立預覽卡時就決定風險，卡片上不可改
      fields.push(field('notify', 'LINE 通知客戶', null, notify, 'boolean', { editable: false }));
      return {
        key: item.recordId, title: `${item.unitId} ${paymentPeriodLabel(record) || '款項'}`, subtitle: u.buyerName || '', fields,
        blocked: isPlannedRecord(record) ? undefined : '這一期已經標記已繳',
        data: { unitId: item.unitId, recordId: item.recordId, ver: paymentRecordVersion(record), file: item.file || null },
      };
    }));
    if (notifying) warnings.push(`會用官方 LINE 通知 ${notifying} 戶客戶已收到款項，發出後無法收回`);
    return { rows, warnings, highRisk: notifying > 0 || undefined };
  },
  async execute({ rows, projectId, loadFile, onProgress }) {
    return execute(rows, async (row) => {
      const record = await currentRecord(projectId, row);
      const a = afterOf(row);
      if (!isValidYmd(a.date) || !(Number(a.amount) > 0)) throw new Error('請填繳款日與實繳金額');
      const result = await markPaymentRecordPaid(target(projectId), row.data.unitId, {
        record, date: a.date, amount: Number(a.amount), interest: a.interest ?? null, note: a.note, notify: a.notify === true,
        balancePlan: a.splitBalance === true ? { expectedDate: a.balanceExpectedDate || null } : null,
        file: row.data.file ? await loadFile(row.data.file) : undefined,
      });
      row.data.summary = `已繳 ${a.date} ${money(a.amount)} 元`;
      return step(row, result, paymentWarnings(result).map(w => `（${w}）`).join(''));
    }, { onProgress });
  },
  undo: undoByLog,
};

const generatePlan = {
  async prepare({ items, projectId }) {
    const data = await callPayments(target(projectId), 'planData');
    const rows = items.map((item) => {
      const unit = data.units.find(u => u.unitId === item.unitId);
      if (!unit) return { key: item.unitId, title: item.unitId, fields: [], blocked: '這戶已有繳款紀錄，或不在可帶入的戶別內' };
      const { options, choice } = planChoices(unit, data.templates, data.project);
      const wanted = item.templateName ? options.find(o => o.title === item.templateName || o.value === item.templateName) : options.find(o => o.value === choice);
      if (!wanted || wanted.value === PLAN_NONE) {
        return { key: item.unitId, title: item.unitId, fields: [], blocked: `沒有符合的期款範本，可指定：${options.filter(o => o.value !== PLAN_NONE).map(o => o.title).join('、') || '無（沒有成交價或範本）'}` };
      }
      const plan = estimatePlan(unit, wanted.value, data.templates, data.project).filter(p => p.amount > 0);
      return {
        key: item.unitId, title: item.unitId, subtitle: `${unit.buyerName || ''}｜${wanted.title}`,
        fields: plan.map((p, i) => field(`p${i}`, p.period, null, p.amount, 'number', { unit: '元' })),
        blocked: plan.length ? undefined : '算不出各期金額，請確認成交價與範本',
        data: { unitId: item.unitId, periods: plan.map(p => p.period), source: wanted.value === PLAN_CONTRACT ? 'contract' : 'template', templateTitle: wanted.title },
      };
    });
    return { rows, warnings: ['只帶入各期金額，預計日請之後再填'] };
  },
  async execute({ rows, projectId, onProgress }) {
    return execute(rows, async (row) => {
      if ((await loadUnit(projectId, row.data.unitId)).records.length) throw new Error('這戶已經有繳款紀錄');
      const after = afterOf(row);
      const itemsToSave = row.data.periods.map((period, i) => ({ fields: { period, expectedAmount: Number(after[`p${i}`]) }, source: row.data.source })).filter(i => i.fields.expectedAmount > 0);
      const result = await callPayments(target(projectId), 'save', { unitId: row.data.unitId, items: itemsToSave });
      row.data.summary = `依「${row.data.templateTitle}」新增 ${itemsToSave.length} 期`;
      return step(row, result);
    }, { onProgress });
  },
  undo: undoByLog,
};

const expandLoan = {
  async prepare({ items, projectId }) {
    const rows = await Promise.all(items.map(async (item) => {
      const info = await callPayments(target(projectId), 'loanInfo', { unitId: item.unitId });
      const template = info.templates.find(t => t.name === item.loanName);
      if (!template) throw new Error(`沒有借貸方案「${item.loanName}」，可用：${info.templates.map(t => t.name).join('、') || '無'}`);
      const principal = item.principal ?? info.lump?.amount ?? (info.dealYuan ? applyNewRounding(info.dealYuan * template.ratioPercent / 100, template.roundingMethod, template.roundingValue) : null);
      const schedule = principal ? buildCompanyLoanSchedule(principal, { ...template, ratioPercent: 100, roundingMethod: '四捨五入', roundingValue: 1 }) : null;
      return {
        key: item.unitId, title: item.unitId, subtitle: schedule ? `${schedule.rows.length} 期，第一期 ${money(schedule.rows[0].payment)} 元，利息合計 ${money(schedule.totals.interest)} 元` : '',
        fields: [
          field('loanName', '借貸方案', null, template.name, 'text', { editable: false }),
          field('principal', '借貸金額(元)', info.lump?.amount ?? null, principal, 'number', { required: true }),
          field('firstDate', '第一期日期', null, item.firstDate, 'date', { required: true }),
        ],
        blocked: info.loans.length ? '這戶的公司借貸已經展開分期' : (schedule ? undefined : '請指定借貸金額'),
        data: {
          unitId: item.unitId, recordId: info.lump?.id || null, ver: info.lump?.ver || null, name: template.name,
          config: { years: template.years, periods: template.periods, annualRate: template.annualRate, amortizationType: template.amortizationType },
        },
      };
    }));
    return { rows, warnings: ['原本的「公司借貸」總額紀錄會換成各期'] };
  },
  async execute({ rows, projectId, onProgress }) {
    return execute(rows, async (row) => {
      const a = afterOf(row);
      const { unitId, recordId, ver, config, name } = row.data;
      const result = await callPayments(target(projectId), 'loanExpand', { unitId, recordId, ver, principal: Number(a.principal), config, firstDate: a.firstDate, name });
      row.data.summary = `公司借貸 ${money(a.principal)} 元已展開 ${config.periods} 期`;
      return step(row, result);
    }, { onProgress });
  },
  undo: undoByLog,
};

const payoffLoan = {
  async prepare({ items, projectId }) {
    const rows = await Promise.all(items.map(async (item) => {
      const info = await callPayments(target(projectId), 'loanInfo', { unitId: item.unitId });
      const loan = info.loans[0];
      if (!loan) return { key: item.unitId, title: item.unitId, fields: [], blocked: '沒有未繳的公司借貸分期' };
      return {
        key: item.unitId, title: item.unitId, subtitle: `${loan.name}｜剩 ${loan.count} 期`,
        fields: [
          field('date', '還清日', null, item.date || taipeiToday(), 'date', { required: true }),
          field('principal', '本金(元)', null, item.principal ?? loan.principal, 'number', { required: true }),
          field('interest', '利息(元)', null, item.interest ?? loan.interest, 'number'),
          field('note', '備註', null, item.note || null),
        ],
        data: { unitId: item.unitId, loanId: loan.loanId, count: loan.count, remaining: loan.principal, reason: item.reason || '' },
      };
    }));
    return { rows, highRisk: true, warnings: ['未繳的各期會刪除'] };
  },
  async execute({ rows, projectId, onProgress }) {
    return execute(rows, async (row) => {
      const { unitId, loanId, count, remaining, reason } = row.data;
      const info = await callPayments(target(projectId), 'loanInfo', { unitId });
      const loan = info.loans.find(l => l.loanId === loanId);
      if (!loan || loan.count !== count || loan.principal !== remaining) throw conflict();
      const a = afterOf(row);
      const result = await callPayments(target(projectId), 'loanPayoff', { unitId, loanId, date: a.date, principal: Number(a.principal), interest: Number(a.interest) || 0, note: a.note || '', reason });
      row.data.summary = `公司借貸提前還清 ${money(Number(a.principal) + (Number(a.interest) || 0))} 元`;
      return step(row, result);
    }, { onProgress });
  },
  undo: undoByLog,
};

// ───────── 繳款提醒設定 ─────────

const CHANNELS = [{ title: 'Email', value: 'email' }, { title: 'LINE', value: 'line' }];
const flatReminder = raw => {
  const s = normalizePaymentReminderSettings(raw);
  return {
    enabled: s.enabled, offsetDays: s.offsetDays.join('、'), sendHour: s.sendHour, overdueEnabled: s.overdue.enabled, overdueIntervalDays: s.overdue.intervalDays,
    managerChannels: s.managers.channels, salespersonChannels: s.salespersons.channels, excludedManagers: [...s.managers.excludedUserKeys].sort(),
  };
};
const nestReminder = (flat, raw) => {
  const base = normalizePaymentReminderSettings(raw);
  return normalizePaymentReminderSettings({
    enabled: flat.enabled, sendHour: flat.sendHour, offsetDays: String(flat.offsetDays || '').split(/[、,，\s]+/).filter(Boolean).map(Number),
    overdue: { enabled: flat.overdueEnabled, intervalDays: flat.overdueIntervalDays },
    managers: { channels: flat.managerChannels, excludedUserKeys: flat.excludedManagers ?? base.managers.excludedUserKeys },
    salespersons: { channels: flat.salespersonChannels },
  });
};
const REMINDER_FIELDS = [
  ['enabled', '啟用繳款提醒', 'boolean'], ['offsetDays', '到期前天數', 'text'], ['sendHour', '發送時間(點)', 'number'], ['overdueEnabled', '逾期提醒', 'boolean'],
  ['overdueIntervalDays', '逾期提醒間隔天數', 'number'], ['managerChannels', '管理人員通知方式', 'multiselect'], ['salespersonChannels', '銷售人員通知方式', 'multiselect'],
  ['excludedManagers', '不通知的管理人員', 'multiselect'],
];
/** 與設定頁相同的收件人名單 */
async function managersOf(projectId, settings, user) {
  const res = await paymentReminderApi({ action: 'previewRecipients', projectId, userKey: user?.key, settings });
  if (res?.status !== 'success') throw new Error(res?.message || '讀取通知人員失敗');
  return res.managers || [];
}
async function writeReminder(projectId, settings, user) {
  await updateProjectSalesSettings(projectId, { paymentReminderSettings: { ...settings, updatedAt: new Date().toISOString(), updatedBy: user?.name || '' } });
}
const readReminder = async projectId => (await getProjectSettings(projectId))?.paymentReminderSettings;

const reminder = {
  async prepare({ items, projectId, projectName, user }) {
    const item = items[0];
    const raw = await readReminder(projectId);
    const current = flatReminder(raw);
    const wanted = { ...item, ...(item.offsetDays ? { offsetDays: item.offsetDays.join('、') } : {}) };
    let people = [];
    if (item.excludeManagers || item.includeManagers) {
      people = await managersOf(projectId, normalizePaymentReminderSettings(raw), user);
      const keyOf = (name) => {
        const hit = people.find(p => p.name === name || p.userKey === name);
        if (!hit) throw new Error(`管理人員名單沒有「${name}」`);
        return hit.userKey;
      };
      const excluded = new Set(current.excludedManagers);
      (item.excludeManagers || []).forEach(n => excluded.add(keyOf(n)));
      (item.includeManagers || []).forEach(n => excluded.delete(keyOf(n)));
      wanted.excludedManagers = [...excluded].sort();
    }
    const fields = REMINDER_FIELDS.filter(([k]) => wanted[k] !== undefined && !sameValue(current[k], wanted[k]))
      .map(([k, label, type]) => field(k, label, current[k], wanted[k], type, k === 'excludedManagers' ? { options: people.map(p => ({ title: p.name, value: p.userKey })), editable: false } : type === 'multiselect' ? { options: CHANNELS } : {}));
    const enabled = wanted.enabled ?? current.enabled;
    return {
      rows: [{ key: 'reminder', title: `${projectName || projectId} 繳款提醒`, fields, blocked: fields.length ? undefined : '設定沒有變動', data: {} }],
      warnings: enabled ? ['啟用後系統會自動發 LINE／Email 給管理人員與該戶銷售人員'] : [],
      highRisk: enabled || undefined,
    };
  },
  async execute({ rows, projectId, user }) {
    return execute(rows, async (row) => {
      const raw = await readReminder(projectId);
      const current = flatReminder(raw);
      if (row.fields.some(f => !sameValue(current[f.key], f.before))) throw conflict();
      const next = nestReminder({ ...current, ...afterOf(row) }, raw);
      if (next.enabled && !next.offsetDays.length && !next.overdue.enabled) throw new Error('請至少設定一個提醒時機');
      await writeReminder(projectId, next, user);
      return { undo: { title: row.title, before: normalizePaymentReminderSettings(raw), after: flatReminder(next) } };
    });
  },
  async undo({ undo, projectId, user }) {
    return undoSteps(undo, async (s) => {
      if (!sameValue(flatReminder(await readReminder(projectId)), s.after)) throw conflict();
      await writeReminder(projectId, s.before, user);
    });
  },
};

// ───────── 測試發送（只發給操作者本人，與設定頁按鈕相同） ─────────

const reminderTest = {
  async prepare({ user }) {
    return {
      rows: [{ key: 'test', title: '繳款提醒測試', fields: [field('to', '發送給', null, `${user?.name || ''} 本人（Email、LINE）`, 'text', { editable: false })], data: {} }],
      warnings: ['發出後無法收回'], irreversible: true, highRisk: true,
    };
  },
  async execute({ rows, projectId, user }) {
    return execute(rows, async (row) => {
      const res = await paymentReminderApi({ action: 'sendTest', projectId, userKey: user?.key, channels: ['email', 'line'] });
      if (res?.status !== 'success') throw new Error(res?.message || '測試失敗');
      if (res.blocked) throw new Error('試用建案不發送通知');
      const sent = (res.attempts || []).map(a => `${a.channel === 'line' ? 'LINE' : 'Email'} ${a.status === 'sent' ? '已送出' : a.error || a.status}`).join('、');
      return { text: `${row.title}：${sent || '沒有可發送的管道'}` };
    });
  },
};

export default {
  'finance.send_reminder_test': reminderTest,
  'finance.add_payment': addPayment,
  'finance.update_payment': updatePayment,
  'finance.delete_payment': deletePayment,
  'finance.mark_payment_paid': markPaid,
  'finance.generate_payment_plan': generatePlan,
  'finance.expand_company_loan': expandLoan,
  'finance.payoff_company_loan': payoffLoan,
  'finance.update_payment_reminder': reminder,
};
