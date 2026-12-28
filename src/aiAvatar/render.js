// AI 回覆（Markdown）→ 安全的 HTML
// 回覆內容可能受客戶訊息、文件裡夾帶的指示影響，因此不載入任何外部資源（圖片網址就能把資料帶出去），
// 站外連結只顯示完整網址，不可點擊。
import DOMPurify from 'dompurify';
import { Marked } from 'marked';

const TAGS = ['p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'del', 'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'code', 'pre', 'hr', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'a'];
const SITE = /^https:\/\/([\w-]+\.)?anxismart\.com(\/|$)/i;

const marked = new Marked({ breaks: true, gfm: true });
let purify = null;

function sanitizer() {
  if (purify) return purify;
  purify = DOMPurify(window); // 獨立的實例，不影響其他頁面的設定
  purify.addHook('afterSanitizeAttributes', node => {
    if (node.tagName !== 'A') return;
    const href = node.getAttribute('href') || '';
    if (SITE.test(href)) { node.setAttribute('target', '_blank'); node.setAttribute('rel', 'noopener noreferrer'); return; }
    node.removeAttribute('href');
    if (href && node.textContent.trim() !== href) node.append(`（${href}）`);
  });
  return purify;
}

export function renderReply(text) {
  const source = String(text || '');
  let html;
  try { html = marked.parse(source); } catch { html = source; }
  return sanitizer().sanitize(html, { ALLOWED_TAGS: TAGS, ALLOWED_ATTR: ['href', 'align'], ALLOW_DATA_ATTR: false });
}
