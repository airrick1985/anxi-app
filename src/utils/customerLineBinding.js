// 客戶官方 LINE 綁定：呼叫後端、狀態名稱、QR Code 圖片與列印
import QRCode from 'qrcode';
import { customerLineBindingApi } from '@/api';
import { useUserStore } from '@/store/user';

export const BINDING_STATUS = {
  none: { label: '未填表', tag: '' },
  filled: { label: '已填未綁', tag: 'mac-tag--orange' },
  bound: { label: '已綁定', tag: 'mac-tag--green' },
  blocked: { label: '已封鎖', tag: 'mac-tag--red' },
};

const LOG_LABEL = {
  'qr-create': '產生 QR Code', 'qr-renew': '重新產生 QR Code', bind: '客戶綁定', unbind: '解除綁定', 'cancel-unbind': '退戶解除綁定',
  restore: '復原退戶，恢復綁定', block: '客戶封鎖官方帳號', unblock: '客戶解除封鎖', autofill: '客資卡自動帶入',
};
export function bindingLogText(log) {
  const label = LOG_LABEL[log.action] || log.action;
  if (log.action === 'autofill' && log.detail) return `${label}：${log.detail}`;
  if (log.action === 'bind') return `${label}（${log.detail === 'qr' ? 'QR Code' : '表單'}）`;
  return label;
}

export const bindingErrorText = e => String(e?.message || e || '').replace(/^FirebaseError:\s*/, '') || '發生錯誤，請稍後再試';

/** 員工操作：自動帶入登入身分 */
export function staffBindingCall(action, projectId, payload = {}) {
  const userStore = useUserStore();
  return customerLineBindingApi({ action, projectId, userKey: userStore.user?.key, sessionId: userStore.sessionId, ...payload });
}

/** 客戶端頁面：只憑表單連結或綁定碼 */
export const fetchFormInvite = (submissionId, token) => customerLineBindingApi({ action: 'formInvite', submissionId, token });
export const fetchInviteInfo = code => customerLineBindingApi({ action: 'inviteInfo', code });

export const bindPageUrl = code => `${window.location.origin}/#/bind/${code}`;

export const bindingQrDataUrl = (url, width = 480) => QRCode.toDataURL(url, { errorCorrectionLevel: 'M', margin: 1, width });

export function bindingTime(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
}

const escapeHtml = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** 綁定卡列印頁：A4 直式，每頁 2 欄 × 4 列，可裁開逐戶交給客戶 */
export async function buildBindingCardsHtml({ projectName, channelName, invites }) {
  const cards = await Promise.all(invites.map(async i => `
    <div class="card">
      <img src="${await bindingQrDataUrl(i.url)}" alt="">
      <div class="info">
        <div class="project">${escapeHtml(projectName)}</div>
        <div class="unit">${escapeHtml(i.unitId)}</div>
        <div class="name">${escapeHtml(i.maskedName)}</div>
        <div class="tip">手機掃描 QR Code<br>加入官方 LINE<br>「${escapeHtml(channelName)}」<br>完成綁定</div>
      </div>
    </div>`));
  const pages = [];
  for (let i = 0; i < cards.length; i += 8) pages.push(`<section>${cards.slice(i, i + 8).join('')}</section>`);
  return `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><title>${escapeHtml(projectName)} 官方 LINE 綁定</title><style>
    @page { size: A4 portrait; margin: 10mm; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    body { margin: 0; color: #1d1d1f; font-family: -apple-system, BlinkMacSystemFont, "PingFang TC", "Noto Sans TC", "Microsoft JhengHei", sans-serif; }
    section { display: grid; grid-template-columns: 1fr 1fr; grid-auto-rows: 68mm; width: 190mm; margin: 0 auto; break-after: page; }
    section:last-child { break-after: auto; }
    .card { display: flex; align-items: center; gap: 5mm; padding: 5mm; border: 0.2mm dashed #b5b5ba; overflow: hidden; }
    .card img { flex: none; width: 40mm; height: 40mm; }
    .info { min-width: 0; overflow-wrap: anywhere; }
    .project { font-size: 10pt; color: #6e6e73; }
    .unit { margin-top: 1mm; font-size: 17pt; font-weight: 700; line-height: 1.2; }
    .name { margin-top: 1mm; font-size: 12pt; }
    .tip { margin-top: 4mm; font-size: 9pt; line-height: 1.55; }
  </style></head><body>${pages.join('')}</body></html>`;
}

/** 視窗要在點擊當下同步開啟，否則會被瀏覽器當成彈出視窗擋下 */
export async function printBindingCards(load) {
  const win = window.open('', '_blank');
  if (!win) throw new Error('瀏覽器擋下了列印視窗，請允許彈出視窗後再試');
  try {
    const html = await buildBindingCardsHtml(await load());
    win.document.open();
    win.document.write(html);
    win.document.close();
    // 等 QR Code 圖片解碼完成再列印，避免印出空白
    await Promise.all([...win.document.images].map(img => img.decode().catch(() => {})));
    win.focus();
    win.print();
  } catch (e) {
    win.close();
    throw e;
  }
}
