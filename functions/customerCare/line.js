// 簽約客戶管理：LINE 訊息內容與發送（官方帳號金鑰沿用「後台設定 → 官方 LINE」）、簡訊
const axios = require('axios');
const crypto = require('crypto');
const { LineClient, friendlySendError } = require('../lineAi/line');
const { SYSTEM_NOTIFY_TOKEN_ENV } = require('../lineAi/settings');
const secrets = require('../salesAi/secrets');
const { secretNames } = require('../customerLine/channels');
const { shouldBlockOutbound } = require('../utils/trialGuard');
const { urlFor } = require('./assets');
const { portalUrl } = require('./constants');

const ACCENT = '#0071E3';
const SMS_URL = 'https://new.e8d.tw/API21/HTTP/SendParam.ashx';

/** 同一個種子固定得到同一把重試金鑰：中斷後重送時 LINE 不會重複發給客戶 */
function retryKey(seed) {
  const h = crypto.createHash('sha256').update(seed).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

class CareLine extends LineClient {
  async pushOnce(to, messages, seed) {
    try {
      return await this.send('post', '/message/push', { to, messages }, '官方帳號發送失敗', { 'X-Line-Retry-Key': retryKey(seed) });
    } catch (e) {
      if (e.status === 409) return { duplicated: true }; // 先前已成功送出
      throw e;
    }
  }

  async markAsRead(token) { return this.send('post', '/chat/markAsRead', { markAsReadToken: token }, '標示已讀失敗'); }
  async createRichMenu(body) { return (await this.send('post', '/richmenu', body, '建立選單失敗')).richMenuId; }
  async deleteRichMenu(id) { return this.send('delete', `/richmenu/${encodeURIComponent(id)}`, undefined, '刪除選單失敗'); }
  async linkRichMenu(userId, id) { return this.send('post', `/user/${encodeURIComponent(userId)}/richmenu/${encodeURIComponent(id)}`, undefined, '套用選單失敗'); }
  async unlinkRichMenu(userId) { return this.send('delete', `/user/${encodeURIComponent(userId)}/richmenu`, undefined, '移除選單失敗'); }
  async linkRichMenuBulk(userIds, richMenuId) { return this.send('post', '/richmenu/bulk/link', { richMenuId, userIds }, '套用選單失敗'); }

  async uploadRichMenuImage(id, buffer, contentType) {
    try {
      await axios.post(`https://api-data.line.me/v2/bot/richmenu/${encodeURIComponent(id)}/content`, buffer, { headers: { ...this.headers, 'Content-Type': contentType }, timeout: 30000, maxBodyLength: 2 * 1024 * 1024 });
    } catch (e) {
      // 不往外丟 axios error：config 內含 access token
      throw new Error(`上傳選單圖片失敗：${e.response?.data?.message || e.message}`);
    }
  }
}

const careClient = async projectId => new CareLine(await secrets.getSecret(secretNames(projectId).token));
/** 通知同仁用安熙的官方帳號 */
const staffClient = () => new CareLine((process.env[SYSTEM_NOTIFY_TOKEN_ENV] || '').trim());

// ───────── 訊息內容 ─────────

const label = (value, max) => String(value || '').slice(0, max);
const box = (contents, extra = {}) => ({ type: 'box', layout: 'vertical', contents, ...extra });
const line = (value, extra = {}) => ({ type: 'text', text: label(value, 2000) || '—', wrap: true, size: 'sm', color: '#1D1D1F', ...extra });
const row = (name, value, extra = {}) => ({
  type: 'box', layout: 'baseline', spacing: 'sm',
  contents: [line(name, { color: '#8A8A8E', flex: 2 }), line(value, { flex: 5, ...extra })],
});
const button = (name, uri, style = 'primary') => ({ type: 'button', style, height: 'sm', ...(style === 'primary' ? { color: ACCENT } : {}), action: { type: 'uri', label: label(name, 20), uri } });
const bubble = (altText, body, buttons = []) => ({
  type: 'flex', altText: label(altText, 400),
  contents: { type: 'bubble', body: box(body, { spacing: 'md' }), ...(buttons.length ? { footer: box(buttons, { spacing: 'sm' }) } : {}) },
});

function sizeText(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

const textMessage = value => ({ type: 'text', text: label(value, 5000) });

/** LINE 不能直接傳文件：圖片與有預覽圖的影片原樣傳送，其他用檔案卡片 */
async function assetMessage(projectId, asset) {
  const url = await urlFor(projectId, asset.id, { scope: 'c' });
  const previewUrl = asset.hasPreview ? await urlFor(projectId, asset.id, { scope: 'c', preview: true }) : url;
  if (asset.kind === 'image') return { type: 'image', originalContentUrl: url, previewImageUrl: previewUrl };
  if (asset.kind === 'video' && asset.hasPreview) return { type: 'video', originalContentUrl: url, previewImageUrl: previewUrl };
  // openExternalBrowser：用手機的瀏覽器開啟，Android 的 LINE 內建瀏覽器不能顯示 PDF
  return bubble(`檔案：${asset.name}`, [
    line('檔案', { size: 'xs', color: '#8A8A8E' }), line(asset.name, { size: 'md', weight: 'bold' }), line(sizeText(asset.size), { size: 'xs', color: '#8A8A8E' }),
  ], [button('開啟檔案', `${url}&openExternalBrowser=1`)]);
}

const moneyText = yuan => (yuan ? `NT$ ${Number(yuan).toLocaleString('en-US')}` : '');

function paymentMessage({ projectId, projectName, unitId, overdue, body, period, amount, dueDate, bankInfo }) {
  const title = overdue ? '繳款確認' : '繳款通知';
  return bubble(`${projectName} ${unitId} ${title}`, [
    line(projectName, { size: 'xs', color: '#8A8A8E' }), line(title, { size: 'lg', weight: 'bold' }),
    ...(body ? [line(body)] : []),
    { type: 'separator' },
    row('戶別', unitId), row('期別', period), ...(amount ? [row('金額', moneyText(amount), { weight: 'bold' })] : []), row('繳款日', dueDate || '—'),
    ...(bankInfo ? [{ type: 'separator' }, line('匯款資訊', { size: 'xs', color: '#8A8A8E' }), line(bankInfo)] : []),
  ], [button('查看繳款／上傳匯款證明', portalUrl(projectId, 'payments', unitId))]);
}

function receiptMessage({ projectId, projectName, unitId, period, amount, dueDate }) {
  return bubble(`${projectName} ${unitId} 已收到款項`, [
    line(projectName, { size: 'xs', color: '#8A8A8E' }), line('已收到款項', { size: 'lg', weight: 'bold' }), { type: 'separator' },
    row('戶別', unitId), row('期別', period), row('金額', moneyText(amount), { weight: 'bold' }), row('繳款日', dueDate),
  ], [button('查看繳款紀錄', portalUrl(projectId, 'payments', unitId))]);
}

function caseMessage({ projectId, projectName, unitId, title, status, reply }) {
  return bubble(`${projectName} 問題處理進度：${status}`, [
    line(projectName, { size: 'xs', color: '#8A8A8E' }), line(title, { size: 'md', weight: 'bold' }), row('進度', status), ...(reply ? [line(reply)] : []),
  ], [button('查看處理進度', portalUrl(projectId, 'cases', unitId))]);
}

function docMessage({ projectId, projectName, unitId, names }) {
  return bubble(`${projectName} ${unitId} 新文件`, [
    line(projectName, { size: 'xs', color: '#8A8A8E' }), line('新文件', { size: 'lg', weight: 'bold' }), { type: 'separator' },
    row('戶別', unitId), ...names.map(name => line(name, { weight: 'bold' })),
  ], [button('查看文件', portalUrl(projectId, 'docs', unitId))]);
}

function staffMessage({ projectName, title, rows = [], lines = [], url, action = '開啟' }) {
  return bubble(`[${projectName}] ${title}`, [
    line(projectName, { size: 'xs', color: '#8A8A8E' }), line(title, { size: 'md', weight: 'bold' }),
    ...rows.map(([name, value]) => row(name, value)),
    ...(lines.length ? [{ type: 'separator' }, ...lines.map(t => line(label(t, 200)))] : []),
  ], url ? [button(action, url)] : []);
}

/** 通知同仁；失敗只記錄，不影響客戶端的流程 */
async function notifyStaff(projectId, targets, message) {
  if (!targets.length || await shouldBlockOutbound(projectId, 'line')) return 0;
  const client = staffClient();
  const results = await Promise.allSettled(targets.map(t => client.push(t.lineId, [message])));
  results.filter(r => r.status === 'rejected').forEach(r => console.warn(`[customerCare] 通知同仁失敗: ${r.reason?.message}`));
  return results.filter(r => r.status === 'fulfilled').length;
}

// ───────── 簡訊 ─────────

const mobileOf = (value) => {
  const digits = String(value || '').replace(/[^\d+]/g, '').replace(/^\+?886/, '0');
  return /^09\d{8}$/.test(digits) ? digits : null;
};
/** 中文簡訊單則 70 字，長簡訊每則 67 字 */
const smsParts = value => (String(value).length <= 70 ? 1 : Math.ceil(String(value).length / 67));

async function sendSms({ phone, message, subject }) {
  let data;
  try {
    ({ data } = await axios.post(SMS_URL, {
      UID: process.env.EVERY8D_UID, PWD: process.env.EVERY8D_PWD, SB: subject || '系統通知',
      RecipientDataList: [{ Name: '收件人', Mobile: phone, Param: message, SendTime: '' }],
    }, { headers: { 'Content-Type': 'application/json' }, timeout: 20000 }));
  } catch (e) {
    // 不往外丟 axios error：config 內含帳號密碼。沒有回應時無法確定是否送出
    throw Object.assign(new Error(e.response ? '簡訊服務拒絕發送' : '簡訊服務沒有回應，無法確定是否送出'), { uncertain: !e.response });
  }
  if (data?.Result !== true) throw new Error(data?.Msg || '簡訊發送失敗');
}

module.exports = {
  CareLine, careClient, staffClient, friendlySendError, retryKey, shouldBlockOutbound,
  textMessage, assetMessage, paymentMessage, receiptMessage, caseMessage, docMessage, staffMessage, notifyStaff, moneyText, mobileOf, smsParts, sendSms,
};
