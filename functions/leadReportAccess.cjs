// LINE 名單回報：身分一律由 LINE token 驗證取得，不採信前端傳入的 lineId / userKey。
const CHANNEL_ID = '2008257338';
const DEFAULT_STATUSES = ['不考慮', '已約賞屋', '還在討論', '空號', '未接'];

function canReportLead(userKey, user, permissions, lead) {
  if (!lead || lead.isDeleted || user.disabled === true) return false;
  const roles = user.roles || [];
  if (roles.includes('系統管理員') || roles.includes('超級管理員')) return true;
  const systems = permissions?.[lead.projectId]?.systems || [];
  if (systems.includes('客資系統-櫃台')) return true;
  return (systems.includes('客資系統-銷售') || systems.includes('客資系統')) && lead.assignedTo === userKey;
}
// 同客戶名單：同電話、同一位負責銷售、都不在垃圾桶（跨建案或同建案重複都算）
const MAX_LINKED = 20;
const NAME_MAX = 50; // 與前端 utils/linkedLeads.LEAD_NAME_MAX 相同
function isLinkedLead(base, other) {
  if (!base || !other || other.isDeleted) return false;
  const phone = String(base.phone || '').trim();
  const owner = String(base.assignedTo || '').trim();
  return !!phone && !!owner && String(other.phone || '').trim() === phone && String(other.assignedTo || '').trim() === owner;
}
const projectNameOf = (permissions, lead) => permissions?.[lead.projectId]?.projectName || lead.projectName || lead.projectId;
function serialize(value) {
  if (value?.toDate) return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(serialize);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, val]) => [key, serialize(val)]));
  return value;
}
function createLeadReportHandler({ db, axios, HttpsError, FieldValue }) {
  return async ({ data = {} }) => {
    const { leadId, accessToken, action = 'load' } = data;
    if (typeof leadId !== 'string' || !leadId || leadId.length > 200 || leadId.includes('/') ||
        typeof accessToken !== 'string' || !accessToken || accessToken.length > 4096 || !['load', 'submit', 'rename'].includes(action)) {
      throw new HttpsError('invalid-argument', '名單連結或 LINE 驗證資料不完整。');
    }
    let lineId;
    try {
      const verified = await axios.get('https://api.line.me/oauth2/v2.1/verify', {
        params: { access_token: accessToken }, timeout: 8000,
      });
      if (String(verified.data.client_id) !== CHANNEL_ID || !(verified.data.expires_in > 0)) {
        throw new HttpsError('unauthenticated', 'LINE 登入已失效，請重新從通知開啟。');
      }
      const profile = await axios.get('https://api.line.me/v2/profile', {
        headers: { Authorization: `Bearer ${accessToken}` }, timeout: 8000,
      });
      lineId = profile.data.userId;
      if (typeof lineId !== 'string' || !lineId.startsWith('U')) throw new HttpsError('unauthenticated', '無法驗證 LINE 身分。');
    } catch (error) {
      if (error instanceof HttpsError) throw error;
      // 不記錄 axios error：它的 config 包含 access token。
      if ([400, 401, 403].includes(error.response?.status)) throw new HttpsError('unauthenticated', 'LINE 登入已失效，請重新從通知開啟。');
      throw new HttpsError('unavailable', 'LINE 驗證服務暫時無法連線，請稍後重試。');
    }
    const users = await db.collection('users').where('lineId', '==', lineId).limit(2).get();
    if (users.size !== 1) throw new HttpsError('permission-denied', '此 LINE 尚未綁定唯一的員工帳號，請聯絡管理員。');
    const userDoc = users.docs[0];
    const user = userDoc.data();
    const userKey = userDoc.id;
    const leadRef = db.collection('leads').doc(leadId);
    const permissionRef = db.collection('userPermissions').doc(userKey);
    const [leadSnap, permissionSnap] = await Promise.all([leadRef.get(), permissionRef.get()]);
    const lead = leadSnap.data();
    const permissions = permissionSnap.data()?.permissions || {};
    if (!canReportLead(userKey, user, permissions, lead)) {
      throw new HttpsError('permission-denied', '您目前無權回報此名單，名單可能已重新分配或移除。');
    }
    // 修改客戶姓名：只改這一筆，不連動同客戶名單
    if (action === 'rename') {
      const name = typeof data.name === 'string' ? data.name.trim() : '';
      if (!name || name.length > NAME_MAX) throw new HttpsError('invalid-argument', `請輸入姓名（最多 ${NAME_MAX} 字）。`);
      await db.runTransaction(async tx => {
        const [currentLead, currentUser, currentPermissions] = await Promise.all([tx.get(leadRef), tx.get(userDoc.ref), tx.get(permissionRef)]);
        if (!currentUser.exists || currentUser.data().lineId !== lineId ||
            !canReportLead(userKey, currentUser.data(), currentPermissions.data()?.permissions, currentLead.data())) {
          throw new HttpsError('permission-denied', '此名單的權限已變更，請重新開啟通知。');
        }
        const before = currentLead.data().name || '';
        if (before === name) return;
        const byName = currentUser.data().name || userKey;
        tx.update(leadRef, { name, lastModifiedAt: FieldValue.serverTimestamp(), lastModifiedBy: byName,
          nameLog: FieldValue.arrayUnion({ from: before, to: name, byKey: userKey, byName, at: new Date() }) });
      });
      return { status: 'renamed', name };
    }
    const settingsCache = new Map();
    const settingsOf = projectId => {
      if (!settingsCache.has(projectId)) {
        settingsCache.set(projectId, db.collection('projectSettings').doc(projectId).get().then(snap => snap.data() || {}));
      }
      return settingsCache.get(projectId);
    };
    const statusesOf = settings => (settings.statusOptions?.length ? settings.statusOptions : DEFAULT_STATUSES);
    const settings = await settingsOf(lead.projectId);
    const statuses = statusesOf(settings);
    const mainProjectName = projectNameOf(permissions, lead);
    // 同客戶名單：只列此人有權回報的
    const findLinked = async (baseLead) => {
      if (!baseLead.phone || !baseLead.assignedTo) return [];
      const snap = await db.collection('leads').where('phone', '==', baseLead.phone).limit(50).get();
      return snap.docs
        .filter(doc => doc.id !== leadId && isLinkedLead(baseLead, doc.data()) && canReportLead(userKey, user, permissions, doc.data()))
        // 本案另一筆排前面，其餘依建案名稱
        .sort((a, b) => (a.data().projectId === baseLead.projectId ? 0 : 1) - (b.data().projectId === baseLead.projectId ? 0 : 1) ||
          String(projectNameOf(permissions, a.data())).localeCompare(String(projectNameOf(permissions, b.data()))))
        .slice(0, MAX_LINKED);
    };
    if (action === 'submit') {
      const { report, requestId, syncLeadIds = [] } = data;
      if (!report || !statuses.includes(report.status) || typeof report.note !== 'string' || report.note.length > 10000 ||
          typeof report.reason !== 'string' || report.reason.length > 500 || !/^[a-zA-Z0-9-]{16,80}$/.test(requestId || '') ||
          !Array.isArray(syncLeadIds) || syncLeadIds.length > MAX_LINKED ||
          syncLeadIds.some(id => typeof id !== 'string' || !id || id.length > 200 || id.includes('/'))) {
        throw new HttpsError('invalid-argument', '請確認聯絡結果與回報內容。');
      }
      const syncRefs = [...new Set(syncLeadIds)].filter(id => id !== leadId).map(id => db.collection('leads').doc(id));
      // 各建案狀態選項不同：交易外先讀設定（設定不需與名單同一交易）
      const syncSnaps = await Promise.all(syncRefs.map(ref => ref.get()));
      const syncStatuses = new Map(await Promise.all(syncSnaps.map(async snap =>
        [snap.id, snap.exists ? statusesOf(await settingsOf(snap.data().projectId)) : []])));
      const logRef = leadRef.collection('contactLogs').doc(requestId);
      const createdBy = user.name || userKey;
      const synced = [];
      const skipped = [];
      await db.runTransaction(async tx => {
        synced.length = 0;
        skipped.length = 0;
        // 送出前重新確認名單歸屬、LINE 綁定與權限；回報與更新狀態一次完成。
        const [currentLead, currentUser, currentPermissions, existing, ...syncDocs] = await Promise.all([
          tx.get(leadRef), tx.get(userDoc.ref), tx.get(permissionRef), tx.get(logRef), ...syncRefs.map(ref => tx.get(ref)),
        ]);
        const latestPermissions = currentPermissions.data()?.permissions;
        if (!currentUser.exists || currentUser.data().lineId !== lineId ||
            !canReportLead(userKey, currentUser.data(), latestPermissions, currentLead.data())) {
          throw new HttpsError('permission-denied', '此名單的權限已變更，請重新開啟通知。');
        }
        if (existing.exists) return; // 網路重試不重複寫入日誌
        const targets = syncDocs.filter(snap => {
          const ok = snap.exists && isLinkedLead(currentLead.data(), snap.data()) &&
            canReportLead(userKey, currentUser.data(), latestPermissions, snap.data()) &&
            syncStatuses.get(snap.id)?.includes(report.status);
          (ok ? synced : skipped).push(snap.id);
          return ok;
        });
        const write = (ref, projectId, extra) => {
          tx.update(ref, { status: report.status, reason: report.reason, lastReportedAt: FieldValue.serverTimestamp(),
            lastReport: { status: report.status, reason: report.reason, note: report.note, createdBy, createdAt: FieldValue.serverTimestamp() } });
          tx.set(ref.collection('contactLogs').doc(requestId), { status: report.status, reason: report.reason, note: report.note,
            projectId, createdBy, createdByKey: userKey, createdAt: FieldValue.serverTimestamp(),
            ...(targets.length ? { syncGroupId: requestId } : {}), ...extra });
        };
        write(leadRef, currentLead.data().projectId, {});
        targets.forEach(snap => write(snap.ref, snap.data().projectId,
          { syncedFromLeadId: leadId, syncedFromProjectName: mainProjectName }));
      });
      return { status: 'saved', synced, skipped };
    }
    // 次要資訊失败不阻擋已驗證的回報表單，也不要求額外複合索引。
    const logsOf = (ref, projectName) => ref.collection('contactLogs').orderBy('createdAt', 'desc').limit(100).get()
      .then(snap => snap.docs.map(doc => ({ ...doc.data(), projectName })));
    const [logs, reservations, linkedResult] = await Promise.allSettled([
      logsOf(leadRef, mainProjectName),
      lead.phone ? db.collection('viewing_reservations').where('projectId', '==', lead.projectId).where('customerPhone', '==', lead.phone).get() : Promise.resolve({ docs: [] }),
      findLinked(lead).then(docs => Promise.all(docs.map(async doc => {
        const item = doc.data();
        const projectName = projectNameOf(permissions, item);
        const [itemSettings, itemLogs] = await Promise.all([settingsOf(item.projectId), logsOf(doc.ref, projectName).catch(() => [])]);
        return {
          ...Object.fromEntries(['name', 'phone', 'projectId', 'source', 'budget', 'date', 'note', 'status', 'reason'].map(key => [key, item[key] ?? ''])),
          id: doc.id, projectName, lastReportedAt: item.lastReportedAt || null,
          statusOptions: statusesOf(itemSettings), logs: itemLogs,
        };
      }))),
    ]);
    const safeLead = Object.fromEntries(['name', 'phone', 'projectId', 'source', 'budget', 'date', 'note'].map(key => [key, lead[key] ?? '']));
    const linked = linkedResult.status === 'fulfilled' ? linkedResult.value : [];
    return serialize({
      lead: { ...safeLead, id: leadId },
      linked: linked.map(({ logs: _logs, ...item }) => item),
      user: { key: userKey, phone: user.phone || userKey, name: user.name || '', roles: user.roles || [], permissions: { [lead.projectId]: permissions[lead.projectId] || {} } },
      projectName: permissions[lead.projectId]?.projectName || lead.projectName || lead.projectId,
      statusOptions: statuses, reasonOptions: settings.reasonOptions || [],
      logs: [...(logs.status === 'fulfilled' ? logs.value : []), ...linked.flatMap(item => item.logs)],
      reservations: reservations.status === 'fulfilled' ? reservations.value.docs.map(doc => ({ ...doc.data(), id: doc.id })).filter(item => item.status === 'active') : [],
      detailsIncomplete: logs.status === 'rejected' || reservations.status === 'rejected' || linkedResult.status === 'rejected',
    });
  };
}
module.exports = { canReportLead, isLinkedLead, createLeadReportHandler };
