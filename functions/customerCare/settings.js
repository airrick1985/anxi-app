// 簽約客戶管理：本案設定（繳款提醒、匯款資訊、AI、範本、LINE 選單）
const { HttpsError } = require('firebase-functions/v2/https');
const bindings = require('../customerLine/store');
const { channelOfProject } = require('../customerLine/channels');
const { listAgents } = require('../lineAi/settings');
const { projectRef, col, text, isDocId, seal, open, FieldValue, toIso } = require('./db');
const { addLog } = require('./logs');
const L = require('./line');
const { portalUrl } = require('./constants');

const DEFAULT_REMINDER = Object.freeze({ enabled: false, offsetDays: [7, 1], sendHour: 10, sms: false, body: '' });
const MAX_TEMPLATES = 100;
const MENU_SIZE = { width: 2500, height: 843 };
// 選單由左到右四格，圖片由前端依同樣的順序產生
const MENU_TABS = ['payments', 'docs', 'bookings', 'cases'];

const intIn = (v, min, max) => Number.isInteger(Number(v)) && Number(v) >= min && Number(v) <= max;

function normalizeReminder(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const days = Array.isArray(r.offsetDays) ? [...new Set(r.offsetDays.map(Number))].filter(n => intIn(n, 0, 60)).sort((a, b) => b - a).slice(0, 5) : DEFAULT_REMINDER.offsetDays;
  return {
    enabled: r.enabled === true, offsetDays: days.length ? days : [...DEFAULT_REMINDER.offsetDays],
    sendHour: intIn(r.sendHour, 8, 21) ? Number(r.sendHour) : DEFAULT_REMINDER.sendHour, sms: r.sms === true, body: text(r.body).slice(0, 500),
  };
}

async function read(db, projectId) {
  const data = (await projectRef(db, projectId).get()).data() || {};
  return {
    reminder: normalizeReminder(data.reminder), bankInfo: await open(data.bankInfoEnc) || '', aiAgentId: data.aiAgentId || null,
    menuOn: !!data.richMenuId, richMenuId: data.richMenuId || null, autoReminderDay: data.autoReminderDay || null,
  };
}

async function present(db, projectId) {
  const [{ richMenuId: _omit, autoReminderDay: _day, ...settings }, agents] = await Promise.all([read(db, projectId), listAgents().catch(() => [])]);
  return { ...settings, agents: agents.filter(a => a.enabled !== false).map(a => ({ id: a.id, name: a.name })) };
}

async function save(db, projectId, user, data) {
  const patch = {};
  const changed = [];
  if (data.reminder) { patch.reminder = normalizeReminder(data.reminder); changed.push(`繳款提醒${patch.reminder.enabled ? '開啟' : '關閉'}`); }
  if (data.bankInfo !== undefined) { const v = text(data.bankInfo).slice(0, 500); patch.bankInfoEnc = v ? await seal(v) : null; changed.push('匯款資訊'); }
  if (data.aiAgentId !== undefined) { patch.aiAgentId = isDocId(data.aiAgentId) ? data.aiAgentId : null; changed.push('AI'); }
  if (!changed.length) throw new HttpsError('invalid-argument', '沒有要儲存的內容');
  await projectRef(db, projectId).set({ ...patch, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  await addLog(db, projectId, { user, action: 'settings', summary: changed.join('、') });
  return present(db, projectId);
}

// ───────── 範本 ─────────

async function listTemplates(db, projectId) {
  const { docs } = await col.templates(db, projectId).get();
  return docs.map(d => ({ id: d.id, title: d.data().title, body: d.data().body, updatedAt: toIso(d.data().updatedAt) })).sort((a, b) => a.title.localeCompare(b.title, 'zh-Hant', { numeric: true }));
}

async function saveTemplate(db, projectId, user, { id, title, body }) {
  const name = text(title).slice(0, 40);
  const value = String(body || '').trim().slice(0, 2000);
  if (!name || !value) throw new HttpsError('invalid-argument', '請輸入範本名稱與內容');
  if (!isDocId(id) && (await col.templates(db, projectId).get()).size >= MAX_TEMPLATES) throw new HttpsError('resource-exhausted', `範本最多 ${MAX_TEMPLATES} 個`);
  const ref = isDocId(id) ? col.templates(db, projectId).doc(id) : col.templates(db, projectId).doc();
  await ref.set({ title: name, body: value, updatedByName: user.name, updatedAt: FieldValue.serverTimestamp() });
  await addLog(db, projectId, { user, action: 'template', summary: name });
  return listTemplates(db, projectId);
}

async function removeTemplate(db, projectId, user, { id }) {
  if (!isDocId(id)) throw new HttpsError('invalid-argument', '缺少範本');
  const ref = col.templates(db, projectId).doc(id);
  const snap = await ref.get();
  if (snap.exists) {
    await ref.delete();
    await addLog(db, projectId, { user, action: 'template', summary: `刪除 ${snap.data().title}` });
  }
  return listTemplates(db, projectId);
}

// ───────── LINE 選單：只套用在已綁定的客戶，不影響官方帳號原本給其他人的選單 ─────────

async function boundLineUsers(db, projectId, botUserId) {
  const snap = await db.collection(bindings.BINDINGS).where('projectId', '==', projectId).get();
  const profiles = await Promise.all(snap.docs.filter(d => bindings.isBound(d.data(), botUserId)).map(d => bindings.readProfile(d.data())));
  return [...new Set(profiles.map(p => p?.lineUserId).filter(Boolean))];
}

async function setMenu(db, projectId, user, { on, image }) {
  const channel = await channelOfProject(projectId);
  if (!channel) throw new HttpsError('failed-precondition', '本案尚未設定官方 LINE');
  const client = await L.careClient(projectId);
  const previous = (await read(db, projectId)).richMenuId;
  let next = null;
  try {
    if (on) {
      const buffer = Buffer.from(String(image || '').replace(/^data:[^,]*,/, ''), 'base64');
      if (!buffer.length || buffer.length > 1024 * 1024) throw new HttpsError('invalid-argument', '選單圖片需小於 1MB');
      const width = Math.floor(MENU_SIZE.width / MENU_TABS.length);
      next = await client.createRichMenu({
        size: MENU_SIZE, selected: true, name: `care_${projectId}`.slice(0, 300), chatBarText: '我的家',
        areas: MENU_TABS.map((tab, i) => ({ bounds: { x: width * i, y: 0, width, height: MENU_SIZE.height }, action: { type: 'uri', uri: portalUrl(projectId, tab) } })),
      });
      await client.uploadRichMenuImage(next, buffer, buffer[0] === 0x89 ? 'image/png' : 'image/jpeg');
      const users = await boundLineUsers(db, projectId, channel.botUserId);
      for (let i = 0; i < users.length; i += 500) await client.linkRichMenuBulk(users.slice(i, i + 500), next);
    }
  } catch (e) {
    if (next) await client.deleteRichMenu(next).catch(() => {});
    throw e instanceof HttpsError ? e : new HttpsError('unavailable', L.friendlySendError(e));
  }
  await projectRef(db, projectId).set({ richMenuId: next }, { merge: true });
  // 刪除舊選單後，原本套用的客戶會自動回到官方帳號的預設選單
  if (previous) await client.deleteRichMenu(previous).catch(e => console.warn(`[customerCare] 刪除舊選單失敗: ${e.message}`));
  await addLog(db, projectId, { user, action: 'settings', summary: `LINE 選單${on ? '開啟' : '關閉'}` });
  return present(db, projectId);
}

/** 綁定、解除綁定時套用或移除選單；失敗不影響綁定 */
async function applyMenu(db, projectId, lineUserId, bound) {
  try {
    const { richMenuId } = await read(db, projectId);
    if (!richMenuId || !lineUserId) return;
    const client = await L.careClient(projectId);
    if (bound) await client.linkRichMenu(lineUserId, richMenuId);
    else await client.unlinkRichMenu(lineUserId);
  } catch (e) { console.warn(`[customerCare] 套用選單失敗 ${projectId}: ${e.message}`); }
}

module.exports = { read, present, save, normalizeReminder, listTemplates, saveTemplate, removeTemplate, setMenu, applyMenu, MENU_TABS };
