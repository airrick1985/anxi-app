// 排休、行事曆備註、驗屋人員名單：呼叫時間表頁面使用的 inspectionCalendarApi
import { inspectionCalendarApiRouter } from '@/api';
import { runRows, sameValue } from '@/aiAvatar/registry';
import { field, getField, after, listBy, readProject, taipeiMidnight, inspectorList } from './shared';

const api = async (action, data) => (await inspectionCalendarApiRouter({ action, data })).data;

const TYPE_TEXT = { am: '上休', pm: '下休', full: '休假' };
const TYPE_VALUE = { 上休: 'am', 下休: 'pm', 休假: 'full', 取消排休: '' };

// ---- 排休 ----
const readLeave = async (projectId, date, staffName) =>
  (await api('fetchInspectorLeaves', { projectId, startDate: date, endDate: date })).data
    .find(l => l.kind !== 'note' && l.staffName === staffName) || null;

async function writeLeave(projectId, user, { date, staffName }, value) {
  if (value.type) {
    await api('saveInspectorLeaves', { projectId, userKey: user.key, entries: [{ date, kind: 'leave', staffName, type: value.type, note: value.note || '' }] });
  } else {
    const current = await readLeave(projectId, date, staffName);
    if (current) await api('deleteInspectorLeave', { projectId, userKey: user.key, leaveId: current.id });
  }
}
const stateOf = leave => ({ type: leave?.type || '', note: leave?.note || '' });

const leave = {
  async prepare({ items, projectId }) {
    const project = await readProject(projectId);
    const rows = [];
    const warnings = [];
    for (const item of items) {
      const current = stateOf(await readLeave(projectId, item.date, item.staffName));
      const type = TYPE_VALUE[item.type];
      const next = { type, note: type ? item.note ?? current.note : '' };
      if (!(project.inspectionStaff || []).includes(item.staffName)) warnings.push(`${item.staffName} 不在驗屋人員名單`);
      if (type) {
        const day = await listBy('appointments', ['projectId', '==', projectId], ['appointmentDate', '==', taipeiMidnight(item.date)]);
        const clash = day.filter(a => a.status === '預約中' && inspectorList(a.inspectors).includes(item.staffName)
          && (type === 'full' || (type === 'am') === (String(a.appointmentTimeSlot) < '12:00')));
        if (clash.length) warnings.push(`${item.staffName} ${item.date} 已排：${clash.map(a => `${a.appointmentTimeSlot} ${a.unitId}`).join('、')}`);
      }
      rows.push({
        key: `${item.date}|${item.staffName}`, title: `${item.staffName} ${item.date}`,
        fields: [field('type', '排休', TYPE_TEXT[current.type] || '', TYPE_TEXT[next.type] || '', 'select', { options: ['上休', '下休', '休假', ''] }), field('note', '備註', current.note, next.note)],
        blocked: sameValue(current.type, next.type) && sameValue(current.note, next.note) ? '沒有變更' : undefined,
        data: { date: item.date, staffName: item.staffName },
      });
    }
    return { rows, warnings };
  },

  async execute({ rows, projectId, user, onProgress }) {
    const undo = [];
    const { applied, failed } = await runRows(rows, async row => {
      const current = stateOf(await readLeave(projectId, row.data.date, row.data.staffName));
      if (!sameValue(TYPE_TEXT[current.type] || '', getField(row, 'type').before) || !sameValue(current.note, getField(row, 'note').before)) throw new Error('資料已被其他人修改');
      const next = { type: TYPE_VALUE[after(row, 'type')] || '', note: after(row, 'note') || '' };
      await writeLeave(projectId, user, row.data, next);
      undo.push({ ...row.data, before: current, after: stateOf(await readLeave(projectId, row.data.date, row.data.staffName)) });
    }, { onProgress });
    return { applied, failed, undo: undo.length ? { items: undo } : undefined };
  },

  async undo({ undo, projectId, user }) {
    const problems = [];
    for (const x of undo.items) {
      const current = stateOf(await readLeave(projectId, x.date, x.staffName));
      if (!sameValue(current, x.after)) { problems.push(`${x.staffName} ${x.date} 的排休已被更動`); continue; }
      await writeLeave(projectId, user, x, x.before);
    }
    return problems.length ? { ok: false, message: problems.join('；') } : { ok: true };
  },
};

// ---- 行事曆備註（同一則可套用多天） ----
const readGroup = async (projectId, groupId) => {
  const notes = (await api('fetchCalendarNotes', { projectId })).data.filter(n => n.groupId === groupId);
  return notes.length ? { dates: notes.map(n => n.date).sort(), note: notes[0].note, color: notes[0].color } : null;
};
const EMPTY = { dates: [], note: '', color: 'amber' };
const sameNote = (a, b) => sameValue(a.dates, b.dates) && sameValue(a.note, b.note) && sameValue(a.color, b.color);

/** 寫入後回傳群組 ID */
async function writeGroup(projectId, user, groupId, value) {
  if (!value.dates.length) {
    await api('deleteCalendarNote', { projectId, userKey: user.key, groupId });
    return groupId;
  }
  return (await api('saveCalendarNote', { projectId, userKey: user.key, dates: value.dates, note: value.note, color: value.color, ...(groupId ? { groupId } : {}) })).groupId;
}

const calendarNote = {
  async prepare({ items, projectId }) {
    const rows = [];
    for (const [index, item] of items.entries()) {
      const isNew = item.action === '新增';
      const current = isNew ? EMPTY : await readGroup(projectId, item.groupId);
      if (!current) throw new Error('找不到這則行事曆備註');
      const next = item.action === '刪除' ? { ...current, dates: [], note: '' }
        : { dates: [...new Set(item.dates || current.dates)].sort(), note: String(item.note ?? current.note).trim().slice(0, 300), color: item.color || current.color };
      let blocked = '';
      if (item.action !== '刪除' && (!next.dates.length || !next.note)) blocked = '備註內容與日期都要填';
      else if (!isNew && sameNote(current, next)) blocked = '沒有變更';
      rows.push({
        key: item.groupId || `new-${index}`, title: `行事曆備註（${item.action}）`, blocked: blocked || undefined,
        fields: [
          field('dates', '日期', current.dates.join('、'), next.dates.join('、'), 'text', { editable: false }),
          field('note', '內容', current.note, next.note, 'textarea', { editable: item.action !== '刪除' }),
          field('color', '顏色', isNew ? '' : current.color, next.color, 'select', { options: ['amber', 'red', 'blue', 'green', 'purple'], editable: item.action !== '刪除' }),
        ],
        data: { groupId: isNew ? '' : item.groupId, before: current, dates: next.dates },
      });
    }
    return { rows };
  },

  async execute({ rows, projectId, user, onProgress }) {
    const undo = [];
    const { applied, failed } = await runRows(rows, async row => {
      const { groupId, before, dates } = row.data;
      if (groupId) {
        const current = await readGroup(projectId, groupId);
        if (!current || !sameNote(current, before)) throw new Error('資料已被其他人修改');
      }
      const next = { dates, note: String(after(row, 'note') || '').trim(), color: after(row, 'color') || 'amber' };
      if (dates.length && !next.note) throw new Error('備註內容不可空白');
      const savedId = await writeGroup(projectId, user, groupId, next);
      undo.push({ groupId: savedId, before, after: dates.length ? await readGroup(projectId, savedId) : null });
      return `${row.title}：${next.note || before.note}（${(dates.length ? dates : before.dates).join('、')}）`;
    }, { onProgress });
    return { applied, failed, undo: undo.length ? { items: undo } : undefined };
  },

  async undo({ undo, projectId, user }) {
    const problems = [];
    for (const x of undo.items) {
      const current = await readGroup(projectId, x.groupId);
      if (x.after ? !current || !sameNote(current, x.after) : !!current) { problems.push('行事曆備註已被更動'); continue; }
      await writeGroup(projectId, user, x.groupId, x.before);
    }
    return problems.length ? { ok: false, message: problems.join('；') } : { ok: true };
  },
};

// ---- 驗屋人員名單 ----
const staffList = async projectId => (await readProject(projectId)).inspectionStaff || [];
const writeStaff = (projectId, user, inspectionStaff) => api('updateInspectionStaffList', { projectId, userKey: user.key, inspectionStaff });
const toggle = (list, name, present) => (present ? [...list.filter(n => n !== name), name] : list.filter(n => n !== name));

const staff = {
  async prepare({ items, projectId }) {
    const list = await staffList(projectId);
    const rows = items.map(item => {
      const name = item.name.trim().slice(0, 30);
      const exists = list.includes(name);
      const adding = item.action === '新增';
      return {
        key: name, title: name, fields: [field('listed', '在驗屋人員名單', exists, adding, 'boolean', { editable: false })],
        blocked: !name ? '缺少姓名' : exists === adding ? (adding ? '已在名單內' : '不在名單內') : undefined,
      };
    });
    return { rows, warnings: items.some(i => i.action === '移除') ? ['移除後既有預約上的指派不會改變'] : [] };
  },

  async execute({ rows, projectId, user, onProgress }) {
    const undo = [];
    const { applied, failed } = await runRows(rows, async row => {
      const list = await staffList(projectId);
      const { before, after: next } = getField(row, 'listed');
      if (list.includes(row.key) !== before) throw new Error('名單已被其他人修改');
      await writeStaff(projectId, user, toggle(list, row.key, next));
      undo.push({ name: row.key, listed: before });
      return `${next ? '新增' : '移除'}驗屋人員 ${row.key}`;
    }, { onProgress });
    return { applied, failed, undo: undo.length ? { items: undo } : undefined };
  },

  async undo({ undo, projectId, user }) {
    const problems = [];
    for (const x of undo.items) {
      const list = await staffList(projectId);
      if (list.includes(x.name) === x.listed) { problems.push(`${x.name} 的名單狀態已被更動`); continue; }
      await writeStaff(projectId, user, toggle(list, x.name, x.listed));
    }
    return problems.length ? { ok: false, message: problems.join('；') } : { ok: true };
  },
};

export default {
  'booking.set_leave': leave,
  'booking.calendar_note': calendarNote,
  'booking.update_staff': staff,
};
