// 聯絡名單：新增／匯入、改派、回報、回收站、系統設定
import { db } from '@/firebase';
import { deleteDoc, deleteField, doc, updateDoc } from 'firebase/firestore';
import { batchImportLeadsV2API, checkLeadDuplicates, reassignLeadsAPI } from '@/api';
import { isLinkedLead, canReportLeadClient, DEFAULT_LEAD_STATUSES } from '@/utils/linkedLeads';
import { submitLeadReport, REASON_REQUIRED_STATUSES, FIXED_REASONS } from '@/services/leads/leadReport';
import { normalizeHexColor } from '@/utils/leadStatusColors';
import { saveLeadSettings } from '@/services/leads/leadSettings';
import { trashLead, restoreLead } from '@/services/leads/leadTrash';
import { renameLead } from '@/services/leads/leadName';
import { runRows, sameValue } from '../../registry.js';
import {
  me, loadStaff, findStaff, leadFinder, listWhere, readDoc, toMillis, fromMillis,
  field, info, afterOf, changed, split, joined, STALE,
} from './common.js';

const leadTitle = l => `${l.name || '未填姓名'} ${l.phone || ''}`.trim();

// 與 LeadDistribution 的電話正規化一致
const normalizePhone = p => {
  let clean = String(p || '').replace(/[\s-()]/g, '');
  if (clean.startsWith('+886')) clean = `0${clean.slice(4)}`;
  else if (clean.startsWith('886')) clean = `0${clean.slice(3)}`;
  clean = clean.replace(/\D/g, '');
  return clean.length === 9 && !clean.startsWith('0') ? `0${clean}` : clean;
};
const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei' }).format(new Date()).replace(/-/g, '/');

// ---------------------------------------------------------------- 新增／匯入
const COPY = [['name', '姓名'], ['source', '來源'], ['budget', '預算'], ['date', '名單日期'], ['note', '備註']];
const HISTORY = [['status', '名單狀態'], ['reason', '不考慮原因'], ['lastReportedAt', '最後回報時間']];
const LEGACY_STATUS = '舊資料上傳';
const TEXT_KEYS = ['name', 'source', 'budget', 'date', 'note'];

/** 歷史移轉欄位（比照 Excel 匯入的檢查） */
function historyOf(item, statuses) {
  const status = item.historyStatus || (item.markLegacy ? LEGACY_STATUS : '');
  if (status && status !== LEGACY_STATUS && !statuses.includes(status)) throw new Error(`名單狀態「${status}」不在合法選項內（${statuses.join('、')}、${LEGACY_STATUS}）`);
  let lastReportedAt = '';
  if (status && item.lastReportedAt) {
    const m = String(item.lastReportedAt).trim().match(/^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})$/);
    if (!m) throw new Error(`最後回報時間「${item.lastReportedAt}」請用 YYYY/MM/DD`);
    lastReportedAt = `${m[1]}/${m[2].padStart(2, '0')}/${m[3].padStart(2, '0')}`;
  }
  return { status, reason: status === '不考慮' ? item.reason || '' : '', lastReportedAt };
}

export const addLeads = {
  async prepare({ items, projectId, user }) {
    const self = await me(user);
    if (!self.manage(projectId)) throw new Error('只有櫃台可以新增名單');
    const staff = await loadStaff(projectId);
    const list = items.map(item => ({ ...item, phone: normalizePhone(item.phone) }));
    const phones = [...new Set(list.map(x => x.phone).filter(Boolean))];
    const found = {};
    // 跨建案查重：操作者有客資權限的其他建案
    const crossIds = Object.entries(self.permissions)
      .filter(([pid, p]) => pid !== projectId && p.systems?.some(x => x.startsWith('客資系統'))).map(([pid]) => pid).slice(0, 20);
    const statuses = statusesOf(await settingsOf(projectId));
    for (let i = 0; i < phones.length; i += 100) {
      Object.assign(found, (await checkLeadDuplicates(projectId, phones.slice(i, i + 100), crossIds)).results);
    }
    const existing = (await listWhere('leads', ['projectId', '==', projectId])).filter(l => !l.isDeleted);

    const rows = list.map((item, i) => {
      const res = found[item.phone];
      const dups = existing.filter(l => l.phone === item.phone).sort((a, b) => (toMillis(b.assignedAt) || 0) - (toMillis(a.assignedAt) || 0));
      const dup = dups[0];
      const action = item.duplicateAction || (dup ? '' : '新增一筆');
      // 沒指定銷售時沿用查重結果（與名單分配頁的自動帶入相同）
      const auto = res?.type === 'vip' ? res.data?.autoAssign?.salesId || res.data?.latestSalesPhone
        : ['lead', 'reservation'].includes(res?.type) ? res.data?.assignedTo : null;
      const sales = item.salesName ? findStaff(staff, item.salesName) : staff.find(s => s.id === auto && !s.disabled);

      let blocked = '';
      if (!item.phone) blocked = '缺少電話';
      else if (res?.data?.reservationPending) blocked = '已有未指定銷售的賞屋預約，請依現場指示處理';
      else if (!action) blocked = `電話已在名單（負責：${dup.assignedName || '未指派'}），請指定重複電話處理方式`;
      else if (action === '新增一筆' && !sales) blocked = '尚未指派銷售';
      else if (action === '略過') blocked = '重複電話，略過';

      const overwrite = action === '覆蓋原名單';
      const history = historyOf(item, statuses);
      const values = { ...item, date: item.date || (overwrite ? '' : today()) };
      const cross = (res?.crossHits || []).map(h => self.permissions[h.projectId]?.projectName || h.projectId);
      return {
        key: String(i), title: leadTitle(item),
        subtitle: [dup ? `重複：${dup.assignedName || '未指派'}` : res?.type === 'vip' ? '既有客資' : '新名單', cross.length ? `他案也有：${[...new Set(cross)].join('、')}` : ''].filter(Boolean).join('／'),
        blocked: blocked || undefined,
        fields: [
          ...COPY.filter(([k]) => values[k]).map(([k, label]) => field(k, label, overwrite ? dup?.[k] : '', values[k])),
          info('phone', '電話', item.phone),
          field('salesName', '指派銷售', overwrite ? dup?.assignedName : '', overwrite && !item.salesName ? dup?.assignedName : sales?.name, { type: 'select', options: staff.filter(s => !s.disabled).map(s => s.name) }),
          ...HISTORY.filter(([k]) => history[k]).map(([k, label]) => info(k, label, history[k])),
          info('action', '處理方式', action),
        ],
        data: { action, overwriteLeadId: overwrite ? dup?.id : null, assignGiven: !!item.salesName, notify: !!item.notify, history },
      };
    });
    const notify = list.some(x => x.notify);
    return {
      rows,
      warnings: [
        notify ? '會以 LINE 通知被指派的銷售、固定通知人員與系統管理員' : '不發送 LINE 通知',
        ...(rows.some(r => r.subtitle.includes('他案也有')) ? ['部分電話在其他建案也有資料，請留意重複'] : []),
      ],
      highRisk: notify,
    };
  },

  async execute({ rows, projectId, user, onProgress }) {
    const self = await me(user);
    const staff = await loadStaff(projectId);
    const failed = [];
    const payload = [];
    const before = [];
    for (const row of rows) {
      const v = afterOf(row);
      const sales = staff.find(s => s.name === v.salesName && !s.disabled);
      const overwrite = row.data.action === '覆蓋原名單';
      let prior = null;
      if (overwrite) {
        prior = await readDoc('leads', row.data.overwriteLeadId);
        const stale = !prior || row.fields.some(f => TEXT_KEYS.includes(f.key) && !sameValue(f.before, prior[f.key]))
          || !sameValue(row.fields.find(f => f.key === 'salesName').before, prior.assignedName);
        if (stale) { failed.push(`${row.title}：${STALE}`); continue; }
      } else if (!sales) { failed.push(`${row.title}：尚未指派銷售`); continue; }
      const overwriteAssigned = overwrite && !!sales && sales.id !== prior.assignedTo && (row.data.assignGiven || changed(row, 'salesName'));
      payload.push({
        row, prior, overwriteAssigned,
        lead: {
          name: v.name || '', phone: v.phone, source: v.source || '', budget: v.budget || '', date: v.date || '', note: v.note || '',
          statusText: '', rawText: 'AI 助理匯入', assignedTo: sales?.id || null, assignedName: sales?.name || '',
          ...row.data.history,
          duplicateAction: overwrite ? 'overwrite' : 'create',
          ...(overwrite ? { overwriteLeadId: prior.id, overwriteAssigned } : {}),
        },
      });
    }

    const applied = [];
    const undo = { created: [], overwritten: [] };
    const stats = { created: 0, overwritten: 0, skipped: 0, perSales: {} };
    const notify = rows.some(r => r.data.notify);
    const session = `avatar-${Date.now()}`;
    for (let i = 0; i < payload.length; i += 200) {
      const chunk = payload.slice(i, i + 200);
      chunk.filter(p => p.lead.duplicateAction === 'create').forEach(p => {
        const s = (stats.perSales[p.lead.assignedTo] ||= { name: p.lead.assignedName, count: 0 });
        s.count += 1; stats.created += 1;
      });
      stats.overwritten += chunk.filter(p => p.lead.duplicateAction === 'overwrite').length;
      onProgress?.(`${Math.min(i + 200, payload.length)} / ${payload.length}`);
      const res = await batchImportLeadsV2API({
        projectId, leads: chunk.map(p => p.lead), operator: self.name, operatorKey: self.key,
        sendLineNotify: notify, chunkIndex: i / 200, importSessionId: session,
        // 整批只在最後一次呼叫發彙總通知
        ...(i + 200 >= payload.length ? { notifyStats: stats } : {}),
      });
      for (const r of res.results || []) {
        const p = chunk[r.index];
        if (r.action === 'created') {
          undo.created.push({ id: r.leadId, title: p.row.title, assignedTo: p.lead.assignedTo, lastReportedAt: toMillis((await readDoc('leads', r.leadId))?.lastReportedAt) || null });
          applied.push(`新增 ${p.row.title} → ${p.lead.assignedName}`);
        } else if (r.action === 'overwritten') {
          const after = await readDoc('leads', r.leadId);
          const keys = ['name', 'source', 'budget', 'date', 'note', ...(p.overwriteAssigned ? ['assignedTo', 'assignedName'] : [])];
          const report = p.lead.status ? snapshotReport(p.prior) : null;
          undo.overwritten.push({
            report, reportAfter: report ? after.status : null,
            id: r.leadId, title: p.row.title,
            before: Object.fromEntries(keys.map(k => [k, p.prior[k] ?? null])), after: Object.fromEntries(keys.map(k => [k, after[k] ?? null])),
            assignedAt: p.overwriteAssigned ? toMillis(p.prior.assignedAt) : null,
          });
          applied.push(`覆蓋 ${p.row.title}`);
        } else failed.push(`${p.row.title}：${r.error || '未寫入'}`);
      }
    }
    return { applied, failed, undo: undo.created.length || undo.overwritten.length ? undo : null };
  },

  async undo({ undo, user }) {
    const self = await me(user);
    const skipped = [];
    for (const c of undo.created) {
      const lead = await readDoc('leads', c.id);
      if (!lead || lead.isDeleted || lead.assignedTo !== c.assignedTo || (toMillis(lead.lastReportedAt) || null) !== c.lastReportedAt) { skipped.push(c.title); continue; }
      await trashLead(c.id, self.name);
    }
    for (const o of undo.overwritten) {
      const lead = await readDoc('leads', o.id);
      if (!lead || Object.entries(o.after).some(([k, v]) => !sameValue(lead[k], v))) { skipped.push(o.title); continue; }
      const data = Object.fromEntries(Object.entries(o.before).map(([k, v]) => [k, v ?? deleteField()]));
      if (o.assignedAt) data.assignedAt = fromMillis(o.assignedAt);
      if (o.report) {
        if (lead.status !== o.reportAfter) { skipped.push(o.title); continue; }
        const { status, reason, lastReportedAt, lastReport } = o.report;
        Object.assign(data, {
          status: status ?? deleteField(), reason: reason ?? deleteField(),
          lastReportedAt: lastReportedAt ? fromMillis(lastReportedAt) : deleteField(),
          lastReport: lastReport ? { ...lastReport, createdAt: fromMillis(lastReport.createdAt) } : deleteField(),
        });
      }
      await updateDoc(doc(db, 'leads', o.id), data);
    }
    return skipped.length
      ? { ok: false, message: `${skipped.join('、')} 已被異動，未復原；其餘已復原` }
      : { ok: true, message: undo.created.length ? '新增的名單已移至回收站（已發出的通知無法收回）' : undefined };
  },
};

// ---------------------------------------------------------------- 改派
export const reassign = {
  async prepare({ items, projectId, projectName, user }) {
    const self = await me(user);
    if (!self.manage(projectId)) throw new Error('只有櫃台可以改派名單');
    const staff = await loadStaff(projectId);
    const find = leadFinder(projectId, self);
    const rows = new Map();
    const permissionCache = new Map();
    const canTake = async (salesId, pid) => {
      if (pid === projectId) return true;
      if (!permissionCache.has(salesId)) permissionCache.set(salesId, (await readDoc('userPermissions', salesId))?.permissions || {});
      return (permissionCache.get(salesId)[pid]?.systems || []).some(s => s.includes('客資系統'));
    };
    const add = async (lead, sales, linked) => {
      if (rows.has(lead.id)) return;
      const blocked = lead.assignedTo === sales.id ? `已是 ${sales.name} 負責`
        : !(await canTake(sales.id, lead.projectId)) ? '新銷售沒有該建案的客資權限' : '';
      const name = lead.projectId === projectId ? projectName : self.permissions[lead.projectId]?.projectName || lead.projectName || lead.projectId;
      rows.set(lead.id, {
        key: lead.id, title: leadTitle(lead), subtitle: linked ? `同客戶名單・${name}` : lead.status || '未處理',
        blocked: blocked || undefined,
        fields: [field('salesName', '負責銷售', lead.assignedName, sales.name, { type: 'select', options: staff.filter(s => !s.disabled).map(s => s.name) })],
        data: { projectId: lead.projectId, fromId: lead.assignedTo || null },
      });
    };
    const targets = [];
    for (const item of items) {
      const lead = await find(item.lead);
      const sales = findStaff(staff, item.salesName);
      targets.push({ lead, sales, includeLinked: item.includeLinked !== false });
      await add(lead, sales, false);
    }
    for (const { lead, sales, includeLinked } of targets) {
      if (!includeLinked || !lead.phone || !lead.assignedTo) continue;
      const others = await listWhere('leads', ['phone', '==', lead.phone]);
      for (const other of others) {
        // 只列操作者可改派的建案
        if (isLinkedLead(lead, other) && self.manage(other.projectId)) await add(other, sales, true);
      }
    }
    return { rows: [...rows.values()], warnings: ['會以 LINE 通知新銷售、固定通知人員與系統管理員', '客資歸屬會同步改為新銷售'] };
  },

  async execute({ rows, user }) {
    const self = await me(user);
    const applied = []; const failed = []; const done = [];
    const groups = new Map();
    const staffCache = new Map();
    for (const row of rows) {
      const { projectId, fromId } = row.data;
      if (!staffCache.has(projectId)) staffCache.set(projectId, await loadStaff(projectId));
      const target = row.fields[0];
      const lead = await readDoc('leads', row.key);
      const sales = staffCache.get(projectId).find(s => s.name === target.after && !s.disabled);
      if (!lead || lead.isDeleted || (lead.assignedTo || null) !== fromId) { failed.push(`${row.title}：${STALE}`); continue; }
      if (!sales) { failed.push(`${row.title}：本案沒有銷售「${target.after}」`); continue; }
      const key = `${projectId}|${sales.id}`;
      if (!groups.has(key)) groups.set(key, { projectId, salesId: sales.id, rows: [] });
      groups.get(key).rows.push(row);
    }
    for (const g of groups.values()) {
      try {
        const res = await reassignLeadsAPI({ projectId: g.projectId, leadIds: g.rows.map(r => r.key), salesId: g.salesId, operatorKey: self.key, operator: self.name });
        const errors = new Map((res.failed || []).map(f => [f.leadId, f.error]));
        for (const row of g.rows) {
          if (errors.has(row.key)) { failed.push(`${row.title}：${errors.get(row.key)}`); continue; }
          applied.push(`${row.title}：${row.fields[0].before || '未指派'} → ${row.fields[0].after}`);
          done.push({ leadId: row.key, projectId: g.projectId, fromId: row.data.fromId, toId: g.salesId, title: row.title });
        }
      } catch (e) {
        g.rows.forEach(r => failed.push(`${r.title}：${e?.message || '改派失敗'}`));
      }
    }
    const restorable = done.filter(d => d.fromId);
    return { applied, failed, undo: restorable.length ? { leads: restorable } : null };
  },

  async undo({ undo, user }) {
    const self = await me(user);
    const groups = new Map();
    for (const item of undo.leads) {
      const lead = await readDoc('leads', item.leadId);
      if (!lead || lead.assignedTo !== item.toId) return { ok: false, message: `${item.title} 的負責人已再次變更，未復原` };
      const key = `${item.projectId}|${item.fromId}`;
      if (!groups.has(key)) groups.set(key, { projectId: item.projectId, salesId: item.fromId, leadIds: [] });
      groups.get(key).leadIds.push(item.leadId);
    }
    for (const g of groups.values()) {
      const res = await reassignLeadsAPI({ ...g, operatorKey: self.key, operator: self.name });
      if (res.failed?.length) return { ok: false, message: res.failed[0].error };
    }
    return { ok: true, message: '已改派回原銷售（會再通知一次）' };
  },
};

// ---------------------------------------------------------------- 回報
const settingsOf = async projectId => (await readDoc('projectSettings', projectId)) || {};
const statusesOf = s => (s.statusOptions?.length ? s.statusOptions : DEFAULT_LEAD_STATUSES);
const snapshotReport = l => ({
  status: l.status ?? null, reason: l.reason ?? null, lastReportedAt: toMillis(l.lastReportedAt),
  lastReport: l.lastReport ? { ...l.lastReport, createdAt: toMillis(l.lastReport.createdAt) } : null,
});

export const report = {
  async prepare({ items, projectId, user }) {
    const self = await me(user);
    const find = leadFinder(projectId, self);
    const statuses = statusesOf(await settingsOf(projectId));
    const rows = [];
    for (const item of items) {
      const lead = await find(item.lead);
      if (!canReportLeadClient(self, lead)) throw new Error(`您沒有回報「${leadTitle(lead)}」的權限`);
      if (!statuses.includes(item.status)) throw new Error(`本案聯絡狀況只有：${statuses.join('、')}`);
      const reason = FIXED_REASONS[item.status] || (REASON_REQUIRED_STATUSES.includes(item.status) ? item.reason || '' : '');
      if (REASON_REQUIRED_STATUSES.includes(item.status) && !reason) throw new Error(`「${item.status}」需要填原因`);

      let targets = [];
      if (item.syncLinked !== false && lead.phone && lead.assignedTo) {
        const others = (await listWhere('leads', ['phone', '==', lead.phone])).filter(o => isLinkedLead(lead, o) && canReportLeadClient(self, o));
        for (const other of others) {
          if (statusesOf(await settingsOf(other.projectId)).includes(item.status)) targets.push({ id: other.id, projectId: other.projectId });
        }
      }
      rows.push({
        key: lead.id, title: leadTitle(lead), subtitle: targets.length ? `同步 ${targets.length} 筆同客戶名單` : lead.assignedName || '',
        fields: [
          field('status', '聯絡狀況', lead.status, item.status, { type: 'select', options: statuses, required: true }),
          field('reason', '原因', lead.reason, reason),
          field('note', '回報內容', '', item.note, { type: 'textarea' }),
        ],
        data: { targets },
      });
    }
    return { rows };
  },

  async execute({ rows, projectId, projectName, user }) {
    const self = await me(user);
    const records = [];
    const result = await runRows(rows, async row => {
      const v = afterOf(row);
      if (REASON_REQUIRED_STATUSES.includes(v.status) && !v.reason) throw new Error('需要填原因');
      const lead = await readDoc('leads', row.key);
      if (!lead || !canReportLeadClient(self, lead)) throw new Error('沒有回報權限或名單已移除');
      if (['status', 'reason'].some(k => !sameValue(row.fields.find(f => f.key === k).before, lead[k]))) throw new Error(STALE);
      const targets = [];
      for (const t of row.data.targets) {
        const other = await readDoc('leads', t.id);
        if (other && isLinkedLead(lead, other) && canReportLeadClient(self, other)) targets.push({ ...t, before: snapshotReport(other) });
      }
      const data = { status: v.status, reason: v.reason || '', note: v.note || '' };
      const before = snapshotReport(lead);
      const written = await submitLeadReport({ lead, projectId, projectName, report: data, targets, user: self });
      records.push(...written.map(w => ({ ...w, report: data, title: row.title, before: w.leadId === lead.id ? before : targets.find(t => t.id === w.leadId).before })));
    });
    return { applied: result.applied, failed: result.failed, undo: records.length ? { records } : null };
  },

  async undo({ undo }) {
    for (const r of undo.records) {
      const lead = await readDoc('leads', r.leadId);
      if (!lead || !sameValue(lead.status, r.report.status) || !sameValue(lead.lastReport?.note, r.report.note)) {
        return { ok: false, message: `${r.title} 之後又有回報，未復原` };
      }
    }
    for (const r of undo.records) {
      const b = r.before;
      await updateDoc(doc(db, 'leads', r.leadId), {
        status: b.status ?? '',
        reason: b.reason ?? '',
        lastReportedAt: b.lastReportedAt ? fromMillis(b.lastReportedAt) : deleteField(),
        lastReport: b.lastReport ? { ...b.lastReport, createdAt: b.lastReport.createdAt ? fromMillis(b.lastReport.createdAt) : null } : deleteField(),
      });
      await deleteDoc(doc(db, `leads/${r.leadId}/contactLogs`, r.logId));
    }
    return { ok: true };
  },
};

// ---------------------------------------------------------------- 修改姓名
export const rename = {
  async prepare({ items, projectId, user }) {
    const self = await me(user);
    const find = leadFinder(projectId, self);
    const rows = [];
    for (const item of items) {
      const lead = await find(item.lead);
      if (!canReportLeadClient(self, lead)) throw new Error(`您沒有修改「${leadTitle(lead)}」的權限`);
      rows.push({
        key: lead.id, title: leadTitle(lead), subtitle: lead.assignedName || '未指派',
        fields: [field('name', '姓名', lead.name, String(item.name || '').trim(), { required: true })],
      });
    }
    return { rows };
  },
  async execute({ rows, user }) {
    const self = await me(user);
    const result = await runRows(rows, async row => {
      const lead = await readDoc('leads', row.key);
      if (!lead || !sameValue(row.fields[0].before, lead.name)) throw new Error(STALE);
      await renameLead(row.key, afterOf(row).name, self);
    });
    const names = result.done.map(({ row }) => ({ id: row.key, title: row.title, before: row.fields[0].before || '', after: String(afterOf(row).name).trim() }));
    return { applied: result.applied, failed: result.failed, undo: names.length ? { names } : null };
  },
  async undo({ undo, user }) {
    const self = await me(user);
    for (const n of undo.names) {
      const lead = await readDoc('leads', n.id);
      if (!lead || lead.name !== n.after) return { ok: false, message: `${n.title} 的姓名已再次變更，未復原` };
      if (!n.before) return { ok: false, message: `${n.title} 原本沒有姓名，無法復原成空白` };
    }
    for (const n of undo.names) await renameLead(n.id, n.before, self);
    return { ok: true };
  },
};

// ---------------------------------------------------------------- 回收站
const trashOperation = removing => ({
  async prepare({ items, projectId, user }) {
    const self = await me(user);
    if (!(removing ? self.counter(projectId) : self.manage(projectId))) throw new Error('只有櫃台可以操作回收站');
    const find = leadFinder(projectId, self);
    const rows = [];
    for (const item of items) {
      const lead = await find(item.lead, { deleted: !removing });
      rows.push({
        key: lead.id, title: leadTitle(lead), subtitle: lead.assignedName || '未指派',
        fields: [field('state', '狀態', removing ? '名單中' : '回收站', removing ? '回收站' : '名單中', { editable: false })],
      });
    }
    return { rows };
  },
  async execute({ rows, user }) {
    const result = await runRows(rows, async row => {
      const lead = await readDoc('leads', row.key);
      if (!lead || !!lead.isDeleted === removing) throw new Error(STALE);
      await (removing ? trashLead : restoreLead)(row.key, user.name);
    });
    return { applied: result.applied, failed: result.failed, undo: result.done.length ? { ids: result.done.map(d => d.row.key) } : null };
  },
  async undo({ undo, user }) {
    for (const id of undo.ids) {
      const lead = await readDoc('leads', id);
      if (!lead || !!lead.isDeleted !== removing) return { ok: false, message: '名單狀態已變更，未復原' };
    }
    for (const id of undo.ids) await (removing ? restoreLead : trashLead)(id, user.name);
    return { ok: true };
  },
});
export const trash = trashOperation(true);
export const restore = trashOperation(false);

// ---------------------------------------------------------------- 系統設定
const SETTING_LABELS = { isRemindEnabled: '每日提醒', remindTime: '提醒時間', statusOptions: '聯絡狀況選項', reasonOptions: '不考慮原因選項', notifyRecipients: '固定通知人員' };
const DEFAULTS = { isRemindEnabled: false, remindTime: '15:00', statusOptions: ['不考慮', '已約賞屋', '空號', '未接'], reasonOptions: ['家人討論', '總價太高', '單價太高', '暫不買房', '號碼錯誤/空號'], notifyRecipients: [] };

async function readSettings(projectId, staff) {
  const s = { ...DEFAULTS, ...(await settingsOf(projectId)) };
  const nameOf = id => staff.find(x => x.id === id)?.name || id;
  return {
    raw: s,
    view: { isRemindEnabled: !!s.isRemindEnabled, remindTime: s.remindTime, statusOptions: joined(s.statusOptions), reasonOptions: joined(s.reasonOptions), notifyRecipients: joined(s.notifyRecipients.map(nameOf)) },
  };
}
const toStored = (key, value, staff) => {
  if (key === 'isRemindEnabled') return !!value;
  if (key === 'remindTime') {
    if (!/^([01]\d|2[0-3]):(00|30)$/.test(value)) throw new Error('提醒時間只能是整點或半點');
    return value;
  }
  if (key === 'notifyRecipients') return split(value).map(name => findStaff(staff, name).id);
  return split(value);
};

const colorText = colors => Object.entries(colors || {}).map(([k, v]) => `${k}=${v}`).sort().join('、');
function parseColors(text, base) {
  const out = { ...base };
  for (const part of split(text)) {
    const [name, hex = ''] = part.split('=').map(x => x.trim());
    if (!hex) delete out[name];
    else if (!normalizeHexColor(hex)) throw new Error(`顏色「${hex}」請用 #RRGGBB`);
    else out[name] = normalizeHexColor(hex);
  }
  return out;
}

export const settings = {
  async prepare({ items, projectId, projectName, user }) {
    const self = await me(user);
    if (!self.manage(projectId)) throw new Error('只有櫃台可以修改名單系統設定');
    const staff = await loadStaff(projectId);
    const { view } = await readSettings(projectId, staff);
    const item = items[0];
    const fields = Object.keys(SETTING_LABELS).filter(k => item[k] !== undefined && !sameValue(view[k], item[k])).map(k => {
      toStored(k, item[k], staff);
      return field(k, SETTING_LABELS[k], view[k], item[k], { type: k === 'isRemindEnabled' ? 'boolean' : 'text' });
    });
    if (item.statusColors !== undefined) {
      if (!self.counter(projectId)) throw new Error('只有櫃台可以改狀態顏色');
      const current = (await settingsOf(projectId)).statusColors || {};
      parseColors(item.statusColors, {});
      fields.push(field('statusColors', '狀態顏色', colorText(current), colorText(parseColors(item.statusColors, current))));
    }
    if (!fields.length) throw new Error('設定沒有變動');
    return { rows: [{ key: projectId, title: `${projectName} 名單系統設定`, fields }], warnings: ['影響本案所有名單回報與通知'] };
  },
  async execute({ rows, projectId, user }) {
    const self = await me(user);
    const staff = await loadStaff(projectId);
    const { raw, view } = await readSettings(projectId, staff);
    const row = rows[0];
    view.statusColors = colorText(raw.statusColors);
    if (row.fields.some(f => !sameValue(f.before, view[f.key]))) return { applied: [], failed: [`${row.title}：${STALE}`] };
    const colors = row.fields.find(f => f.key === 'statusColors');
    const data = Object.fromEntries(row.fields.filter(f => f.key !== 'statusColors').map(f => [f.key, toStored(f.key, f.after, staff)]));
    const editColors = self.counter(projectId) && (!!colors || (!!data.statusOptions && !!raw.statusColors));
    const statusColors = colors ? parseColors(colors.after, {}) : raw.statusColors;
    // 顏色依狀況清單修剪，儲存時一定要帶清單
    await saveLeadSettings(projectId, { ...data, ...(editColors ? { statusOptions: data.statusOptions || raw.statusOptions, statusColors } : {}) }, { editColors });
    return {
      applied: [`${row.title}：已更新 ${row.fields.map(f => f.label).join('、')}`], failed: [],
      undo: { before: Object.fromEntries(Object.keys(data).map(k => [k, raw[k]])), after: data, statusOptions: raw.statusOptions, colors: editColors ? raw.statusColors || {} : null },
    };
  },
  async undo({ undo, projectId }) {
    const current = { ...DEFAULTS, ...(await settingsOf(projectId)) };
    if (Object.entries(undo.after).some(([k, v]) => !sameValue(current[k], v))) return { ok: false, message: STALE };
    await saveLeadSettings(projectId, { ...undo.before, ...(undo.colors ? { statusOptions: undo.statusOptions, statusColors: undo.colors } : {}) }, { editColors: !!undo.colors });
    return { ok: true };
  },
};
