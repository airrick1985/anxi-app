// 批次及系統管理：寫入一律走 BookingRuleManager 使用的同一批 api 函式
import {
  updateProjectSettings, updateBookingItemVisibility, saveBookingBatch, deleteBookingBatch, saveBatchWithRules,
  fetchRulesForBatch, checkDateConflicts, fetchBookingBatches, markNewBookingItemsUnopened,
  fetchActiveAppointmentsForPreview, fetchAllHouseholds,
} from '@/api';
import { runRows, sameValue, describeRow } from '@/aiAvatar/registry';
import { MODE, tableColumns, slotToRow, newRow, rowToSlot, autoCapacity, normalizeSlots, planSave, datesBetween, weekdayOf } from '@/utils/batchQuotaTable';
import { batchIssues, checkBatchQuota, countAssignedUnits } from '@/utils/batchQuotaHealth';
import { systemClosedReason, toMs } from '@/utils/bookingSystemStatus';
import { notifyCall } from '@/utils/bookingLineNotify';
import {
  field, getField, after, changed, clone, listBy, readDoc, readProject, slotKey, toTaipeiDateStr,
  toMinute, fromMinute, findItem, activeItems, activeMethods, batchCodeOf,
} from './shared';

const must = (res, fallback = '儲存失敗') => {
  if (res?.status !== 'success') throw new Error(res?.message || fallback);
  return res;
};
const report = problems => (problems.length ? { ok: false, message: problems.join('；') } : { ok: true });
const menuMethods = (project, type) => (activeItems(project).length
  ? activeMethods(findItem(project, type)).map(m => ({ method: m.title, subOptions: m.subOptions || [] }))
  : (project.bookingMethodOptions || []).map(method => ({ method, subOptions: [] })));
const systemWarning = project => ({
  off: '預約系統總開關目前是關閉的，客戶仍無法預約',
  schedule: '目前不在定時開關時間內，客戶仍無法預約',
}[systemClosedReason(project)]);
const batchLabel = b => `${b.bookingType}（${b.batchCode}）`;

async function resolveBatch(projectId, item) {
  const batches = await fetchBookingBatches(projectId);
  const matches = item.batchId
    ? batches.filter(b => b.id === item.batchId)
    : batches.filter(b => b.batchCode === item.batchCode && (!item.bookingType || b.bookingType === item.bookingType));
  if (!matches.length) throw new Error(`找不到批次 ${item.batchId || `${item.bookingType || ''} ${item.batchCode || ''}`}`);
  if (matches.length > 1) throw new Error(`批次代號 ${item.batchCode} 有多個預約項目，請指定預約項目`);
  return matches[0];
}
const currentBatch = async (projectId, id) => {
  const batch = await readDoc('bookingBatches', id);
  if (!batch || batch.projectId !== projectId || batch.isDeleted) throw new Error('批次已不存在');
  return batch;
};

// ---- 系統總開關 ----
const systemSwitch = {
  async prepare({ items, projectId }) {
    const project = await readProject(projectId);
    const open = items[0].open;
    const current = project.isPublished === true;
    const warnings = [
      `預約系統目前${current ? '啟用中' : '已關閉'}`,
      open ? '開啟後客戶即可預約開放中的批次，立即生效' : '關閉後全部客戶都無法預約，立即生效',
    ];
    if (project.enableScheduledPublish) warnings.push(`另有定時開關：${toMinute(project.publishStartTime) || '未設定'} ～ ${toMinute(project.publishEndTime) || '未設定'}`);
    return {
      rows: [{ key: projectId, title: '預約系統總開關', fields: [field('isPublished', '預約系統啟用', current, open, 'boolean')], blocked: current === open ? `目前已是${open ? '啟用' : '關閉'}` : undefined }],
      warnings, highRisk: true,
    };
  },
  async execute({ rows, projectId }) {
    const { applied, failed, done } = await runRows(rows, async row => {
      const f = getField(row, 'isPublished');
      if (((await readProject(projectId)).isPublished === true) !== f.before) throw new Error('開關已被其他人切換');
      must(await updateProjectSettings(projectId, { isPublished: f.after }));
    });
    return { applied, failed, undo: done.length ? { before: getField(done[0].row, 'isPublished').before } : undefined };
  },
  async undo({ undo, projectId }) {
    if (((await readProject(projectId)).isPublished === true) === undo.before) return { ok: false, message: '開關已被更動' };
    must(await updateProjectSettings(projectId, { isPublished: undo.before }));
    return { ok: true };
  },
};

// ---- 批次開放／截止 ----
const MODE_TEXT = { auto: '依時間', open: '開放', closed: '截止' };
const modeOf = batch => (['open', 'closed'].includes(batch.openOverride) ? batch.openOverride : 'auto');
const overrideOf = mode => (mode === 'auto' ? null : mode);
const isHidden = (project, type) => project.pageSettingsByItem?.[type]?.visibleToCustomer === false;

async function quotaWarnings(projectId, project, batch) {
  const [rules, appointments, households, batches] = await Promise.all([
    fetchRulesForBatch(batch.id, { throwOnError: true }), fetchActiveAppointmentsForPreview(projectId), fetchAllHouseholds(projectId), fetchBookingBatches(projectId),
  ]);
  const check = checkBatchQuota({
    batch, batches, groups: project.bookingCapacityGroups || [], menuMethods: menuMethods(project, batch.bookingType),
    rules, appointments, today: toTaipeiDateStr(new Date()),
  });
  const list = households?.data || households || [];
  return batchIssues(check, { unitCount: list.length ? countAssignedUnits(list, batch) : null })
    .map(i => `${batchLabel(batch)}：${i.text}${i.items.length ? `（${i.items.join('、')}）` : ''}`);
}

const batchOpen = {
  async prepare({ items, projectId }) {
    const project = await readProject(projectId);
    const rows = [];
    const warnings = [];
    for (const item of items) {
      const batch = await resolveBatch(projectId, item);
      const mode = { 依時間: 'auto', 開放: 'open', 截止: 'closed' }[item.mode];
      const fields = [field('mode', '批次開放', MODE_TEXT[modeOf(batch)], MODE_TEXT[mode], 'select', { options: Object.values(MODE_TEXT) })];
      if (mode === 'open') {
        warnings.push(`${batchLabel(batch)} 開放後客戶立即可預約`);
        if (isHidden(project, batch.bookingType)) warnings.push(`「${batch.bookingType}」會一併改為客戶可見`);
        if (systemWarning(project)) warnings.push(systemWarning(project));
        warnings.push(...await quotaWarnings(projectId, project, batch));
      } else if (mode === 'closed') warnings.push(`${batchLabel(batch)} 截止後客戶立即無法預約`);
      else warnings.push(`${batchLabel(batch)} 改回依預約開放時間（${toMinute(batch.applicationStart) || '未設定'} ～ ${toMinute(batch.applicationEnd) || '未設定'}）`);
      rows.push({ key: batch.id, title: batchLabel(batch), fields, blocked: modeOf(batch) === mode ? `目前已是「${MODE_TEXT[mode]}」` : undefined });
    }
    return { rows, warnings: [...new Set(warnings)], highRisk: true };
  },
  async execute({ rows, projectId, onProgress }) {
    const undo = [];
    const { applied, failed } = await runRows(rows, async row => {
      const batch = await currentBatch(projectId, row.key);
      const f = getField(row, 'mode');
      if (MODE_TEXT[modeOf(batch)] !== f.before) throw new Error('批次已被其他人修改');
      const mode = Object.keys(MODE_TEXT).find(k => MODE_TEXT[k] === f.after);
      must(await saveBookingBatch({ id: batch.id, openOverride: overrideOf(mode) }));
      const entry = { id: batch.id, label: row.title, before: modeOf(batch), after: mode, shown: '' };
      undo.push(entry);
      if (mode === 'open' && isHidden(await readProject(projectId), batch.bookingType)) {
        must(await updateBookingItemVisibility(projectId, batch.bookingType, true), '批次已開放，但開啟客戶可見失敗');
        entry.shown = batch.bookingType;
      }
      return `${describeRow(row)}${entry.shown ? `，並開啟「${entry.shown}」客戶可見` : ''}`;
    }, { onProgress });
    return { applied, failed, undo: undo.length ? { items: undo } : undefined };
  },
  async undo({ undo, projectId }) {
    const problems = [];
    for (const x of undo.items) {
      const batch = await currentBatch(projectId, x.id).catch(() => null);
      if (!batch || modeOf(batch) !== x.after) { problems.push(`${x.label} 已被更動`); continue; }
      must(await saveBookingBatch({ id: x.id, openOverride: overrideOf(x.before) }));
      if (x.shown) must(await updateBookingItemVisibility(projectId, x.shown, false));
    }
    return report(problems);
  },
};

// ---- 客戶可見 ----
const visibility = {
  async prepare({ items, projectId }) {
    const project = await readProject(projectId);
    const rows = items.map(item => {
      const current = !isHidden(project, item.bookingType);
      return {
        key: item.bookingType, title: item.bookingType, fields: [field('visible', '客戶可見', current, item.visible, 'boolean')],
        blocked: !findItem(project, item.bookingType) ? '沒有這個預約項目' : current === item.visible ? '已是目前設定' : undefined,
      };
    });
    return { rows, warnings: ['立即生效；隱藏後客戶看不到該項目入口'], highRisk: true };
  },
  async execute({ rows, projectId, onProgress }) {
    const undo = [];
    const { applied, failed } = await runRows(rows, async row => {
      const f = getField(row, 'visible');
      if (!isHidden(await readProject(projectId), row.key) !== f.before) throw new Error('設定已被其他人修改');
      must(await updateBookingItemVisibility(projectId, row.key, f.after));
      undo.push({ title: row.key, before: f.before });
    }, { onProgress });
    return { applied, failed, undo: undo.length ? { items: undo } : undefined };
  },
  async undo({ undo, projectId }) {
    const problems = [];
    for (const x of undo.items) {
      if (!isHidden(await readProject(projectId), x.title) === x.before) { problems.push(`${x.title} 已被更動`); continue; }
      must(await updateBookingItemVisibility(projectId, x.title, x.before));
    }
    return report(problems);
  },
};

// ---- 批次時間與總名額 ----
const BATCH_FIELDS = [
  ['applicationStart', '預約開放時間', 'datetime'], ['applicationEnd', '預約結束時間', 'datetime'],
  ['bookingStart', '可預約起始日', 'date'], ['bookingEnd', '可預約結束日', 'date'],
];
const batchValue = (batch, key) => (key.startsWith('application') ? toMinute(batch[key]) : batch[key] || '');
const toStored = (key, value) => (key.startsWith('application') ? fromMinute(value) : value || '');
const totalText = list => (list || []).map(q => `${q.method}－${q.subOption} ${q.limit}`).sort().join('、');
const rangeError = v => {
  if (v.applicationStart && v.applicationEnd && v.applicationStart >= v.applicationEnd) return '預約開放時間必須早於預約結束時間';
  if (v.bookingStart && v.bookingEnd && v.bookingStart > v.bookingEnd) return '可預約起始日不可晚於結束日';
  return '';
};

const updateBatch = {
  async prepare({ items, projectId }) {
    const rows = [];
    for (const item of items) {
      const batch = await resolveBatch(projectId, item);
      const fields = BATCH_FIELDS.filter(([key]) => item[key] !== undefined)
        .map(([key, label, type]) => field(key, label, batchValue(batch, key), String(item[key]).replace('T', ' ').slice(0, type === 'datetime' ? 16 : 10), type));
      let totals = null;
      if (item.totalLimits?.length) {
        totals = [...(batch.subOptionTotalLimits || [])];
        for (const q of item.totalLimits) {
          totals = totals.filter(t => t.method !== q.method || t.subOption !== q.subOption);
          if (q.limit !== null && q.limit !== undefined) totals.push({ method: q.method, subOption: q.subOption, limit: q.limit });
        }
        fields.push(field('subOptionTotalLimits', '子項目總名額', totalText(batch.subOptionTotalLimits), totalText(totals), 'text', { editable: false }));
      }
      const next = { ...Object.fromEntries(BATCH_FIELDS.map(([k]) => [k, batchValue(batch, k)])), ...Object.fromEntries(fields.map(f => [f.key, f.after])) };
      rows.push({ key: batch.id, title: batchLabel(batch), fields, blocked: rangeError(next) || (fields.some(changed) ? undefined : '沒有要修改的內容'), data: { totals } });
    }
    return { rows, warnings: ['立即影響客戶可預約的時間與日期'], highRisk: true };
  },
  async execute({ rows, projectId, onProgress }) {
    const undo = [];
    const { applied, failed } = await runRows(rows, async row => {
      const batch = await currentBatch(projectId, row.key);
      const edits = row.fields.filter(changed);
      const currentOf = key => (key === 'subOptionTotalLimits' ? totalText(batch.subOptionTotalLimits) : batchValue(batch, key));
      if (edits.some(f => !sameValue(currentOf(f.key), f.before))) throw new Error('批次已被其他人修改');
      const error = rangeError({ ...Object.fromEntries(BATCH_FIELDS.map(([k]) => [k, batchValue(batch, k)])), ...Object.fromEntries(edits.map(f => [f.key, f.after])) });
      if (error) throw new Error(error);
      const payload = Object.fromEntries(edits.map(f => [f.key, f.key === 'subOptionTotalLimits' ? row.data.totals : toStored(f.key, f.after)]));
      must(await saveBookingBatch({ id: batch.id, ...payload }));
      undo.push({
        id: batch.id, label: row.title, after: Object.fromEntries(edits.map(f => [f.key, f.after ?? ''])),
        before: Object.fromEntries(edits.map(f => [f.key, f.key === 'subOptionTotalLimits' ? batch.subOptionTotalLimits || [] : f.before ?? ''])),
      });
    }, { onProgress });
    return { applied, failed, undo: undo.length ? { items: undo } : undefined };
  },
  async undo({ undo, projectId }) {
    const problems = [];
    for (const x of undo.items) {
      const batch = await currentBatch(projectId, x.id).catch(() => null);
      const currentOf = key => (key === 'subOptionTotalLimits' ? totalText(batch.subOptionTotalLimits) : batchValue(batch, key));
      if (!batch || Object.entries(x.after).some(([k, v]) => !sameValue(currentOf(k), v))) { problems.push(`${x.label} 已被更動`); continue; }
      must(await saveBookingBatch({ id: x.id, ...Object.fromEntries(Object.entries(x.before).map(([k, v]) => [k, k === 'subOptionTotalLimits' ? v : toStored(k, v)])) }));
    }
    return report(problems);
  },
};

// ---- 新增／刪除批次 ----
const createBatch = {
  async prepare({ items, projectId }) {
    const [project, batches] = [await readProject(projectId), await fetchBookingBatches(projectId)];
    const rows = items.map(item => {
      const values = {
        applicationStart: item.applicationStart.replace('T', ' ').slice(0, 16), applicationEnd: item.applicationEnd.replace('T', ' ').slice(0, 16),
        bookingStart: item.bookingStart, bookingEnd: item.bookingEnd,
      };
      const code = item.batchCode.trim();
      let blocked = rangeError(values);
      if (batches.some(b => b.bookingType === item.bookingType && b.batchCode === code)) blocked = `「${item.bookingType}」批次代號重複`;
      else if (activeItems(project).length && !menuMethods(project, item.bookingType).length) blocked = `「${item.bookingType}」沒有預約方式，請先建立`;
      return {
        key: `${item.bookingType}|${code}`, title: `${item.bookingType}（${code}）`, blocked: blocked || undefined,
        fields: [
          field('quotaMode', '名額模式', null, item.quotaMode || '共用名額', 'select', { options: ['共用名額', '獨立名額'] }),
          ...BATCH_FIELDS.map(([key, label, type]) => field(key, label, null, values[key], type)),
        ],
        data: { bookingType: item.bookingType, batchCode: code },
      };
    });
    const warnings = ['建立後要用「時段名額設定」排時段，並在戶別資料指派批次代號'];
    if (systemWarning(project)) warnings.push(systemWarning(project));
    return { rows, warnings };
  },
  async execute({ rows, projectId, projectName, onProgress }) {
    const undo = [];
    const { applied, failed } = await runRows(rows, async row => {
      const { bookingType, batchCode } = row.data;
      if ((await fetchBookingBatches(projectId)).some(b => b.bookingType === bookingType && b.batchCode === batchCode)) throw new Error('批次代號重複');
      const values = Object.fromEntries(BATCH_FIELDS.map(([k]) => [k, after(row, k) || '']));
      const error = rangeError(values);
      if (error) throw new Error(error);
      const res = must(await saveBatchWithRules({
        batchData: {
          id: null, bookingType, batchCode, projectId, projectName,
          applicationStart: fromMinute(values.applicationStart), applicationEnd: fromMinute(values.applicationEnd),
          bookingStart: values.bookingStart, bookingEnd: values.bookingEnd,
          subOptionTotalLimits: [], quotaMode: after(row, 'quotaMode') === '獨立名額' ? 'isolated' : 'shared', sharedScope: 'sameItem',
        },
        resolutions: {},
      }));
      undo.push({ id: res.id, label: row.title });
      return `新增批次 ${row.title}`;
    }, { onProgress });
    return { applied, failed, undo: undo.length ? { items: undo } : undefined };
  },
  async undo({ undo, projectId }) {
    const problems = [];
    for (const x of undo.items) {
      const batch = await currentBatch(projectId, x.id).catch(() => null);
      const links = batch ? await listBy('batchRuleLinks', ['batchId', '==', x.id], ['isDeleted', '==', false]) : [];
      if (!batch || links.length) { problems.push(`${x.label} 已被更動`); continue; }
      must(await deleteBookingBatch(x.id), '刪除失敗');
    }
    return report(problems);
  },
};

const deleteBatch = {
  async prepare({ items, projectId }) {
    const [households, appointments] = await Promise.all([
      listBy('households', ['projectId', '==', projectId]),
      listBy('appointments', ['projectId', '==', projectId], ['status', '==', '預約中']),
    ]);
    const rows = [];
    for (const item of items) {
      const batch = await resolveBatch(projectId, item);
      const units = households.filter(h => batchCodeOf(h, batch.bookingType) === batch.batchCode).length;
      const booked = appointments.filter(a => a.bookingType === batch.bookingType && a.batchCode === batch.batchCode).length;
      rows.push({ key: batch.id, title: batchLabel(batch), subtitle: `指派 ${units} 戶、預約中 ${booked} 筆`, fields: [field('deleted', '刪除批次', false, true, 'boolean', { editable: false })] });
    }
    return { rows, warnings: ['刪除後無法復原；已成立的預約不會取消，指派此批次的戶別將無法預約'], highRisk: true, irreversible: true };
  },
  async execute({ rows, projectId, onProgress }) {
    const { applied, failed } = await runRows(rows, async row => {
      await currentBatch(projectId, row.key);
      must(await deleteBookingBatch(row.key), '刪除失敗');
      return `刪除批次 ${row.title}`;
    }, { onProgress });
    return { applied, failed };
  },
};

// ---- 時段名額 ----
const slotsText = slot => {
  if (!slot) return '';
  const s = typeof slot === 'number' ? { capacity: slot, methods: [] } : slot;
  const methods = (s.methods || []).map(m => (s.methodLimits?.[m] === undefined ? `${m}不限` : `${m}${s.methodLimits[m]}`));
  const subs = Object.entries(s.subOptionLimits || {}).map(([k, v]) => `${k}${v ? v : '不開放'}`);
  return `名額 ${s.capacity || 0}（${[...methods, ...subs].join('、') || '未開放方式'}）`;
};
const MODE_OF = { 不限: MODE.unlimited, 限額: MODE.limit, 不開放: MODE.closed };

function applySlot(existing, spec, columns) {
  const time = slotKey(spec.time);
  const row = existing ? slotToRow(time, existing, columns) : newRow(time, spec.capacity || 1, columns);
  const set = (key, entry, name) => {
    if (!columns.some(c => c.key === key)) throw new Error(`這個批次沒有「${name}」`);
    if (entry.mode === '限額' && !entry.limit) throw new Error(`${name} 的限額要填 1 以上`);
    row.cells[key] = { mode: MODE_OF[entry.mode], limit: entry.mode === '限額' ? entry.limit : null };
  };
  for (const m of spec.methods || []) set(`m:${m.method}`, m, m.method);
  for (const s of spec.subOptions || []) {
    const column = columns.find(c => c.kind === 'sub' && c.sub === s.name);
    set(column?.key, s, s.name);
  }
  if (spec.capacity) row.capacity = spec.capacity;
  else if (!existing) {
    const total = autoCapacity(row, columns);
    if (!total) throw new Error(`新時段 ${time} 要填時段名額`);
    row.capacity = total;
  }
  row.dirty = true;
  return rowToSlot(row, columns);
}

function datesOf(item) {
  const list = item.dates?.length ? item.dates : datesBetween(item.dateFrom, item.dateTo);
  return [...new Set(list)].filter(d => !item.weekdays?.length || item.weekdays.includes(weekdayOf(d))).sort();
}

const sameSlots = (a, b) => normalizeSlots(a) === normalizeSlots(b);

/** 同頁面儲存：只處理有變的日期，與其他批次共用的日期拆成本批次自己的一份 */
async function saveSlots(projectId, batchId, rules, dates) {
  const saved = Object.fromEntries(Object.keys(dates).filter(d => rules[d]).map(d => [d, rules[d]]));
  const current = Object.fromEntries(Object.entries(dates).map(([d, slots]) => [d, { ...(rules[d] || {}), slots }]));
  const changedDates = Object.keys(planSave({ saved, current }).resolutions);
  if (!changedDates.length) return [];
  const conflicts = await checkDateConflicts(projectId, changedDates, batchId);
  const plan = planSave({ saved, current, conflicts: conflicts.conflictingDates });
  const dailyRules = Object.fromEntries(Object.keys(plan.resolutions).map(d => [d, current[d]]));
  must(await saveBatchWithRules({ batchData: { id: batchId, projectId, dailyRules }, resolutions: plan.resolutions }));
  return plan.split;
}

const slotQuota = {
  async prepare({ items, projectId }) {
    const project = await readProject(projectId);
    const appointments = await fetchActiveAppointmentsForPreview(projectId);
    const work = new Map(); // batchId → { batch, rules, dates: { 日期: { before, after } } }
    const rows = [];
    const warnings = new Set(['只修改本批次；與其他批次共用的日期會分開設定', '立即影響客戶可預約的時段']);
    for (const item of items) {
      const batch = await resolveBatch(projectId, item);
      if (!work.has(batch.id)) work.set(batch.id, { batch, rules: await fetchRulesForBatch(batch.id, { throwOnError: true }), dates: {} });
      const entry = work.get(batch.id);
      const columns = tableColumns(menuMethods(project, batch.bookingType));
      if (!columns.length) throw new Error(`「${batch.bookingType}」沒有預約方式，請先建立`);
      const dates = datesOf(item);
      if (!dates.length) throw new Error('沒有指定日期');
      for (const date of dates) {
        if ((batch.bookingStart && date < batch.bookingStart) || (batch.bookingEnd && date > batch.bookingEnd)) {
          rows.push({ key: `${batch.id}|${date}`, title: `${batchLabel(batch)} ${date}`, fields: [], blocked: `不在可預約期間 ${batch.bookingStart} ～ ${batch.bookingEnd}` });
          continue;
        }
        const state = entry.dates[date] || (entry.dates[date] = { before: entry.rules[date]?.slots || {}, after: clone(entry.rules[date]?.slots || {}) });
        if (item.clear || item.replace) state.after = {};
        if (item.clear) continue;
        for (const time of item.removeTimes || []) delete state.after[slotKey(time)];
        for (const spec of item.slots || []) {
          const time = slotKey(spec.time);
          state.after[time] = applySlot(state.after[time] || (item.replace ? state.before[time] : undefined), spec, columns);
        }
      }
    }
    for (const { batch, dates } of work.values()) {
      for (const [date, state] of Object.entries(dates).sort()) {
        const times = [...new Set([...Object.keys(state.before), ...Object.keys(state.after)])].sort();
        const fields = times
          .filter(t => !sameSlots({ [t]: state.before[t] || 0 }, { [t]: state.after[t] || 0 }) || !state.before[t] !== !state.after[t])
          .map(t => field(`slot:${t}`, t, slotsText(state.before[t]), slotsText(state.after[t]), 'text', { editable: false }));
        for (const t of times) {
          const booked = appointments.filter(a => a.date === date && a.timeSlot === t && a.batchCode === batch.batchCode && a.bookingType === batch.bookingType).length;
          const capacity = Number(state.after[t]?.capacity) || 0;
          if (booked > capacity) warnings.add(`${date} ${t} 已有 ${booked} 筆預約，超過新名額 ${capacity}（原預約保留）`);
        }
        rows.push({ key: `${batch.id}|${date}`, title: `${batchLabel(batch)} ${date}`, fields, blocked: fields.length ? undefined : '沒有變更', data: { batchId: batch.id, date, slots: state.after, before: state.before } });
      }
    }
    return { rows, warnings: [...warnings], highRisk: true };
  },

  async execute({ rows, projectId, onProgress }) {
    const applied = []; const failed = []; const undo = [];
    const byBatch = new Map();
    for (const row of rows) byBatch.set(row.data.batchId, [...(byBatch.get(row.data.batchId) || []), row]);
    for (const [batchId, list] of byBatch) {
      onProgress?.(`${list.length} 天`);
      try {
        await currentBatch(projectId, batchId);
        const rules = await fetchRulesForBatch(batchId, { throwOnError: true });
        const dates = {}; const done = [];
        for (const row of list) {
          if (!sameSlots(rules[row.data.date]?.slots || {}, row.data.before)) { failed.push(`${row.title}：資料已被其他人修改`); continue; }
          dates[row.data.date] = row.data.slots;
          done.push(row);
        }
        if (!done.length) continue;
        const split = await saveSlots(projectId, batchId, rules, dates);
        for (const row of done) applied.push(`${describeRow(row)}${split.some(s => s.date === row.data.date) ? '（已與其他批次分開設定）' : ''}`);
        undo.push({ batchId, label: done[0].title, dates: Object.fromEntries(done.map(r => [r.data.date, { before: r.data.before, after: r.data.slots }])) });
      } catch (e) {
        failed.push(...list.map(r => `${r.title}：${e?.message || '執行失敗'}`));
      }
    }
    return { applied, failed, undo: undo.length ? { items: undo } : undefined };
  },

  async undo({ undo, projectId }) {
    const problems = [];
    for (const x of undo.items) {
      const rules = await fetchRulesForBatch(x.batchId, { throwOnError: true });
      if (Object.entries(x.dates).some(([d, v]) => !sameSlots(rules[d]?.slots || {}, v.after))) { problems.push(`${x.label} 的時段已被更動`); continue; }
      await currentBatch(projectId, x.batchId);
      await saveSlots(projectId, x.batchId, rules, Object.fromEntries(Object.entries(x.dates).map(([d, v]) => [d, v.before])));
    }
    return report(problems);
  },
};

// ---- 一般設定 ----
const REMINDER_DEFAULT = { enabled: false, time: '10:00' };
const groupsText = groups => (groups || []).map(g => (g.types || []).join('＋')).join('、');
const conditionsText = list => (list || []).map(c => `${c.bookingType}：${(c.methods || []).join('、')}`).join('；');
const PUBLISH_TIME = ['publishStartTime', 'publishEndTime'];
// [參數, 標籤, 型別, 讀取, 寫入(設定物件, 值)]
const reminder = project => (project.reportSettings ||= {});
const SETTINGS = [
  ['enableScheduledPublish', '啟用定時開關', 'boolean', p => p.enableScheduledPublish === true],
  ['publishStartTime', '自動開啟時間', 'datetime', p => toMinute(p.publishStartTime)],
  ['publishEndTime', '自動關閉時間', 'datetime', p => toMinute(p.publishEndTime)],
  ['validateId', '驗證碼機制', 'select', p => p.validateId || 'OFF'],
  ['checkDuplicate', '檢查重複預約', 'select', p => p.checkDuplicate || 'OFF'],
  ['showReportUploadButton', '啟用上傳驗屋報告', 'boolean', p => p.showReportUploadButton === true],
  ['logoSize', 'LOGO尺寸', 'select', p => p.logoSize || 'medium'],
  ['capacityGroups', '名額共用群組', 'text', p => groupsText(p.bookingCapacityGroups), (next, v) => { next.bookingCapacityGroups = v.filter(g => g.length >= 2).map(types => ({ types })); }],
  ['reminderEnabled', '每日提醒排程', 'boolean', p => p.reportSettings?.uploadReminderSchedule?.enabled === true, (next, v) => { reminder(next).uploadReminderSchedule = { ...REMINDER_DEFAULT, ...reminder(next).uploadReminderSchedule, enabled: v }; }],
  ['reminderTime', '提醒時間', 'text', p => p.reportSettings?.uploadReminderSchedule?.time || '', (next, v) => { reminder(next).uploadReminderSchedule = { ...REMINDER_DEFAULT, ...reminder(next).uploadReminderSchedule, time: v }; }],
  ['reminderDays', '驗屋後天數', 'text', p => (p.reportSettings?.uploadReminderDays || []).join('、'), (next, v) => { reminder(next).uploadReminderDays = v; }],
  ['reminderConditions', '提醒對象', 'text', p => conditionsText(p.reportSettings?.uploadReminderConditions), (next, v) => { reminder(next).uploadReminderConditions = v.filter(c => c.methods.length); }],
  ['reminderSubject', '提醒主旨', 'text', p => p.reportSettings?.uploadReminderEmail?.subject || '', (next, v) => { reminder(next).uploadReminderEmail = { ...reminder(next).uploadReminderEmail, subject: v }; }],
  ['reminderBody', '提醒內文', 'textarea', p => p.reportSettings?.uploadReminderEmail?.body || '', (next, v) => { reminder(next).uploadReminderEmail = { ...reminder(next).uploadReminderEmail, body: v }; }],
  ['googleSheetId', '戶別 Sheet ID', 'text', p => p.googleSheetId || ''],
  ['googleSheetTabName', '戶別工作表', 'text', p => p.googleSheetTabName || ''],
  ['appointmentsSheetId', '預約 Sheet ID', 'text', p => p.appointmentsSheetId || ''],
  ['appointmentsSheetTabName', '預約工作表', 'text', p => p.appointmentsSheetTabName || ''],
];
const OPTIONS = { validateId: ['ON', 'OFF'], checkDuplicate: ['ON', 'OFF'], logoSize: ['small', 'medium', 'large', 'xlarge', 'xxlarge'] };
const RAW_KEYS = { capacityGroups: 'bookingCapacityGroups' };
const projectKey = param => RAW_KEYS[param] || (param.startsWith('reminder') ? 'reportSettings' : param);
const SIMPLE = ['boolean', 'select', 'datetime'];
const plain = (key, value) => (PUBLISH_TIME.includes(key) ? toMinute(value) : value);

const settings = {
  async prepare({ items, projectId }) {
    const project = await readProject(projectId);
    const item = items[0];
    const next = clone(project);
    const fields = [];
    for (const [key, label, type, read, write] of SETTINGS) {
      if (item[key] === undefined) continue;
      const before = read(project);
      let value = item[key];
      if (type === 'datetime') value = String(value).replace('T', ' ').slice(0, 16);
      if (write) write(next, value);
      const shown = write ? read(next) : value;
      fields.push(field(key, label, before, shown, type, { ...(OPTIONS[key] ? { options: OPTIONS[key] } : {}), editable: !write && (SIMPLE.includes(type) || /Sheet/.test(key)) }));
    }
    const warnings = ['儲存後立即生效'];
    if (item.reminderEnabled || item.reminderConditions) warnings.push('每日提醒排程會自動寄 Email 給未上傳驗屋報告的預約人');
    if (item.enableScheduledPublish !== undefined || item.publishStartTime || item.publishEndTime) warnings.push('定時開關會影響客戶能否預約（總開關需同時開啟）');
    const blocked = fields.some(changed) ? undefined : '沒有要修改的內容';
    return { rows: [{ key: projectId, title: '預約系統設定', fields, blocked, data: { item } }], warnings, highRisk: true };
  },
  async execute({ rows, projectId }) {
    let undo;
    const { applied, failed } = await runRows(rows, async row => {
      const project = await readProject(projectId);
      const edits = row.fields.filter(changed);
      const reader = key => SETTINGS.find(s => s[0] === key);
      if (edits.some(f => !sameValue(reader(f.key)[3](project), f.before))) throw new Error('設定已被其他人修改');
      const next = clone(project);
      const payload = {};
      for (const f of edits) {
        const [key, , type, , write] = reader(f.key);
        const top = projectKey(key);
        if (write) { write(next, row.data.item[key]); payload[top] = next[top]; }
        else payload[top] = type === 'datetime' ? fromMinute(f.after) : f.after;
      }
      const before = Object.fromEntries(Object.keys(payload).map(k => [k, PUBLISH_TIME.includes(k) ? toMinute(project[k]) : project[k] ?? null]));
      must(await updateProjectSettings(projectId, payload));
      const now = await readProject(projectId);
      undo = { before, after: Object.fromEntries(Object.keys(payload).map(k => [k, plain(k, now[k])])) };
    });
    return { applied, failed, undo };
  },
  async undo({ undo, projectId }) {
    const project = await readProject(projectId);
    if (Object.entries(undo.after).some(([k, v]) => !sameValue(plain(k, project[k]), v))) return { ok: false, message: '設定已被更動' };
    const empty = { reportSettings: {}, bookingCapacityGroups: [], validateId: 'OFF', checkDuplicate: 'OFF', logoSize: 'medium' };
    must(await updateProjectSettings(projectId, Object.fromEntries(Object.entries(undo.before).map(([k, v]) => [k,
      PUBLISH_TIME.includes(k) ? (v ? fromMinute(v) : null) : v ?? empty[k] ?? (/Sheet/.test(k) ? '' : false)]))));
    return { ok: true };
  },
};

// ---- 預約頁內容 ----
// [參數, 標籤, 型別, 在項目設定內的路徑]
const PAGE_FIELDS = [
  ['pageTitle', '大標題', 'text', ['pageTitle']], ['greeting', '招呼語', 'textarea', ['intro', 'greeting']], ['body', '內文說明', 'textarea', ['intro', 'body']],
  ['footer', '頁尾文字', 'textarea', ['intro', 'footer']], ['closingText', '結束語', 'textarea', ['intro', 'closingText']],
  ['alertShow', '顯示預約說明', 'boolean', ['intro', 'alert', 'show']], ['alertTitle', '預約說明標題', 'text', ['intro', 'alert', 'title']],
  ['alertText', '預約說明內容', 'textarea', ['intro', 'alert', 'text']], ['alertConfirm', '須勾選我已閱讀', 'boolean', ['intro', 'alert', 'showConfirmation']],
  ['dateReminderShow', '顯示日期提醒', 'boolean', ['intro', 'datePickerReminder', 'show']], ['dateReminderContent', '日期提醒內容', 'textarea', ['intro', 'datePickerReminder', 'content']],
  ['contactName', '聯絡人', 'text', ['intro', 'contact', 'name']], ['contactPhone', '聯絡電話', 'text', ['intro', 'contact', 'phone']],
];
const HTML_FIELDS = new Set(['greeting', 'body', 'footer', 'closingText', 'alertText', 'dateReminderContent']);
export const toHtml = text => (!text || /<[a-z][\s\S]*>/i.test(text) ? text : String(text).split('\n').map(line => `<p>${line.replace(/&/g, '&amp;').replace(/</g, '&lt;') || '<br>'}</p>`).join(''));
const getPath = (obj, path) => path.reduce((v, k) => v?.[k], obj);
const setPath = (obj, path, value) => { let cur = obj; path.slice(0, -1).forEach(k => { cur = cur[k] ||= {}; }); cur[path.at(-1)] = value; };
const baseSettings = (project, title) => clone(project.pageSettingsByItem?.[title]) || {
  pageTitle: project.pageTitle || '', visibleToCustomer: true, intro: clone(project.intro) || {},
};
const faqText = list => (list || []).map(f => `Q ${f.q}\nA ${f.a}`).join('\n');
const attachmentNames = (project, paths) => (paths || []).map(p => (project.attachmentLibrary || []).find(f => f.path === p)?.name).filter(Boolean);

const pageText = {
  async prepare({ items, projectId }) {
    const project = await readProject(projectId);
    const rows = items.map(item => {
      const title = item.bookingType;
      const current = baseSettings(project, title);
      const fields = [];
      for (const [key, label, type, path] of PAGE_FIELDS) {
        if (item[key] === undefined) continue;
        const value = HTML_FIELDS.has(key) ? toHtml(item[key]) : item[key];
        fields.push(field(key, label, getPath(current, path) ?? (type === 'boolean' ? false : ''), value, type));
      }
      if (item.faq) fields.push(field('faq', '常見問答', faqText(current.intro?.faq), faqText(item.faq), 'textarea', { editable: false }));
      const library = (project.attachmentLibrary || []).map(f => f.name);
      let unknown = [];
      if (item.attachments) {
        unknown = item.attachments.filter(n => !library.includes(n));
        fields.push(field('attachments', '顯示附件', current.intro?.showAttachments ? attachmentNames(project, current.intro.selectedAttachmentPaths) : [], item.attachments, 'multiselect', { options: library }));
      }
      let blocked = '';
      if (!findItem(project, title)) blocked = '沒有這個預約項目';
      else if (unknown.length) blocked = `附件庫沒有：${unknown.join('、')}（要先在頁面上傳）`;
      else if (!fields.some(changed)) blocked = '沒有要修改的內容';
      return { key: title, title: `${title} 預約頁`, fields, blocked: blocked || undefined, data: { faq: item.faq || null, before: project.pageSettingsByItem?.[title] ?? null } };
    });
    return { rows, warnings: ['儲存後客戶的預約頁立即更新'] };
  },
  async execute({ rows, projectId, onProgress }) {
    const undo = [];
    const { applied, failed } = await runRows(rows, async row => {
      const project = await readProject(projectId);
      const title = row.key;
      if (stable(project.pageSettingsByItem?.[title] ?? null) !== stable(row.data.before)) throw new Error('設定已被其他人修改');
      const next = baseSettings(project, title);
      next.intro ||= {};
      for (const f of row.fields.filter(changed)) {
        const spec = PAGE_FIELDS.find(s => s[0] === f.key);
        if (spec) setPath(next, spec[3], f.after ?? '');
        else if (f.key === 'faq') next.intro.faq = row.data.faq;
        else {
          next.intro.selectedAttachmentPaths = (f.after || []).map(n => (project.attachmentLibrary || []).find(x => x.name === n)?.path).filter(Boolean);
          next.intro.showAttachments = next.intro.selectedAttachmentPaths.length > 0;
        }
      }
      if (next.intro.alert && next.intro.alert.show === false) next.intro.alert.showConfirmation = false;
      must(await updateProjectSettings(projectId, { pageSettingsByItem: { ...(project.pageSettingsByItem || {}), [title]: next } }));
      undo.push({ title, before: project.pageSettingsByItem?.[title] ?? null, after: next });
    }, { onProgress });
    return { applied, failed, undo: undo.length ? { items: undo } : undefined };
  },
  async undo({ undo, projectId }) {
    const problems = [];
    for (const x of undo.items) {
      const project = await readProject(projectId);
      // 客戶可見另有開關與排程會改，不算內容被更動
      const current = project.pageSettingsByItem?.[x.title];
      if (stable(content(current)) !== stable(content(x.after))) { problems.push(`${x.title} 的預約頁已被更動`); continue; }
      const map = { ...(project.pageSettingsByItem || {}) };
      if (x.before) map[x.title] = { ...x.before, visibleToCustomer: current.visibleToCustomer };
      else delete map[x.title];
      must(await updateProjectSettings(projectId, { pageSettingsByItem: map }));
    }
    return report(problems);
  },
};
const content = settings => (settings ? { ...settings, visibleToCustomer: undefined } : null);
// 物件鍵順序不影響比對
export const stable = value => JSON.stringify(value ?? null, (_, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v));

// ---- 預約項目與方式 ----
const menuText = menu => (menu || []).filter(i => !i.deleted).map(i => `${i.title}（${activeMethods(i).map(m => m.title + (m.subOptions?.length ? `：${m.subOptions.join('/')}` : '') + (m.triggerAuthFlow ? '［授權］' : '')).join('、')}）`).join('；');

/** 依頁面的新增／改名／刪除（標記）／復原規則改選單；回傳 { menu, added: 新子選項, rename?, blocked } */
function applyMenu(menu, item) {
  let list = clone(menu || []);
  const { action, bookingType: title, method: name } = item;
  const live = list.find(i => i.title === title && !i.deleted);
  const removed = list.find(i => i.title === title && i.deleted);
  const mark = target => { target.deleted = true; target.deletedAt = new Date().toISOString(); };
  const unmark = target => { delete target.deleted; delete target.deletedAt; };
  const sorted = entries => {
    const order = item.order || [];
    const active = entries.filter(e => !e.deleted);
    if (order.length !== active.length || active.some(e => !order.includes(e.title))) return null;
    return [...order.map(t => active.find(e => e.title === t)), ...entries.filter(e => e.deleted)];
  };
  let added = [];
  let rename = null;
  if (action === '排序項目') {
    list = sorted(list);
    if (!list) return { blocked: '順序要列出目前全部預約項目' };
  } else if (!title) return { blocked: '缺少預約項目' };
  else if (action === '新增項目') {
    if (live || removed) return { blocked: '已有同名的預約項目（已刪除的請用復原）' };
    list.push({ title, methods: [] });
  } else if (action === '復原項目') {
    if (!removed) return { blocked: '沒有已刪除的同名項目' };
    unmark(removed);
  } else if (action === '永久刪除項目') {
    if (!removed) return { blocked: '只能永久刪除已刪除的項目' };
    list.splice(list.indexOf(removed), 1);
  } else if (!live) return { blocked: `沒有「${title}」這個預約項目` };
  else if (action === '刪除項目') mark(live);
  else if (action === '改名項目') {
    const next = String(item.newName || '').trim();
    if (!next || list.some(i => i.title === next)) return { blocked: next ? '已有同名的預約項目' : '缺少新名稱' };
    live.title = next;
    rename = [title, next];
  } else {
    live.methods ||= [];
    if (action === '排序方式') {
      const next = sorted(live.methods);
      if (!next) return { blocked: '順序要列出目前全部方式' };
      live.methods = next;
      return { menu: list, added };
    }
    const method = live.methods.find(m => m.title === name && !m.deleted);
    const gone = live.methods.find(m => m.title === name && m.deleted);
    if (!name) return { blocked: '缺少方式名稱' };
    const inUse = new Set(list.filter(i => !i.deleted).flatMap(i => activeMethods(i).filter(m => m !== method).flatMap(m => m.subOptions || [])));
    const fresh = (item.subOptions || []).filter(s => !(method?.subOptions || []).includes(s) && !inUse.has(s));
    if (action === '新增方式') {
      if (method || gone) return { blocked: '已有同名的方式（已刪除的請用復原）' };
      live.methods.push({ title: name, customFields: [], triggerAuthFlow: !!item.authFlow, askOwnerPresence: !!item.authFlow && !!item.askPresence, subOptions: item.subOptions || [] });
      added = fresh;
    } else if (action === '復原方式') {
      if (!gone) return { blocked: '沒有已刪除的同名方式' };
      unmark(gone);
    } else if (action === '永久刪除方式') {
      if (!gone) return { blocked: '只能永久刪除已刪除的方式' };
      live.methods.splice(live.methods.indexOf(gone), 1);
    } else if (!method) return { blocked: `沒有「${name}」這個方式` };
    else if (action === '刪除方式') mark(method);
    else if (action === '改名方式') {
      const next = String(item.newName || '').trim();
      if (!next || live.methods.some(m => m.title === next)) return { blocked: next ? '已有同名的方式' : '缺少新名稱' };
      method.title = next;
    } else {
      if (item.authFlow !== undefined) method.triggerAuthFlow = item.authFlow;
      if (item.askPresence !== undefined) method.askOwnerPresence = item.askPresence;
      if (!method.triggerAuthFlow) method.askOwnerPresence = false;
      if (item.subOptions) { method.subOptions = item.subOptions; added = fresh; }
    }
  }
  return { menu: list, added, rename };
}

/** 項目改名時預約頁設定跟著搬（同頁面） */
function movePage(pages, [from, to]) {
  const next = { ...(pages || {}) };
  if (next[from]) { next[to] ||= next[from]; delete next[from]; }
  return next;
}

/** 項目改名時 LINE 通知設定跟著搬；失敗的回傳說明文字 */
async function moveLineNotify(projectId, renames) {
  const problems = [];
  for (const [from, to] of renames) {
    try { await notifyCall('rename', projectId, { from, to }); } catch (e) { problems.push(`「${to}」的 LINE 通知設定沒有搬過來：${e.message}`); }
  }
  return problems;
}

const menuOp = {
  async prepare({ items, projectId }) {
    const project = await readProject(projectId);
    let menu = project.bookingMenu || [];
    const rows = [];
    const warnings = ['立即影響客戶預約頁的選項；批次以項目名稱對應', '新增的子項目在現有時段預設不開放'];
    let irreversible = false;
    for (const [index, item] of items.entries()) {
      const result = applyMenu(menu, item);
      const label = [item.action, [item.bookingType, item.method].filter(Boolean).join('／'), item.newName && `→ ${item.newName}`].filter(Boolean).join(' ');
      const same = !result.blocked && stable(result.menu) === stable(menu);
      rows.push({
        key: String(index), title: label, blocked: result.blocked || (same ? '沒有變更' : undefined),
        fields: result.blocked ? [] : [field('menu', '預約選單', menuText(menu), menuText(result.menu), 'text', { editable: false })],
        data: { item },
      });
      if (result.blocked) continue;
      menu = result.menu;
      if (item.action.startsWith('永久')) irreversible = true;
      if (item.action.startsWith('改名')) warnings.push('改名不會更新既有批次、時段、預約紀錄上的舊名稱');
    }
    return { rows, warnings: [...new Set(warnings)], highRisk: true, irreversible };
  },
  async execute({ rows, projectId }) {
    const project = await readProject(projectId);
    const original = project.bookingMenu || [];
    let menu = original;
    let pages = project.pageSettingsByItem;
    const added = [];
    const renames = [];
    const itemRenames = [];
    const applied = []; const failed = [];
    for (const row of rows) {
      const result = applyMenu(menu, row.data.item);
      if (result.blocked) { failed.push(`${row.title}：${result.blocked}`); continue; }
      menu = result.menu;
      added.push(...result.added);
      if (result.rename) itemRenames.push(result.rename);
      if (result.rename && pages?.[result.rename[0]]) { renames.push(result.rename); pages = movePage(pages, result.rename); }
      applied.push(row.title);
    }
    if (!applied.length) return { applied, failed };
    must(await updateProjectSettings(projectId, { bookingMenu: menu, ...(renames.length ? { pageSettingsByItem: pages } : {}) }));
    if (added.length) {
      const res = await markNewBookingItemsUnopened(projectId, { methods: [], subOptions: added });
      if (res.status !== 'success') failed.push(`新子項目同步到現有時段失敗：${res.message}`);
    }
    failed.push(...await moveLineNotify(projectId, itemRenames));
    const permanent = rows.some(r => r.data.item.action.startsWith('永久'));
    return { applied, failed, undo: permanent ? undefined : { before: original, after: menu, renames, itemRenames } };
  },
  async undo({ undo, projectId }) {
    const project = await readProject(projectId);
    if (stable(project.bookingMenu || []) !== stable(undo.after)) return { ok: false, message: '預約選單已被更動' };
    let pages = project.pageSettingsByItem;
    for (const [from, to] of [...undo.renames].reverse()) pages = movePage(pages, [to, from]);
    must(await updateProjectSettings(projectId, { bookingMenu: undo.before, ...(undo.renames.length ? { pageSettingsByItem: pages } : {}) }));
    return report(await moveLineNotify(projectId, (undo.itemRenames || []).map(([from, to]) => [to, from]).reverse()));
  },
};

export default {
  'booking.set_system_switch': systemSwitch,
  'booking.set_batch_open': batchOpen,
  'booking.set_item_visibility': visibility,
  'booking.update_batch': updateBatch,
  'booking.create_batch': createBatch,
  'booking.delete_batch': deleteBatch,
  'booking.set_slot_quota': slotQuota,
  'booking.update_settings': settings,
  'booking.update_page_text': pageText,
  'booking.update_menu': menuOp,
};
