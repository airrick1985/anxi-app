// LINE AI 管理（僅超級管理員）與報告上傳修復。一律呼叫後台頁使用的 Cloud Function；金鑰不經過這裡。
import { httpsCallable } from 'firebase/functions';
import { functions } from '@/firebase';
import { lineAiAdminApi } from '@/api';
import { runRows, sameValue, changedFields } from '../../registry.js';
import { str, clone, conflict, after, field, info, read, assertSuper } from './common.js';

async function call({ user, sessionId }, action, payload = {}) {
  assertSuper(user);
  const result = await lineAiAdminApi({ action, userKey: user.key, sessionId, ...payload });
  if (result?.status && result.status !== 'success') throw new Error(result.message || '操作失敗');
  return result;
}
const settingsOf = context => call(context, 'getSettings');
const find = (list, id, label) => {
  const found = (list || []).find(x => x.id === id);
  if (!found) throw new Error(`找不到${label}：${id}`);
  return found;
};
const byName = (list, name, label) => {
  const found = (list || []).find(x => x.name === name);
  if (!found) throw new Error(`找不到${label}：${name}`);
  return found;
};
const fieldsFrom = (labels, current, values) => Object.entries(labels).filter(([k]) => values[k] !== undefined)
  .map(([key, [label, type, options]]) => field(key, label, type, current ? current[key] ?? null : null, values[key], options ? { options } : {}));
const assertSame = (row, current) => {
  if (changedFields(row).some(f => !sameValue(current[f.key], f.before))) throw conflict();
};
const valuesOf = row => Object.fromEntries(changedFields(row).map(f => [f.key, f.after]));

/** 逐筆執行；apply 回傳 { note, undo } */
async function each(context, apply) {
  const { applied, failed, done } = await runRows(context.rows, async row => {
    const result = await apply(row);
    row.data = { ...row.data, undo: result.undo };
    return result.note;
  }, { onProgress: context.onProgress });
  const undo = done.length && done.every(d => d.row.data.undo) ? done.map(d => d.row.data.undo) : null;
  return { applied, failed, undo };
}

// ---------- 一般設定 ----------
const GLOBAL = {
  appUrl: ['系統網址', 'text'], liffId: ['LIFF ID', 'text'], liffChannelId: ['LIFF Channel ID', 'text'], notifyChannelId: ['通知用官方帳號 ID', 'text'],
  notifyDelayMinutes: ['通知延遲（分）', 'number'], claimerKeys: ['可認領人員', 'multiselect'], retentionMonths: ['保存月數', 'number'], summaryEvery: ['每幾則摘要', 'number'],
  historyMessages: ['帶入歷史則數', 'number'], perUserPerMinute: ['每人每分鐘上限', 'number'],
};
const saveGlobal = {
  async prepare(context) {
    const { global } = await settingsOf(context);
    const item = context.items[0];
    const fields = fieldsFrom(GLOBAL, global, item);
    fields.filter(f => f.key === 'claimerKeys').forEach(f => { f.options = [...new Set([...(f.before || []), ...f.after])]; });
    if (!fields.length) throw new Error('沒有要修改的內容');
    return { rows: [{ key: 'global', title: 'LINE AI 一般設定', fields }] };
  },
  async execute(context) {
    return each(context, async row => {
      const { global } = await settingsOf(context);
      assertSame(row, global);
      const patch = valuesOf(row);
      await call(context, 'saveGlobal', { global: { ...global, ...patch } });
      return { note: '已更新一般設定', undo: { before: Object.fromEntries(changedFields(row).map(f => [f.key, f.before])), after: patch } };
    });
  },
  async undo(context) {
    const { global } = await settingsOf(context);
    for (const u of context.undo) {
      if (Object.entries(u.after).some(([k, v]) => !sameValue(global[k], v))) return { ok: false, message: '設定之後又被修改過，未復原' };
      await call(context, 'saveGlobal', { global: { ...global, ...u.before } });
    }
    return { ok: true };
  },
};

// ---------- 官方帳號 ----------
const channelPayload = c => ({ name: c.name, enabled: c.enabled !== false, defaultAgentId: c.defaultAgentId || null, joinMessage: c.joinMessage || '' });
const channelCard = (c, agents) => ({ name: c.name || '', enabled: c.enabled !== false, defaultAgentName: agents.find(a => a.id === c.defaultAgentId)?.name || '', joinMessage: c.joinMessage || '' });
const CHANNEL = { name: ['名稱', 'text'], defaultAgentName: ['預設 Agent', 'text'], joinMessage: ['加入訊息', 'textarea'], enabled: ['啟用', 'boolean'] };
const saveChannel = {
  async prepare(context) {
    const s = await settingsOf(context);
    const rows = context.items.map(item => {
      const channel = find(s.channels, item.channelId, '官方帳號');
      if (item.defaultAgentName) byName(s.agents, item.defaultAgentName, 'Agent');
      const fields = fieldsFrom(CHANNEL, channelCard(channel, s.agents), item);
      if (!fields.length) throw new Error('沒有要修改的內容');
      return { key: channel.id, title: channel.name, fields };
    });
    return { rows };
  },
  async execute(context) {
    return each(context, async row => {
      const s = await settingsOf(context);
      const channel = find(s.channels, row.key, '官方帳號');
      assertSame(row, channelCard(channel, s.agents));
      const values = valuesOf(row);
      const patch = { ...channelPayload(channel), ...values };
      if ('defaultAgentName' in values) patch.defaultAgentId = values.defaultAgentName ? byName(s.agents, values.defaultAgentName, 'Agent').id : null;
      delete patch.defaultAgentName;
      await call(context, 'saveChannel', { channelId: channel.id, channel: patch });
      return { note: `已更新官方帳號「${patch.name}」`, undo: { id: channel.id, before: channelPayload(channel), after: patch } };
    });
  },
  async undo(context) {
    const s = await settingsOf(context);
    for (const u of context.undo) {
      if (!sameValue(channelPayload(find(s.channels, u.id, '官方帳號')), channelPayload(u.after))) return { ok: false, message: '官方帳號之後又被修改過，未復原' };
    }
    for (const u of context.undo) await call(context, 'saveChannel', { channelId: u.id, channel: u.before });
    return { ok: true };
  },
};

/** 刪除／設定類：只列出對象，執行一支 action */
const actionOp = ({ pick, label, detail, run, irreversible = true, warnings }) => ({
  async prepare(context) {
    const s = await settingsOf(context);
    const rows = context.items.map(item => {
      const target = pick(s, item);
      return { key: target.id, title: target.name || target.id, fields: [info('action', label, detail, target.name || target.id)] };
    });
    return { rows, irreversible, warnings };
  },
  async execute(context) {
    return each(context, async row => ({ note: await run(context, row) }));
  },
});

const deleteChannel = actionOp({
  pick: (s, i) => find(s.channels, i.channelId, '官方帳號'), label: '官方帳號', detail: '刪除', warnings: ['刪除後不再接收這個帳號的訊息'],
  run: async (context, row) => { await call(context, 'deleteChannel', { channelId: row.key }); return `已刪除官方帳號「${row.title}」`; },
});
const setWebhook = actionOp({
  pick: (s, i) => find(s.channels, i.channelId, '官方帳號'), label: 'Webhook', detail: '指到本系統', warnings: ['原本的 Webhook 網址會被蓋掉'],
  run: async (context, row) => {
    const result = await call(context, 'setChannelWebhook', { channelId: row.key });
    return `${row.title}：Webhook 已設定${result.test?.success === false ? '（測試失敗）' : ''}`;
  },
});
const deleteAgent = actionOp({
  pick: (s, i) => find(s.agents, i.agentId, 'Agent'), label: 'Agent', detail: '刪除', warnings: ['使用它的對話改用官方帳號的預設 Agent'],
  run: async (context, row) => { await call(context, 'deleteAgent', { agentId: row.key }); return `已刪除 Agent「${row.title}」`; },
});
const deleteStyle = actionOp({
  pick: (s, i) => find(s.styles, i.styleId, '風格'), label: '回覆風格', detail: '刪除',
  run: async (context, row) => { await call(context, 'deleteStyle', { styleId: row.key }); return `已刪除風格「${row.title}」`; },
});

// ---------- Agent ----------
const AGENT = {
  name: ['名稱', 'text'], enabled: ['啟用', 'boolean'], provider: ['供應商', 'text'], model: ['模型', 'text'], apiKeyLabel: ['API Key', 'text'], temperature: ['溫度', 'number'],
  maxOutputTokens: ['回覆上限', 'number'], thinking: ['思考程度', 'select', ['off', 'low', 'medium', 'high']], instructions: ['指示', 'textarea'], styleNames: ['可用風格', 'multiselect'],
  defaultStyleName: ['預設風格', 'text'], sendMode: ['送出方式', 'select', ['manual', 'bot', 'both']], notifyEnabled: ['通知', 'boolean'], useCustomerData: ['使用客戶資料', 'boolean'],
  allowUserSources: ['允許個人來源', 'boolean'], pricePer1MInput: ['輸入單價', 'number'], pricePer1MOutput: ['輸出單價', 'number'],
};
const agentPayload = a => { const { id, updatedAt, updatedBy, ...rest } = a; return clone(rest); };
function agentCard(a, s) {
  const styleName = id => s.styles.find(x => x.id === id)?.name || '';
  return {
    ...agentPayload(a), apiKeyLabel: s.global.keys.find(k => k.name === a.secretName)?.label || '',
    styleNames: (a.styleIds || []).map(styleName).filter(Boolean), defaultStyleName: styleName(a.defaultStyleId),
  };
}
function fromCard(values, s) {
  const { apiKeyLabel, styleNames, defaultStyleName, ...rest } = values;
  if (apiKeyLabel !== undefined) {
    const key = s.global.keys.find(k => k.label === apiKeyLabel || k.name === apiKeyLabel);
    if (!key) throw new Error(`沒有這把 API Key：${apiKeyLabel}`);
    rest.secretName = key.name;
  }
  if (styleNames !== undefined) rest.styleIds = styleNames.map(n => byName(s.styles, n, '風格').id);
  if (defaultStyleName !== undefined) rest.defaultStyleId = defaultStyleName ? byName(s.styles, defaultStyleName, '風格').id : null;
  return rest;
}
const NEW_AGENT = {
  name: '', enabled: true, provider: 'gemini', model: 'gemini-2.5-flash', secretName: '', baseUrl: null, temperature: 0.6, maxOutputTokens: 2048, thinking: 'off', instructions: '',
  styleIds: [], defaultStyleId: null, sendMode: 'manual', notifyEnabled: true, useCustomerData: true, allowUserSources: true, sharedSourceIds: [], pricePer1MInput: 0, pricePer1MOutput: 0,
};
const saveAgent = {
  async prepare(context) {
    const s = await settingsOf(context);
    const rows = context.items.map((item, i) => {
      const agent = item.agentId ? find(s.agents, item.agentId, 'Agent') : null;
      const card = agent ? agentCard(agent, s) : null;
      const values = agent ? item : { name: item.name, provider: item.provider || 'gemini', model: item.model || NEW_AGENT.model, ...item };
      const fields = fieldsFrom(AGENT, card, values);
      fields.filter(f => f.key === 'styleNames').forEach(f => { f.options = s.styles.map(x => x.name); });
      if (!agent && !values.name) throw new Error('新 Agent 需要名稱');
      if (!fields.length) throw new Error('沒有要修改的內容');
      fromCard(Object.fromEntries(fields.map(f => [f.key, f.after])), s);
      return { key: agent?.id || `new-${i}`, title: agent?.name || `新增 Agent ${values.name}`, data: { id: agent?.id || null }, fields };
    });
    return { rows };
  },
  async execute(context) {
    return each(context, async row => {
      const s = await settingsOf(context);
      const { id } = row.data;
      const agent = id ? find(s.agents, id, 'Agent') : null;
      if (agent) assertSame(row, agentCard(agent, s));
      let payload;
      if (agent) payload = { ...agentPayload(agent), ...fromCard(valuesOf(row), s) };
      else {
        payload = { ...NEW_AGENT, ...fromCard(Object.fromEntries(row.fields.map(f => [f.key, f.after])), s) };
        if (!payload.secretName) payload.secretName = s.global.keys.find(k => k.provider === payload.provider)?.name || '';
      }
      const result = await call(context, 'saveAgent', { agentId: id, agent: payload });
      const saved = find((await settingsOf(context)).agents, result.agentId || id, 'Agent');
      return { note: `已儲存 Agent「${payload.name}」`, undo: { id: saved.id, before: agent ? agentPayload(agent) : null, after: agentPayload(saved) } };
    });
  },
  async undo(context) {
    const s = await settingsOf(context);
    for (const u of context.undo) if (!sameValue(agentPayload(find(s.agents, u.id, 'Agent')), u.after)) return { ok: false, message: 'Agent 之後又被修改過，未復原' };
    for (const u of context.undo) {
      if (u.before) await call(context, 'saveAgent', { agentId: u.id, agent: u.before });
      else await call(context, 'deleteAgent', { agentId: u.id });
    }
    return { ok: true };
  },
};

// ---------- 回覆風格 ----------
const STYLE = { name: ['名稱', 'text'], instruction: ['說明', 'textarea'], example: ['範例', 'textarea'], enabled: ['啟用', 'boolean'], position: ['排序位置', 'number'] };
const styleCard = (style, s) => ({ name: style.name || '', instruction: style.instruction || '', example: style.example || '', enabled: style.enabled !== false, position: s.styles.findIndex(x => x.id === style.id) + 1 });
const stylePayload = c => ({ name: c.name, instruction: c.instruction, example: c.example || '', enabled: c.enabled !== false });
async function moveStyle(context, id, position) {
  const ids = (await settingsOf(context)).styles.map(x => x.id).filter(x => x !== id);
  ids.splice(Math.max(0, position - 1), 0, id);
  await call(context, 'reorderStyles', { styleIds: ids });
}
const saveStyle = {
  async prepare(context) {
    const s = await settingsOf(context);
    const rows = context.items.map((item, i) => {
      const style = item.styleId ? find(s.styles, item.styleId, '風格') : null;
      if (!style && !(item.name && item.instruction)) throw new Error('新風格需要名稱與說明');
      const fields = fieldsFrom(STYLE, style ? styleCard(style, s) : null, item);
      if (!fields.length) throw new Error('沒有要修改的內容');
      return { key: style?.id || `new-${i}`, title: style?.name || `新增風格 ${item.name}`, data: { id: style?.id || null }, fields };
    });
    return { rows };
  },
  async execute(context) {
    return each(context, async row => {
      const s = await settingsOf(context);
      const { id } = row.data;
      const current = id ? styleCard(find(s.styles, id, '風格'), s) : null;
      if (current) assertSame(row, current);
      const values = { ...current, ...Object.fromEntries(row.fields.map(f => [f.key, f.after])) };
      const result = await call(context, 'saveStyle', { styleId: id, style: stylePayload(values) });
      const styleId = result.styleId || id;
      if (row.fields.some(f => f.key === 'position')) await moveStyle(context, styleId, Number(values.position));
      const after_ = await settingsOf(context);
      return { note: `已儲存風格「${values.name}」`, undo: { id: styleId, before: current, after: styleCard(find(after_.styles, styleId, '風格'), after_) } };
    });
  },
  async undo(context) {
    const s = await settingsOf(context);
    for (const u of context.undo) if (!sameValue(styleCard(find(s.styles, u.id, '風格'), s), u.after)) return { ok: false, message: '風格之後又被修改過，未復原' };
    for (const u of context.undo) {
      if (!u.before) await call(context, 'deleteStyle', { styleId: u.id });
      else {
        await call(context, 'saveStyle', { styleId: u.id, style: stylePayload(u.before) });
        await moveStyle(context, u.id, u.before.position);
      }
    }
    return { ok: true };
  },
};

// ---------- 對話 ----------
const conversations = async context => (await call(context, 'listConversations')).conversations || [];
const conversationCard = (c, agents) => ({ agentName: agents.find(a => a.id === c.agentId)?.name || '預設', viewerKeys: c.manualViewerKeys || [], assignedKey: c.assignedKey || '' });
const CONVERSATION = { agentName: ['Agent', 'text'], viewerKeys: ['可檢視人員', 'multiselect'], assignedKey: ['負責業務', 'text'] };
const conversationPayload = (card, agents) => {
  const out = {};
  if ('agentName' in card) out.agentId = card.agentName && card.agentName !== '預設' ? byName(agents, card.agentName, 'Agent').id : null;
  if ('viewerKeys' in card) out.manualViewerKeys = card.viewerKeys || [];
  if ('assignedKey' in card) out.assignedKey = card.assignedKey || null;
  return out;
};
const updateConversation = {
  async prepare(context) {
    const [s, list] = [await settingsOf(context), await conversations(context)];
    const rows = context.items.map(item => {
      const conv = find(list, item.conversationId, '對話');
      if (item.assignedKey && conv.type !== 'user') throw new Error('只有一對一對話可以指派負責業務');
      conversationPayload(item, s.agents);
      const fields = fieldsFrom(CONVERSATION, conversationCard(conv, s.agents), item);
      fields.filter(f => f.key === 'viewerKeys').forEach(f => { f.options = [...new Set([...(f.before || []), ...f.after])]; });
      if (item.syncMembers) fields.push(info('sync', '成員', '同步群組成員'));
      if (!fields.length) throw new Error('沒有要修改的內容');
      return { key: conv.id, title: conv.name || conv.id, data: { sync: !!item.syncMembers }, fields };
    });
    return { rows };
  },
  async execute(context) {
    return each(context, async row => {
      const s = await settingsOf(context);
      const conv = find(await conversations(context), row.key, '對話');
      const current = conversationCard(conv, s.agents);
      const changes = changedFields(row).filter(f => f.key in CONVERSATION);
      if (changes.some(f => !sameValue(current[f.key], f.before))) throw conflict();
      const values = Object.fromEntries(changes.map(f => [f.key, f.after]));
      if (changes.length) await call(context, 'updateConversation', { conversationId: row.key, ...conversationPayload(values, s.agents) });
      if (row.data.sync) await call(context, 'syncMembers', { conversationId: row.key });
      return {
        note: `已更新對話「${row.title}」`,
        undo: changes.length && !row.data.sync ? { id: row.key, before: Object.fromEntries(changes.map(f => [f.key, f.before])), after: values } : null,
      };
    });
  },
  async undo(context) {
    const s = await settingsOf(context);
    const list = await conversations(context);
    for (const u of context.undo) {
      const current = conversationCard(find(list, u.id, '對話'), s.agents);
      if (Object.entries(u.after).some(([k, v]) => !sameValue(current[k], v))) return { ok: false, message: '對話設定之後又被修改過，未復原' };
    }
    for (const u of context.undo) await call(context, 'updateConversation', { conversationId: u.id, ...conversationPayload(u.before, s.agents) });
    return { ok: true };
  },
};

// ---------- 共用資料來源 ----------
const saveSource = {
  async prepare(context) {
    const s = await settingsOf(context);
    const rows = context.items.map((item, i) => {
      if (item.action === '新增') {
        if (!str(item.link)) throw new Error('請提供 Drive 連結');
        return { key: `new-${i}`, title: item.name || item.link, data: { action: '新增', link: str(item.link), name: str(item.name) }, fields: [info('action', '共用來源', `新增 ${item.link}`)] };
      }
      const source = item.sourceId && item.action === '設為共用'
        ? { id: item.sourceId, name: s.sharedSources.find(x => x.id === item.sourceId)?.name || item.sourceId }
        : find(s.sharedSources, item.sourceId, '共用來源');
      return { key: source.id, title: source.name, data: { action: item.action, id: source.id }, fields: [info('action', '共用來源', item.action, source.name)] };
    });
    return { rows, warnings: ['共用來源的內容會被 AI 用來回覆客戶'] };
  },
  async execute(context) {
    return each(context, async row => {
      const { action, link, name, id } = row.data;
      if (action === '新增') await call(context, 'addSharedDrive', { link, name });
      else if (action === '移除') await call(context, 'removeSharedSource', { sourceId: id });
      else await call(context, 'setSourceShared', { sourceId: id, shared: action === '設為共用' });
      return { note: `${action}：${row.title}` };
    });
  },
};

// ---------- 報告上傳修復（管理員工具） ----------
const fixReport = {
  async prepare({ items, user }) {
    if (!user.roles?.some(r => r === '超級管理員' || r === '系統管理員')) throw new Error('僅限管理員');
    const rows = [];
    for (const item of items) {
      const a = await read('appointments', item.appointmentId, '預約');
      const ok = ['初驗', '複驗'].includes(a.bookingType) && a.reportUploaded === false && a.status === '已完成';
      rows.push({
        key: item.appointmentId, title: `${a.unitId || ''} ${a.bookingType || ''}`, subtitle: a.bookerName || '', blocked: ok ? undefined : '這筆不需要修復',
        fields: [field('reportUploaded', '報告已上傳', 'boolean', false, true, { editable: false })],
      });
    }
    return { rows, irreversible: true };
  },
  async execute({ rows, user, onProgress }) {
    if (!user.roles?.some(r => r === '超級管理員' || r === '系統管理員')) throw new Error('僅限管理員');
    onProgress?.(`修復 ${rows.length} 筆`);
    const fix = httpsCallable(functions, 'fixReportUploadMismatch');
    const { data } = await fix({ appointmentIds: rows.map(r => r.key) });
    return {
      applied: [`已修復 ${data.successCount} 筆報告上傳狀態`],
      failed: data.failureCount ? [`${data.failureCount} 筆修復失敗`] : [],
    };
  },
};

export default {
  'admin.save_line_ai_global': saveGlobal,
  'admin.save_line_ai_channel': saveChannel,
  'admin.delete_line_ai_channel': deleteChannel,
  'admin.set_line_ai_webhook': setWebhook,
  'admin.save_line_ai_agent': saveAgent,
  'admin.delete_line_ai_agent': deleteAgent,
  'admin.save_line_ai_style': saveStyle,
  'admin.delete_line_ai_style': deleteStyle,
  'admin.update_line_ai_conversation': updateConversation,
  'admin.save_line_ai_source': saveSource,
  'admin.fix_report_upload': fixReport,
};
