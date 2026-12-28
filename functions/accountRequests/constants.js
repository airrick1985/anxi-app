// 帳號申請：功能類別、網址與固定值
// 一個建案會有不同功能的 LINE 帳號；從哪個功能的帳號申請，就由該建案同時有「人員管理」與該類權限的人審核。

const MANAGE_SYSTEM = '人員管理';

// keywords：權限名稱含有任一關鍵字，就算有這個功能的權限（前端 src/utils/accountRequest.js 的 APPLY_KINDS 只有名稱）
const KINDS = {
  inspection: { label: '驗屋', keywords: ['驗屋'] },
  sales: { label: '銷控', keywords: ['銷控', '報價', '銷售StandBy', '請佣'] },
  care: { label: '客服', keywords: ['簽約客戶'] },
};
const isKind = kind => Object.prototype.hasOwnProperty.call(KINDS, kind);
const matchesKind = (kind, system) => KINDS[kind].keywords.some(k => String(system).includes(k));

// 共用 LINE 綁定頁的 LIFF（前端 src/utils/liffApps.js 的 LIFF_IDS.lineBinding），用 query 分流
const LIFF_ID = '2008257338-vZNMxJr0';
const applyUrl = (projectId, kind) => `https://liff.line.me/${LIFF_ID}?${new URLSearchParams({ applyProject: projectId, applyKind: kind })}`;
const reviewUrl = requestId => `https://liff.line.me/${LIFF_ID}?${new URLSearchParams({ accountReview: requestId })}`;
const LOGIN_URL = 'https://anxismart.com/#/login';

const MAX_PENDING_PER_LINE = 5;

module.exports = { MANAGE_SYSTEM, KINDS, isKind, matchesKind, applyUrl, reviewUrl, LOGIN_URL, MAX_PENDING_PER_LINE };
