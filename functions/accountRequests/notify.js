// 帳號申請：LINE 通知與帳號開通信。優先由申請人進入的那個建案帳號發送，收件人沒加好友時改用系統通知帳號
const nodemailer = require('nodemailer');
const { sendTo } = require('../notifications/projectLine');
const { SYSTEM_NOTIFY_TOKEN_ENV } = require('../lineAi/settings');
const { shouldBlockOutbound } = require('../utils/trialGuard');
const { tokenOf } = require('./accounts');
const { KINDS, applyUrl, reviewUrl, LOGIN_URL } = require('./constants');

const COLOR = { blue: '#0071e3', green: '#248a3d', red: '#d62d20' };
const escapeHtml = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function maskEmail(email) {
  const at = String(email || '').lastIndexOf('@');
  return at < 1 ? '' : `${email.slice(0, Math.min(at <= 2 ? 1 : 2, at))}***${email.slice(at)}`;
}

function flex({ title, color, rows, lines = [], action, url }) {
  return {
    type: 'flex',
    altText: [title, ...rows.map(([, value]) => value)].join(' ').slice(0, 400),
    contents: {
      type: 'bubble',
      header: { type: 'box', layout: 'vertical', backgroundColor: color, contents: [{ type: 'text', text: title, weight: 'bold', color: '#ffffff', size: 'md', wrap: true }] },
      body: {
        type: 'box', layout: 'vertical', spacing: 'sm',
        contents: [
          ...rows.map(([label, value]) => ({
            type: 'box', layout: 'horizontal', spacing: 'md',
            contents: [
              { type: 'text', text: label, size: 'sm', color: '#6e6e73', flex: 2 },
              { type: 'text', text: String(value), size: 'sm', color: '#1d1d1f', flex: 5, wrap: true },
            ],
          })),
          ...lines.map(line => ({ type: 'text', text: line, size: 'sm', color: '#1d1d1f', wrap: true, margin: 'md' })),
        ],
      },
      footer: { type: 'box', layout: 'vertical', contents: [{ type: 'button', style: 'primary', height: 'sm', color: '#0071e3', action: { type: 'uri', label: action, uri: url } }] },
    },
  };
}

/** 回傳送達人數；發送失敗只記錄，不影響申請或審核結果 */
async function deliver(db, { projectId, kind }, lineIds, message, seed) {
  if (!lineIds.length || await shouldBlockOutbound(projectId, 'line')) return 0;
  const projectToken = await tokenOf(db, projectId, kind).catch(() => '');
  const token = (process.env[SYSTEM_NOTIFY_TOKEN_ENV] || '').trim();
  const results = await Promise.allSettled(lineIds.map(id => sendTo(id, message, { projectToken, token, seed })));
  results.filter(r => r.status === 'rejected')
    .forEach(({ reason }) => console.error(`[accountRequests] ${projectId} LINE 發送失敗:`, reason?.response?.data?.message || reason?.message));
  return results.filter(r => ['project', 'system'].includes(r.value)).length;
}

const reviewerMessage = ({ id, projectName, kind, person, joining }) => flex({
  title: `[${projectName}] ${joining ? '權限申請' : '帳號申請'}`,
  color: COLOR.blue,
  rows: [['姓名', person.name], ['電話', person.phone], ...(person.email ? [['Email', person.email]] : []), ['來源', `${KINDS[kind].label} LINE`]],
  action: '前往審核',
  url: reviewUrl(id),
});

const approvedMessage = ({ projectName, person, joining, emailSent }) => flex({
  title: `[${projectName}] ${joining ? '權限已開通' : '帳號已開通'}`,
  color: COLOR.green,
  rows: [['登入帳號', person.phone]],
  lines: joining ? [] : ['LINE 已完成綁定', emailSent ? `初始密碼已寄至 ${maskEmail(person.email)}` : '請在登入頁按「忘記密碼」取得密碼'],
  action: '登入系統',
  url: LOGIN_URL,
});

const rejectedMessage = ({ projectId, projectName, kind, reason }) => flex({
  title: `[${projectName}] 申請未通過`,
  color: COLOR.red,
  rows: [],
  lines: [reason || '如有疑問請洽建案人員'],
  action: '重新申請',
  url: applyUrl(projectId, kind),
});

/** 帳號開通信（內容與人員管理的「帳號開通通知」相同） */
async function sendActivationMail({ person, password }) {
  const transporter = nodemailer.createTransport({
    service: 'gmail', auth: { user: process.env.SENDER_EMAIL, pass: process.env.GMAIL_APP_PASSWORD },
    connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 15000,
  });
  const name = escapeHtml(person.name);
  await transporter.sendMail({
    from: `"ANIX建案管理系統" <${process.env.SENDER_EMAIL}>`,
    to: person.email,
    subject: `【ANIX建案管理系統】帳號開通通知 - ${person.name.replace(/\s+/g, ' ')} 先生/小姐`,
    html: `<p>${name} 您好：</p>
<p>您的系統登入帳號已開通，請使用以下資訊登入：</p>
<p><strong>登入網址：</strong> <a href="${LOGIN_URL}">${LOGIN_URL}</a><br>
<strong>登入帳號：</strong> ${escapeHtml(person.phone)}<br>
<strong>初始密碼：</strong> ${escapeHtml(password)}</p>
<p style="color: #d32f2f;">為保障帳號安全，請在首次登入後，前往「個人資料」頁面修改密碼。</p>
<p>ANIX建案管理系統團隊</p>`,
  });
}

module.exports = { deliver, reviewerMessage, approvedMessage, rejectedMessage, sendActivationMail, maskEmail };
