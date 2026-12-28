/**
 * 預約系統忘記開啟的 LINE 提醒
 *
 * 批次開放前一天、開放當下，若建案的預約總開關（projects.isPublished）仍關閉，
 * 通知系統管理員與該建案有「驗屋預約管理-修改」權限的人。每個批次的每個時間點只發一次。
 * 優先由建案的驗屋官方帳號（projects.lineChannelAccessTokenSecretName）發送；沒設定，或收件人沒加它好友時，
 * 改由系統通知帳號（ANXISMART_LINE_CRM_TOKEN）發送。每人只收一則。
 * 只看總開關；定時開關（enableScheduledPublish）關閉的時段可能是刻意安排，不發提醒。
 */
const axios = require('axios');
const { Firestore, FieldPath } = require('@google-cloud/firestore');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { parseBatchDate } = require('./bookingVisibility');
const { getBatchOpenOverride } = require('./utils/batchOpenOverride');
const { shouldBlockOutbound } = require('./utils/trialGuard');
const { pushLine, lineRetryKey } = require('./notifications/paymentDueNotifier');

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const GRACE_MS = HOUR_MS; // 排程延誤或發送失敗時，最多補發多久
const QUIET_FROM_HOUR = 22; // 台灣時間 22:00～08:00 不發，延到 08:00
const QUIET_TO_HOUR = 8;
const TAIPEI_OFFSET_MS = 8 * HOUR_MS;

const ADMIN_ROLES = ['超級管理員', '系統管理員'];
const EDIT_SYSTEM = '驗屋預約管理-修改';
const MAX_ROWS = 10;

const STAGES = {
  dayBefore: { color: '#c27400', text: '批次即將開放，但預約系統仍關閉。未開啟的話，客戶無法預約。' },
  opening: { color: '#d62d20', text: '批次已開放，但預約系統仍關閉，客戶無法預約。' },
};

function avoidQuietHours(ms) {
  const local = ms + TAIPEI_OFFSET_MS;
  const midnight = Math.floor(local / DAY_MS) * DAY_MS;
  const hour = (local - midnight) / HOUR_MS;
  if (hour >= QUIET_TO_HOUR && hour < QUIET_FROM_HOUR) return ms;
  return midnight + (hour >= QUIET_FROM_HOUR ? DAY_MS : 0) + QUIET_TO_HOUR * HOUR_MS - TAIPEI_OFFSET_MS;
}

/** 這個批次現在該發的提醒：[{ stage, startMs }] */
function dueReminders(batch, nowMs) {
  if (batch.isDeleted || getBatchOpenOverride(batch) === 'closed') return [];
  const startMs = parseBatchDate(batch.applicationStart)?.getTime();
  const endMs = parseBatchDate(batch.applicationEnd)?.getTime();
  if (!startMs || (endMs && nowMs > endMs)) return [];
  return [['dayBefore', startMs - DAY_MS], ['opening', startMs]]
    .filter(([, at]) => {
      const sendAt = avoidQuietHours(at);
      return nowMs >= sendAt && nowMs < sendAt + GRACE_MS;
    })
    .map(([stage]) => ({ stage, startMs }));
}

const formatStart = ms => new Date(ms).toLocaleString('zh-TW', {
  timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

// 用手機瀏覽器開啟批次管理，頁面頂端有「立即開啟」
const manageUrl = projectId => `https://anxismart.com/?openExternalBrowser=1#/inspection-management/${encodeURIComponent(projectId)}/rules`;

function buildMessage({ projectId, projectName, stage, items }) {
  const title = `[${projectName}] 預約系統未開啟`;
  const rows = items.slice(0, MAX_ROWS).map(item => ({
    type: 'box',
    layout: 'vertical',
    margin: 'md',
    contents: [
      { type: 'text', text: item.label, weight: 'bold', size: 'md', color: '#1d1d1f', wrap: true },
      { type: 'text', text: `${formatStart(item.startMs)} 開放`, size: 'sm', color: '#6e6e73', wrap: true },
    ],
  }));
  if (items.length > MAX_ROWS) rows.push({ type: 'text', text: `另有 ${items.length - MAX_ROWS} 個批次`, size: 'sm', color: '#6e6e73', margin: 'md' });
  return {
    type: 'flex',
    altText: `${title}，客戶無法預約`.slice(0, 400),
    contents: {
      type: 'bubble',
      header: {
        type: 'box', layout: 'vertical', backgroundColor: STAGES[stage].color,
        contents: [{ type: 'text', text: title, weight: 'bold', color: '#ffffff', size: 'md', wrap: true }],
      },
      body: {
        type: 'box', layout: 'vertical',
        contents: [{ type: 'text', text: STAGES[stage].text, size: 'sm', color: '#1d1d1f', wrap: true }, { type: 'separator', margin: 'md' }, ...rows],
      },
      footer: {
        type: 'box', layout: 'vertical',
        contents: [{ type: 'button', style: 'primary', height: 'sm', color: '#0071e3', action: { type: 'uri', label: '前往開啟', uri: manageUrl(projectId) } }],
      },
    },
  };
}

/** 收件人 LINE ID：系統管理員＋該建案有修改權限的人；停用、未綁定 LINE 的略過，同一人只發一次 */
async function loadLineIds(db, projectId, adminLineId) {
  const [admins, permissions] = await Promise.all([
    db.collection('users').where('roles', 'array-contains-any', ADMIN_ROLES).get(),
    db.collection('userPermissions').where(new FieldPath('permissions', projectId, 'systems'), 'array-contains', EDIT_SYSTEM).get(),
  ]);
  const staff = permissions.docs.length
    ? await db.getAll(...permissions.docs.map(doc => db.collection('users').doc(doc.id)))
    : [];
  const users = [...admins.docs, ...staff].filter(doc => doc.exists).map(doc => doc.data());
  return [...new Set([adminLineId, ...users.filter(user => user.disabled !== true).map(user => user.lineId)]
    .map(id => String(id || '').trim())
    .filter(id => id.startsWith('U')))];
}

// 先建立紀錄再發送：同一則提醒已有紀錄就不重發
async function claim(ref, data) {
  try {
    await ref.create(data);
    return true;
  } catch (error) {
    if (error.code === 6) return false; // ALREADY_EXISTS
    throw error;
  }
}

/** 建案驗屋官方帳號的憑證；沒設定或讀不到時回傳 null */
async function loadProjectToken(secretName) {
  if (!secretName) return null;
  try {
    const { SecretManagerServiceClient } = require('@google-cloud/secret-manager');
    const [version] = await new SecretManagerServiceClient().accessSecretVersion({
      name: `projects/${process.env.GCLOUD_PROJECT}/secrets/${secretName}/versions/latest`,
    });
    return version.payload.data.toString('utf8').trim() || null;
  } catch (error) {
    console.warn(`[bookingClosedReminder] 讀不到建案 LINE 憑證 ${secretName}:`, error.message);
    return null;
  }
}

/** 收件人是否加了該帳號好友，查不出來回傳 null。推播給非好友時 LINE 不會回報錯誤，要先用個人資料查詢判斷（404 為非好友） */
async function isFriend(token, lineId) {
  try {
    await axios.get(`https://api.line.me/v2/bot/profile/${encodeURIComponent(lineId)}`, {
      headers: { Authorization: `Bearer ${token}` }, timeout: 10000,
    });
    return true;
  } catch (error) {
    if (error.response?.status === 404) return false;
    console.warn('[bookingClosedReminder] 查詢好友狀態失敗:', error.response?.status || error.message);
    return null;
  }
}

/** 發給一位收件人，回傳使用的帳號：'project' 建案驗屋帳號、'system' 系統通知帳號、'none' 兩邊都沒加好友，沒有發送 */
async function sendTo(lineId, message, { projectToken, token, seed, push, checkFriend }) {
  if (projectToken && await checkFriend(projectToken, lineId)) {
    try {
      await push(projectToken, lineId, message, { retryKey: lineRetryKey(`${seed}|project|${lineId}`) });
      return 'project';
    } catch (error) {
      // 沒有回應時可能其實已送達，不換帳號重發；LINE 明確拒絕（例如當月則數用完）才改用系統通知帳號
      if (!error.response) throw error;
      console.warn('[bookingClosedReminder] 建案帳號發送失敗，改用系統通知帳號:', error.response.status);
    }
  }
  if (await checkFriend(token, lineId) === false) return 'none';
  await push(token, lineId, message, { retryKey: lineRetryKey(`${seed}|${lineId}`) });
  return 'system';
}

async function remindProject(db, projectDoc, { nowMs, token, adminLineId, push, isBlocked, getProjectToken, checkFriend }) {
  const projectId = projectDoc.id;
  const project = projectDoc.data();
  const deletedItems = new Set((project.bookingMenu || []).filter(item => item.deleted).map(item => item.title));
  const batches = await db.collection('bookingBatches').where('projectId', '==', projectId).get();
  const due = batches.docs
    .filter(doc => !deletedItems.has(doc.data().bookingType))
    .flatMap(doc => dueReminders(doc.data(), nowMs).map(reminder => ({
      ...reminder, batchId: doc.id, label: `${doc.data().bookingType || ''}（${doc.data().batchCode ?? ''}）`,
    })));
  if (!due.length || await isBlocked(projectId, 'line')) return;

  const logs = projectDoc.ref.collection('notificationLogs');
  for (const stage of Object.keys(STAGES)) {
    const claimed = [];
    for (const item of due.filter(entry => entry.stage === stage)) {
      const ref = logs.doc(`bookingClosed_${stage}_${item.batchId}_${item.startMs}`);
      const isNew = await claim(ref, {
        type: 'bookingSystemClosed', stage, batchId: item.batchId, batchLabel: item.label,
        applicationStart: new Date(item.startMs), createdAt: new Date(nowMs),
      });
      if (isNew) claimed.push({ ...item, ref });
    }
    if (!claimed.length) continue;

    const lineIds = await loadLineIds(db, projectId, adminLineId);
    const message = buildMessage({ projectId, projectName: project.name || projectId, stage, items: claimed });
    const seed = claimed.map(item => item.ref.id).join('|');
    const projectToken = await getProjectToken(project.lineChannelAccessTokenSecretName);
    const results = await Promise.allSettled(lineIds.map(id => sendTo(id, message, { projectToken, token, seed, push, checkFriend })));
    const failed = results.filter(result => result.status === 'rejected');
    const countOf = channel => results.filter(result => result.value === channel).length;
    const counts = { recipientCount: lineIds.length, projectChannelCount: countOf('project'), systemChannelCount: countOf('system'), notFriendCount: countOf('none'), failedCount: failed.length };
    failed.forEach(({ reason }) => console.error(`[bookingClosedReminder] ${projectId} 發送失敗:`, reason?.response?.data || reason?.message));
    console.log(`[bookingClosedReminder] ${projectId} ${stage}：批次 ${claimed.length} 個`, JSON.stringify(counts));
    // 全部失敗時移除紀錄，下次排程在補發時間內重試
    const allFailed = lineIds.length > 0 && failed.length === lineIds.length;
    await Promise.all(claimed.map(({ ref }) => (allFailed
      ? ref.delete()
      : ref.update(counts))));
  }
}

async function runReminders({
  db, nowMs = Date.now(), token, adminLineId = '',
  push = pushLine, isBlocked = shouldBlockOutbound, getProjectToken = loadProjectToken, checkFriend = isFriend,
}) {
  const projects = await db.collection('projects').where('isPublished', '==', false).get();
  for (const projectDoc of projects.docs) {
    try {
      await remindProject(db, projectDoc, { nowMs, token, adminLineId, push, isBlocked, getProjectToken, checkFriend });
    } catch (error) {
      console.error(`[bookingClosedReminder] ${projectDoc.id} 處理失敗:`, error.message);
    }
  }
}

exports.bookingClosedReminder = onSchedule({
  schedule: '*/5 * * * *',
  timeZone: 'Asia/Taipei',
  region: 'asia-east1',
  memory: '512MiB',
  timeoutSeconds: 120,
  secrets: ['ANXISMART_LINE_CRM_TOKEN', 'ANXI_ADMIN_RICK__LINEID'],
}, () => runReminders({
  db: new Firestore({ databaseId: 'anxi-app' }),
  token: process.env.ANXISMART_LINE_CRM_TOKEN,
  adminLineId: process.env.ANXI_ADMIN_RICK__LINEID,
}));

exports.avoidQuietHours = avoidQuietHours;
exports.dueReminders = dueReminders;
exports.buildMessage = buildMessage;
exports.runReminders = runReminders;
