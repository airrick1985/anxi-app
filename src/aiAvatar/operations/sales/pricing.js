// 排程調價與退戶補調價：一律呼叫排程更新的 Cloud Function（與頁面相同）
import { scheduledUpdateApi } from '@/api';
import { planPriceUpdate, describePriceConfig, hasPriceAdjustment } from '@/utils/scheduledPricePlan';
import { applyCatchUpSteps, itemLabel, normalizeManualStep, describeManualStep } from '@/utils/priceCatchUp';
import { runRows, sameValue } from '../../registry';
import { listByProject, ok, values, undoEach } from './common';

const api = async (action, projectId, user, extra = {}) => ok(await scheduledUpdateApi({ action, projectId, userKey: user.key, ...extra }), '處理失敗');

const MODES = { 每坪加價: 'perPing', 每戶加價: 'perUnit', 百分比: 'percent' };
const statusKey = s => (['可售', '空', ''].includes(String(s).trim()) ? '' : String(s).trim());
const toLocal = v => (v ? String(v).replace('T', ' ').slice(0, 16) : null);
const toMillis = v => new Date(`${String(v).replace(' ', 'T')}:00+08:00`).getTime();
const jobList = async (projectId, user) => (await api('list', projectId, user)).jobs;

function configOf(item, v) {
  return {
    statuses: (v.statuses || []).map(statusKey),
    buildings: item.buildings || [], excludedUnitIds: item.excludedUnitIds || [], dateRules: [],
    house: { mode: MODES[v.mode] || 'perPing', list: v.listAmount ?? null, floor: v.floorAmount ?? null },
    parking: {
      enabled: !!item.parking?.length, mode: 'fixed',
      amounts: Object.fromEntries((item.parking || []).map(p => [p.type, { list: p.list ?? null, floor: p.floor ?? null }])),
    },
  };
}

async function impact(projectId, config) {
  const [units, spots] = await Promise.all([listByProject('salesHouseholds', projectId), listByProject('salesParkings', projectId)]);
  const plan = planPriceUpdate(units, spots, config);
  const changed = list => list.filter(r => !r.excluded && Object.keys(r.changes).length);
  return { households: changed(plan.households), parkings: changed(plan.parkings) };
}

const schedulePrice = {
  async prepare({ items, projectId, user }) {
    const item = items[0];
    const mode = item.mode || '每坪加價';
    const [{ recipients, selfKey }, parameters] = await Promise.all([api('recipients', projectId, user), listByProject('salesParameters', projectId)]);
    const wanted = item.recipients?.length ? recipients.filter(r => item.recipients.includes(r.name)).map(r => r.userKey) : [selfKey];
    const statuses = (item.statuses || []).map(s => statusKey(s) || '可售');
    const v = { statuses, mode, listAmount: item.listAmount ?? null, floorAmount: item.floorAmount ?? null };
    const config = configOf(item, v);
    const hit = await impact(projectId, config);
    const sample = hit.households.slice(0, 8).map(r => `${r.id} ${Object.values(r.changes).map(c => `${c.from}→${c.to}`)[0]}`).join('、');
    return {
      rows: [{
        key: 'schedule', title: '排程調價', subtitle: `目前符合：${hit.households.length} 戶、${hit.parkings.length} 個車位`,
        data: { item },
        fields: [
          { key: 'runNow', label: '立即執行', type: 'boolean', before: null, after: item.runNow === true },
          { key: 'runAt', label: '執行時間', type: 'datetime', before: null, after: toLocal(item.runAt) },
          { key: 'statuses', label: '套用狀態', type: 'multiselect', options: [...new Set(['可售', ...parameters.map(p => p.statusName).filter(Boolean), ...statuses])], before: null, after: statuses, required: true },
          { key: 'mode', label: '調整方式', type: 'select', options: Object.keys(MODES), before: null, after: mode },
          { key: 'listAmount', label: '表價調整', type: 'number', before: null, after: v.listAmount },
          { key: 'floorAmount', label: '底價調整', type: 'number', before: null, after: v.floorAmount },
          { key: 'recipients', label: 'LINE 通知', type: 'multiselect', options: recipients.map(r => ({ title: r.name, value: r.userKey })), before: null, after: wanted },
        ],
      }],
      highRisk: true,
      warnings: [
        `${describePriceConfig(config)}（執行當下重新判斷套用對象）`,
        sample ? `目前試算：${sample}${hit.households.length > 8 ? '…' : ''}` : '目前沒有符合的戶別',
        `執行後會 LINE 通知：${recipients.filter(r => wanted.includes(r.userKey)).map(r => r.name).join('、') || '無'}`,
      ],
    };
  },
  async execute({ rows, projectId, user }) {
    const undo = [];
    const { applied, failed } = await runRows(rows, async row => {
      const v = values(row);
      const config = configOf(row.data?.item || {}, v);
      if (!config.statuses.length) throw new Error('請至少勾選一個狀態');
      if (!hasPriceAdjustment(config)) throw new Error('請填寫調整金額');
      if (!v.runNow && !v.runAt) throw new Error('請設定執行時間');
      const res = await api('savePrice', projectId, user, {
        config, recipients: v.recipients || [], runNow: v.runNow === true, ...(v.runNow ? {} : { runAt: toMillis(v.runAt) }),
      });
      undo.push({ title: row.title, jobId: res.jobId });
      if (v.runNow && res.ran !== 'done') return `排程已建立，${res.ran === 'retry' ? '執行失敗，系統會自動重試' : '尚未完成，請到排程清單查看'}`;
      return `${describePriceConfig(config)}：${v.runNow ? '已執行' : `已排定 ${v.runAt}`}`;
    });
    return { applied, failed, ...(undo.length ? { undo } : {}) };
  },
  async undo({ undo, projectId, user }) {
    return undoEach(undo, async ({ jobId }) => {
      const job = (await jobList(projectId, user)).find(j => j.id === jobId);
      if (job?.status === 'pending') await api('cancel', projectId, user, { jobId });
      else if (job?.status === 'done') await api('revert', projectId, user, { jobId });
      else throw new Error('排程目前無法取消或還原');
    });
  },
};

const ACTIONS = { 取消: ['cancel', 'pending', '已取消'], 立即執行: ['runNow', 'pending', '已執行'], 還原: ['revert', 'done', '已還原'] };

const manageSchedule = {
  async prepare({ items, projectId, user }) {
    const jobs = await jobList(projectId, user);
    const rows = items.map(item => {
      const job = jobs.find(j => j.id === item.jobId);
      if (!job) throw new Error(`找不到排程 ${item.jobId}`);
      const need = ACTIONS[item.action][1];
      return {
        key: job.id, title: job.summary || job.id,
        fields: [{ key: 'action', label: '動作', type: 'text', before: null, after: item.action, editable: false }],
        data: { action: item.action },
        ...(job.status !== need ? { blocked: need === 'pending' ? '只有待執行的排程可以操作' : '只有已完成的排程可以還原' } : {}),
      };
    });
    return { rows, highRisk: true, irreversible: true, warnings: items.some(i => i.action === '立即執行') ? ['立即執行後會 LINE 通知排程設定的同事'] : [] };
  },
  async execute({ rows, projectId, user, onProgress }) {
    const { applied, failed } = await runRows(rows, async row => {
      const [action, , done] = ACTIONS[row.data?.action] || [];
      if (!action) throw new Error('不支援的動作');
      const res = await api(action, projectId, user, { jobId: row.key });
      if (action === 'runNow' && res.ran !== 'done') return `${row.title}：尚未完成，請到排程清單查看`;
      return `${row.title}：${done}${action === 'revert' && res.skippedCount ? `（${res.skippedCount} 項已被改過，未還原）` : ''}`;
    }, { onProgress });
    return { applied, failed };
  },
};

const stepsFor = (preview, jobIds) => preview.steps.filter(s => !jobIds?.length || jobIds.includes(s.jobId));

const manualOf = item => ([item.manualList, item.manualFloor, item.parkingList, item.parkingFloor].some(v => v) ? {
  house: { mode: MODES[item.manualMode] || 'perPing', list: item.manualList ?? null, floor: item.manualFloor ?? null },
  parking: { list: item.parkingList ?? null, floor: item.parkingFloor ?? null },
} : null);

const priceCatchUp = {
  async prepare({ items, projectId, user }) {
    const item = items[0];
    const preview = await api('catchUpPreview', projectId, user, { cancelledDocId: item.cancelledDocId });
    if (preview.blocked) throw new Error(`${preview.blocked}，無法補調價`);
    const manual = manualOf(item);
    const config = manual && normalizeManualStep(manual);
    const auto = item.skipScheduled ? [] : stepsFor(preview, item.jobIds);
    const steps = [...auto, ...(config ? [{ id: 'manual', config, summary: describeManualStep(config) }] : [])];
    const result = applyCatchUpSteps(preview.unit, preview.spots, steps);
    if (!result.changed) throw new Error('沒有可補上的調整');
    return {
      rows: [{
        key: item.cancelledDocId, title: preview.unitId, data: { jobIds: auto.map(s => s.jobId), manual: config ? manual : null },
        fields: result.totals.map(t => ({ key: t.key, label: itemLabel(t), type: 'number', unit: '萬', before: t.from, after: t.to, editable: false })),
      }],
      highRisk: true, irreversible: true,
      warnings: steps.map(s => `補上：${s.summary}`),
    };
  },
  async execute({ rows, projectId, user }) {
    const { applied, failed } = await runRows(rows, async row => {
      // expect 為預覽卡上的最終價，後端重算不同就拒絕
      await api('catchUpApply', projectId, user, {
        cancelledDocId: row.key, steps: [...(row.data?.jobIds || []).map(jobId => ({ jobId, off: [] })), ...(row.data?.manual ? [{ manual: row.data.manual, off: [] }] : [])],
        expect: Object.fromEntries(row.fields.map(f => [f.key, f.after])),
      });
      return `${row.title}：已補上調價（${row.fields.filter(f => !sameValue(f.before, f.after)).map(f => `${f.label} ${f.before} → ${f.after}`).join('、')}）`;
    });
    return { applied, failed };
  },
};

// ---- 逐戶填價排程（房屋價不含露臺；車位直接填價）----
const priceKeys = { u: ['price_list_house_only', 'price_floor_house_only', '房屋表價', '房屋底價'], s: ['price_list', 'price_floor', '表價', '底價'] };

async function targets(projectId, keys) {
  const [units, spots] = await Promise.all([listByProject('salesHouseholds', projectId), listByProject('salesParkings', projectId)]);
  return keys.map(key => {
    const kind = key[0]; const id = key.slice(2);
    const found = kind === 'u' ? units.find(u => u.unitId === id) : spots.find(s => s.spotId === id);
    if (!found) throw new Error(`查無${kind === 'u' ? '戶別' : '車位'} ${id}`);
    return { key, kind, id, doc: found };
  });
}

const scheduleManual = {
  async prepare({ items, projectId, user }) {
    const list = await targets(projectId, items.map(i => (i.spotId ? `s:${i.spotId}` : `u:${i.unitId}`)));
    const head = items[0];
    const { recipients, selfKey } = await api('recipients', projectId, user);
    const wanted = head.recipients?.length ? recipients.filter(r => head.recipients.includes(r.name)).map(r => r.userKey) : [selfKey];
    const rows = [{
      key: 'schedule', title: '排程設定',
      fields: [
        { key: 'runNow', label: '立即執行', type: 'boolean', before: null, after: head.runNow === true },
        { key: 'runAt', label: '執行時間', type: 'datetime', before: null, after: toLocal(head.runAt) },
        { key: 'recipients', label: 'LINE 通知', type: 'multiselect', options: recipients.map(r => ({ title: r.name, value: r.userKey })), before: null, after: wanted },
      ],
    }, ...list.map((t, i) => {
      const [listKey, floorKey, listLabel, floorLabel] = priceKeys[t.kind];
      return {
        key: t.key, title: t.id,
        fields: [
          { key: 'list', label: listLabel, type: 'number', unit: '萬', before: t.doc[listKey] ?? null, after: items[i].list ?? null },
          { key: 'floor', label: floorLabel, type: 'number', unit: '萬', before: t.doc[floorKey] ?? null, after: items[i].floor ?? null },
        ],
      };
    })];
    const boundSpots = list.filter(t => t.kind === 's' && !t.doc.status_backend && t.doc.buyerUnitId).map(t => t.id);
    return { rows, highRisk: true, warnings: ['執行當下只套用仍是目前狀態的戶別與車位', ...(boundSpots.length ? [`已綁戶別的車位不會套用：${boundSpots.join('、')}`] : [])] };
  },
  async execute({ rows, projectId, user }) {
    const undo = [];
    const head = rows.find(r => r.key === 'schedule');
    if (!head) return { applied: [], failed: ['請保留「排程設定」列'] };
    const { applied, failed } = await runRows([head], async () => {
      const list = await targets(projectId, rows.filter(r => r !== head).map(r => r.key));
      const amounts = kind => Object.fromEntries(list.filter(t => t.kind === kind).map(t => {
        const v = values(rows.find(r => r.key === t.key));
        return [t.id, { list: v.list ?? null, floor: v.floor ?? null }];
      }));
      const spots = amounts('s');
      const v = values(head);
      if (!v.runNow && !v.runAt) throw new Error('請設定執行時間');
      const config = {
        statuses: [...new Set(list.map(t => statusKey((t.kind === 'u' ? t.doc.salesStatus_backend : t.doc.status_backend) || '')))],
        dateRules: [], buildings: [], excludedUnitIds: [],
        house: { mode: 'manual', manual: amounts('u') },
        parking: { enabled: Object.keys(spots).length > 0, mode: 'manual', manual: spots },
      };
      if (!hasPriceAdjustment(config)) throw new Error('請填寫價格');
      const res = await api('savePrice', projectId, user, {
        config, recipients: v.recipients || [], runNow: v.runNow === true, ...(v.runNow ? {} : { runAt: toMillis(v.runAt) }),
      });
      undo.push({ title: '逐戶填價', jobId: res.jobId });
      return `${describePriceConfig(config)}：${v.runNow ? (res.ran === 'done' ? '已執行' : '尚未完成，請到排程清單查看') : `已排定 ${v.runAt}`}`;
    });
    return { applied, failed, ...(undo.length ? { undo } : {}) };
  },
  async undo(ctx) { return schedulePrice.undo(ctx); },
};

export default {
  'sales.schedule_manual_price': scheduleManual,
  'sales.schedule_price': schedulePrice,
  'sales.manage_schedule': manageSchedule,
  'sales.price_catch_up': priceCatchUp,
};
