// 同客戶名單：同電話、同一位負責銷售、都不在垃圾桶（跨建案或同建案重複都算）。
// 不同銷售不連動；改派後 assignedTo 不同就自然斷開。
import { collection, doc, getDoc, getDocs, limit, orderBy, query, where } from 'firebase/firestore';

export const DEFAULT_LEAD_STATUSES = ['不考慮', '已約賞屋', '還在討論', '空號', '未接'];

export const LEAD_NAME_MAX = 50; // 與後端 leadReportAccess 相同

export function isLinkedLead(base, other) {
  if (!base || !other || base.id === other.id || other.isDeleted) return false;
  const phone = String(base.phone || '').trim();
  const owner = String(base.assignedTo || '').trim();
  return !!phone && !!owner &&
    String(other.phone || '').trim() === phone &&
    String(other.assignedTo || '').trim() === owner;
}

// 可回報、可改姓名：與後端 leadReportAccess.canReportLead 相同規則
export function canReportLeadClient(user, lead) {
  if (!user || !lead || lead.isDeleted) return false;
  const roles = user.roles || [];
  if (roles.includes('系統管理員') || roles.includes('超級管理員')) return true;
  const systems = user.permissions?.[lead.projectId]?.systems || [];
  if (systems.includes('客資系統-櫃台')) return true;
  const key = user.key || user.phone || '';
  return (systems.includes('客資系統-銷售') || systems.includes('客資系統')) && !!key && lead.assignedTo === key;
}

export function leadProjectName(user, lead) {
  return user?.permissions?.[lead.projectId]?.projectName || lead.projectName || lead.projectId || '';
}

// 名單列表／回報畫面的簡短標籤：本案另一筆顯示「本案」
export function linkedLeadLabel(lead, currentProjectId, name) {
  return lead.projectId === currentProjectId ? '本案' : (name || lead.projectName || lead.projectId);
}

const toMillis = (ts) => {
  if (!ts) return Date.now(); // serverTimestamp 尚未回寫時視為最新
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  if (typeof ts.seconds === 'number') return ts.seconds * 1000;
  const ms = new Date(ts).getTime();
  return Number.isNaN(ms) ? 0 : ms;
};

/**
 * 合併多筆名單的回報日誌成一條時間軸。
 * logs 每筆需帶 projectName；同一次同步寫入（syncGroupId 相同）只保留一筆，projectNames 列出所有建案。
 */
export function mergeLeadLogs(logs) {
  const out = [];
  const bySync = new Map();
  logs.forEach(log => {
    const key = log.syncGroupId;
    const name = log.projectName || '';
    if (key && bySync.has(key)) {
      const merged = bySync.get(key);
      if (name && !merged.projectNames.includes(name)) merged.projectNames.push(name);
      // 先出現的（本筆名單自己的）優先；本筆只是同步進來的副本時改顯示來源那筆
      if (merged.syncedFromLeadId && !log.syncedFromLeadId) Object.assign(merged, { ...log, projectNames: merged.projectNames });
      return;
    }
    const item = { ...log, projectNames: name ? [name] : [] };
    if (key) bySync.set(key, item);
    out.push(item);
  });
  return out.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
}

// 日誌上的建案標示：只同步進來（看不到來源那筆）時註明來源
export function logProjectText(log) {
  const names = log.projectNames || [];
  const text = names.join('、');
  if (log.syncedFromProjectName && names.length === 1 && names[0] !== log.syncedFromProjectName) {
    return `${text}（同步自 ${log.syncedFromProjectName}）`;
  }
  return text;
}

/**
 * App 內：讀取目前名單的同客戶名單（只列使用者有回報權限的），附上該建案的狀態選項。
 */
export async function fetchLinkedLeads(db, lead, user) {
  if (!lead?.phone || !lead?.assignedTo) return [];
  const snap = await getDocs(query(collection(db, 'leads'), where('phone', '==', lead.phone), limit(50)));
  const leads = snap.docs
    .map(d => ({ id: d.id, ...d.data() }))
    .filter(l => isLinkedLead(lead, l) && canReportLeadClient(user, l));
  const settings = new Map();
  await Promise.all([...new Set(leads.map(l => l.projectId))].map(async pid => {
    try {
      const s = await getDoc(doc(db, 'projectSettings', pid));
      settings.set(pid, s.exists() ? s.data() : {});
    } catch {
      settings.set(pid, {});
    }
  }));
  // 本案另一筆排前面，其餘依建案名稱
  leads.sort((a, b) => (a.projectId === lead.projectId ? 0 : 1) - (b.projectId === lead.projectId ? 0 : 1) ||
    String(a.projectName || '').localeCompare(String(b.projectName || '')));
  return leads.map(l => {
    const options = settings.get(l.projectId)?.statusOptions;
    return {
      ...l,
      projectName: leadProjectName(user, l),
      statusOptions: Array.isArray(options) && options.length ? options : DEFAULT_LEAD_STATUSES,
    };
  });
}

export async function fetchLeadLogs(db, leadId, max = 100) {
  const snap = await getDocs(query(collection(db, `leads/${leadId}/contactLogs`), orderBy('createdAt', 'desc'), limit(max)));
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}
