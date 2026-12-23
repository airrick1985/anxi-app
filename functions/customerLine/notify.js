// 客戶綁定／封鎖官方 LINE 時，用安熙 LINE 通知該戶銷售與有「銷控系統」權限的人
// 名單規則與表單通知相同：該戶銷售必收；其他人排除系統管理員與表單的排除名單
const { resolveRecipients } = require('../notifications/formSubmissionNotifier');
const { shouldBlockOutbound } = require('../utils/trialGuard');
const { LineClient } = require('../lineAi/line');
const { SYSTEM_NOTIFY_TOKEN_ENV } = require('../lineAi/settings');
const { isCustomerDataCardForm } = require('./card');

const ACCENT = { bind: '#2E7D32', block: '#C62828' };
const HEADING = { bind: '客戶已綁定官方 LINE', block: '客戶已封鎖官方 LINE' };

/** 排除名單：有來源表單就用該表單的，否則合併本案所有客戶資料卡表單 */
async function excludedKeys(db, projectId, formId) {
  const snap = await db.collection('customFormTemplates').where('projectId', '==', projectId).get();
  const forms = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  const source = forms.filter(f => (formId ? f.id === formId : isCustomerDataCardForm(f)));
  return [...new Set(source.flatMap(f => (Array.isArray(f.notificationExcludedUserKeys) ? f.notificationExcludedUserKeys : [])))];
}

function buildMessage({ type, projectName, unitId, buyerName, lineName, mismatch = [] }) {
  const line = (label, value, color = '#444444') => ({
    type: 'box', layout: 'baseline', spacing: 'sm',
    contents: [
      { type: 'text', text: label, size: 'sm', color: '#8A8A8E', flex: 2 },
      { type: 'text', text: value || '—', size: 'sm', color, flex: 5, wrap: true },
    ],
  });
  const body = [line('戶別', unitId, '#1D1D1F'), line('買方', buyerName), line('LINE', lineName)];
  if (mismatch.length) {
    body.push({ type: 'separator', margin: 'md' });
    body.push({ type: 'text', text: `客戶填寫的${mismatch.join('、')}與銷控不同，請確認`, size: 'sm', color: '#C62828', wrap: true, margin: 'md' });
  }
  return {
    type: 'flex',
    altText: `[${projectName}] ${unitId} ${HEADING[type]}`,
    contents: {
      type: 'bubble',
      header: {
        type: 'box', layout: 'vertical', backgroundColor: ACCENT[type],
        contents: [
          { type: 'text', text: projectName || '建案', size: 'xs', color: '#FFFFFF' },
          { type: 'text', text: HEADING[type], weight: 'bold', size: 'md', color: '#FFFFFF' },
        ],
      },
      body: { type: 'box', layout: 'vertical', spacing: 'sm', contents: body },
    },
  };
}

/** 通知失敗不影響綁定結果，只記錄 */
async function notifyStaff(db, { type, projectId, projectName, unitId, buyerName, lineName, mismatch, formId = null }) {
  try {
    if (await shouldBlockOutbound(projectId, 'line')) return { sent: 0 };
    const recipients = await resolveRecipients({
      db, projectId, unitId, notifySalesAdmins: true, notifyUnitSalesPerson: true,
      excludedUserKeys: await excludedKeys(db, projectId, formId), systems: ['銷控系統'],
    });
    const targets = recipients.filter(r => r.lineId);
    if (!targets.length) return { sent: 0 };
    const client = new LineClient((process.env[SYSTEM_NOTIFY_TOKEN_ENV] || '').trim());
    const message = buildMessage({ type, projectName, unitId, buyerName, lineName, mismatch });
    const results = await Promise.allSettled(targets.map(r => client.push(r.lineId, [message])));
    results.filter(r => r.status === 'rejected').forEach(r => console.warn(`[customerLine] 通知同仁失敗: ${r.reason?.message}`));
    return { sent: results.filter(r => r.status === 'fulfilled').length };
  } catch (e) {
    console.error(`[customerLine] 通知同仁失敗 ${projectId}/${unitId}: ${e.message}`);
    return { sent: 0 };
  }
}

module.exports = { notifyStaff, buildMessage };
