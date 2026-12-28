// 簽約客戶管理的操作：一律經由 customerCareApi（與頁面相同）
import { drawCareMenu } from '@/components/customerCare/menuImage';
import { staffBindingCall } from '@/utils/customerLineBinding';
import {
  STATUS_KEY, STATE_LABEL, apply, beforeOf, careCall, changed, customerRow, fail, field, fileField, fixed, has, localTime, newClientId, overviewMap, required,
  runRows, sameValue, staffList, uploadAsset, toIsoTime, unchanged, undoEach, unitTitle, valueOf,
} from './shared';

const LINE_PROBLEM = { none: '客戶尚未綁定官方 LINE', blocked: '客戶已封鎖官方 LINE' };

async function quotaWarning(projectId, needed) {
  const { quota } = await careCall('quota', projectId);
  if (!quota || quota.remaining === null) return { quota, warnings: [] };
  return { quota, warnings: [`官方帳號本月剩 ${quota.remaining} 則，這次最多需要 ${needed} 則`] };
}

// ───────── LINE 訊息與通知 ─────────

const sendLineMessage = {
  async prepare({ items, projectId, loadFile }) {
    const [map, { threads, ready }] = await Promise.all([overviewMap(projectId), careCall('threads', projectId)]);
    if (ready === false) fail('本案尚未設定官方 LINE');
    const rows = await Promise.all(items.map(async (item, i) => {
      const thread = item.threadId ? threads.find(t => t.id === item.threadId) : null;
      if (item.threadId && !thread) fail('找不到這段對話');
      const unit = item.unitId ? customerRow(map, item.unitId) : map.get(thread?.unitIds?.[0]);
      if (!thread && !unit) fail('請指定戶別或對話');
      const bound = thread || threads.find(t => t.id === unit?.threadId);
      // 客戶還沒傳過訊息時沒有對話，改用戶別發送（後端會建立對話）
      const blocked = thread ? (thread.blocked ? LINE_PROBLEM.blocked : '') : LINE_PROBLEM[unit.line] || '';
      return {
        key: `${i}`, title: unit ? unitTitle(unit) : (bound?.lineName || '未綁定客戶'), subtitle: bound?.lineName ? `LINE：${bound.lineName}` : '',
        fields: [
          field('text', '訊息內容', null, item.file ? item.text || '' : required(item.text, '訊息內容'), 'textarea'),
          ...(item.file ? [await fileField(loadFile, item.file)] : []),
        ],
        ...(blocked ? { blocked } : {}), data: { threadId: thread?.id || null, unitId: thread ? null : unit.unitId, clientId: `${newClientId()}_${i}`, file: item.file || null },
      };
    }));
    const count = rows.filter(r => !r.blocked).length;
    const { warnings } = count ? await quotaWarning(projectId, count) : { warnings: [] };
    return { rows, warnings: [`將以官方 LINE 傳給 ${count} 位客戶：${rows.filter(r => !r.blocked).map(r => r.title).join('、')}`, ...warnings], irreversible: true, highRisk: true };
  },
  async execute({ rows, projectId, loadFile, onProgress }) {
    const { applied, failed } = await runRows(rows, async (row) => {
      const text = String(valueOf(row, 'text') || '').trim();
      const content = [];
      if (text) content.push({ type: 'text', text });
      if (row.data.file) content.push({ type: 'asset', assetId: await uploadAsset(projectId, loadFile, row.data.file) });
      if (!content.length) fail('訊息內容不可空白');
      const result = await careCall('send', projectId, { ...(row.data.threadId ? { threadId: row.data.threadId } : { unitId: row.data.unitId }), items: content, clientId: row.data.clientId });
      const bad = result.messages.find(m => m.status === 'failed');
      if (bad) fail(bad.error || '發送失敗');
      return `${row.title}：已傳送訊息`;
    }, { onProgress });
    return { applied, failed };
  },
};

const noticeSpec = (row, type) => ({
  type, sms: valueOf(row, 'sms') === true, title: String(valueOf(row, 'title') || '').trim(), body: String(valueOf(row, 'body') || '').trim(), assetIds: [],
  targets: (valueOf(row, 'unitIds') || []).map(unitId => ({ unitId })),
});

const createNotice = {
  async prepare({ items, projectId, loadFile }) {
    const map = await overviewMap(projectId);
    const rows = []; const warnings = [];
    for (const [i, item] of items.entries()) {
      const type = item.type === '繳款通知' ? 'payment' : 'text';
      const unitIds = (item.unitIds || []).map(id => customerRow(map, id).unitId);
      const scheduled = item.scheduledAt ? item.scheduledAt.replace('T', ' ').slice(0, 16) : null;
      const spec = { type, sms: item.sms === true, title: item.title || (type === 'payment' ? '繳款通知' : '通知'), body: item.body || '', assetIds: [], targets: unitIds.map(unitId => ({ unitId })) };
      const preview = await careCall('noticePreview', projectId, spec);
      const reach = preview.recipients.flatMap(r => r.unitIds.map(unitId => ({ unitId, name: r.name, channel: r.channel === 'line' ? 'LINE' : '簡訊' })));
      const short = preview.quota?.remaining !== null && preview.quota?.remaining !== undefined && preview.usage.line > preview.quota.remaining;
      rows.push({
        key: `${i}`, title: `通知 ${preview.recipients.length} 位客戶`, subtitle: type === 'payment' ? '繳款通知' : '一般通知',
        fields: [
          field('unitIds', '收件對象', [], reach.map(r => r.unitId), 'multiselect', { options: reach.map(r => ({ title: `${r.unitId} ${r.name}（${r.channel}）`, value: r.unitId })) }),
          field('title', '主旨', null, spec.title),
          field('body', '內容', null, spec.body, 'textarea', { required: type !== 'payment' }),
          field('sms', '未綁定改發簡訊', null, spec.sms, 'boolean'),
          field('scheduledAt', '預約時間', null, scheduled, 'datetime'),
          ...(item.file ? [await fileField(loadFile, item.file)] : []),
        ],
        ...(!preview.recipients.length ? { blocked: '沒有可以發送的客戶' } : short && !scheduled ? { blocked: `官方帳號本月剩 ${preview.quota.remaining} 則，這次需要 ${preview.usage.line} 則` } : {}),
        data: { type, clientId: newClientId(), file: item.file || null },
      });
      if (preview.skipped.length) warnings.push(`不會發送：${preview.skipped.map(s => `${s.unitId} ${s.name}（${s.reason}）`).join('、')}`);
      warnings.push(`LINE ${preview.usage.line} 則、簡訊 ${preview.usage.sms} 則${preview.quota?.remaining != null ? `；本月剩 ${preview.quota.remaining} 則` : ''}`);
      if (preview.sample?.texts?.[0] && /\{.+\}/.test(spec.body)) warnings.push(`範例（${preview.sample.unitId}）：${preview.sample.texts[0]}`);
    }
    return { rows, warnings, irreversible: true, highRisk: true };
  },
  async execute({ rows, projectId, loadFile, onProgress }) {
    const { applied, failed } = await runRows(rows, async (row) => {
      const spec = noticeSpec(row, row.data.type);
      if (row.data.file) spec.assetIds = [await uploadAsset(projectId, loadFile, row.data.file)];
      if (!spec.targets.length) fail('沒有收件對象');
      const at = valueOf(row, 'scheduledAt');
      const { id } = await careCall('noticeCreate', projectId, { ...spec, clientId: row.data.clientId, ...(at ? { scheduledAt: toIsoTime(at) } : {}) });
      if (at) return `${spec.title}：已預約 ${at.replace(/-/g, '/')}，${spec.targets.length} 戶`;
      const { notice } = await careCall('notice', projectId, { id });
      if (notice.status === 'failed') fail(notice.error || '發送失敗');
      const c = notice.counts || {};
      return `${spec.title}：成功 ${c.sent ?? 0}${c.failed ? `、失敗 ${c.failed}` : ''}${c.skipped ? `、未發送 ${c.skipped}` : ''}${c.uncertain ? `、無法確定 ${c.uncertain}` : ''}`;
    }, { onProgress });
    return { applied, failed };
  },
};

const testNotice = {
  async prepare(context) {
    const prepared = await createNotice.prepare(context);
    const rows = prepared.rows.map(r => ({ ...r, title: `測試發送給自己：${r.title}`, fields: r.fields.filter(f => f.key !== 'scheduledAt') }));
    return { rows, warnings: ['只會發到您自己的 LINE'], irreversible: true };
  },
  async execute({ rows, projectId, loadFile, onProgress }) {
    const { applied, failed } = await runRows(rows, async (row) => {
      const spec = noticeSpec(row, row.data.type);
      if (row.data.file) spec.assetIds = [await uploadAsset(projectId, loadFile, row.data.file)];
      const { unitId } = await careCall('noticeTest', projectId, spec);
      return `已用 ${unitId} 的內容發到您的 LINE`;
    }, { onProgress });
    return { applied, failed };
  },
};

const cancelNotice = {
  async prepare({ items, projectId }) {
    const { notices } = await careCall('notices', projectId);
    const rows = items.map((item) => {
      const n = notices.find(x => x.id === item.noticeId) || fail('找不到這則通知');
      return {
        key: n.id, title: n.title, subtitle: `${n.targetCount} 戶`,
        fields: [fixed('status', '狀態', '預約中', '已取消'), fixed('scheduledAt', '預約時間', null, localTime(n.scheduledAt), 'datetime')],
        ...(n.status !== 'scheduled' ? { blocked: '這則通知已經開始發送或已取消' } : {}),
      };
    });
    return { rows, irreversible: true, highRisk: true };
  },
  async execute({ rows, projectId, onProgress }) {
    const { applied, failed } = await runRows(rows, async (row) => { await careCall('noticeCancel', projectId, { id: row.key }); return `${row.title}：已取消預約`; }, { onProgress });
    return { applied, failed };
  },
};

const retryNotice = {
  async prepare({ items, projectId }) {
    const rows = []; const warnings = [];
    for (const item of items) {
      const { notice, results } = await careCall('notice', projectId, { id: item.noticeId });
      const bad = results.filter(r => r.status === 'failed');
      rows.push({
        key: notice.id, title: `${notice.title}：重送 ${bad.length} 位客戶`,
        fields: [fixed('recipients', '收件對象', null, bad.map(r => `${r.unitIds.join('、')} ${r.name}`), 'multiselect'), fixed('body', '內容', null, notice.body, 'textarea')],
        ...(!bad.length && notice.status !== 'failed' ? { blocked: '沒有需要重送的客戶' } : {}),
      });
      warnings.push(`${notice.title} 將再次傳給發送失敗的客戶`);
    }
    return { rows, warnings, irreversible: true, highRisk: true };
  },
  async execute({ rows, projectId, onProgress }) {
    const { applied, failed } = await runRows(rows, async (row) => {
      await careCall('noticeRetry', projectId, { id: row.key });
      const { notice } = await careCall('notice', projectId, { id: row.key });
      if (notice.status === 'failed') fail(notice.error || '重送失敗');
      return `${notice.title}：成功 ${notice.counts?.sent ?? 0}、失敗 ${notice.counts?.failed ?? 0}`;
    }, { onProgress });
    return { applied, failed };
  },
};

// ───────── 客戶指派、提醒 ─────────

const assignUnits = {
  async prepare({ items, projectId }) {
    const [map, staff] = await Promise.all([overviewMap(projectId), staffList(projectId)]);
    let takeover = false;
    const rows = items.map((item) => {
      const r = customerRow(map, item.unitId);
      const accept = item.accept === true;
      if (!accept && item.assignee === undefined) fail('請指定負責客服');
      if (item.assignee) staff.byName(item.assignee);
      const after = item.assignee ?? (accept ? (r.assigneeName || staff.boot.me.name) : '');
      const fields = [field('assignee', '負責客服', r.assigneeName, after, 'select', { options: staff.options })];
      if (accept) fields.push(fixed('state', '客服狀態', STATE_LABEL[r.state], STATE_LABEL.active));
      if (accept && r.state !== 'active') takeover = true;
      return { key: r.unitId, title: unitTitle(r), fields, data: { accept, assigneeKey: r.assigneeKey || '' } };
    });
    return { rows, irreversible: takeover, ...(takeover ? { warnings: ['接手後客服狀態無法復原'] } : {}) };
  },
  async execute({ rows, projectId, onProgress }) {
    const [map, staff] = await Promise.all([overviewMap(projectId), staffList(projectId)]);
    return apply(rows, async (row) => {
      const r = customerRow(map, row.key);
      unchanged(r.assigneeName, beforeOf(row, 'assignee'));
      const assigneeKey = staff.byName(valueOf(row, 'assignee'));
      await careCall(row.data.accept ? 'accept' : 'assign', projectId, { unitIds: [row.key], ...(assigneeKey || !row.data.accept ? { assigneeKey: assigneeKey || null } : {}) });
      return { undo: { unitId: row.key, after: valueOf(row, 'assignee') || '', before: row.data.assigneeKey } };
    }, { onProgress });
  },
  async undo({ undo, projectId }) {
    const map = await overviewMap(projectId);
    return undoEach(undo, async (u) => {
      unchanged(customerRow(map, u.unitId).assigneeName, u.after);
      await careCall('assign', projectId, { unitIds: [u.unitId], assigneeKey: u.before || null });
    });
  },
};

const setReminderPause = {
  async prepare({ items, projectId }) {
    const map = await overviewMap(projectId);
    return { rows: items.map((item) => {
      const r = customerRow(map, item.unitId);
      return { key: r.unitId, title: unitTitle(r), fields: [field('paused', '暫停繳款提醒', r.remindPaused === true, item.paused === true, 'boolean')] };
    }) };
  },
  async execute({ rows, projectId, onProgress }) {
    const map = await overviewMap(projectId);
    return apply(rows, async (row) => {
      unchanged(customerRow(map, row.key).remindPaused === true, beforeOf(row, 'paused'));
      await careCall('remindPaused', projectId, { unitId: row.key, paused: valueOf(row, 'paused') === true });
      return { undo: { unitId: row.key, before: beforeOf(row, 'paused'), after: valueOf(row, 'paused') === true } };
    }, { onProgress });
  },
  async undo({ undo, projectId }) {
    const map = await overviewMap(projectId);
    return undoEach(undo, async (u) => {
      unchanged(customerRow(map, u.unitId).remindPaused === true, u.after);
      await careCall('remindPaused', projectId, { unitId: u.unitId, paused: u.before });
    });
  },
};

const setCareNotify = {
  async prepare({ items, projectId, projectName }) {
    const { me } = await careCall('boot', projectId);
    return { rows: [{ key: 'me', title: `${projectName} 我的客服通知`, fields: [field('enabled', '接收 LINE 通知', !me.muted, items[0].enabled === true, 'boolean')] }] };
  },
  async execute({ rows, projectId }) {
    return apply(rows, async (row) => {
      const { me } = await careCall('boot', projectId);
      unchanged(!me.muted, beforeOf(row, 'enabled'));
      await careCall('mute', projectId, { muted: valueOf(row, 'enabled') !== true });
      return { undo: { before: beforeOf(row, 'enabled'), after: valueOf(row, 'enabled') === true } };
    });
  },
  async undo({ undo, projectId }) {
    return undoEach(undo, async (u) => {
      const { me } = await careCall('boot', projectId);
      unchanged(!me.muted, u.after);
      await careCall('mute', projectId, { muted: !u.before });
    });
  },
};
// ───────── 服務案件 ─────────

const createCase = {
  async prepare({ items, projectId, loadFile }) {
    const [map, staff] = await Promise.all([overviewMap(projectId), staffList(projectId)]);
    const rows = await Promise.all(items.map(async (item, i) => {
      const r = customerRow(map, item.unitId);
      if (item.assignee) staff.byName(item.assignee);
      return {
        key: `${i}`, title: unitTitle(r),
        fields: [
          field('title', '標題', null, required(item.title, '標題')),
          field('type', '類型', null, item.type || '其他', 'select', { options: ['繳款', '合約文件', '客變', '驗屋修繕', '交屋', '貸款', '其他'] }),
          field('text', '內容', null, item.text || '', 'textarea'),
          field('assignee', '負責人', null, item.assignee ?? r.assigneeName, 'select', { options: staff.options }),
          field('dueDate', '期限', null, item.dueDate || null, 'date'),
          ...(item.file ? [await fileField(loadFile, item.file)] : []),
        ],
        data: { unitId: r.unitId, file: item.file || null },
      };
    }));
    return { rows, irreversible: true };
  },
  async execute({ rows, projectId, loadFile, onProgress }) {
    const staff = await staffList(projectId);
    const { applied, failed } = await runRows(rows, async (row) => {
      const assetIds = row.data.file ? [await uploadAsset(projectId, loadFile, row.data.file)] : [];
      const assigneeKey = staff.byName(valueOf(row, 'assignee'));
      const created = await careCall('caseCreate', projectId, {
        unitId: row.data.unitId, title: required(valueOf(row, 'title'), '標題'), type: valueOf(row, 'type'), text: valueOf(row, 'text') || '',
        assigneeKey: assigneeKey || null, dueDate: valueOf(row, 'dueDate') || null, assetIds,
      });
      return `${row.title}：新增案件 #${created.no} ${created.title}`;
    }, { onProgress });
    return { applied, failed };
  },
};

async function findCase(projectId, caseNo) {
  const { cases } = await careCall('cases', projectId);
  return cases.find(c => c.no === caseNo) || fail(`找不到案件 #${caseNo}`);
}

const STATUS_OPTIONS = Object.keys(STATUS_KEY);

const updateCase = {
  async prepare({ items, projectId }) {
    const staff = await staffList(projectId);
    let hasNote = false;
    const rows = [];
    for (const item of items) {
      const c = await findCase(projectId, item.caseNo);
      const fields = [];
      if (item.status !== undefined) fields.push(field('status', '狀態', c.statusLabel, item.status, 'select', { options: STATUS_OPTIONS }));
      if (item.assignee !== undefined) { if (item.assignee) staff.byName(item.assignee); fields.push(field('assignee', '負責人', c.assigneeName, item.assignee, 'select', { options: staff.options })); }
      if (item.dueDate !== undefined) fields.push(field('dueDate', '期限', c.dueDate, item.dueDate, 'date'));
      if (item.note) { fields.push(field('note', '內部處理紀錄', null, item.note, 'textarea')); hasNote = true; }
      if (!fields.length) fail('沒有要修改的內容');
      rows.push({ key: c.id, title: `#${c.no} ${c.unitId} ${c.title}`, fields, data: { caseNo: c.no, assigneeKey: c.assigneeKey || '' } });
    }
    return { rows, irreversible: hasNote, ...(hasNote ? { warnings: ['處理紀錄新增後無法刪除'] } : {}) };
  },
  async execute({ rows, projectId, onProgress }) {
    const staff = await staffList(projectId);
    return apply(rows, async (row) => {
      const c = await findCase(projectId, row.data.caseNo);
      if (has(row, 'status')) unchanged(c.statusLabel, beforeOf(row, 'status'));
      if (has(row, 'assignee')) unchanged(c.assigneeName, beforeOf(row, 'assignee'));
      if (has(row, 'dueDate')) unchanged(c.dueDate, beforeOf(row, 'dueDate'));
      const patch = {
        ...(changed(row, 'status') ? { status: STATUS_KEY[valueOf(row, 'status')] } : {}),
        ...(changed(row, 'assignee') ? { assigneeKey: staff.byName(valueOf(row, 'assignee')) || null } : {}),
        ...(changed(row, 'dueDate') ? { dueDate: valueOf(row, 'dueDate') || null } : {}),
      };
      const note = String(valueOf(row, 'note') || '').trim();
      if (!note && !Object.keys(patch).length) fail('沒有要修改的內容');
      await careCall('caseUpdate', projectId, { id: c.id, ...patch, text: note, public: false, notify: false });
      if (note) return {};
      return { undo: {
        caseNo: c.no,
        after: { status: valueOf(row, 'status'), assignee: valueOf(row, 'assignee'), dueDate: valueOf(row, 'dueDate') },
        keys: Object.keys(patch),
        before: { status: STATUS_KEY[c.statusLabel], assigneeKey: row.data.assigneeKey || null, dueDate: c.dueDate || null },
      } };
    }, { onProgress });
  },
  async undo({ undo, projectId }) {
    return undoEach(undo, async (u) => {
      const c = await findCase(projectId, u.caseNo);
      if (u.keys.includes('status')) unchanged(c.statusLabel, u.after.status);
      if (u.keys.includes('assigneeKey')) unchanged(c.assigneeName, u.after.assignee);
      if (u.keys.includes('dueDate')) unchanged(c.dueDate, u.after.dueDate);
      await careCall('caseUpdate', projectId, { id: c.id, ...Object.fromEntries(u.keys.map(k => [k, u.before[k]])), text: '' });
    });
  },
};

const replyCase = {
  async prepare({ items, projectId, loadFile }) {
    const map = await overviewMap(projectId);
    const rows = []; const warnings = [];
    for (const item of items) {
      const c = await findCase(projectId, item.caseNo);
      const unit = map.get(c.unitId);
      const notify = item.notify !== false && unit?.line === 'bound';
      const fields = [
        field('text', '回覆內容', null, required(item.text, '回覆內容'), 'textarea'),
        field('status', '狀態', c.statusLabel, item.status || c.statusLabel, 'select', { options: STATUS_OPTIONS }),
        field('notify', 'LINE 通知客戶', null, notify, 'boolean'),
      ];
      if (item.file) fields.push(await fileField(loadFile, item.file));
      rows.push({ key: c.id, title: `#${c.no} ${c.unitId} ${c.title}`, subtitle: unit?.buyerName || '', fields, data: { caseNo: c.no, file: item.file || null } });
      warnings.push(`${c.unitId} ${unit?.buyerName || ''} 在客戶頁看得到這則回覆${notify ? '，並會收到 LINE 通知' : unit?.line === 'bound' ? '' : `（${LINE_PROBLEM[unit?.line || 'none']}）`}`);
    }
    return { rows, warnings, irreversible: true, highRisk: true };
  },
  async execute({ rows, projectId, loadFile, onProgress }) {
    const { applied, failed } = await runRows(rows, async (row) => {
      const c = await findCase(projectId, row.data.caseNo);
      unchanged(c.statusLabel, beforeOf(row, 'status'));
      const notify = valueOf(row, 'notify') === true;
      const assetIds = row.data.file ? [await uploadAsset(projectId, loadFile, row.data.file)] : [];
      const result = await careCall('caseUpdate', projectId, {
        assetIds,
        id: c.id, text: required(valueOf(row, 'text'), '回覆內容'), public: true, notify, ...(changed(row, 'status') ? { status: STATUS_KEY[valueOf(row, 'status')] } : {}),
      });
      if (result.notifyError) return `${row.title}：已回覆，但 LINE 未通知（${result.notifyError}）`;
      return `${row.title}：已回覆${notify ? '並通知客戶' : ''}`;
    }, { onProgress });
    return { applied, failed };
  },
};

// ───────── 待辦、備註、文件、匯款證明 ─────────

const listTodos = async projectId => (await careCall('todos', projectId)).todos;
const findTodo = async (projectId, id) => (await listTodos(projectId)).find(t => t.id === id) || fail('找不到這筆待辦');
const todoPayload = t => ({ id: t.id, title: t.title, dueAt: t.dueAt, assigneeKey: t.assigneeKey });

const saveTodo = {
  async prepare({ items, projectId }) {
    const [todos, staff, map] = await Promise.all([listTodos(projectId), staffList(projectId), overviewMap(projectId)]);
    let remindOthers = false;
    const rows = items.map((item, i) => {
      const t = item.todoId ? todos.find(x => x.id === item.todoId) || fail('找不到這筆待辦') : null;
      const unit = !t && item.unitId ? customerRow(map, item.unitId) : null;
      if (item.assignee) staff.byName(item.assignee);
      const due = item.dueAt === undefined ? localTime(t?.dueAt) : (item.dueAt ? item.dueAt.replace('T', ' ').slice(0, 16) : null);
      const assignee = item.assignee || t?.assigneeName || staff.boot.me.name;
      const fields = [
        field('title', '內容', t?.title, t ? (item.title ?? t.title) : required(item.title, '待辦內容')),
        field('dueAt', '到期時間', localTime(t?.dueAt), due, 'datetime'),
        field('assignee', '負責人', t?.assigneeName, assignee, 'select', { options: staff.options.slice(1) }),
        ...(t ? [field('done', '完成', t.done, item.done ?? t.done, 'boolean')] : []),
      ];
      if (due && assignee !== staff.boot.me.name) remindOthers = true;
      return { key: t?.id || `new${i}`, title: t ? `待辦 ${t.unitId || ''} ${t.title}`.trim() : `新增待辦 ${unit?.unitId || ''}`.trim(), fields, data: { todoId: t?.id || null, unitId: unit?.unitId || null } };
    });
    return { rows, ...(remindOthers ? { highRisk: true, warnings: ['到期時會用 LINE 提醒負責人'] } : {}) };
  },
  async execute({ rows, projectId, onProgress }) {
    const staff = await staffList(projectId);
    return apply(rows, async (row) => {
      const id = row.data.todoId;
      const edited = !id || ['title', 'dueAt', 'assignee'].some(k => changed(row, k));
      if (!id) {
        const title = required(valueOf(row, 'title'), '待辦內容');
        const known = new Set((await listTodos(projectId)).map(t => t.id));
        await careCall('todoSave', projectId, { title, unitId: row.data.unitId, dueAt: toIsoTime(valueOf(row, 'dueAt')), assigneeKey: staff.byName(valueOf(row, 'assignee')) || null });
        const created = (await listTodos(projectId)).find(t => !known.has(t.id) && t.title === title);
        return { text: `新增待辦：${title}`, ...(created ? { undo: { created: true, todoId: created.id, after: todoPayload(created) } } : {}) };
      }
      const t = await findTodo(projectId, id);
      unchanged(t.title, beforeOf(row, 'title'));
      unchanged(localTime(t.dueAt), beforeOf(row, 'dueAt'));
      unchanged(t.done, beforeOf(row, 'done'));
      if (edited) {
        await careCall('todoSave', projectId, {
          id, title: required(valueOf(row, 'title'), '待辦內容'), dueAt: changed(row, 'dueAt') ? toIsoTime(valueOf(row, 'dueAt')) : t.dueAt,
          assigneeKey: changed(row, 'assignee') ? staff.byName(valueOf(row, 'assignee')) || null : t.assigneeKey,
        });
      }
      if (changed(row, 'done')) await careCall('todoSave', projectId, { id, done: valueOf(row, 'done') === true });
      const now = await findTodo(projectId, id);
      return { undo: { todoId: id, edited, before: { ...todoPayload(t), done: t.done }, after: { ...todoPayload(now), done: now.done } } };
    }, { onProgress });
  },
  async undo({ undo, projectId }) {
    return undoEach(undo, async (u) => {
      const t = await findTodo(projectId, u.todoId);
      unchanged(t.title, u.after.title);
      unchanged(t.dueAt, u.after.dueAt);
      if (u.created) { await careCall('todoRemove', projectId, { id: u.todoId }); return; }
      unchanged(t.done, u.after.done);
      if (u.edited) await careCall('todoSave', projectId, { id: u.todoId, title: u.before.title, dueAt: u.before.dueAt, assigneeKey: u.before.assigneeKey });
      if (u.before.done !== u.after.done) await careCall('todoSave', projectId, { id: u.todoId, done: u.before.done });
    });
  },
};

const removal = (prepareRows, run) => ({
  async prepare(context) { return { rows: await prepareRows(context), irreversible: true, highRisk: true }; },
  async execute({ rows, projectId, onProgress }) {
    const { applied, failed } = await runRows(rows, row => run(row, projectId), { onProgress });
    return { applied, failed };
  },
});

const deleteTodo = removal(async ({ items, projectId }) => {
  const todos = await listTodos(projectId);
  return items.map((item) => {
    const t = todos.find(x => x.id === item.todoId) || fail('找不到這筆待辦');
    return { key: t.id, title: `${t.unitId || ''} ${t.title}`.trim(), fields: [fixed('state', '待辦', t.done ? '已完成' : '未完成', '刪除')] };
  });
}, async (row, projectId) => { await findTodo(projectId, row.key); await careCall('todoRemove', projectId, { id: row.key }); return `刪除待辦：${row.title}`; });

const unitDetail = (projectId, unitId) => careCall('unit', projectId, { unitId });

const addNote = {
  async prepare({ items, projectId }) {
    const map = await overviewMap(projectId);
    return { rows: items.map((item, i) => {
      const r = customerRow(map, item.unitId);
      return { key: `${i}`, title: unitTitle(r), fields: [field('text', '內部備註', null, required(item.text, '備註'), 'textarea')], data: { unitId: r.unitId } };
    }) };
  },
  async execute({ rows, projectId, onProgress }) {
    return apply(rows, async (row) => {
      const text = required(valueOf(row, 'text'), '備註').slice(0, 3000);
      const known = new Set((await unitDetail(projectId, row.data.unitId)).notes.map(n => n.id));
      await careCall('noteAdd', projectId, { unitId: row.data.unitId, text });
      const created = (await unitDetail(projectId, row.data.unitId)).notes.find(n => !known.has(n.id) && n.text === text);
      return { text: `${row.title}：新增備註`, ...(created ? { undo: { unitId: row.data.unitId, noteId: created.id, text } } : {}) };
    }, { onProgress });
  },
  async undo({ undo, projectId }) {
    return undoEach(undo, async (u) => {
      const note = (await unitDetail(projectId, u.unitId)).notes.find(n => n.id === u.noteId);
      if (!note || note.text !== u.text) fail('備註已被刪除');
      await careCall('noteRemove', projectId, { id: u.noteId });
    });
  },
};

const deleteNote = removal(async ({ items, projectId }) => Promise.all(items.map(async (item) => {
  const d = await unitDetail(projectId, item.unitId);
  const note = d.notes.find(n => n.id === item.noteId) || fail('找不到這則備註');
  return { key: note.id, title: `${d.unitId} ${note.byName}的備註`, fields: [fixed('text', '備註', note.text, '刪除', 'textarea')], data: { unitId: d.unitId } };
})), async (row, projectId) => { await careCall('noteRemove', projectId, { id: row.key }); return `${row.title}：已刪除`; });

const removeDocument = removal(async ({ items, projectId }) => Promise.all(items.map(async (item) => {
  const d = await unitDetail(projectId, item.unitId);
  const doc = d.docs.find(x => x.id === item.documentId) || fail('找不到這份文件');
  return { key: doc.id, title: `${d.unitId} ${doc.title}`, fields: [fixed('state', '客戶文件', doc.title, '移除')] };
})), async (row, projectId) => { await careCall('docRemove', projectId, { id: row.key }); return `${row.title}：已移除`; });

const dismissProof = {
  async prepare({ items, projectId }) {
    const { rows: proofs } = await careCall('proofs', projectId);
    return { irreversible: true, rows: items.map((item) => {
      const p = proofs.find(x => x.unitId === item.unitId && x.recordId === item.recordId) || fail(`${item.unitId} 沒有這筆待核對的匯款證明`);
      return { key: `${p.unitId}_${p.recordId}`, title: `${p.unitId} ${p.buyerName} ${p.record.period || ''}`.trim(), fields: [fixed('state', '匯款證明', '待核對', '略過')], data: { unitId: p.unitId, recordId: p.recordId } };
    }) };
  },
  async execute({ rows, projectId, onProgress }) {
    const { applied, failed } = await runRows(rows, async (row) => { await careCall('proofDismiss', projectId, row.data); return `${row.title}：已略過匯款證明`; }, { onProgress });
    return { applied, failed };
  },
};

const docsOf = async (projectId, unitId) => (await unitDetail(projectId, unitId)).docs;

const addDocuments = {
  async prepare({ items, projectId, loadFile }) {
    const map = await overviewMap(projectId);
    let notifying = false;
    const rows = await Promise.all(items.map(async (item, i) => {
      const r = customerRow(map, item.unitId);
      const file = await loadFile(item.file || fail('請先上傳檔案'));
      if (item.notify === true) notifying = true;
      return {
        key: `${i}`, title: unitTitle(r), subtitle: file.name,
        fields: [field('title', '名稱', null, item.title || file.name.replace(/\.[^.]*$/, '')), field('notify', 'LINE 通知客戶', null, item.notify === true, 'boolean')],
        data: { unitId: r.unitId, file: item.file },
      };
    }));
    return {
      rows, highRisk: true, irreversible: notifying,
      warnings: [`客戶可在「我的文件」看到：${rows.map(r => r.title).join('、')}`, ...(notifying ? ['會用官方 LINE 通知客戶'] : [])],
    };
  },
  async execute({ rows, projectId, loadFile, onProgress }) {
    const assets = new Map(); // 同一個檔案給多戶時只上傳一次
    return apply(rows, async (row) => {
      const { unitId, file } = row.data;
      if (!assets.has(file)) assets.set(file, await uploadAsset(projectId, loadFile, file));
      const notify = valueOf(row, 'notify') === true;
      const known = new Set((await docsOf(projectId, unitId)).map(d => d.id));
      const { notifyError } = await careCall('docAdd', projectId, { unitIds: [unitId], docs: [{ assetId: assets.get(file), title: String(valueOf(row, 'title') || '').trim() }], notify });
      const created = (await docsOf(projectId, unitId)).find(d => !known.has(d.id));
      return {
        text: `${row.title}：已提供文件${notify ? (notifyError ? `，但 LINE 未通知（${notifyError}）` : '並通知') : ''}`,
        ...(!notify && created ? { undo: { unitId, documentId: created.id } } : {}),
      };
    }, { onProgress });
  },
  async undo({ undo, projectId }) {
    return undoEach(undo, async (u) => {
      if (!(await docsOf(projectId, u.unitId)).some(d => d.id === u.documentId)) fail('文件已被移除');
      await careCall('docRemove', projectId, { id: u.documentId });
    });
  },
};

const menuImage = () => {
  const canvas = document.createElement('canvas');
  Object.assign(canvas, { width: 2500, height: 843 });
  drawCareMenu(canvas);
  return canvas.toDataURL('image/jpeg', 0.85);
};

const setLineMenu = {
  async prepare({ items, projectId, projectName }) {
    const settings = await readSettings(projectId);
    const on = items[0].enabled === true;
    return {
      rows: [{ key: 'menu', title: `${projectName} 客戶 LINE 選單`, fields: [field('enabled', 'LINE 選單', settings.menuOn === true, on, 'boolean')] }],
      warnings: [on ? '所有已綁定客戶的官方 LINE 下方會出現「我的家」選單' : '已綁定客戶會改回官方帳號原本的選單'], highRisk: true,
    };
  },
  async execute({ rows, projectId }) {
    const set = on => careCall('menu', projectId, { on, ...(on ? { image: menuImage() } : {}) });
    return apply(rows, async (row) => {
      unchanged((await readSettings(projectId)).menuOn === true, beforeOf(row, 'enabled'));
      const on = valueOf(row, 'enabled') === true;
      await set(on);
      return { undo: { before: beforeOf(row, 'enabled'), after: on } };
    });
  },
  async undo({ undo, projectId }) {
    return undoEach(undo, async (u) => {
      unchanged((await readSettings(projectId)).menuOn === true, u.after);
      await careCall('menu', projectId, { on: u.before, ...(u.before ? { image: menuImage() } : {}) });
    });
  },
};

const sendBindingLink = {
  async prepare({ items, projectId }) {
    const [map, { threads }] = await Promise.all([overviewMap(projectId), careCall('threads', projectId)]);
    const rows = items.map((item) => {
      const t = threads.find(x => x.id === item.threadId) || fail('找不到這段對話');
      const r = customerRow(map, item.unitId);
      return {
        key: t.id, title: `${t.lineName || '未綁定客戶'} → ${r.unitId} ${r.buyerName}`,
        fields: [fixed('message', '訊息內容', null, `您好，請點選以下連結，完成 ${r.unitId} 的綁定：（連結）`, 'textarea')],
        ...(t.blocked ? { blocked: LINE_PROBLEM.blocked } : r.line !== 'none' ? { blocked: `${r.unitId} 已經綁定` } : {}), data: { unitId: r.unitId, clientId: newClientId() },
      };
    });
    return { rows, warnings: ['請確認對方就是該戶客戶，點連結的人會綁定這一戶'], irreversible: true, highRisk: true };
  },
  async execute({ rows, projectId, onProgress }) {
    const { applied, failed } = await runRows(rows, async (row) => {
      const { unitId, clientId } = row.data;
      const { invites, skipped } = await staffBindingCall('createInvites', projectId, { unitIds: [unitId] });
      if (!invites.length) fail(skipped[0]?.reason || '無法產生連結');
      const result = await careCall('send', projectId, { threadId: row.key, items: [{ type: 'text', text: `您好，請點選以下連結，完成 ${unitId} 的綁定：\n${invites[0].url}` }], clientId });
      const bad = result.messages.find(m => m.status === 'failed');
      if (bad) fail(bad.error || '發送失敗');
      return `${row.title}：已傳送綁定連結`;
    }, { onProgress });
    return { applied, failed };
  },
};

// ───────── 對話 ─────────

const listThreads = async projectId => (await careCall('threads', projectId)).threads;
const findThread = async (projectId, id) => (await listThreads(projectId)).find(t => t.id === id) || fail('找不到這段對話');
const threadTitle = t => `${t.unitIds.join('、')} ${t.lineName}`.trim() || '未綁定客戶';

const markThread = {
  async prepare({ items, projectId }) {
    const threads = await listThreads(projectId);
    return { rows: items.map((item) => {
      const t = threads.find(x => x.id === item.threadId) || fail('找不到這段對話');
      return { key: t.id, title: threadTitle(t), fields: [field('handled', '已處理', !t.needsReply, item.handled === true, 'boolean')] };
    }) };
  },
  async execute({ rows, projectId, onProgress }) {
    return apply(rows, async (row) => {
      unchanged(!(await findThread(projectId, row.key)).needsReply, beforeOf(row, 'handled'));
      await careCall('markHandled', projectId, { threadId: row.key, handled: valueOf(row, 'handled') === true });
      return { undo: { threadId: row.key, before: beforeOf(row, 'handled'), after: valueOf(row, 'handled') === true } };
    }, { onProgress });
  },
  async undo({ undo, projectId }) {
    return undoEach(undo, async (u) => {
      unchanged(!(await findThread(projectId, u.threadId)).needsReply, u.after);
      await careCall('markHandled', projectId, { threadId: u.threadId, handled: u.before });
    });
  },
};

const assignThread = {
  async prepare({ items, projectId }) {
    const [threads, staff] = await Promise.all([listThreads(projectId), staffList(projectId)]);
    return { rows: items.map((item) => {
      const t = threads.find(x => x.id === item.threadId) || fail('找不到這段對話');
      if (item.assignee) staff.byName(item.assignee);
      return { key: t.id, title: threadTitle(t), fields: [field('assignee', '負責客服', t.assigneeName, item.assignee, 'select', { options: staff.options })], data: { assigneeKey: t.assigneeKey || '' } };
    }) };
  },
  async execute({ rows, projectId, onProgress }) {
    const staff = await staffList(projectId);
    return apply(rows, async (row) => {
      unchanged((await findThread(projectId, row.key)).assigneeName, beforeOf(row, 'assignee'));
      await careCall('assignThread', projectId, { threadId: row.key, assigneeKey: staff.byName(valueOf(row, 'assignee')) || null });
      return { undo: { threadId: row.key, before: row.data.assigneeKey, after: valueOf(row, 'assignee') || '' } };
    }, { onProgress });
  },
  async undo({ undo, projectId }) {
    return undoEach(undo, async (u) => {
      unchanged((await findThread(projectId, u.threadId)).assigneeName, u.after);
      await careCall('assignThread', projectId, { threadId: u.threadId, assigneeKey: u.before || null });
    });
  },
};

const purgeThread = removal(async ({ items, projectId }) => {
  const threads = await listThreads(projectId);
  return items.map((item) => {
    const t = threads.find(x => x.id === item.threadId) || fail('找不到這段對話');
    return { key: t.id, title: threadTitle(t), fields: [fixed('state', '對話與檔案', '保留', '永久刪除')] };
  });
}, async (row, projectId) => { const { count } = await careCall('purge', projectId, { threadId: row.key }); return `${row.title}：刪除 ${count} 則訊息`; });

// ───────── 範本與設定 ─────────

const listTemplates = async projectId => (await careCall('templates', projectId)).templates;
const findTemplate = async (projectId, id) => (await listTemplates(projectId)).find(t => t.id === id) || null;

const saveTemplate = {
  async prepare({ items, projectId }) {
    const templates = await listTemplates(projectId);
    return { rows: items.map((item, i) => {
      const t = item.templateId ? templates.find(x => x.id === item.templateId) || fail('找不到這個範本') : null;
      return {
        key: t?.id || `new${i}`, title: t ? `範本 ${t.title}` : '新增範本',
        fields: [field('title', '名稱', t?.title, item.title ?? t?.title ?? fail('請輸入範本名稱')), field('body', '內容', t?.body, item.body ?? t?.body ?? fail('請輸入範本內容'), 'textarea')],
        data: { templateId: t?.id || null },
      };
    }) };
  },
  async execute({ rows, projectId, onProgress }) {
    return apply(rows, async (row) => {
      const id = row.data.templateId;
      const next = { title: required(valueOf(row, 'title'), '名稱').slice(0, 40), body: required(valueOf(row, 'body'), '內容').slice(0, 2000) };
      const before = await listTemplates(projectId);
      const current = id ? before.find(t => t.id === id) || fail('範本已被刪除') : null;
      if (current) { unchanged(current.title, beforeOf(row, 'title')); unchanged(current.body, beforeOf(row, 'body')); }
      const { templates } = await careCall('templateSave', projectId, { ...(id ? { id } : {}), ...next });
      const savedId = id || templates.find(t => !before.some(b => b.id === t.id))?.id;
      return { text: `${next.title}：已儲存範本`, ...(savedId ? { undo: { templateId: savedId, after: next, before: current ? { title: current.title, body: current.body } : null } } : {}) };
    }, { onProgress });
  },
  async undo({ undo, projectId }) {
    return undoEach(undo, async (u) => {
      const t = await findTemplate(projectId, u.templateId) || fail('範本已被刪除');
      unchanged(t.title, u.after.title);
      unchanged(t.body, u.after.body);
      await careCall(u.before ? 'templateSave' : 'templateRemove', projectId, { id: u.templateId, ...(u.before || {}) });
    });
  },
};

const deleteTemplate = {
  async prepare({ items, projectId }) {
    const templates = await listTemplates(projectId);
    return { highRisk: true, rows: items.map((item) => {
      const t = templates.find(x => x.id === item.templateId) || fail('找不到這個範本');
      return { key: t.id, title: `範本 ${t.title}`, fields: [fixed('body', '內容', t.body, '刪除', 'textarea')], data: { title: t.title, body: t.body } };
    }) };
  },
  async execute({ rows, projectId, onProgress }) {
    return apply(rows, async (row) => {
      const t = await findTemplate(projectId, row.key) || fail('範本已被刪除');
      unchanged(t.body, row.data.body);
      await careCall('templateRemove', projectId, { id: row.key });
      return { text: `${row.title}：已刪除`, undo: { templateId: row.key, ...row.data } };
    }, { onProgress });
  },
  async undo({ undo, projectId }) {
    return undoEach(undo, async (u) => {
      if (await findTemplate(projectId, u.templateId)) fail('範本已存在');
      await careCall('templateSave', projectId, { id: u.templateId, title: u.title, body: u.body });
    });
  },
};

const readSettings = async projectId => (await careCall('settings', projectId)).settings;
const daysText = days => days.join('、');
const parseDays = text => [...new Set((String(text).match(/\d+/g) || []).map(Number))];
const NO_AGENT = '不使用';
const agentName = s => s.agents?.find(a => a.id === s.aiAgentId)?.name || NO_AGENT;
const settingsView = s => ({ aiAgent: agentName(s), enabled: s.reminder.enabled, offsetDays: daysText(s.reminder.offsetDays), sendHour: s.reminder.sendHour, sms: s.reminder.sms, body: s.reminder.body, bankInfo: s.bankInfo });
const SETTING_FIELDS = [['enabled', '自動繳款提醒', 'boolean'], ['offsetDays', '到期前幾天', 'text'], ['sendHour', '發送時間（時）', 'number'], ['sms', '未綁定改發簡訊', 'boolean'], ['body', '提醒內容', 'textarea'], ['bankInfo', '匯款資訊', 'textarea'], ['aiAgent', 'AI 助理', 'text']];

async function agentId(projectId, name) {
  if (!name || name === NO_AGENT) return '';
  const agents = (await readSettings(projectId)).agents || [];
  return agents.find(a => a.name === name)?.id || fail(`沒有「${name}」這個 AI 助理；可用：${[NO_AGENT, ...agents.map(a => a.name)].join('、')}`);
}

async function saveSettings(projectId, view, keys) {
  await careCall('settingsSave', projectId, {
    ...(keys.includes('aiAgent') ? { aiAgentId: await agentId(projectId, view.aiAgent) } : {}),
    ...(keys.some(k => !['bankInfo', 'aiAgent'].includes(k)) ? { reminder: { enabled: view.enabled, offsetDays: parseDays(view.offsetDays), sendHour: view.sendHour, sms: view.sms, body: view.body || '' } } : {}),
    ...(keys.includes('bankInfo') ? { bankInfo: view.bankInfo || '' } : {}),
  });
}

const updateCareSettings = {
  async prepare({ items, projectId, projectName }) {
    if (items[0].aiAgent) await agentId(projectId, items[0].aiAgent);
    const current = settingsView(await readSettings(projectId));
    const item = { ...items[0], ...(items[0].offsetDays ? { offsetDays: daysText(items[0].offsetDays) } : {}) };
    const fields = SETTING_FIELDS.filter(([k]) => item[k] !== undefined).map(([k, label, type]) => field(k, label, current[k], item[k], type));
    if (!fields.length) fail('沒有要修改的設定');
    const on = item.enabled ?? current.enabled;
    return { rows: [{ key: 'settings', title: `${projectName} 繳款提醒設定`, fields }], highRisk: true, ...(on ? { warnings: ['自動繳款提醒開啟中：系統會依設定自動傳給已簽約客戶'] } : {}) };
  },
  async execute({ rows, projectId }) {
    return apply(rows, async (row) => {
      const current = settingsView(await readSettings(projectId));
      for (const f of row.fields) unchanged(current[f.key], f.before);
      const keys = row.fields.filter(f => !sameValue(f.before, f.after)).map(f => f.key);
      if (!keys.length) fail('沒有變更');
      await saveSettings(projectId, { ...current, ...Object.fromEntries(keys.map(k => [k, valueOf(row, k)])) }, keys);
      const saved = settingsView(await readSettings(projectId));
      return { undo: { keys, before: current, after: saved } };
    });
  },
  async undo({ undo, projectId }) {
    return undoEach(undo, async (u) => {
      const current = settingsView(await readSettings(projectId));
      for (const k of u.keys) unchanged(current[k], u.after[k]);
      await saveSettings(projectId, { ...current, ...Object.fromEntries(u.keys.map(k => [k, u.before[k]])) }, u.keys);
    });
  },
};

// ───────── 銷售移交 ─────────

const handover = {
  async prepare({ items, projectId }) {
    const rows = [];
    for (const item of items) {
      const info = await careCall('handoverInfo', projectId, { unitId: item.unitId });
      const note = String(item.note || '').trim();
      let blocked = '';
      if (!info.enabled) blocked = '本案還沒有客服人員';
      else if (!info.customer) blocked = '不是已簽約的客戶';
      else if (info.state === 'active' && !note) blocked = '客服已接手，請輸入交接事項';
      rows.push({
        key: item.unitId, title: item.unitId,
        fields: [fixed('state', '客服狀態', STATE_LABEL[info.state] || null, info.state === 'active' ? STATE_LABEL.active : STATE_LABEL.handed), field('note', '交接事項', null, note, 'textarea')],
        ...(blocked ? { blocked } : {}),
      });
    }
    return { rows, warnings: ['會用 LINE 通知本案客服人員（有負責客服時通知負責客服）'], irreversible: true, highRisk: true };
  },
  async execute({ rows, projectId, onProgress }) {
    const { applied, failed } = await runRows(rows, async (row) => {
      await careCall('handover', projectId, { unitId: row.key, note: String(valueOf(row, 'note') || '').trim() });
      return `${row.title}：已移交客服`;
    }, { onProgress });
    return { applied, failed };
  },
};

export default {
  'customer.send_line_message': sendLineMessage,
  'customer.create_notice': createNotice,
  'customer.test_notice': testNotice,
  'customer.add_documents': addDocuments,
  'customer.set_line_menu': setLineMenu,
  'customer.send_binding_link': sendBindingLink,
  'customer.cancel_notice': cancelNotice,
  'customer.retry_notice': retryNotice,
  'customer.assign_units': assignUnits,
  'customer.set_reminder_pause': setReminderPause,
  'customer.set_care_notify': setCareNotify,
  'customer.create_case': createCase,
  'customer.update_case': updateCase,
  'customer.reply_case': replyCase,
  'customer.save_todo': saveTodo,
  'customer.delete_todo': deleteTodo,
  'customer.add_note': addNote,
  'customer.delete_note': deleteNote,
  'customer.remove_document': removeDocument,
  'customer.dismiss_proof': dismissProof,
  'customer.mark_thread': markThread,
  'customer.assign_thread': assignThread,
  'customer.purge_thread': purgeThread,
  'customer.save_template': saveTemplate,
  'customer.delete_template': deleteTemplate,
  'customer.update_care_settings': updateCareSettings,
  'customer.handover': handover,
};
