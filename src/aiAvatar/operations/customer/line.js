// 客戶 LINE 綁定與 LINE AI 助理的操作（與頁面呼叫同一支後端函式）
import { lineAiApi } from '@/api';
import { staffBindingCall } from '@/utils/customerLineBinding';
import { staffIdentity } from '@/utils/staffIdentity';
import { apply, fail, field, fixed, required, runRows, unchanged, undoEach, valueOf } from './shared';

const lineAi = async (action, payload = {}) => lineAiApi({ action, ...await staffIdentity(), ...payload });
const conversation = conversationId => lineAi('getConversation', { conversationId });
const nameOf = d => d.conversation.name || d.conversation.lineName;

const unbindLine = {
  async prepare({ items, projectId }) {
    const rows = [];
    for (const item of items) {
      const s = await staffBindingCall('unitStatus', projectId, { unitId: item.unitId });
      rows.push({
        key: item.unitId, title: item.unitId, subtitle: s.binding?.lineName ? `LINE：${s.binding.lineName}` : '',
        fields: [fixed('state', 'LINE 綁定', '已綁定', '解除綁定')], ...(s.binding ? {} : { blocked: '此戶目前沒有綁定' }),
      });
    }
    return { rows, warnings: ['解除後要客戶重新掃碼才能再綁定'], irreversible: true, highRisk: true };
  },
  async execute({ rows, projectId, onProgress }) {
    const { applied, failed } = await runRows(rows, async (row) => { await staffBindingCall('unbind', projectId, { unitId: row.key }); return `${row.title}：已解除 LINE 綁定`; }, { onProgress });
    return { applied, failed };
  },
};

const sendLineAiMessage = {
  async prepare({ items }) {
    const rows = []; const warnings = [];
    for (const [i, item] of items.entries()) {
      const d = await conversation(item.conversationId);
      const c = d.conversation;
      let blocked = '';
      if (!d.agent || !['bot', 'both'].includes(d.agent.sendMode)) blocked = '這段對話不開放由官方帳號代發';
      else if (!c.active) blocked = c.type === 'user' ? '對方已封鎖官方帳號' : '官方帳號已不在這個群組';
      const who = `${nameOf(d)}${c.type === 'user' ? '' : `（群組 ${c.memberCount} 人）`}`;
      rows.push({
        key: `${i}`, title: who, subtitle: c.channelName ? `官方帳號：${c.channelName}` : '',
        fields: [field('text', '訊息內容', null, required(item.text, '訊息內容'), 'textarea')], ...(blocked ? { blocked } : {}), data: { conversationId: c.id },
      });
      if (!blocked) warnings.push(`以官方帳號「${c.channelName}」傳給 ${who}`);
    }
    return { rows, warnings, irreversible: true, highRisk: true };
  },
  async execute({ rows, onProgress }) {
    const { applied, failed } = await runRows(rows, async (row) => {
      await lineAi('send', { conversationId: row.data.conversationId, text: required(valueOf(row, 'text'), '訊息內容') });
      return `${row.title}：已傳送訊息`;
    }, { onProgress });
    return { applied, failed };
  },
};

const claimConversation = {
  async prepare({ items }) {
    const rows = [];
    for (const item of items) {
      const d = await conversation(item.conversationId);
      rows.push({ key: d.conversation.id, title: nameOf(d), fields: [fixed('state', '對話', '待認領', '由我負責')], ...(d.canClaim ? {} : { blocked: '這段對話不能認領' }) });
    }
    return { rows, irreversible: true };
  },
  async execute({ rows, onProgress }) {
    const { applied, failed } = await runRows(rows, async (row) => { await lineAi('claim', { conversationId: row.key }); return `${row.title}：已認領`; }, { onProgress });
    return { applied, failed };
  },
};

const projectTitle = (d, id) => (id ? d.projects.find(p => p.id === id)?.name || id : null);

const linkConversationCustomer = {
  async prepare({ items }) {
    const rows = [];
    for (const item of items) {
      const d = await conversation(item.conversationId);
      const c = d.conversation;
      const project = item.projectId ? d.projects.find(p => p.id === item.projectId || p.name === item.projectId) || fail('您沒有這個建案的客資權限') : { id: null, name: null };
      let customer = null;
      if (item.customerKeyword && project.id) {
        const { customers } = await lineAi('searchCustomers', { projectId: project.id, q: item.customerKeyword });
        if (customers.length !== 1) fail(customers.length ? `符合的客戶不只一位：${customers.map(x => `${x.name} ${x.phone}`).join('、')}` : `查無客戶「${item.customerKeyword}」`);
        [customer] = customers;
      }
      rows.push({
        key: c.id, title: nameOf(d),
        fields: [fixed('project', '建案', projectTitle(d, c.projectId), project.name), fixed('customer', '客戶', c.customerName, customer ? `${customer.name}` : null)],
        data: { projectId: project.id, customerId: customer?.id || null, previous: { projectId: c.projectId || null, customerId: c.customerId || null } },
      });
    }
    return { rows, warnings: ['一對一對話連結客戶後，負責業務會自動成為可看這段對話的人'] };
  },
  async execute({ rows, onProgress }) {
    return apply(rows, async (row) => {
      const { conversation: c } = await conversation(row.key);
      unchanged(c.customerId, row.data.previous.customerId);
      unchanged(c.projectId, row.data.previous.projectId);
      await lineAi('linkCustomer', { conversationId: row.key, projectId: row.data.projectId, customerId: row.data.customerId });
      return { undo: { conversationId: row.key, before: row.data.previous, after: { projectId: row.data.projectId, customerId: row.data.customerId } } };
    }, { onProgress });
  },
  async undo({ undo }) {
    return undoEach(undo, async (u) => {
      const { conversation: c } = await conversation(u.conversationId);
      unchanged(c.customerId, u.after.customerId);
      unchanged(c.projectId, u.after.projectId);
      await lineAi('linkCustomer', { conversationId: u.conversationId, ...u.before });
    });
  },
};

const memoryOf = c => ({ summary: c.summary || '', facts: (c.facts || []).join('\n') });
const factsOf = text => String(text || '').split('\n').map(x => x.trim()).filter(Boolean);

const updateConversationMemory = {
  async prepare({ items }) {
    const rows = [];
    for (const item of items) {
      const d = await conversation(item.conversationId);
      const now = memoryOf(d.conversation);
      const fields = [];
      if (item.summary !== undefined) fields.push(field('summary', '摘要', now.summary, item.summary, 'textarea'));
      if (item.facts !== undefined) fields.push(field('facts', '重點（一行一項）', now.facts, item.facts.join('\n'), 'textarea'));
      if (!fields.length) fail('沒有要修改的內容');
      rows.push({ key: d.conversation.id, title: nameOf(d), fields });
    }
    return { rows };
  },
  async execute({ rows, onProgress }) {
    return apply(rows, async (row) => {
      const before = memoryOf((await conversation(row.key)).conversation);
      for (const f of row.fields) unchanged(before[f.key], f.before);
      const next = { ...before, ...Object.fromEntries(row.fields.map(f => [f.key, f.after || ''])) };
      await lineAi('updateMemory', { conversationId: row.key, summary: next.summary, facts: factsOf(next.facts) });
      const after = memoryOf((await conversation(row.key)).conversation);
      return { undo: { conversationId: row.key, before, after } };
    }, { onProgress });
  },
  async undo({ undo }) {
    return undoEach(undo, async (u) => {
      const now = memoryOf((await conversation(u.conversationId)).conversation);
      unchanged(now.summary, u.after.summary);
      unchanged(now.facts, u.after.facts);
      await lineAi('updateMemory', { conversationId: u.conversationId, summary: u.before.summary, facts: factsOf(u.before.facts) });
    });
  },
};

const listSources = async () => (await lineAi('listSources')).sources;

const addDriveSource = {
  async prepare({ items }) {
    return { rows: items.map((item, i) => ({ key: `${i}`, title: '新增雲端資料來源', fields: [field('name', '名稱', null, item.name || ''), field('link', '連結', null, required(item.link, '連結'))] })) };
  },
  async execute({ rows, onProgress }) {
    return apply(rows, async (row) => {
      const { source } = await lineAi('addDriveSource', { link: required(valueOf(row, 'link'), '連結'), name: valueOf(row, 'name') || '' });
      return { text: `新增資料來源：${source.name}`, undo: { sourceId: source.id } };
    }, { onProgress });
  },
  async undo({ undo }) {
    return undoEach(undo, async (u) => {
      if (!(await listSources()).some(s => s.id === u.sourceId)) fail('資料來源已移除');
      await lineAi('removeSource', { sourceId: u.sourceId });
    });
  },
};

const removeSource = {
  async prepare({ items }) {
    const sources = await listSources();
    return { irreversible: true, highRisk: true, rows: items.map((item) => {
      const s = sources.find(x => x.id === item.sourceId) || fail('找不到這個資料來源');
      return { key: s.id, title: s.name, fields: [fixed('state', '資料來源', s.name, '移除')] };
    }) };
  },
  async execute({ rows, onProgress }) {
    const { applied, failed } = await runRows(rows, async (row) => { await lineAi('removeSource', { sourceId: row.key }); return `${row.title}：已移除`; }, { onProgress });
    return { applied, failed };
  },
};

const disconnectDropbox = {
  async prepare() {
    const { dropbox } = await lineAi('listSources');
    return {
      rows: [{ key: 'dropbox', title: 'Dropbox 連結', fields: [fixed('state', 'Dropbox', '已連結', '解除連結')], ...(dropbox?.connected ? {} : { blocked: '目前沒有連結 Dropbox' }) }],
      irreversible: true, highRisk: true,
    };
  },
  async execute({ rows }) {
    const { applied, failed } = await runRows(rows, async () => { await lineAi('dropboxDisconnect'); return '已解除 Dropbox 連結'; });
    return { applied, failed };
  },
};

const onConversations = (label, value, run) => ({
  async prepare({ items }) {
    const rows = [];
    for (const item of items) {
      const d = await conversation(item.conversationId);
      rows.push({ key: d.conversation.id, title: nameOf(d), fields: [fixed('state', label, null, value)] });
    }
    return { rows, irreversible: true };
  },
  async execute({ rows, onProgress }) {
    const { applied, failed } = await runRows(rows, run, { onProgress });
    return { applied, failed };
  },
});

const refreshConversationMemory = onConversations('對話記憶', '重新整理', async (row) => {
  const result = await lineAi('refreshMemory', { conversationId: row.key });
  return `${row.title}：${result.updated === false ? '沒有新內容需要整理' : '已更新記憶'}`;
});
const markConversationRead = onConversations('狀態', '已讀', async (row) => { await lineAi('markRead', { conversationId: row.key }); return `${row.title}：已標為已讀`; });

export default {
  'customer.disconnect_dropbox': disconnectDropbox,
  'customer.refresh_conversation_memory': refreshConversationMemory,
  'customer.mark_conversation_read': markConversationRead,
  'customer.unbind_line': unbindLine,
  'customer.send_line_ai_message': sendLineAiMessage,
  'customer.claim_conversation': claimConversation,
  'customer.link_conversation_customer': linkConversationCustomer,
  'customer.update_conversation_memory': updateConversationMemory,
  'customer.add_drive_source': addDriveSource,
  'customer.remove_source': removeSource,
};
