// AI 分身：簽約客戶與訊息的查詢工具（只讀）
const R = require('./requires');
const units = require('../../../customerCare/units');
const tasks = require('../../../customerCare/tasks');
const threads = require('../../../customerCare/threads');
const notices = require('../../../customerCare/notices');
const proofs = require('../../../customerCare/proofs');
const careSettings = require('../../../customerCare/settings');
const { listLogs, unitLogs } = require('../../../customerCare/logs');
const { lineOf, bookingsOf } = require('../../../customerCare/detail');
const { listStaff } = require('../../../customerCare/access');
const { col, open, text, toIso, toMillis, isDocId, projectRef } = require('../../../customerCare/db');
const lineBinding = require('../../../customerLine/api');
const lineAuth = require('../../../lineAi/auth');
const lineSettings = require('../../../lineAi/settings');
const conversations = require('../../../lineAi/conversations');
const { dealTotalWan } = require('../../../utils/dealTotal');
const { normalizeSalespersons } = require('../../../utils/salesperson');

const STATE = { pending: '待移交', handed: '待接手', active: '客服負責' };
const LINE = { bound: '已綁定', blocked: '已封鎖', none: '未綁定' };
const PAY = { overdue: '逾期', today: '今天到期', soon: '即將到期', upcoming: '未到期', undated: '未定日期', bank: '待銀行撥款', none: '未設定', cleared: '已繳清' };
const NOTICE = { scheduled: '預約中', sending: '發送中', done: '已發送', failed: '未完成', cancelled: '已取消' };
const RESULT = { sent: '成功', failed: '失敗', uncertain: '無法確定', skipped: '未發送', pending: '等待中', sending: '發送中' };
const BINDING = { none: '未填表', filled: '已填未綁', bound: '已綁定', blocked: '已封鎖' };
const DAY = 86400000;

const when = v => toMillis(v) ? new Date(toMillis(v)) : null;
const strip = html => String(html || '').replace(/<\/(p|div|li|h\d)>|<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')
  .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').trim();
const has = (value, keyword) => !keyword || String(value || '').toLowerCase().includes(String(keyword).toLowerCase());
const isAdmin = access => access.isAdmin;
const str = title => ({ type: 'string', description: title });
const obj = (properties, required = []) => ({ type: 'object', properties, required });

// ───────── 簽約客戶 ─────────

async function careUnits(ctx, args) {
  const { projectId, db } = ctx;
  const init = (await projectRef(db, projectId).get()).data()?.initializedAt;
  const data = await units.overview(db, projectId, { init: false });
  const rows = data.rows.filter(r => r.customer)
    .filter(r => has(`${r.unitId} ${r.buyerName} ${r.buyerPhone}`, args.keyword))
    .filter(r => !args.line || LINE[r.line] === args.line)
    .filter(r => !args.state || STATE[r.state] === args.state)
    .filter(r => !args.pendingOnly || r.needsReply)
    .map(r => ({
      戶別: r.unitId, 棟別: r.building, 樓層: r.floor, 買方: r.buyerName, 電話: r.buyerPhone, 銷控狀態: r.salesStatus,
      銷售: (r.salesperson || []).join('、'), ...(init ? { 客服狀態: STATE[r.state], 負責客服: r.assigneeName } : {}),
      LINE綁定: LINE[r.line], 繳款狀態: PAY[r.pay.state] || r.pay.state, 下一期: r.pay.next?.period || '', 下一期繳款日: r.pay.next?.expectedDate || '',
      下一期金額元: r.pay.next?.amount ?? null, 逾期期數: r.pay.overdueCount, 已繳元: r.pay.paidYuan, 未繳元: r.pay.pendingYuan,
      暫停繳款提醒: r.remindPaused ? '是' : '', 未結案件: r.openCases, 未完成待辦: r.openTodos, 待回覆訊息: r.pendingCount, 待核對匯款證明: r.proofs,
    }));
  return { rows, note: init ? undefined : '本案尚未開啟過簽約客戶管理，客服狀態尚未建立' };
}

async function careUnit(ctx, args) {
  const { projectId, db } = ctx;
  const unitId = text(args.unitId);
  if (!isDocId(unitId)) return { note: '缺少戶別' };
  const [snap, overrides, unitSnap] = await Promise.all([
    units.householdRef(db, projectId, unitId).get(), units.statusOverrides(db, projectId), col.units(db, projectId).doc(unitId).get(),
  ]);
  if (!snap.exists || !units.isCustomer(snap.data(), overrides)) return { note: `${unitId} 不是已簽約的客戶` };
  const h = snap.data();
  const unit = unitSnap.exists ? unitSnap.data() : {};
  const [parkings, line, bookings, docs, cases, todos, notes, logs, note] = await Promise.all([
    db.collection('salesParkings').where('projectId', '==', projectId).where('buyerUnitId', '==', unitId).get(), lineOf(db, projectId, unitId),
    bookingsOf(db, projectId, unitId), tasks.listDocs(db, projectId, unitId, unit.cycle), tasks.listCases(db, projectId, { unitId }),
    tasks.listTodos(db, projectId, { unitId }), tasks.listNotes(db, projectId, unitId, unit.cycle), unitLogs(db, projectId, unitId, 20),
    open(unit.handover?.noteEnc),
  ]);
  const payments = units.paymentList(h.paymentRecords);
  return {
    戶別: unitId, 買方: text(h.buyerName), 電話: text(h.buyerPhone), Email: text(h.buyerEmail),
    地址: [h.buyerMailingAddressCity, h.buyerMailingAddressDistrict, h.buyerMailingAddressDetail].map(text).join(''),
    銷控狀態: text(h.salesStatus_backend), 銷售: normalizeSalespersons(h.salesperson).join('、'), 車位: parkings.docs.map(d => text(d.data().spotId || d.data().number)).filter(Boolean),
    成交總價萬: dealTotalWan(h, parkings.docs.map(d => d.data())),
    客服狀態: STATE[units.stateOf(unit)], 負責客服: unit.assigneeName || '', 暫停繳款提醒: unit.remindPaused === true,
    交接事項: unit.handover ? { 內容: note || '', 移交人: unit.handover.byName || '', 時間: when(unit.handover.at) } : null,
    LINE: { 狀態: LINE[line.state], LINE名稱: line.name, 綁定時間: line.boundAt ? new Date(line.boundAt) : null, 對話ID: line.threadId },
    待繳: payments.planned.map(p => ({ 期別: p.period, 繳款日: p.expectedDate, 金額元: p.expectedAmount, 狀態: p.label })),
    已繳: payments.paid.map(p => ({ 期別: p.period, 繳款日: p.date, 金額元: p.amount })),
    預約: bookings.map(b => ({ 類型: b.type, 日期: b.date, 時段: b.timeSlot, 狀態: b.status })),
    文件: docs.map(d => ({ 文件ID: d.id, 名稱: d.title, 提供人: d.byName, 提供時間: d.at ? new Date(d.at) : null, 客戶開啟次數: d.openCount })),
    案件: cases.map(c => ({ 案件編號: c.no, 案件ID: c.id, 類型: c.type, 標題: c.title, 狀態: c.statusLabel, 負責人: c.assigneeName, 期限: c.dueDate })),
    待辦: todos.map(t => ({ 待辦ID: t.id, 內容: t.title, 到期: t.dueAt ? new Date(t.dueAt) : null, 完成: t.done, 負責人: t.assigneeName })),
    內部備註: notes.map(n => ({ 備註ID: n.id, 內容: n.text, 記錄人: n.byName, 時間: n.at ? new Date(n.at) : null })),
    最近紀錄: logs.map(l => ({ 時間: new Date(l.at), 人員: l.operatorName, 內容: l.summary })),
  };
}

async function careCases(ctx, args) {
  const { projectId, db } = ctx;
  let list = await tasks.listCases(db, projectId, { unitId: args.unitId || null, open: args.openOnly === true });
  if (args.caseNo) {
    const found = list.find(c => c.no === args.caseNo);
    if (!found) return { note: `找不到案件 #${args.caseNo}` };
    const d = await tasks.caseDetail(db, projectId, { id: found.id });
    return {
      案件編號: d.no, 案件ID: d.id, 戶別: d.unitId, 類型: d.type, 標題: d.title, 內容: d.text, 狀態: d.statusLabel, 負責人: d.assigneeName, 期限: d.dueDate,
      附件: d.files.map(f => f.name), 處理紀錄: d.updates.map(u => ({ 時間: new Date(u.at), 人員: u.byName, 內容: u.text, 狀態: u.statusLabel, 客戶看得到: u.public ? '是' : '否' })),
    };
  }
  if (args.openOnly) list = list.filter(c => c.status !== 'done');
  const now = Date.now();
  return {
    rows: list.filter(c => !args.assignee || has(c.assigneeName, args.assignee)).map(c => ({
      案件編號: c.no, 案件ID: c.id, 戶別: c.unitId, 類型: c.type, 標題: c.title, 狀態: c.statusLabel, 負責人: c.assigneeName,
      來源: c.source === 'staff' ? '客服' : '客戶', 期限: c.dueDate, 建立時間: when(c.createdAt), 最後更新: when(c.updatedAt), 完成時間: when(c.doneAt),
      處理天數: Math.round(((toMillis(c.doneAt) || now) - toMillis(c.createdAt)) / DAY * 10) / 10,
    })),
  };
}

async function careTodos(ctx, args) {
  const list = await tasks.listTodos(ctx.db, ctx.projectId, { unitId: args.unitId || null });
  return {
    rows: list.filter(t => args.includeDone || !t.done).map(t => ({
      待辦ID: t.id, 戶別: t.unitId || '', 內容: t.title, 到期時間: when(t.dueAt), 完成: t.done ? '是' : '否', 負責人: t.assigneeName, 建立人: t.createdByName,
    })),
  };
}

async function careThreads(ctx, args) {
  const { projectId, db } = ctx;
  const data = await threads.listThreads(db, projectId);
  if (!data.ready) return { note: '本案尚未設定官方 LINE' };
  if (args.threadId || args.withMessagesOfUnit) {
    const t = data.threads.find(x => x.id === args.threadId || x.unitIds.includes(args.withMessagesOfUnit));
    if (!t) return { note: '找不到這段對話' };
    // 不走 listMessages：它會把客戶的訊息標示為已讀
    const { docs } = await threads.messagesOf(threads.threadRef(db, projectId, t.id)).orderBy('at', 'desc').limit(args.limit || 60).get();
    const messages = await Promise.all(docs.reverse().map(d => threads.presentMessage(db, projectId, d)));
    return {
      title: `${t.unitIds.join('、') || t.lineName} 對話`,
      rows: messages.map(m => ({
        對話ID: t.id, 時間: when(m.at), 方向: m.dir === 'in' ? '客戶' : m.dir === 'out' ? '客服' : '系統', 人員: m.byName,
        內容: [m.body.title, m.body.text].filter(Boolean).join('：') || threads.previewOf(m.type, m.body), 附件: m.asset?.name || '', 狀態: m.status === 'failed' ? '發送失敗' : '',
      })),
    };
  }
  return {
    rows: data.threads.filter(t => !args.pendingOnly || t.needsReply).map(t => ({
      對話ID: t.id, 戶別: t.unitIds.join('、'), LINE名稱: t.lineName, 最後訊息: t.preview, 最後時間: when(t.lastAt), 待回覆: t.needsReply ? '是' : '否',
      待回覆則數: t.pendingCount, 開始等待: when(t.waitingSince), 負責客服: t.assigneeName, 已封鎖: t.blocked ? '是' : '',
    })),
  };
}

async function careNotices(ctx, args) {
  const { projectId, db } = ctx;
  if (args.view === 'overdue') {
    return { rows: (await notices.overdue(db, projectId)).map(r => ({
      戶別: r.unitId, 買方: r.buyerName, 期別: r.period, 金額元: r.amount, 繳款日: r.expectedDate, 逾期天數: r.daysLate, LINE綁定: LINE[r.line],
      有手機: r.hasMobile ? '是' : '否', 負責客服: r.assigneeName, 暫停提醒: r.remindPaused ? '是' : '', 上次提醒: when(r.remindedAt),
    })) };
  }
  if (args.view === 'proofs') {
    return { rows: (await proofs.list(db, projectId)).map(r => ({
      戶別: r.unitId, 紀錄ID: r.recordId, 買方: r.buyerName, 期別: text(r.record.period), 應繳金額元: Number(r.record.expectedAmount) || null,
      上傳時間: when(r.at), 負責客服: r.assigneeName, 檔案: r.asset?.name || '',
    })) };
  }
  if (args.noticeId) {
    const d = await notices.detail(db, projectId, { id: args.noticeId });
    return {
      title: d.notice.title,
      rows: d.results.map(r => ({ 戶別: r.unitIds.join('、'), 姓名: r.name, 管道: r.channel === 'line' ? 'LINE' : r.channel === 'sms' ? '簡訊' : '', 結果: RESULT[r.status], 原因: r.error || '', 時間: when(r.at) })),
      note: `主旨：${d.notice.title}；狀態：${NOTICE[d.notice.status]}；內容：${d.notice.body}`,
    };
  }
  return { rows: (await notices.list(db, projectId)).map(n => ({
    公告ID: n.id, 主旨: n.title, 類型: n.type === 'payment' ? '繳款通知' : '一般通知', 內容: n.body, 狀態: NOTICE[n.status], 戶數: n.targetCount,
    成功: n.counts?.sent ?? null, 失敗: n.counts?.failed ?? null, 未發送: n.counts?.skipped ?? null, 無法確定: n.counts?.uncertain ?? null,
    預約時間: when(n.scheduledAt), 建立時間: when(n.createdAt), 建立人: n.createdByName,
  })) };
}

async function careInfo(ctx, args) {
  const { projectId, db } = ctx;
  if (args.view === 'progress') {
    const { units: map } = await units.handoverProgress(db, projectId);
    return { rows: Object.entries(map).map(([unitId, u]) => ({
      戶別: unitId, 交屋: u.handover == null ? '' : typeof u.handover === 'object' ? JSON.stringify(u.handover) : String(u.handover),
      預約: Object.entries(u.bookings).map(([type, list]) => `${type} ${list.map(a => `${String(a.date || '').slice(0, 10)} ${a.timeSlot} ${a.status}`.trim()).join('、')}`).join('；'),
    })) };
  }
  if (args.view === 'quota') {
    const quota = await notices.quotaOf(projectId);
    if (!quota) return { note: '讀不到官方帳號的訊息額度（可能尚未設定官方 LINE）' };
    return { 本月上限: quota.limit ?? '不限', 已使用: quota.used, 剩餘: quota.remaining ?? '不限' };
  }
  if (args.view === 'templates') return { rows: (await careSettings.listTemplates(db, projectId)).map(t => ({ 範本ID: t.id, 名稱: t.title, 內容: t.body, 更新時間: when(t.updatedAt) })) };
  if (args.view === 'staff') return { rows: (await listStaff(db, projectId)).map(s => ({ 姓名: s.name, 已綁定LINE: s.lineId ? '是' : '否' })) };
  if (args.view === 'logs') {
    const { logs, next } = await listLogs(db, projectId, { from: args.from, to: args.to, unitId: args.unitId });
    return {
      rows: logs.map(l => ({ 時間: when(l.at), 人員: l.operatorName, 戶別: l.unitIds.join('、'), 動作: l.action, 內容: l.summary })),
      note: next ? '只列出最近 100 筆，請縮小日期範圍' : undefined,
    };
  }
  const s = await careSettings.read(db, projectId);
  return {
    自動繳款提醒: s.reminder.enabled ? '開啟' : '關閉', 提前天數: s.reminder.offsetDays, 發送時間: `${s.reminder.sendHour}:00`,
    未綁定改發簡訊: s.reminder.sms ? '是' : '否', 提醒內容: s.reminder.body, 匯款資訊: s.bankInfo, LINE選單: s.menuOn ? '開啟' : '關閉',
  };
}

async function lineBindings(ctx, args) {
  const { projectId, db } = ctx;
  if (args.unitId) {
    const s = await lineBinding.unitStatus(db, projectId, text(args.unitId));
    return {
      戶別: args.unitId, 官方帳號: s.channelName, 狀態: s.enabled ? BINDING[s.status] : '本案未設定官方 LINE',
      LINE名稱: s.binding?.lineName || '', 綁定時間: s.binding?.boundAt ? new Date(s.binding.boundAt) : null,
      客資卡差異: s.card?.diff || [], 紀錄: s.logs.map(l => ({ 時間: when(l.at), 動作: l.action, 人員: l.operatorName })),
    };
  }
  const data = await lineBinding.overview(db, projectId);
  if (!data.enabled) return { note: '本案尚未設定官方 LINE' };
  return {
    rows: data.rows.filter(r => !args.status || BINDING[r.status] === args.status).map(r => ({
      戶別: r.unitId, 棟別: r.building, 買方: r.buyerName, 銷售: r.salesperson.join('、'), 銷控狀態: r.salesStatus, 綁定狀態: BINDING[r.status],
      LINE名稱: r.binding?.lineName || '', 綁定時間: when(r.binding?.boundAt), 客資卡填寫時間: when(r.card?.submittedAt),
    })),
  };
}

// ───────── LINE AI 助理 ─────────

async function lineUser(ctx) {
  const u = (await ctx.db.collection('users').doc(ctx.access.userKey).get()).data() || {};
  return lineAuth.toUser(ctx.access.userKey, u);
}

async function lineAiConversations(ctx, args) {
  const [user, global] = await Promise.all([lineUser(ctx), lineSettings.getGlobal()]);
  if (args.view === 'sources') {
    const snap = await ctx.db.collection('lineAiSources').where('ownerKey', '==', user.userKey).get();
    return { rows: snap.docs.map(d => ({ 來源ID: d.id, 名稱: d.data().name || '', 類型: d.data().type === 'dropbox' ? 'Dropbox' : '雲端硬碟' })) };
  }
  if (args.conversationId) {
    const ref = conversations.conversationRef(text(args.conversationId));
    const snap = await ref.get();
    const conv = snap.exists ? { id: snap.id, ...snap.data() } : null;
    if (!conv || !lineAuth.canView(user, conv, global)) return { note: '找不到對話或沒有權限' };
    const messages = (await ref.collection('lineAiMessages').orderBy('createdAt', 'desc').limit(args.limit || 50).get()).docs.reverse();
    const project = conv.projectId ? await ctx.db.collection('projects').doc(conv.projectId).get() : null;
    return {
      對話ID: conv.id, 名稱: conv.customerName || conv.name, 建案: project?.data()?.name || '', 客戶: conv.customerName || '',
      摘要: conv.summary || '', 重點: conv.facts || [],
      訊息: messages.map((d) => { const m = d.data(); return { 時間: when(m.createdAt), 傳送者: m.senderName || '', 身分: m.senderRole === 'customer' ? '客戶' : '我方', 內容: m.text || conversations.messagePreview(m) }; }),
    };
  }
  const list = await conversations.listVisible(user, global);
  return {
    rows: list.map(c => conversations.serializeConversation(c, user)).filter(c => !args.unreadOnly || c.unread).filter(c => has(`${c.name} ${c.lineName}`, args.keyword)).map(c => ({
      對話ID: c.id, 名稱: c.name, LINE名稱: c.lineName, 類型: c.type === 'user' ? '一對一' : '群組', 客戶: c.customerName || '', 最後傳送者: c.lastSenderName,
      最後訊息: c.lastMessagePreview, 最後時間: when(c.lastMessageAt), 未讀: c.unread ? '是' : '否', 待認領: c.type === 'user' && c.assignState !== 'assigned' ? '是' : '',
      摘要: list.find(x => x.id === c.id)?.summary || '',
    })),
  };
}

// ───────── 訊息中心、活動訊息、客資查詢、個人資料 ─────────

async function inbox(ctx, args) {
  if (args.view === 'profile') return profile(ctx);
  const { db } = ctx;
  const statuses = (await db.collection('messageStatus').where('recipientPhone', '==', ctx.access.userKey).where('isDeleted', '==', false).get()).docs;
  const picked = statuses.filter(d => (!args.statusId || d.id === args.statusId) && (!args.unreadOnly || !d.data().readTimestamp) && (!args.importantOnly || d.data().isImportant));
  const snaps = picked.length ? await db.getAll(...picked.map(d => db.collection('messages').doc(d.data().messageId))) : [];
  const rows = picked.map((d, i) => ({ status: d.data(), id: d.id, m: snaps[i].exists ? snaps[i].data() : null }))
    .filter(x => x.m && has(`${x.m.senderName} ${x.m.subject} ${x.m.projectName} ${x.m.systemFunction}`, args.keyword))
    .sort((a, b) => (toMillis(b.m.sentTimestamp) || 0) - (toMillis(a.m.sentTimestamp) || 0))
    .map(({ id, status, m }) => ({
      訊息ID: id, 寄件人: m.senderName, 建案: m.projectName, 功能: m.systemFunction, 主旨: m.subject, 時間: when(m.sentTimestamp),
      已讀: status.readTimestamp ? '是' : '否', 重要: status.isImportant ? '是' : '',
      ...(args.statusId ? { 內容: strip(m.body), 附件: JSON.parse(m.attachments || '[]').map(a => a.name) } : {}),
    }));
  return { rows };
}

async function recipients(ctx, args) {
  const allowed = R.sendingSystems(ctx.access, ctx.projectId);
  const functions = args.systemFunction ? allowed.filter(f => f === args.systemFunction) : allowed;
  if (!functions.length) return { note: `沒有可發送的功能分類；可用的有：${allowed.join('、')}` };
  const snap = await ctx.db.collection('userPermissions').get();
  const rows = [];
  for (const f of functions) {
    const keys = snap.docs.filter(d => Object.values(d.data().permissions || {}).some(p => p.projectName === ctx.projectName && (p.systems || []).includes(`收信-${f}`))).map(d => d.id);
    const users = keys.length ? await ctx.db.getAll(...keys.map(k => ctx.db.collection('users').doc(k))) : [];
    users.filter(u => u.exists).forEach(u => rows.push({ 功能分類: f, 姓名: u.data().name || '' }));
  }
  return { rows };
}

async function activities(ctx, args) {
  const manage = ctx.access.can(R.ACTIVITY_MANAGE, ctx.projectId);
  const snap = await ctx.db.collection('activityMessages').where('projectId', '==', ctx.projectId).get();
  return {
    rows: snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(m => manage || !m.hidden)
      .filter(m => has(`${m.title} ${m.description} ${m.fileName}`, args.keyword))
      .sort((a, b) => (b.sortOrder || 0) - (a.sortOrder || 0))
      .map(m => ({
        活動訊息ID: m.id, 標題: m.title || '', 說明: m.description || '', 檔名: m.fileName || '', 網址: m.downloadURL || '',
        上傳人: m.uploadedByName || '', 上傳時間: when(m.createdAt), ...(manage ? { 隱藏: m.hidden ? '是' : '否' } : {}), 釘選到報價單: m.pinnedToQuote ? '是' : '否',
      })),
  };
}

async function guests(ctx, args) {
  const q = text(args.query);
  if (!q) return { note: '請輸入電話或姓名' };
  const byPhone = /^[0-9+\-\s()]+$/.test(q);
  const snap = await ctx.db.collection('vipGuests').where(byPhone ? 'searchablePhones' : 'searchableNames', 'array-contains', q).get();
  return {
    rows: snap.docs.map(d => d.data()).filter(d => (d.allProjectIds || [d.projectId]).includes(ctx.projectId)).map(d => ({
      姓名: d.latestName || '未知', 電話: d.phone || '', 銷售: d.latestSalesName || '',
      關係人: (d.otherPhones || []).map(o => `${o.name}(${o.relation || ''}) ${o.phone}`),
      來訪紀錄: (d.submissions || []).map(s => `${s['拜訪日期'] || '未知日期'} ${s['姓名'] || ''}（${s['銷售人員'] || '無銷售'}）`).reverse(),
    })),
  };
}

async function profile(ctx) {
  const u = (await ctx.db.collection('users').doc(ctx.access.userKey).get()).data() || {};
  const unread = (await ctx.db.collection('messageStatus').where('recipientPhone', '==', ctx.access.userKey).where('isDeleted', '==', false).get())
    .docs.filter(d => !d.data().readTimestamp).length;
  return { 姓名: u.name || '', Email: u.email || '', 手機: ctx.access.userKey, 角色: ctx.access.roles, 未讀訊息: unread, 已綁定LINE: text(u.lineId).startsWith('U') ? '是' : '否' };
}

const unitParam = str('戶別，例如 A-3');
// 頁面沒有提供下載的資料（客戶、對話、訊息等個資），表格也不提供下載；只有操作紀錄可匯出
const guarded = handler => async (ctx, args) => {
  const result = await handler(ctx, args);
  return result && !(handler === careInfo && args.view === 'logs') ? { ...result, noExport: true } : result;
};
const tool = (name, label, requires, description, properties, handler, extra = {}) => ({ name, label, requires, description, parameters: obj(properties), handler: guarded(handler), ...extra });
const global = { projectScoped: false };

module.exports = [
  tool('customer_care_units', '查詢簽約客戶', R.CARE, '簽約後客戶總覽：戶別、買方、客服狀態、負責客服、LINE 綁定、繳款狀態、未結案件與待辦、待回覆。問簽約客戶、誰沒綁 LINE、誰逾期、待移交／待接手時使用。',
    { keyword: str('戶別、姓名或電話'), line: { type: 'string', enum: ['已綁定', '未綁定', '已封鎖'] }, state: { type: 'string', enum: ['待移交', '待接手', '客服負責'] }, pendingOnly: { type: 'boolean', description: '只看待回覆' } }, careUnits),
  tool('customer_care_unit', '查詢客戶資料', R.CARE, '一戶簽約客戶的完整資料：交接事項、LINE、繳款、預約、文件（含開啟次數）、案件、待辦、內部備註、最近紀錄，以及各項目的 ID。', { unitId: unitParam }, careUnit),
  tool('customer_care_cases', '查詢服務案件', R.CARE, '服務案件清單（狀態、負責人、期限、處理天數）；給 caseNo 看單一案件的內容與處理紀錄。',
    { openOnly: { type: 'boolean', description: '只看未結案' }, unitId: unitParam, assignee: str('負責人姓名'), caseNo: { type: 'integer', description: '案件編號' } }, careCases),
  tool('customer_care_todos', '查詢客服待辦', R.CARE, '簽約客戶管理的待辦清單。', { unitId: unitParam, includeDone: { type: 'boolean' } }, careTodos),
  tool('customer_care_threads', '查詢客戶對話', R.CARE, '簽約客戶的官方 LINE 對話清單（待回覆、最後訊息）；給 threadId 或 withMessagesOfUnit 看訊息內容（不會標示已讀）。',
    { pendingOnly: { type: 'boolean' }, threadId: str('對話ID'), withMessagesOfUnit: unitParam, limit: { type: 'integer', minimum: 1, maximum: 200 } }, careThreads),
  tool('customer_care_notices', '查詢通知公告', R.CARE, 'view=list 通知／公告清單與成功失敗數（給 noticeId 看每位收件人結果）；overdue 逾期待發清單；proofs 客戶上傳待核對的匯款證明。',
    { view: { type: 'string', enum: ['list', 'overdue', 'proofs'] }, noticeId: str('公告ID') }, careNotices),
  tool('customer_care_info', '查詢客服設定', R.CARE, 'view=quota 本月官方 LINE 訊息額度使用；settings 繳款提醒與匯款資訊；templates 訊息範本；staff 客服人員；logs 操作紀錄；progress 各戶交屋與預約進度。',
    { view: { type: 'string', enum: ['quota', 'settings', 'templates', 'staff', 'logs', 'progress'] }, from: { type: 'string', format: 'date' }, to: { type: 'string', format: 'date' }, unitId: unitParam }, careInfo),
  tool('customer_line_bindings', '查詢 LINE 綁定', R.BINDING, '客戶官方 LINE 綁定狀態（各戶清單；給 unitId 看單戶與紀錄）。', { unitId: unitParam, status: { type: 'string', enum: ['未填表', '已填未綁', '已綁定', '已封鎖'] } }, lineBindings),
  tool('customer_line_ai_conversations', '查詢 LINE AI 對話', R.LINE_AI, 'LINE AI 助理工作台中本人看得到的對話與摘要；給 conversationId 看訊息；view=sources 列出本人的資料來源。',
    { conversationId: str('對話ID'), keyword: str('名稱'), unreadOnly: { type: 'boolean' }, view: { type: 'string', enum: ['conversations', 'sources'] }, limit: { type: 'integer', minimum: 1, maximum: 200 } }, lineAiConversations, global),
  tool('customer_messages', '查詢訊息中心', R.LOGIN, '本人在訊息中心收到的訊息與已讀狀態；給 statusId（訊息ID）看內容。view=profile 查本人的姓名、Email、角色、未讀訊息數。',
    { view: { type: 'string', enum: ['messages', 'profile'] }, statusId: str('訊息ID'), keyword: str('寄件人、主旨、建案或功能'), unreadOnly: { type: 'boolean' }, importantOnly: { type: 'boolean' } }, inbox, global),
  tool('customer_message_recipients', '查詢收件人', R.SEND_MESSAGE, '訊息中心「撰寫新訊息」可用的功能分類與收件人。發訊息前使用。', { systemFunction: str('功能分類') }, recipients),
  tool('customer_activity_messages', '查詢活動訊息', R.ACTIVITY_VIEW, '建案的活動訊息（圖片、PDF、自建頁面）清單。', { keyword: str('標題或檔名') }, activities),
  tool('customer_query_guests', '客戶查詢', R.GUEST, '用完整電話或姓名查客資（客戶查詢頁）：銷售、關係人、來訪紀錄。', { query: str('電話或姓名') }, guests),
];
