// 標記已繳後，用建案的官方帳號通知客戶已收到款項；發送失敗不影響已寫入的紀錄
const bindings = require('../customerLine/store');
const { channelOfProject } = require('../customerLine/channels');
const { isActive } = require('../customerCare/hooks');
const { publicPeriod, lineState } = require('../customerCare/units');
const threads = require('../customerCare/threads');
const L = require('../customerCare/line');
const { bump } = require('../customerCare/db');

async function boundLine(db, projectId, unitId) {
  const [channel, snap] = await Promise.all([channelOfProject(projectId), bindings.bindingRef(db, projectId, unitId).get()]);
  const binding = channel && bindings.isBound(snap.data(), channel.botUserId) ? snap.data() : null;
  return { channel, binding, state: lineState(binding) };
}

/** @returns {{ status: 'sent'|'failed', error: string }} */
async function notifyPaid(db, ctx, { unitId, record, logId }) {
  const { projectId, user } = ctx;
  try {
    const { channel, binding, state } = await boundLine(db, projectId, unitId);
    if (state !== 'bound') return { status: 'failed', error: state === 'blocked' ? '客戶已封鎖官方 LINE' : '客戶沒有綁定官方 LINE' };
    const [project, profile] = await Promise.all([db.collection('projects').doc(projectId).get(), bindings.readProfile(binding)]);
    const payment = { recordId: record.id, period: publicPeriod(record), amount: record.amount, dueDate: record.date.replace(/-/g, '/') };
    if (!await L.shouldBlockOutbound(projectId, 'line')) {
      await (await L.careClient(projectId)).pushOnce(profile.lineUserId, [L.receiptMessage({ projectId, projectName: project.data()?.name || projectId, unitId, ...payment })], `${projectId}:paid:${logId}`);
    }
    if (await isActive(db, projectId)) {
      const thread = await threads.ensureThread(db, projectId, { botUserId: channel.botUserId, profile });
      await threads.addOutgoing(db, projectId, thread.id, { id: `pd_${logId}`, body: { title: '已收到款項', text: '', unitId, payment }, by: user });
      await bump(db, projectId);
    }
    return { status: 'sent', error: '' };
  } catch (e) {
    console.warn(`[payments] 通知客戶失敗 ${projectId}/${unitId}: ${e.message}`);
    return { status: 'failed', error: L.friendlySendError(e) };
  }
}

module.exports = { boundLine, notifyPaid };
